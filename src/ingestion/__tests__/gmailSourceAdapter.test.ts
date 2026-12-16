import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { SourceAdapterError } from '../errors';
import type { GmailTokenProvider } from '../gmailAuth';
import * as ingestionIndex from '../index';
import {
  buildDbsPaylahGmailQuery,
  DEFAULT_INITIAL_LOOKBACK_DAYS,
  DEFAULT_MAX_MESSAGES_PER_PAGE,
  GMAIL_API_BASE_URL,
  GMAIL_SOURCE_ID,
  GmailSourceAdapter,
  isVerifiedDbsAlertSender,
  type GmailFetchImpl,
  type GmailHttpRequestInit,
  type GmailHttpResponse,
} from '../gmailSourceAdapter';

const OFFICIAL_DBS_HOST = ['dbs', 'com'].join('.');
const OFFICIAL_PAYLAH_SENDER = `paylah.alert@${OFFICIAL_DBS_HOST}`;
const OFFICIAL_IBANKING_SENDER = `ibanking.alert@${OFFICIAL_DBS_HOST}`;

function encodeUtf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triple >> 18) & 0x3f];
    out += alphabet[(triple >> 12) & 0x3f];
    if (i + 1 < bytes.length) {
      out += alphabet[(triple >> 6) & 0x3f];
    }
    if (i + 2 < bytes.length) {
      out += alphabet[triple & 0x3f];
    }
  }
  return out;
}

function makeJsonResponse(
  status: number,
  body: unknown,
): GmailHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

function createMockTokenProvider(
  initialToken = 'token-1',
  refreshedToken = 'token-2',
): jest.Mocked<GmailTokenProvider> {
  let currentToken = initialToken;
  return {
    getAccessToken: jest
      .fn<() => Promise<string>>()
      .mockImplementation(async () => currentToken),
    refreshAccessToken: jest
      .fn<(expiredToken?: string) => Promise<string>>()
      .mockImplementation(async () => {
        currentToken = refreshedToken;
        return currentToken;
      }),
  };
}

describe('gmailSourceAdapter helpers and constants', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('exposes canonical constants', () => {
    expect(GMAIL_SOURCE_ID).toBe('gmail');
    expect(GMAIL_API_BASE_URL).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me',
    );
    expect(DEFAULT_INITIAL_LOOKBACK_DAYS).toBe(90);
    expect(DEFAULT_MAX_MESSAGES_PER_PAGE).toBe(50);
  });

  it('builds a scoped DBS PayLah! query with default 90d lookback and optional synthetic senders', () => {
    const prodQuery = buildDbsPaylahGmailQuery();
    expect(prodQuery).toBe(
      `from:(${OFFICIAL_PAYLAH_SENDER} OR ${OFFICIAL_IBANKING_SENDER}) newer_than:90d`,
    );
    expect(prodQuery).not.toContain('example.com');
    expect(prodQuery).not.toContain('example.invalid');

    const testQuery = buildDbsPaylahGmailQuery({
      lookbackDays: 30,
      allowSyntheticSenders: true,
    });
    expect(testQuery).toContain(OFFICIAL_PAYLAH_SENDER);
    expect(testQuery).toContain(OFFICIAL_IBANKING_SENDER);
    expect(testQuery).toContain('paylah.alert@example.com');
    expect(testQuery).toContain('ibanking.alert@example.com');
    expect(testQuery).toContain('paylah.alert@example.invalid');
    expect(testQuery).toContain('ibanking.alert@example.invalid');
    expect(testQuery).toMatch(/^from:\(.+\) newer_than:30d$/);
  });

  it('rejects invalid lookbackDays in buildDbsPaylahGmailQuery', () => {
    expect(() => buildDbsPaylahGmailQuery({ lookbackDays: 0 })).toThrow(
      RangeError,
    );
    expect(() => buildDbsPaylahGmailQuery({ lookbackDays: -7 })).toThrow(
      RangeError,
    );
    expect(() => buildDbsPaylahGmailQuery({ lookbackDays: 1.5 })).toThrow(
      RangeError,
    );
  });

  it('validates verified DBS alert senders strictly', () => {
    expect(isVerifiedDbsAlertSender(OFFICIAL_PAYLAH_SENDER)).toBe(true);
    expect(
      isVerifiedDbsAlertSender(
        `DBS iBanking <${OFFICIAL_IBANKING_SENDER.toUpperCase()}>`,
      ),
    ).toBe(true);

    // Synthetic senders disabled by default
    expect(isVerifiedDbsAlertSender('paylah.alert@example.com')).toBe(false);
    expect(
      isVerifiedDbsAlertSender('DBS <ibanking.alert@example.invalid>', false),
    ).toBe(false);

    // Synthetic senders allowed when flag is true
    expect(isVerifiedDbsAlertSender('paylah.alert@example.com', true)).toBe(
      true,
    );
    expect(
      isVerifiedDbsAlertSender('DBS <ibanking.alert@example.invalid>', true),
    ).toBe(true);

    // Non-alert local parts, spoofed domains, and malformed headers rejected
    expect(isVerifiedDbsAlertSender(`promo@${OFFICIAL_DBS_HOST}`, true)).toBe(
      false,
    );
    expect(
      isVerifiedDbsAlertSender(`paylah.alert@evil-${OFFICIAL_DBS_HOST}`, true),
    ).toBe(false);
    expect(isVerifiedDbsAlertSender('promo@example.com', true)).toBe(false);
    expect(isVerifiedDbsAlertSender('')).toBe(false);
    expect(isVerifiedDbsAlertSender('not-an-email')).toBe(false);
    expect(isVerifiedDbsAlertSender('a@b@c')).toBe(false);
    expect(isVerifiedDbsAlertSender('@example.com', true)).toBe(false);
    expect(isVerifiedDbsAlertSender('paylah.alert@', true)).toBe(false);
  });
});

describe('GmailSourceAdapter', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('validates constructor options and enforces outbound host allowlist', async () => {
    const tokenProvider = createMockTokenProvider();

    expect(
      () =>
        new GmailSourceAdapter({
          tokenProvider,
          baseUrl: 'http://gmail.googleapis.com/gmail/v1/users/me',
        }),
    ).toThrow(SourceAdapterError);

    expect(
      () =>
        new GmailSourceAdapter({
          tokenProvider,
          baseUrl: 'https://evil.example.com/gmail/v1/users/me',
        }),
    ).toThrow(SourceAdapterError);

    expect(
      () =>
        new GmailSourceAdapter({
          tokenProvider,
          id: '   ',
        }),
    ).toThrow(SourceAdapterError);

    expect(
      () =>
        new GmailSourceAdapter({
          tokenProvider,
          initialLookbackDays: 0,
        }),
    ).toThrow(RangeError);

    expect(
      () =>
        new GmailSourceAdapter({
          tokenProvider,
          maxMessagesPerPage: 0,
        }),
    ).toThrow(RangeError);

    // Trailing slash normalized + per-request allowlist guard enforced
    const fetchMock = jest.fn<GmailFetchImpl>();
    const adapter = new GmailSourceAdapter({
      tokenProvider,
      fetchImpl: fetchMock,
      baseUrl: 'https://www.googleapis.com/gmail/v1/users/me/',
    });
    jest
      .spyOn(ingestionIndex, 'isAllowedNetworkHost')
      .mockReturnValueOnce(false);

    await expect(
      adapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({
      code: 'SYNC_FAILED',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('performs initial sync (cp === null) with /profile baseline, pagination, 404 skip, and BigInt max historyId', async () => {
    const tokenProvider = createMockTokenProvider('access-init');
    const calls: { url: string; init: GmailHttpRequestInit | undefined }[] = [];

    const fetchMock: GmailFetchImpl = async (url, init) => {
      calls.push({ url, init });
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/profile')) {
        return makeJsonResponse(200, { historyId: '9007199254740993' });
      }
      if (parsed.pathname.endsWith('/messages')) {
        const pageToken = parsed.searchParams.get('pageToken');
        if (pageToken === null) {
          return makeJsonResponse(200, {
            messages: [{ id: 'm1' }, { id: 'm2' }],
            nextPageToken: 'page-2',
          });
        }
        return makeJsonResponse(200, {
          messages: [{ id: 'm2' }, { id: 'm3' }],
        });
      }
      if (parsed.pathname.endsWith('/messages/m1')) {
        expect(parsed.searchParams.get('format')).toBe('full');
        return makeJsonResponse(200, {
          id: 'm1',
          historyId: '9007199254740995',
          internalDate: '1765620000000',
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: 'paylah.alert@example.com' },
              { name: 'Subject', value: 'PayLah! Alert 1' },
            ],
            body: { data: encodeUtf8ToBase64Url('Receipt body 1') },
          },
        });
      }
      if (parsed.pathname.endsWith('/messages/m2')) {
        return makeJsonResponse(404, { error: { code: 404 } });
      }
      if (parsed.pathname.endsWith('/messages/m3')) {
        return makeJsonResponse(200, {
          id: 'm3',
          historyId: '9007199254740999',
          internalDate: '1765623600000',
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: 'ibanking.alert@example.invalid' },
              { name: 'Subject', value: 'PayLah! Alert 3' },
            ],
            body: { data: encodeUtf8ToBase64Url('Receipt body 3') },
          },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const adapter = new GmailSourceAdapter({
      tokenProvider,
      fetchImpl: fetchMock,
      initialLookbackDays: 45,
      maxMessagesPerPage: 2,
      allowSyntheticSenders: true,
      now: () => '2026-12-16T00:00:00.000Z',
    });

    const controller = new AbortController();
    const result = await adapter.fetchSince(null, controller.signal);

    expect(result.messages).toEqual([
      {
        sourceId: 'gmail',
        sourceMessageId: 'm1',
        receivedAt: '2025-12-13T10:00:00.000Z',
        from: 'paylah.alert@example.com',
        subject: 'PayLah! Alert 1',
        bodyText: 'Receipt body 1',
      },
      {
        sourceId: 'gmail',
        sourceMessageId: 'm3',
        receivedAt: '2025-12-13T11:00:00.000Z',
        from: 'ibanking.alert@example.invalid',
        subject: 'PayLah! Alert 3',
        bodyText: 'Receipt body 3',
      },
    ]);
    expect(result.next).toEqual({
      sourceId: 'gmail',
      cursor: '9007199254740999',
      updatedAt: '2026-12-16T00:00:00.000Z',
    });

    // Verify query parameters, headers, and signal forwarding
    const listCall = new URL(calls[1]!.url);
    expect(listCall.searchParams.get('q')).toContain('newer_than:45d');
    expect(listCall.searchParams.get('q')).toContain('paylah.alert@example.com');
    expect(listCall.searchParams.get('maxResults')).toBe('2');
    for (const call of calls) {
      expect(call.init?.headers?.Authorization).toBe('Bearer access-init');
      expect(call.init?.signal).toBe(controller.signal);
    }
  });

  it('handles empty initial /messages response and rejects invalid /profile response', async () => {
    const tokenProvider = createMockTokenProvider();

    const emptyAdapter = new GmailSourceAdapter({
      id: 'gmail-custom',
      tokenProvider,
      now: () => '2026-12-16T01:00:00.000Z',
      fetchImpl: async (url) => {
        if (url.endsWith('/profile')) {
          return makeJsonResponse(200, { historyId: '500' });
        }
        return makeJsonResponse(200, {});
      },
    });

    const emptyRes = await emptyAdapter.fetchSince(
      null,
      new AbortController().signal,
    );
    expect(emptyRes).toEqual({
      messages: [],
      next: {
        sourceId: 'gmail-custom',
        cursor: '500',
        updatedAt: '2026-12-16T01:00:00.000Z',
      },
    });

    const missingProfileAdapter = new GmailSourceAdapter({
      tokenProvider,
      fetchImpl: async () => makeJsonResponse(404, {}),
    });
    await expect(
      missingProfileAdapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'SYNC_FAILED' });

    const invalidHistoryProfileAdapter = new GmailSourceAdapter({
      tokenProvider,
      fetchImpl: async () => makeJsonResponse(200, { historyId: 'abc' }),
    });
    await expect(
      invalidHistoryProfileAdapter.fetchSince(
        null,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'SYNC_FAILED' });
  });

  it('performs incremental sync (cp !== null) with metadata-first filter and skips format=full for non-DBS senders', async () => {
    const tokenProvider = createMockTokenProvider('access-inc');
    const fetchedUrls: string[] = [];

    const fetchMock: GmailFetchImpl = async (url) => {
      fetchedUrls.push(url);
      const parsed = new URL(url);
      if (parsed.pathname.endsWith('/history')) {
        expect(parsed.searchParams.get('startHistoryId')).toBe('1000');
        expect(parsed.searchParams.get('historyTypes')).toBe('messageAdded');
        const pageToken = parsed.searchParams.get('pageToken');
        if (pageToken === null) {
          return makeJsonResponse(200, {
            historyId: '1004',
            history: [
              {
                messagesAdded: [
                  { message: { id: 'msg-nonbank' } },
                  { message: { id: 'msg-dbs' } },
                  {},
                ],
              },
              {},
            ],
            nextPageToken: 'hist-2',
          });
        }
        return makeJsonResponse(200, {
          historyId: '1008',
          history: [
            {
              messagesAdded: [
                { message: { id: 'msg-dbs' } }, // duplicate ID
                { message: { id: 'msg-meta-404' } },
                { message: { id: 'msg-full-404' } },
              ],
            },
          ],
        });
      }

      if (parsed.pathname.endsWith('/messages/msg-nonbank')) {
        expect(parsed.searchParams.get('format')).toBe('metadata');
        expect(parsed.searchParams.getAll('metadataHeaders')).toEqual([
          'From',
          'Subject',
        ]);
        return makeJsonResponse(200, {
          id: 'msg-nonbank',
          historyId: '1005',
          payload: {
            headers: [
              { name: 'From', value: 'newsletter@example.invalid' },
              { name: 'Subject', value: 'Weekly promo' },
            ],
          },
        });
      }

      if (parsed.pathname.endsWith('/messages/msg-meta-404')) {
        return makeJsonResponse(404, {});
      }

      if (parsed.pathname.endsWith('/messages/msg-full-404')) {
        if (parsed.searchParams.get('format') === 'metadata') {
          return makeJsonResponse(200, {
            id: 'msg-full-404',
            payload: {
              headers: [{ name: 'From', value: OFFICIAL_PAYLAH_SENDER }],
            },
          });
        }
        return makeJsonResponse(404, {});
      }

      if (parsed.pathname.endsWith('/messages/msg-dbs')) {
        if (parsed.searchParams.get('format') === 'metadata') {
          return makeJsonResponse(200, {
            id: 'msg-dbs',
            historyId: '1006',
            payload: {
              headers: [
                { name: 'from', value: `DBS <${OFFICIAL_PAYLAH_SENDER}>` },
                { name: 'subject', value: 'PayLah! Receipt' },
              ],
            },
          });
        }
        expect(parsed.searchParams.get('format')).toBe('full');
        return makeJsonResponse(200, {
          id: 'msg-dbs',
          historyId: '1009',
          internalDate: '1765627200000',
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: `DBS <${OFFICIAL_PAYLAH_SENDER}>` },
              { name: 'Subject', value: 'PayLah! Receipt' },
            ],
            body: { data: encodeUtf8ToBase64Url('Payment Made via PayLah!') },
          },
        });
      }

      throw new Error(`Unexpected URL: ${url}`);
    };

    const adapter = new GmailSourceAdapter({
      tokenProvider,
      fetchImpl: fetchMock,
      allowSyntheticSenders: false,
      now: () => '2026-12-16T02:00:00.000Z',
    });

    const result = await adapter.fetchSince(
      {
        sourceId: 'gmail',
        cursor: '1000',
        updatedAt: '2026-12-15T00:00:00.000Z',
      },
      new AbortController().signal,
    );

    expect(result.messages).toHaveLength(1);
    expect(result.messages[0]).toMatchObject({
      sourceId: 'gmail',
      sourceMessageId: 'msg-dbs',
      from: `DBS <${OFFICIAL_PAYLAH_SENDER}>`,
      bodyText: 'Payment Made via PayLah!',
    });
    expect(result.next).toEqual({
      sourceId: 'gmail',
      cursor: '1009',
      updatedAt: '2026-12-16T02:00:00.000Z',
    });

    // Non-bank message must NEVER have format=full requested
    expect(
      fetchedUrls.some(
        (u) => u.includes('/messages/msg-nonbank') && u.includes('format=full'),
      ),
    ).toBe(false);
  });

  it('handles empty /history responses and maps invalid cursor or 404 /history to CHECKPOINT_EXPIRED', async () => {
    const tokenProvider = createMockTokenProvider();

    const emptyHistoryAdapter = new GmailSourceAdapter({
      tokenProvider,
      fetchImpl: async () => makeJsonResponse(200, {}),
      now: () => '2026-12-16T02:30:00.000Z',
    });

    const emptyRes = await emptyHistoryAdapter.fetchSince(
      { sourceId: 'gmail', cursor: '1000', updatedAt: '2026-12-15T00:00:00.000Z' },
      new AbortController().signal,
    );
    expect(emptyRes).toEqual({
      messages: [],
      next: {
        sourceId: 'gmail',
        cursor: '1000',
        updatedAt: '2026-12-16T02:30:00.000Z',
      },
    });

    await expect(
      emptyHistoryAdapter.fetchSince(
        { sourceId: 'gmail', cursor: 'not-numeric', updatedAt: '2026-12-15T00:00:00.000Z' },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'CHECKPOINT_EXPIRED', httpStatus: 404 });

    const expiredAdapter = new GmailSourceAdapter({
      tokenProvider,
      fetchImpl: async () => makeJsonResponse(404, {}),
    });

    await expect(
      expiredAdapter.fetchSince(
        { sourceId: 'gmail', cursor: '999', updatedAt: '2026-12-15T00:00:00.000Z' },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: 'CHECKPOINT_EXPIRED', httpStatus: 404 });
  });

  it('retries 401 once via refreshAccessToken and maps double 401/403, 403, 429, 500, JSON errors, network offline, and aborts', async () => {
    // 1. 401 -> single refresh -> 200 success
    const refreshOkProvider = createMockTokenProvider('expired-tok', 'fresh-tok');
    let attempt = 0;
    const retrySuccessAdapter = new GmailSourceAdapter({
      tokenProvider: refreshOkProvider,
      fetchImpl: async (url, init) => {
        attempt += 1;
        if (attempt === 1) {
          expect(init?.headers?.Authorization).toBe('Bearer expired-tok');
          return makeJsonResponse(401, {});
        }
        expect(init?.headers?.Authorization).toBe('Bearer fresh-tok');
        if (url.endsWith('/profile')) {
          return makeJsonResponse(200, { historyId: '2000' });
        }
        return makeJsonResponse(200, { messages: [] });
      },
      now: () => '2026-12-16T03:00:00.000Z',
    });

    const okAfterRefresh = await retrySuccessAdapter.fetchSince(
      null,
      new AbortController().signal,
    );
    expect(okAfterRefresh.next.cursor).toBe('2000');
    expect(refreshOkProvider.refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(refreshOkProvider.refreshAccessToken).toHaveBeenCalledWith('expired-tok');

    // 2. 401 -> refresh -> 401 -> AUTH_REQUIRED
    const double401Provider = createMockTokenProvider('t1', 't2');
    const double401Adapter = new GmailSourceAdapter({
      tokenProvider: double401Provider,
      fetchImpl: async () => makeJsonResponse(401, {}),
    });
    await expect(
      double401Adapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED', httpStatus: 401 });
    expect(double401Provider.refreshAccessToken).toHaveBeenCalledTimes(1);

    // 3. 401 -> refresh -> 403 -> AUTH_REQUIRED(403)
    let callCount403 = 0;
    const retry403Adapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: async () => {
        callCount403 += 1;
        return makeJsonResponse(callCount403 === 1 ? 401 : 403, {});
      },
    });
    await expect(
      retry403Adapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED', httpStatus: 403 });

    // 4. Direct 403 -> AUTH_REQUIRED(403) without refresh
    const direct403Provider = createMockTokenProvider();
    const direct403Adapter = new GmailSourceAdapter({
      tokenProvider: direct403Provider,
      fetchImpl: async () => makeJsonResponse(403, {}),
    });
    await expect(
      direct403Adapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'AUTH_REQUIRED', httpStatus: 403 });
    expect(direct403Provider.refreshAccessToken).not.toHaveBeenCalled();

    // 5. 429 -> RATE_LIMITED(429)
    const rateLimitAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: async () => makeJsonResponse(429, {}),
    });
    await expect(
      rateLimitAdapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED', httpStatus: 429 });

    // 6. 500 -> SYNC_FAILED(500)
    const serverErrAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: async () => makeJsonResponse(500, {}),
    });
    await expect(
      serverErrAdapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'SYNC_FAILED', httpStatus: 500 });

    // 7. Invalid JSON body -> SYNC_FAILED(200)
    const badJsonAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async json() {
          throw new SyntaxError('Unexpected token');
        },
      }),
    });
    await expect(
      badJsonAdapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'SYNC_FAILED', httpStatus: 200 });

    // 8. Non-abort network error -> NETWORK_OFFLINE
    const offlineAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: async () => {
        throw new TypeError('Network request failed');
      },
    });
    await expect(
      offlineAdapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'NETWORK_OFFLINE' });

    // 9. Pre-aborted signal -> SYNC_ABORTED before fetchImpl
    const fetchSpy = jest.fn<GmailFetchImpl>();
    const preAbortedAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: fetchSpy,
    });
    const preAborted = new AbortController();
    preAborted.abort();
    await expect(
      preAbortedAdapter.fetchSince(null, preAborted.signal),
    ).rejects.toMatchObject({ code: 'SYNC_ABORTED' });
    expect(fetchSpy).not.toHaveBeenCalled();

    // 9b. Signal aborted during getAccessToken() -> SYNC_ABORTED before executeFetch calls fetchImpl
    const midAuthAbortController = new AbortController();
    const midAuthFetchSpy = jest.fn<GmailFetchImpl>();
    const midAuthAbortAdapter = new GmailSourceAdapter({
      tokenProvider: {
        getAccessToken: async () => {
          midAuthAbortController.abort();
          return 'token-before-abort';
        },
        refreshAccessToken: async () => 'unused',
      },
      fetchImpl: midAuthFetchSpy,
    });
    await expect(
      midAuthAbortAdapter.fetchSince(null, midAuthAbortController.signal),
    ).rejects.toMatchObject({ code: 'SYNC_ABORTED' });
    expect(midAuthFetchSpy).not.toHaveBeenCalled();

    // 10. AbortError from fetchImpl -> SYNC_ABORTED
    const abortErrAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: async () => {
        const err = new Error('The operation was aborted');
        err.name = 'AbortError';
        throw err;
      },
    });
    await expect(
      abortErrAdapter.fetchSince(null, new AbortController().signal),
    ).rejects.toMatchObject({ code: 'SYNC_ABORTED' });

    // 11. Abort triggered during json() read -> SYNC_ABORTED
    const controllerDuringJson = new AbortController();
    const jsonAbortAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        async json() {
          controllerDuringJson.abort();
          throw new Error('aborted during body read');
        },
      }),
    });
    await expect(
      jsonAbortAdapter.fetchSince(null, controllerDuringJson.signal),
    ).rejects.toMatchObject({ code: 'SYNC_ABORTED' });

    // 12. Default global fetch fallback works when fetchImpl is omitted
    const globalFetchSpy = jest
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : String(input);
        if (url.endsWith('/profile')) {
          return new Response(JSON.stringify({ historyId: '700' }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ messages: [] }), { status: 200 });
      });
    const defaultFetchAdapter = new GmailSourceAdapter({
      tokenProvider: createMockTokenProvider(),
    });
    const defaultResult = await defaultFetchAdapter.fetchSince(
      null,
      new AbortController().signal,
    );
    expect(defaultResult.next.cursor).toBe('700');
    expect(defaultResult.next.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(globalFetchSpy).toHaveBeenCalledTimes(2);
  });
});
