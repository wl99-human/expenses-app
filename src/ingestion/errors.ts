export type SourceErrorCode =
  | 'AUTH_REQUIRED'
  | 'CHECKPOINT_EXPIRED'
  | 'RATE_LIMITED'
  | 'NETWORK_OFFLINE'
  | 'SYNC_ABORTED'
  | 'SYNC_FAILED';

/**
 * Sanitized transport/sync error carrying only bounded error codes (never PII or tokens).
 */
export class SourceAdapterError extends Error {
  readonly code: SourceErrorCode;
  readonly httpStatus: number | undefined;

  constructor(
    code: SourceErrorCode,
    httpStatus?: number | undefined,
    message?: string | undefined,
  ) {
    super(message ?? code);
    this.name = 'SourceAdapterError';
    this.code = code;
    this.httpStatus = httpStatus;
  }
}

/** Classifies an unknown source error or aborted signal into a sanitized SourceErrorCode. */
export function classifySourceError(
  error: unknown,
  signal?: AbortSignal | undefined,
): SourceErrorCode {
  if (error instanceof SourceAdapterError) {
    return error.code;
  }
  if (signal?.aborted) {
    return 'SYNC_ABORTED';
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return 'SYNC_ABORTED';
  }
  return 'SYNC_FAILED';
}
