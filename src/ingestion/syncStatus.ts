import type { SourceErrorCode } from './errors';
import type { SyncStateRecordPort, SyncStateStatusPort } from './ports';

/**
 * OS-level background refresh capability state exposed to Settings UI.
 */
export type BackgroundAvailability = 'available' | 'restricted' | 'unknown';

/**
 * Sanitized sync status view model for Settings without PII, tokens, or raw errors.
 */
export interface SyncStatusSummary {
  readonly sourceId: string;
  readonly status: SyncStateStatusPort;
  readonly lastSyncAt: string | null;
  readonly lastSuccessAt: string | null;
  readonly hasCheckpoint: boolean;
  readonly needsReconnect: boolean;
  readonly canRetry: boolean;
  readonly sanitizedErrorCode: SourceErrorCode | null;
  readonly userMessage: string;
  readonly backgroundAvailability: BackgroundAvailability;
}

/**
 * Optional defaults and background capability overrides when building a summary.
 */
export interface BuildSyncStatusSummaryOptions {
  readonly sourceId?: string | undefined;
  readonly backgroundAvailability?: BackgroundAvailability | undefined;
}

const KNOWN_SOURCE_ERROR_CODES: ReadonlySet<string> = new Set<SourceErrorCode>([
  'AUTH_REQUIRED',
  'CHECKPOINT_EXPIRED',
  'RATE_LIMITED',
  'NETWORK_OFFLINE',
  'SYNC_ABORTED',
  'SYNC_FAILED',
]);

/**
 * Type guard verifying that a persisted error code belongs to the bounded SourceErrorCode union.
 */
export function isKnownSourceErrorCode(
  code: string | null | undefined,
): code is SourceErrorCode {
  return typeof code === 'string' && KNOWN_SOURCE_ERROR_CODES.has(code);
}

/**
 * Maps sync status and bounded error code to user-safe Settings copy.
 */
export function getSanitizedSyncMessage(
  status: SyncStateStatusPort,
  errorCode: SourceErrorCode | null,
): string {
  switch (status) {
    case 'syncing':
      return 'Syncing PayLah! receipts on device…';
    case 'auth_required':
      return 'Reconnect Gmail in Settings to resume receipt sync.';
    case 'error':
      switch (errorCode) {
        case 'RATE_LIMITED':
          return 'Gmail rate limit reached. Please retry shortly.';
        case 'NETWORK_OFFLINE':
          return 'Offline. Will retry when connection is restored.';
        case 'SYNC_ABORTED':
          return 'Sync paused before completion.';
        case 'CHECKPOINT_EXPIRED':
          return 'Sync history reset; retry to refresh receipts.';
        case 'AUTH_REQUIRED':
          return 'Reconnect Gmail in Settings to resume receipt sync.';
        case 'SYNC_FAILED':
        case null:
          return 'Unable to sync right now. Retry when ready.';
      }
    case 'idle':
      return 'Up to date.';
  }
}

function resolveSanitizedErrorCode(
  state: SyncStateRecordPort,
): SourceErrorCode | null {
  if (state.status === 'auth_required') {
    return 'AUTH_REQUIRED';
  }
  if (state.status === 'error') {
    return isKnownSourceErrorCode(state.lastErrorCode)
      ? state.lastErrorCode
      : 'SYNC_FAILED';
  }
  return null;
}

/**
 * Converts persisted sync state into a sanitized Settings SyncStatusSummary.
 */
export function buildSyncStatusSummary(
  state: SyncStateRecordPort | null,
  options?: BuildSyncStatusSummaryOptions,
): SyncStatusSummary {
  const backgroundAvailability = options?.backgroundAvailability ?? 'unknown';

  if (state === null) {
    return {
      sourceId: options?.sourceId ?? 'gmail',
      status: 'idle',
      lastSyncAt: null,
      lastSuccessAt: null,
      hasCheckpoint: false,
      needsReconnect: false,
      canRetry: true,
      sanitizedErrorCode: null,
      userMessage: 'Ready to sync.',
      backgroundAvailability,
    };
  }

  const sanitizedErrorCode = resolveSanitizedErrorCode(state);
  const userMessage =
    state.status === 'idle' && state.lastSuccessAt === null
      ? 'Ready to sync.'
      : getSanitizedSyncMessage(state.status, sanitizedErrorCode);

  return {
    sourceId: state.sourceId,
    status: state.status,
    lastSyncAt: state.lastSyncAt,
    lastSuccessAt: state.lastSuccessAt,
    hasCheckpoint: state.cursor !== null,
    needsReconnect: state.status === 'auth_required',
    canRetry: state.status !== 'syncing',
    sanitizedErrorCode,
    userMessage,
    backgroundAvailability,
  };
}
