/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import { openEncryptedDatabase } from '../database';
import { DB_KEYCHAIN_ITEM, type SecureStoreAdapter } from '../keychain';
import {
  getMonthRangeUtc,
  TransactionRepository,
} from '../repositories/transactionRepository';
import * as schema from '../schema';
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
    [DB_KEYCHAIN_ITEM, '11'.repeat(32)],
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
    db: handle.db,
    repo: new TransactionRepository(handle.db),
  };
}

describe('TransactionRepository', () => {
  it('inserts new transactions, deduplicates by provider_ref and source_message_id while preserving user edits, and allows multiple null provider_ref rows', async () => {
    const { db, nodeDb, repo } = await createTestContext();
    try {
      db.insert(schema.categories)
        .values({
          id: 'cat_food_dining',
          name: 'Food & Dining',
          icon: 'utensils',
          color: '#E07A5F',
          isSystem: true,
          sortOrder: 10,
          createdAt: '2026-12-01T00:00:00.000Z',
        })
        .run();

      const first = repo.insertIfNew({
        id: 'txn_1',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_1',
        providerId: 'dbs_paylah',
        providerRef: 'REF-001',
        kind: 'merchant_payment',
        amountMinor: 1250,
        currency: 'SGD',
        counterparty: 'Kopitiam Example',
        occurredAt: '2026-12-10T04:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
        nowIso: '2026-12-10T04:01:00.000Z',
      });

      expect(first.inserted).toBe(true);
      expect(first.transaction.countsTowardSpend).toBe(true);
      expect(first.transaction.isExcluded).toBe(false);

      // User edits category, note, and exclusion flag
      const edited = repo.updateUserFields(
        'txn_1',
        {
          categoryId: 'cat_food_dining',
          note: 'Lunch with team',
          isExcluded: true,
        },
        '2026-12-10T05:00:00.000Z',
      );
      expect(edited?.categoryId).toBe('cat_food_dining');
      expect(edited?.note).toBe('Lunch with team');
      expect(edited?.isExcluded).toBe(true);

      // Duplicate by (provider_id, provider_ref) with different sourceMessageId
      const dupByRef = repo.insertIfNew({
        id: 'txn_dup_ref',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_1_copy',
        providerId: 'dbs_paylah',
        providerRef: 'REF-001',
        kind: 'merchant_payment',
        amountMinor: 9999,
        currency: 'SGD',
        counterparty: 'Changed Merchant',
        occurredAt: '2026-12-10T04:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
        categoryId: null,
        note: 'Should not overwrite',
      });

      expect(dupByRef.inserted).toBe(false);
      if (!dupByRef.inserted) {
        expect(dupByRef.duplicateBy).toBe('provider_ref');
      }
      expect(dupByRef.transaction.id).toBe('txn_1');
      expect(dupByRef.transaction.categoryId).toBe('cat_food_dining');
      expect(dupByRef.transaction.note).toBe('Lunch with team');
      expect(dupByRef.transaction.isExcluded).toBe(true);

      // Insert row with null providerRef
      const nullRef1 = repo.insertIfNew({
        id: 'txn_null_1',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_null_1',
        providerId: 'dbs_paylah',
        providerRef: null,
        kind: 'transfer_sent',
        amountMinor: 2500,
        currency: 'SGD',
        counterparty: 'Friend Example',
        occurredAt: '2026-12-11T04:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });
      expect(nullRef1.inserted).toBe(true);

      // Second row with null providerRef and different sourceMessageId succeeds
      const nullRef2 = repo.insertIfNew({
        id: 'txn_null_2',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_null_2',
        providerId: 'dbs_paylah',
        providerRef: null,
        kind: 'bill_payment',
        amountMinor: 8400,
        currency: 'SGD',
        counterparty: 'SP Group Example',
        occurredAt: '2026-12-12T04:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });
      expect(nullRef2.inserted).toBe(true);

      // Duplicate by (source_id, source_message_id) even when providerRef is null
      repo.updateUserFields('txn_null_1', {
        note: 'Preserved null-ref note',
      });
      const dupByMsg = repo.insertIfNew({
        id: 'txn_dup_msg',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_null_1',
        providerId: 'dbs_paylah',
        providerRef: null,
        kind: 'transfer_sent',
        amountMinor: 2500,
        currency: 'SGD',
        counterparty: 'Friend Example',
        occurredAt: '2026-12-11T04:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      expect(dupByMsg.inserted).toBe(false);
      if (!dupByMsg.inserted) {
        expect(dupByMsg.duplicateBy).toBe('source_message_id');
      }
      expect(dupByMsg.transaction.id).toBe('txn_null_1');
      expect(dupByMsg.transaction.note).toBe('Preserved null-ref note');
    } finally {
      nodeDb.closeSync();
    }
  });

  it('lists transactions by month newest-first and computes integer monthly spend excluding refund, inflow, and is_excluded rows', async () => {
    const { nodeDb, repo } = await createTestContext();
    try {
      // November item (different month)
      repo.insertIfNew({
        id: 'txn_nov',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_nov',
        providerId: 'dbs_paylah',
        providerRef: 'REF-NOV',
        kind: 'merchant_payment',
        amountMinor: 9900,
        currency: 'SGD',
        counterparty: 'Nov Merchant',
        occurredAt: '2026-11-30T23:59:59.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      // December merchant payment (counts: 1250)
      repo.insertIfNew({
        id: 'txn_dec_1',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_dec_1',
        providerId: 'dbs_paylah',
        providerRef: 'REF-DEC-1',
        kind: 'merchant_payment',
        amountMinor: 1250,
        currency: 'SGD',
        counterparty: 'Kopitiam Example',
        occurredAt: '2026-12-05T10:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      // December bill payment (counts: 8400)
      repo.insertIfNew({
        id: 'txn_dec_2',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_dec_2',
        providerId: 'dbs_paylah',
        providerRef: 'REF-DEC-2',
        kind: 'bill_payment',
        amountMinor: 8400,
        currency: 'SGD',
        counterparty: 'SP Group Example',
        occurredAt: '2026-12-12T10:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      // December excluded transfer (excluded from total)
      repo.insertIfNew({
        id: 'txn_dec_excl',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_dec_excl',
        providerId: 'dbs_paylah',
        providerRef: 'REF-DEC-EXCL',
        kind: 'transfer_sent',
        amountMinor: 5000,
        currency: 'SGD',
        counterparty: 'Split Bill Friend',
        occurredAt: '2026-12-13T10:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });
      repo.updateUserFields('txn_dec_excl', { isExcluded: true });

      // December refund (countsTowardSpend = false -> excluded from total)
      const refundRes = repo.insertIfNew({
        id: 'txn_dec_refund',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_dec_refund',
        providerId: 'dbs_paylah',
        providerRef: 'REF-DEC-REF',
        kind: 'refund',
        amountMinor: 1000,
        currency: 'SGD',
        counterparty: 'Merchant Refund Example',
        occurredAt: '2026-12-14T10:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });
      expect(refundRes.transaction.countsTowardSpend).toBe(false);

      // December inflow (countsTowardSpend = false -> excluded from total)
      const inflowRes = repo.insertIfNew({
        id: 'txn_dec_inflow',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_dec_inflow',
        providerId: 'dbs_paylah',
        providerRef: 'REF-DEC-INF',
        kind: 'inflow',
        amountMinor: 5000,
        currency: 'SGD',
        counterparty: 'Top-up Example',
        occurredAt: '2026-12-15T10:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });
      expect(inflowRes.transaction.countsTowardSpend).toBe(false);

      const decList = repo.listByMonth('2026-12');
      expect(decList.map((row) => row.id)).toEqual([
        'txn_dec_inflow',
        'txn_dec_refund',
        'txn_dec_excl',
        'txn_dec_2',
        'txn_dec_1',
      ]);

      expect(repo.getById('txn_dec_1')?.counterparty).toBe('Kopitiam Example');
      expect(repo.getById('txn_missing')).toBeNull();

      // Spend total = 1250 + 8400 = 9650 (excludes 5000 excluded, 1000 refund, 5000 inflow, 9900 Nov)
      expect(repo.getMonthlySpendTotalMinor('2026-12', 'SGD')).toBe(9650);
      expect(repo.getMonthlySpendTotalMinor('2026-10', 'SGD')).toBe(0);

      // Rejects invalid ISO currency and non-integer minor amounts
      expect(() =>
        repo.insertIfNew({
          id: 'txn_bad_currency',
          sourceId: 'gmail_default',
          sourceMessageId: 'msg_bad_cur',
          providerId: 'dbs_paylah',
          providerRef: null,
          kind: 'merchant_payment',
          amountMinor: 1000,
          currency: 'INVALID',
          counterparty: 'Bad Currency Merchant',
          occurredAt: '2026-12-15T10:00:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        }),
      ).toThrow(/Invalid ISO-4217 currency code/);

      expect(() =>
        repo.insertIfNew({
          id: 'txn_float_amount',
          sourceId: 'gmail_default',
          sourceMessageId: 'msg_float',
          providerId: 'dbs_paylah',
          providerRef: null,
          kind: 'merchant_payment',
          amountMinor: 12.5,
          currency: 'SGD',
          counterparty: 'Float Merchant',
          occurredAt: '2026-12-15T10:00:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        }),
      ).toThrow(/Expected safe integer minor amount/);

      expect(() => repo.getMonthlySpendTotalMinor('2026-12', 'INVALID')).toThrow(
        /Invalid ISO-4217 currency code/,
      );
    } finally {
      nodeDb.closeSync();
    }
  });

  it('shifts month UTC boundaries by timezoneOffsetMinutes (+480 SGT) and rejects non-finite offsets', async () => {
    const { nodeDb, repo } = await createTestContext();
    try {
      expect(getMonthRangeUtc('2026-12')).toEqual({
        startIso: '2026-12-01T00:00:00.000Z',
        endExclusiveIso: '2027-01-01T00:00:00.000Z',
      });
      expect(getMonthRangeUtc('2026-12', 480)).toEqual({
        startIso: '2026-11-30T16:00:00.000Z',
        endExclusiveIso: '2026-12-31T16:00:00.000Z',
      });

      // 2026-11-30 23:59:59 SGT -> stays in 2026-11
      repo.insertIfNew({
        id: 'txn_sgt_nov_end',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_sgt_nov_end',
        providerId: 'dbs_paylah',
        providerRef: 'REF-SGT-NOV',
        kind: 'merchant_payment',
        amountMinor: 1100,
        currency: 'SGD',
        counterparty: 'Late Nov SGT',
        occurredAt: '2026-11-30T15:59:59.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      // 2026-12-01 00:00:00 SGT -> moves into 2026-12 under +480
      repo.insertIfNew({
        id: 'txn_sgt_dec_start',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_sgt_dec_start',
        providerId: 'dbs_paylah',
        providerRef: 'REF-SGT-DEC-START',
        kind: 'merchant_payment',
        amountMinor: 2200,
        currency: 'SGD',
        counterparty: 'Midnight Dec SGT',
        occurredAt: '2026-11-30T16:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      // 2026-12-31 23:59:59 SGT -> stays in 2026-12 under +480
      repo.insertIfNew({
        id: 'txn_sgt_dec_end',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_sgt_dec_end',
        providerId: 'dbs_paylah',
        providerRef: 'REF-SGT-DEC-END',
        kind: 'bill_payment',
        amountMinor: 3300,
        currency: 'SGD',
        counterparty: 'New Year Eve SGT',
        occurredAt: '2026-12-31T15:59:59.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      // 2027-01-01 00:00:00 SGT -> moves into 2027-01 under +480
      repo.insertIfNew({
        id: 'txn_sgt_jan_start',
        sourceId: 'gmail_default',
        sourceMessageId: 'msg_sgt_jan_start',
        providerId: 'dbs_paylah',
        providerRef: 'REF-SGT-JAN-START',
        kind: 'merchant_payment',
        amountMinor: 4400,
        currency: 'SGD',
        counterparty: 'Jan SGT',
        occurredAt: '2026-12-31T16:00:00.000Z',
        parserVersion: 'dbs-paylah@1.0.0',
      });

      expect(repo.listByMonth('2026-11', 480).map((r) => r.id)).toEqual([
        'txn_sgt_nov_end',
      ]);
      expect(repo.listByMonth('2026-12', 480).map((r) => r.id)).toEqual([
        'txn_sgt_dec_end',
        'txn_sgt_dec_start',
      ]);
      expect(repo.getMonthlySpendTotalMinor('2026-11', 'SGD', 480)).toBe(1100);
      expect(repo.getMonthlySpendTotalMinor('2026-12', 'SGD', 480)).toBe(5500);

      expect(() => getMonthRangeUtc('2026-12', Number.NaN)).toThrow(
        /timezoneOffsetMinutes/,
      );
      expect(() => repo.listByMonth('2026-12', Number.POSITIVE_INFINITY)).toThrow(
        /timezoneOffsetMinutes/,
      );
      expect(() =>
        repo.getMonthlySpendTotalMinor('2026-12', 'SGD', Number.NEGATIVE_INFINITY),
      ).toThrow(/timezoneOffsetMinutes/);
    } finally {
      nodeDb.closeSync();
    }
  });
});
