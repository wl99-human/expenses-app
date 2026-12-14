/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import { openEncryptedDatabase } from '../database';
import { DB_KEYCHAIN_ITEM, type SecureStoreAdapter } from '../keychain';
import { ReviewRepository } from '../repositories/reviewRepository';
import { SyncStateRepository } from '../repositories/syncStateRepository';
import { TransactionRepository } from '../repositories/transactionRepository';
import { createNodeSqliteTestDatabase } from './helpers/nodeSqliteAdapter';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn(),
}));

async function createTestContext() {
  const store = new Map<string, string>([
    [DB_KEYCHAIN_ITEM, '22'.repeat(32)],
  ]);
  const secureStore: SecureStoreAdapter = {
    async getItemAsync(key: string) {
      return store.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      store.set(key, value);
    },
    async deleteItemAsync(key: string) {
      store.delete(key);
    },
  };
  const nodeDb = createNodeSqliteTestDatabase();
  const handle = await openEncryptedDatabase({
    secureStore,
    sqliteOpener: async () => nodeDb,
  });
  return {
    nodeDb,
    reviewRepo: new ReviewRepository(handle.db),
    syncRepo: new SyncStateRepository(handle.db),
    txnRepo: new TransactionRepository(handle.db),
  };
}

describe('ReviewRepository and SyncStateRepository', () => {
  it('upserts pending review items idempotently, counts/lists pending items, and resolves or dismisses them', async () => {
    const { nodeDb, reviewRepo, txnRepo } = await createTestContext();
    try {
      const first = reviewRepo.upsertPending({
        id: 'rev_1',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_rev_1',
        providerId: 'dbs_paylah',
        receivedAt: '2026-12-10T08:00:00.000Z',
        subject: 'PayLah! Receipt',
        bodyText: 'Ambiguous receipt payload',
        reason: 'MISSING_AMOUNT',
        partialJson: JSON.stringify({ counterparty: 'Unknown Merchant' }),
        nowIso: '2026-12-10T08:01:00.000Z',
      });
      expect(first.status).toBe('pending');

      // Re-upserting same (source_id, source_message_id) stays idempotent (1 row)
      const second = reviewRepo.upsertPending({
        id: 'rev_1_duplicate_id',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_rev_1',
        providerId: 'dbs_paylah',
        receivedAt: '2026-12-10T08:00:00.000Z',
        subject: 'PayLah! Receipt',
        bodyText: 'Ambiguous receipt payload',
        reason: 'MISSING_AMOUNT_UPDATED',
        partialJson: JSON.stringify({ counterparty: 'Updated Partial' }),
        nowIso: '2026-12-10T08:02:00.000Z',
      });
      expect(second.id).toBe('rev_1');
      expect(second.reason).toBe('MISSING_AMOUNT_UPDATED');
      expect(reviewRepo.countPending()).toBe(1);

      reviewRepo.upsertPending({
        id: 'rev_2',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_rev_2',
        providerId: 'dbs_paylah',
        receivedAt: '2026-12-11T09:00:00.000Z',
        subject: 'PayLah! Alert',
        bodyText: 'Unrecognized format',
        reason: 'UNRECOGNIZED_TEMPLATE',
      });

      const pending = reviewRepo.listPending();
      expect(pending.map((item) => item.id)).toEqual(['rev_2', 'rev_1']);
      expect(reviewRepo.countPending()).toBe(2);

      // Resolve rev_1 linked to a persisted transaction
      txnRepo.insertIfNew({
        id: 'txn_resolved_1',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_rev_1',
        providerId: 'dbs_paylah',
        providerRef: null,
        kind: 'merchant_payment',
        amountMinor: 1500,
        currency: 'SGD',
        counterparty: 'Kopitiam Example',
        occurredAt: '2026-12-10T08:00:00.000Z',
        parserVersion: 'manual-review@1.0.0',
      });

      const resolved = reviewRepo.markResolved('rev_1', 'txn_resolved_1');
      expect(resolved?.status).toBe('resolved');
      expect(resolved?.resolvedTransactionId).toBe('txn_resolved_1');
      expect(reviewRepo.getById('rev_1')?.status).toBe('resolved');
      expect(reviewRepo.getById('rev_missing')).toBeNull();
      expect(reviewRepo.countPending()).toBe(1);

      // Re-ingesting a resolved item must not resurrect it back to pending
      const reupsertedResolved = reviewRepo.upsertPending({
        id: 'rev_1_again',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_rev_1',
        providerId: 'dbs_paylah',
        receivedAt: '2026-12-10T08:00:00.000Z',
        subject: 'PayLah! Receipt',
        bodyText: 'Ambiguous receipt payload',
        reason: 'MISSING_AMOUNT',
      });
      expect(reupsertedResolved.status).toBe('resolved');

      // Dismiss rev_2
      const dismissed = reviewRepo.markDismissed('rev_2');
      expect(dismissed?.status).toBe('dismissed');
      expect(reviewRepo.countPending()).toBe(0);
      expect(reviewRepo.listPending()).toEqual([]);
    } finally {
      nodeDb.closeSync();
    }
  });

  it('stores sanitized sync_state checkpoints and rejects unsanitized lastErrorCode values', async () => {
    const { nodeDb, syncRepo } = await createTestContext();
    try {
      expect(syncRepo.getBySourceId('gmail_default')).toBeNull();

      const saved = syncRepo.upsertState({
        sourceId: 'gmail_default',
        cursor: 'history_1001',
        status: 'idle',
        lastSyncAt: '2026-12-13T10:00:00.000Z',
        lastSuccessAt: '2026-12-13T10:00:00.000Z',
        lastErrorCode: null,
        nowIso: '2026-12-13T10:00:00.000Z',
      });
      expect(saved.cursor).toBe('history_1001');
      expect(saved.status).toBe('idle');

      const withCode = syncRepo.upsertState({
        sourceId: 'gmail_default',
        status: 'error',
        lastSyncAt: '2026-12-13T10:05:00.000Z',
        lastErrorCode: 'RATE_LIMITED_429',
        nowIso: '2026-12-13T10:05:00.000Z',
      });
      expect(withCode.lastErrorCode).toBe('RATE_LIMITED_429');
      expect(withCode.cursor).toBe('history_1001');

      // Explicit undefined fields must preserve existing state; null clears them
      const withExplicitUndefined = syncRepo.upsertState({
        sourceId: 'gmail_default',
        status: 'error',
        cursor: undefined,
        lastSyncAt: undefined,
        lastSuccessAt: undefined,
        lastErrorCode: 'NETWORK_OFFLINE',
        nowIso: '2026-12-13T10:06:00.000Z',
      });
      expect(withExplicitUndefined.cursor).toBe('history_1001');
      expect(withExplicitUndefined.lastSyncAt).toBe('2026-12-13T10:05:00.000Z');
      expect(withExplicitUndefined.lastSuccessAt).toBe(
        '2026-12-13T10:00:00.000Z',
      );
      expect(withExplicitUndefined.lastErrorCode).toBe('NETWORK_OFFLINE');

      const cleared = syncRepo.upsertState({
        sourceId: 'gmail_default',
        status: 'idle',
        cursor: null,
        lastErrorCode: null,
        nowIso: '2026-12-13T10:07:00.000Z',
      });
      expect(cleared.cursor).toBeNull();
      expect(cleared.lastErrorCode).toBeNull();
      expect(cleared.lastSuccessAt).toBe('2026-12-13T10:00:00.000Z');

      // Restore error code before testing invalid code rejection
      syncRepo.upsertState({
        sourceId: 'gmail_default',
        status: 'error',
        lastErrorCode: 'RATE_LIMITED_429',
      });

      expect(() =>
        syncRepo.upsertState({
          sourceId: 'gmail_default',
          status: 'error',
          lastErrorCode: 'Failed for user@example.com with spaces',
        }),
      ).toThrow(/lastErrorCode/);

      expect(() =>
        syncRepo.upsertState({
          sourceId: 'gmail_default',
          status: 'error',
          lastErrorCode: 'Error\n    at line 1',
        }),
      ).toThrow(/lastErrorCode/);

      expect(() =>
        syncRepo.upsertState({
          sourceId: 'gmail_default',
          status: 'error',
          lastErrorCode: 'lowercase_not_allowed',
        }),
      ).toThrow(/lastErrorCode/);

      // Rejected writes must not overwrite the previously valid state
      expect(syncRepo.getBySourceId('gmail_default')?.lastErrorCode).toBe(
        'RATE_LIMITED_429',
      );
    } finally {
      nodeDb.closeSync();
    }
  });
});
