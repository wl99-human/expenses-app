import { describe, expect, it } from '@jest/globals';
import {
  SourceAdapterError,
  classifySourceError,
  type SourceErrorCode,
} from '../errors';

describe('ingestion errors', () => {
  it('constructs SourceAdapterError with sanitized code and optional httpStatus', () => {
    const authErr = new SourceAdapterError('AUTH_REQUIRED', 401);
    expect(authErr).toBeInstanceOf(Error);
    expect(authErr).toBeInstanceOf(SourceAdapterError);
    expect(authErr.name).toBe('SourceAdapterError');
    expect(authErr.code).toBe('AUTH_REQUIRED');
    expect(authErr.httpStatus).toBe(401);
    expect(authErr.message).toBe('AUTH_REQUIRED');

    const offlineErr = new SourceAdapterError(
      'NETWORK_OFFLINE',
      undefined,
      'Custom sanitized message',
    );
    expect(offlineErr.code).toBe('NETWORK_OFFLINE');
    expect(offlineErr.httpStatus).toBeUndefined();
    expect(offlineErr.message).toBe('Custom sanitized message');
  });

  it('classifies SourceAdapterError, AbortSignal, AbortError, and unknown failures', () => {
    const codes: readonly SourceErrorCode[] = [
      'AUTH_REQUIRED',
      'CHECKPOINT_EXPIRED',
      'RATE_LIMITED',
      'NETWORK_OFFLINE',
      'SYNC_ABORTED',
      'SYNC_FAILED',
    ];
    for (const code of codes) {
      expect(classifySourceError(new SourceAdapterError(code))).toBe(code);
    }

    const controller = new AbortController();
    controller.abort();
    expect(classifySourceError(new Error('anything'), controller.signal)).toBe(
      'SYNC_ABORTED',
    );

    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    expect(classifySourceError(abortError)).toBe('SYNC_ABORTED');

    expect(classifySourceError(new Error('unexpected failure'))).toBe(
      'SYNC_FAILED',
    );
    expect(classifySourceError('string error')).toBe('SYNC_FAILED');
  });
});
