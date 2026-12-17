import type { TxnKind } from '../domain';

export interface RawMessage {
  sourceId: string;
  sourceMessageId: string;
  receivedAt: string; // ISO-8601 UTC timestamp
  from: string;
  subject: string;
  bodyText: string;
}

export interface SyncCheckpoint {
  sourceId: string;
  cursor: string;
  updatedAt: string; // ISO-8601 UTC timestamp
}

export interface SourceAdapter {
  readonly id: string;
  fetchSince(
    cp: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }>;
}

export interface ParsedTransaction {
  providerId: string;
  providerRef: string | null;
  kind: TxnKind;
  amountMinor: number;
  currency: string;
  counterparty: string;
  occurredAt: string; // ISO-8601 UTC timestamp
  parserVersion: string;
}

export type ParseResult =
  | { status: 'ok'; txn: ParsedTransaction }
  | { status: 'review'; reason: string; partial?: Partial<ParsedTransaction> };

export interface ProviderParser {
  readonly id: string;
  matches(msg: RawMessage): boolean;
  parse(msg: RawMessage): ParseResult;
}

const GOOGLEAPIS_SUFFIX = '.googleapis.com';

/**
 * Enforces the outbound network allowlist (HTTPS to accounts.google.com or *.googleapis.com).
 */
export function isAllowedNetworkHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    const hostname = parsed.hostname.toLowerCase();
    return (
      hostname === 'accounts.google.com' ||
      (hostname.endsWith(GOOGLEAPIS_SUFFIX) &&
        hostname.length > GOOGLEAPIS_SUFFIX.length)
    );
  } catch {
    return false;
  }
}

export * from './errors';
export * from './ports';
export * from './parserRegistry';
export * from './fakeSourceAdapter';
export * from './syncOrchestrator';
export * from './dbsPaylahTime';
export * from './dbsPaylahParser';
export * from './gmailAuth';
export * from './gmailMime';
export * from './gmailSourceAdapter';
export * from './syncStatus';
export * from './syncCoordinator';
export * from './backgroundSync';
