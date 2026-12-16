import { SourceAdapterError } from './errors';
import type { GmailTokenProvider } from './gmailAuth';
import {
  extractGmailHeader,
  mapGmailMessageToRawMessage,
  type GmailApiMessage,
} from './gmailMime';
import {
  isAllowedNetworkHost,
  type RawMessage,
  type SourceAdapter,
  type SyncCheckpoint,
} from './index';

export const GMAIL_SOURCE_ID = 'gmail' as const;
export const GMAIL_API_BASE_URL =
  'https://gmail.googleapis.com/gmail/v1/users/me' as const;
export const DEFAULT_INITIAL_LOOKBACK_DAYS = 90 as const;
export const DEFAULT_MAX_MESSAGES_PER_PAGE = 50 as const;

const OFFICIAL_DBS_HOST = ['dbs', 'com'].join('.');
const ALERT_LOCAL_PARTS = ['paylah.alert', 'ibanking.alert'] as const;
const SYNTHETIC_DOMAINS = ['example.com', 'example.invalid'] as const;
const ALLOWED_LOCAL_PART_SET = new Set<string>(ALERT_LOCAL_PARTS);
const SYNTHETIC_DOMAIN_SET = new Set<string>(SYNTHETIC_DOMAINS);
const ANGLE_EMAIL_RE = /<([^<>]+)>/;
const NUMERIC_ID_RE = /^\d+$/;

export interface BuildDbsPaylahGmailQueryOptions {
  readonly lookbackDays?: number | undefined;
  readonly allowSyntheticSenders?: boolean | undefined;
}

export interface GmailHttpResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export interface GmailHttpRequestInit {
  readonly headers: Record<string, string>;
  readonly signal: AbortSignal;
}

export type GmailFetchImpl = (
  url: string,
  init: GmailHttpRequestInit,
) => Promise<GmailHttpResponse>;

export interface GmailSourceAdapterOptions {
  readonly id?: string | undefined;
  readonly tokenProvider: GmailTokenProvider;
  readonly fetchImpl?: GmailFetchImpl | undefined;
  readonly baseUrl?: string | undefined;
  readonly initialLookbackDays?: number | undefined;
  readonly maxMessagesPerPage?: number | undefined;
  readonly allowSyntheticSenders?: boolean | undefined;
  readonly now?: (() => string) | undefined;
}

interface GmailProfileResponse {
  readonly historyId?: string | undefined;
}

interface GmailMessageListItem {
  readonly id?: string | undefined;
}

interface GmailMessageListResponse {
  readonly messages?: readonly GmailMessageListItem[] | undefined;
  readonly nextPageToken?: string | undefined;
}

interface GmailHistoryMessageAdded {
  readonly message?: GmailMessageListItem | undefined;
}

interface GmailHistoryRecord {
  readonly messagesAdded?: readonly GmailHistoryMessageAdded[] | undefined;
}

interface GmailHistoryListResponse {
  readonly history?: readonly GmailHistoryRecord[] | undefined;
  readonly historyId?: string | undefined;
  readonly nextPageToken?: string | undefined;
}

function isNumericId(value: string | undefined): value is string {
  return value !== undefined && NUMERIC_ID_RE.test(value);
}

function pickMaxHistoryId(
  current: string,
  candidate: string | undefined,
): string {
  if (!isNumericId(candidate)) {
    return current;
  }
  return BigInt(candidate) > BigInt(current) ? candidate : current;
}

function parseSenderAddress(
  rawFrom: string,
): { localPart: string; domain: string } | null {
  const angleMatch = ANGLE_EMAIL_RE.exec(rawFrom);
  const candidate = (angleMatch !== null ? String(angleMatch[1]) : rawFrom)
    .trim()
    .toLowerCase();
  const parts = candidate.split('@');
  if (parts.length !== 2) {
    return null;
  }
  const localPart = String(parts[0]).trim();
  const domain = String(parts[1]).trim();
  if (localPart.length === 0 || domain.length === 0) {
    return null;
  }
  return { localPart, domain };
}

function defaultFetchImpl(
  url: string,
  init: GmailHttpRequestInit,
): Promise<GmailHttpResponse> {
  return fetch(url, {
    headers: init.headers,
    signal: init.signal,
  });
}

function isAbortLikeError(error: unknown, signal: AbortSignal): boolean {
  return (
    signal.aborted || (error instanceof Error && error.name === 'AbortError')
  );
}

/**
 * Builds a bounded Gmail search query scoped strictly to DBS PayLah! alert senders.
 */
export function buildDbsPaylahGmailQuery(
  options: BuildDbsPaylahGmailQueryOptions = {},
): string {
  const lookbackDays = options.lookbackDays ?? DEFAULT_INITIAL_LOOKBACK_DAYS;
  if (!Number.isInteger(lookbackDays) || lookbackDays < 1) {
    throw new RangeError('lookbackDays must be an integer >= 1');
  }

  const domains: readonly string[] = options.allowSyntheticSenders
    ? [OFFICIAL_DBS_HOST, ...SYNTHETIC_DOMAINS]
    : [OFFICIAL_DBS_HOST];

  const senders = ALERT_LOCAL_PARTS.flatMap((localPart) =>
    domains.map((domain) => `${localPart}@${domain}`),
  );

  return `from:(${senders.join(' OR ')}) newer_than:${lookbackDays}d`;
}

/**
 * Verifies that a raw From header resolves to an authorized DBS PayLah! alert sender.
 */
export function isVerifiedDbsAlertSender(
  rawFrom: string,
  allowSyntheticSenders = false,
): boolean {
  const sender = parseSenderAddress(rawFrom);
  if (sender === null) {
    return false;
  }
  if (!ALLOWED_LOCAL_PART_SET.has(sender.localPart)) {
    return false;
  }
  return (
    sender.domain === OFFICIAL_DBS_HOST ||
    (allowSyntheticSenders && SYNTHETIC_DOMAIN_SET.has(sender.domain))
  );
}

/**
 * On-device Gmail API SourceAdapter supporting 90-day initial sync, historyId
 * incremental pagination, metadata-first privacy filtering, and 401 refresh retry.
 */
export class GmailSourceAdapter implements SourceAdapter {
  readonly id: string;
  private readonly tokenProvider: GmailTokenProvider;
  private readonly fetchImpl: GmailFetchImpl;
  private readonly baseUrl: string;
  private readonly initialLookbackDays: number;
  private readonly maxMessagesPerPage: number;
  private readonly allowSyntheticSenders: boolean;
  private readonly now: () => string;

  constructor(options: GmailSourceAdapterOptions) {
    const id = options.id ?? GMAIL_SOURCE_ID;
    if (id.trim().length === 0) {
      throw new SourceAdapterError(
        'SYNC_FAILED',
        undefined,
        'GmailSourceAdapter id must be non-empty',
      );
    }

    const initialLookbackDays =
      options.initialLookbackDays ?? DEFAULT_INITIAL_LOOKBACK_DAYS;
    if (!Number.isInteger(initialLookbackDays) || initialLookbackDays < 1) {
      throw new RangeError('initialLookbackDays must be an integer >= 1');
    }

    const maxMessagesPerPage =
      options.maxMessagesPerPage ?? DEFAULT_MAX_MESSAGES_PER_PAGE;
    if (!Number.isInteger(maxMessagesPerPage) || maxMessagesPerPage < 1) {
      throw new RangeError('maxMessagesPerPage must be an integer >= 1');
    }

    const baseUrl = (options.baseUrl ?? GMAIL_API_BASE_URL).replace(/\/+$/, '');
    if (!isAllowedNetworkHost(baseUrl)) {
      throw new SourceAdapterError(
        'SYNC_FAILED',
        undefined,
        'Disallowed Gmail API base URL',
      );
    }

    this.id = id;
    this.tokenProvider = options.tokenProvider;
    this.fetchImpl = options.fetchImpl ?? defaultFetchImpl;
    this.baseUrl = baseUrl;
    this.initialLookbackDays = initialLookbackDays;
    this.maxMessagesPerPage = maxMessagesPerPage;
    this.allowSyntheticSenders = options.allowSyntheticSenders ?? false;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  /**
   * Fetches initial 90-day PayLah! alerts (when `cp === null`) or incremental
   * `historyId` additions with metadata-first sender filtering.
   */
  async fetchSince(
    cp: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }> {
    if (cp === null) {
      return this.fetchInitial(signal);
    }
    return this.fetchIncremental(cp, signal);
  }

  private async fetchInitial(
    signal: AbortSignal,
  ): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }> {
    const profile = await this.fetchAuthorizedJson<GmailProfileResponse>(
      `${this.baseUrl}/profile`,
      signal,
      { throwOnNotFound: false },
    );
    if (profile === null || !isNumericId(profile.historyId)) {
      throw new SourceAdapterError(
        'SYNC_FAILED',
        undefined,
        'Missing Gmail profile historyId',
      );
    }

    let maxHistoryId = profile.historyId;
    const query = buildDbsPaylahGmailQuery({
      lookbackDays: this.initialLookbackDays,
      allowSyntheticSenders: this.allowSyntheticSenders,
    });

    const uniqueIds: string[] = [];
    const seenIds = new Set<string>();
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        q: query,
        maxResults: String(this.maxMessagesPerPage),
      });
      if (pageToken !== undefined) {
        params.set('pageToken', pageToken);
      }
      const listRes = await this.fetchAuthorizedJson<GmailMessageListResponse>(
        `${this.baseUrl}/messages?${params.toString()}`,
        signal,
        { throwOnNotFound: false },
      );

      for (const item of listRes?.messages ?? []) {
        if (
          item.id !== undefined &&
          item.id.length > 0 &&
          !seenIds.has(item.id)
        ) {
          seenIds.add(item.id);
          uniqueIds.push(item.id);
        }
      }
      pageToken = listRes?.nextPageToken;
    } while (pageToken !== undefined && pageToken.length > 0);

    const messages: RawMessage[] = [];
    for (const msgId of uniqueIds) {
      const fullMsg = await this.fetchMessage(msgId, 'full', signal);
      if (fullMsg === null) {
        continue;
      }
      maxHistoryId = pickMaxHistoryId(maxHistoryId, fullMsg.historyId);
      messages.push(mapGmailMessageToRawMessage(fullMsg, this.id));
    }

    return {
      messages,
      next: {
        sourceId: this.id,
        cursor: maxHistoryId,
        updatedAt: this.now(),
      },
    };
  }

  private async fetchIncremental(
    cp: SyncCheckpoint,
    signal: AbortSignal,
  ): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }> {
    if (!isNumericId(cp.cursor)) {
      throw new SourceAdapterError('CHECKPOINT_EXPIRED', 404);
    }

    let maxHistoryId = cp.cursor;
    const addedIds: string[] = [];
    const seenIds = new Set<string>();
    let pageToken: string | undefined;

    do {
      const params = new URLSearchParams({
        startHistoryId: cp.cursor,
        historyTypes: 'messageAdded',
        maxResults: String(this.maxMessagesPerPage),
      });
      if (pageToken !== undefined) {
        params.set('pageToken', pageToken);
      }
      const historyRes =
        await this.fetchAuthorizedJson<GmailHistoryListResponse>(
          `${this.baseUrl}/history?${params.toString()}`,
          signal,
          { throwOnNotFound: true },
        );

      maxHistoryId = pickMaxHistoryId(maxHistoryId, historyRes?.historyId);
      for (const record of historyRes?.history ?? []) {
        for (const added of record.messagesAdded ?? []) {
          const msgId = added.message?.id;
          if (msgId !== undefined && msgId.length > 0 && !seenIds.has(msgId)) {
            seenIds.add(msgId);
            addedIds.push(msgId);
          }
        }
      }
      pageToken = historyRes?.nextPageToken;
    } while (pageToken !== undefined && pageToken.length > 0);

    const messages: RawMessage[] = [];
    for (const msgId of addedIds) {
      const metaMsg = await this.fetchMessage(msgId, 'metadata', signal);
      if (metaMsg === null) {
        continue;
      }
      maxHistoryId = pickMaxHistoryId(maxHistoryId, metaMsg.historyId);

      const from = extractGmailHeader(metaMsg.payload?.headers, 'From');
      if (!isVerifiedDbsAlertSender(from, this.allowSyntheticSenders)) {
        continue;
      }

      const fullMsg = await this.fetchMessage(msgId, 'full', signal);
      if (fullMsg === null) {
        continue;
      }
      maxHistoryId = pickMaxHistoryId(maxHistoryId, fullMsg.historyId);
      messages.push(mapGmailMessageToRawMessage(fullMsg, this.id));
    }

    return {
      messages,
      next: {
        sourceId: this.id,
        cursor: maxHistoryId,
        updatedAt: this.now(),
      },
    };
  }

  private async fetchMessage(
    messageId: string,
    format: 'metadata' | 'full',
    signal: AbortSignal,
  ): Promise<GmailApiMessage | null> {
    const encodedId = encodeURIComponent(messageId);
    const query =
      format === 'metadata'
        ? 'format=metadata&metadataHeaders=From&metadataHeaders=Subject'
        : 'format=full';
    return this.fetchAuthorizedJson<GmailApiMessage>(
      `${this.baseUrl}/messages/${encodedId}?${query}`,
      signal,
      { throwOnNotFound: false },
    );
  }

  private async fetchAuthorizedJson<T>(
    url: string,
    signal: AbortSignal,
    options: { readonly throwOnNotFound: boolean },
  ): Promise<T | null> {
    if (signal.aborted) {
      throw new SourceAdapterError('SYNC_ABORTED');
    }
    if (!isAllowedNetworkHost(url)) {
      throw new SourceAdapterError(
        'SYNC_FAILED',
        undefined,
        'Disallowed outbound network host',
      );
    }

    let token = await this.tokenProvider.getAccessToken();
    let response = await this.executeFetch(url, token, signal);

    if (response.status === 401) {
      token = await this.tokenProvider.refreshAccessToken(token);
      response = await this.executeFetch(url, token, signal);
    }

    if (response.status === 401 || response.status === 403) {
      throw new SourceAdapterError('AUTH_REQUIRED', response.status);
    }
    if (response.status === 404) {
      if (options.throwOnNotFound) {
        throw new SourceAdapterError('CHECKPOINT_EXPIRED', 404);
      }
      return null;
    }
    if (response.status === 429) {
      throw new SourceAdapterError('RATE_LIMITED', 429);
    }
    if (!response.ok) {
      throw new SourceAdapterError('SYNC_FAILED', response.status);
    }

    try {
      return (await response.json()) as T;
    } catch (error) {
      if (isAbortLikeError(error, signal)) {
        throw new SourceAdapterError('SYNC_ABORTED');
      }
      throw new SourceAdapterError(
        'SYNC_FAILED',
        response.status,
        'Invalid Gmail API JSON response',
      );
    }
  }

  private async executeFetch(
    url: string,
    accessToken: string,
    signal: AbortSignal,
  ): Promise<GmailHttpResponse> {
    if (signal.aborted) {
      throw new SourceAdapterError('SYNC_ABORTED');
    }
    try {
      return await this.fetchImpl(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal,
      });
    } catch (error) {
      if (isAbortLikeError(error, signal)) {
        throw new SourceAdapterError('SYNC_ABORTED');
      }
      throw new SourceAdapterError('NETWORK_OFFLINE');
    }
  }
}
