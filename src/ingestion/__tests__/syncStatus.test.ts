import { describe, expect, it } from '@jest/globals';
import type { SourceErrorCode } from '../errors';
import type { SyncStateRecordPort, SyncStateStatusPort } from '../ports';
import {
  buildSyncStatusSummary,
  getSanitizedSyncMessage,
  isKnownSourceErrorCode,
  type BackgroundAvailability,
  type SyncStatusSummary,
} from '../syncStatus';

function makeSyncState(
  overrides: Partial<SyncStateRecordPort> = {},
): SyncStateRecordPort {
  return {
    sourceId: 'gmail',
    cursor: '12345',
    status: 'idle',
    lastSyncAt: '2026-12-16T10:00:00.000Z',
    lastSuccessAt: '2026-12-16T10:00:00.000Z',
    lastErrorCode: null,
    updatedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  };
}

describe('syncStatus', () => {
  describe('isKnownSourceErrorCode', () => {
    it('returns true only for bounded SourceErrorCode values', () => {
      const knownCodes: readonly SourceErrorCode[] = [
        'AUTH_REQUIRED',
        'CHECKPOINT_EXPIRED',
        'RATE_LIMITED',
        'NETWORK_OFFLINE',
        'SYNC_ABORTED',
        'SYNC_FAILED',
      ];

      for (const code of knownCodes) {
        expect(isKnownSourceErrorCode(code)).toBe(true);
      }

      expect(isKnownSourceErrorCode(null)).toBe(false);
      expect(isKnownSourceErrorCode(undefined)).toBe(false);
      expect(isKnownSourceErrorCode('')).toBe(false);
      expect(isKnownSourceErrorCode('UNKNOWN_ERROR')).toBe(false);
      expect(
        isKnownSourceErrorCode('Token expired for alice@example.com'),
      ).toBe(false);
    });
  });

  describe('getSanitizedSyncMessage', () => {
    it('maps every status and SourceErrorCode to sanitized copy', () => {
      const cases: readonly [
        SyncStateStatusPort,
        SourceErrorCode | null,
        string,
      ][] = [
        ['syncing', null, 'Syncing PayLah! receipts on device…'],
        ['syncing', 'RATE_LIMITED', 'Syncing PayLah! receipts on device…'],
        [
          'auth_required',
          null,
          'Reconnect Gmail in Settings to resume receipt sync.',
        ],
        [
          'auth_required',
          'AUTH_REQUIRED',
          'Reconnect Gmail in Settings to resume receipt sync.',
        ],
        [
          'error',
          'RATE_LIMITED',
          'Gmail rate limit reached. Please retry shortly.',
        ],
        [
          'error',
          'NETWORK_OFFLINE',
          'Offline. Will retry when connection is restored.',
        ],
        ['error', 'SYNC_ABORTED', 'Sync paused before completion.'],
        [
          'error',
          'CHECKPOINT_EXPIRED',
          'Sync history reset; retry to refresh receipts.',
        ],
        [
          'error',
          'AUTH_REQUIRED',
          'Reconnect Gmail in Settings to resume receipt sync.',
        ],
        ['error', 'SYNC_FAILED', 'Unable to sync right now. Retry when ready.'],
        ['error', null, 'Unable to sync right now. Retry when ready.'],
        ['idle', null, 'Up to date.'],
      ];

      for (const [status, errorCode, expected] of cases) {
        expect(getSanitizedSyncMessage(status, errorCode)).toBe(expected);
      }
    });
  });

  describe('buildSyncStatusSummary', () => {
    it('returns default summary when state is null', () => {
      const summary: SyncStatusSummary = buildSyncStatusSummary(null);

      expect(summary).toEqual({
        sourceId: 'gmail',
        status: 'idle',
        lastSyncAt: null,
        lastSuccessAt: null,
        hasCheckpoint: false,
        needsReconnect: false,
        canRetry: true,
        sanitizedErrorCode: null,
        userMessage: 'Ready to sync.',
        backgroundAvailability: 'unknown',
      });
    });

    it('applies sourceId and backgroundAvailability options when state is null', () => {
      const availability: BackgroundAvailability = 'available';
      const summary = buildSyncStatusSummary(null, {
        sourceId: 'gmail-secondary',
        backgroundAvailability: availability,
      });

      expect(summary).toEqual({
        sourceId: 'gmail-secondary',
        status: 'idle',
        lastSyncAt: null,
        lastSuccessAt: null,
        hasCheckpoint: false,
        needsReconnect: false,
        canRetry: true,
        sanitizedErrorCode: null,
        userMessage: 'Ready to sync.',
        backgroundAvailability: 'available',
      });
    });

    it('returns "Ready to sync." when idle state has null lastSuccessAt', () => {
      const summary = buildSyncStatusSummary(
        makeSyncState({
          cursor: null,
          status: 'idle',
          lastSyncAt: null,
          lastSuccessAt: null,
        }),
        { backgroundAvailability: 'restricted' },
      );

      expect(summary).toEqual({
        sourceId: 'gmail',
        status: 'idle',
        lastSyncAt: null,
        lastSuccessAt: null,
        hasCheckpoint: false,
        needsReconnect: false,
        canRetry: true,
        sanitizedErrorCode: null,
        userMessage: 'Ready to sync.',
        backgroundAvailability: 'restricted',
      });
    });

    it('returns "Up to date." when idle state has prior lastSuccessAt', () => {
      const summary = buildSyncStatusSummary(
        makeSyncState({
          status: 'idle',
          cursor: '98765',
          lastSyncAt: '2026-12-16T11:00:00.000Z',
          lastSuccessAt: '2026-12-16T11:00:00.000Z',
          lastErrorCode: 'RATE_LIMITED',
        }),
      );

      expect(summary).toEqual({
        sourceId: 'gmail',
        status: 'idle',
        lastSyncAt: '2026-12-16T11:00:00.000Z',
        lastSuccessAt: '2026-12-16T11:00:00.000Z',
        hasCheckpoint: true,
        needsReconnect: false,
        canRetry: true,
        sanitizedErrorCode: null,
        userMessage: 'Up to date.',
        backgroundAvailability: 'unknown',
      });
    });

    it('sets canRetry false and sanitizedErrorCode null while syncing', () => {
      const summary = buildSyncStatusSummary(
        makeSyncState({
          status: 'syncing',
          lastErrorCode: 'SYNC_FAILED',
        }),
      );

      expect(summary.status).toBe('syncing');
      expect(summary.canRetry).toBe(false);
      expect(summary.needsReconnect).toBe(false);
      expect(summary.sanitizedErrorCode).toBeNull();
      expect(summary.userMessage).toBe('Syncing PayLah! receipts on device…');
    });

    it('sets needsReconnect true and AUTH_REQUIRED when status is auth_required', () => {
      const summary = buildSyncStatusSummary(
        makeSyncState({
          status: 'auth_required',
          cursor: null,
          lastErrorCode: 'raw-unbounded-error',
        }),
      );

      expect(summary.hasCheckpoint).toBe(false);
      expect(summary.needsReconnect).toBe(true);
      expect(summary.canRetry).toBe(true);
      expect(summary.sanitizedErrorCode).toBe('AUTH_REQUIRED');
      expect(summary.userMessage).toBe(
        'Reconnect Gmail in Settings to resume receipt sync.',
      );
    });

    it('preserves known SourceErrorCode when status is error', () => {
      const summary = buildSyncStatusSummary(
        makeSyncState({
          status: 'error',
          lastErrorCode: 'NETWORK_OFFLINE',
        }),
      );

      expect(summary.needsReconnect).toBe(false);
      expect(summary.canRetry).toBe(true);
      expect(summary.sanitizedErrorCode).toBe('NETWORK_OFFLINE');
      expect(summary.userMessage).toBe(
        'Offline. Will retry when connection is restored.',
      );
    });

    it('sanitizes unknown or raw lastErrorCode values to SYNC_FAILED without leaking', () => {
      const rawLeak =
        'Bearer secret-token for user@example.com failed at $42.50';
      const summary = buildSyncStatusSummary(
        makeSyncState({
          status: 'error',
          lastErrorCode: rawLeak,
        }),
      );

      expect(summary.sanitizedErrorCode).toBe('SYNC_FAILED');
      expect(summary.userMessage).toBe(
        'Unable to sync right now. Retry when ready.',
      );
      expect(summary.userMessage).not.toContain(rawLeak);
      expect(summary.userMessage).not.toContain('secret-token');
    });

    it('falls back to SYNC_FAILED when status is error and lastErrorCode is null', () => {
      const summary = buildSyncStatusSummary(
        makeSyncState({
          status: 'error',
          lastErrorCode: null,
        }),
      );

      expect(summary.sanitizedErrorCode).toBe('SYNC_FAILED');
      expect(summary.userMessage).toBe(
        'Unable to sync right now. Retry when ready.',
      );
    });
  });
});
