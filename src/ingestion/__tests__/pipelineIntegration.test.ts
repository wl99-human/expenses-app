/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import { UNCATEGORIZED_CATEGORY_ID } from '../../domain';
import { openEncryptedDatabase } from '../../persistence';
import { DB_KEYCHAIN_ITEM, type SecureStoreAdapter } from '../../persistence/keychain';
import { CategoryRepository } from '../../persistence/repositories/categoryRepository';
import { ReviewRepository } from '../../persistence/repositories/reviewRepository';
import { SyncStateRepository } from '../../persistence/repositories/syncStateRepository';
import { TransactionRepository } from '../../persistence/repositories/transactionRepository';
import { createNodeSqliteTestDatabase } from '../../persistence/__tests__/helpers/nodeSqliteAdapter';
import {
  FakeSourceAdapter,
  ProviderParserRegistry,
  SourceAdapterError,
  SyncOrchestrator,
  type ProviderParser,
  type RawMessage,
} from '../index';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn(),
}));

async function createIntegrationContext() {
  const store = new Map<string, string>([
    [DB_KEYCHAIN_ITEM, '44'.repeat(32)],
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

  const transactions = new TransactionRepository(handle.db);
  const reviews = new ReviewRepository(handle.db);
  const categories = new CategoryRepository(handle.db);
  const syncState = new SyncStateRepository(handle.db);

  categories.seedDefaults('2026-12-01T00:00:00.000Z');

  return {
    nodeDb,
    transactions,
    reviews,
    categories,
    syncState,
    storage: {
      transactions,
      reviews,
      categories,
      syncState,
    },
  };
}

function createTwoAxisParsers(): ProviderParserRegistry {
  const parserA: ProviderParser = {
    id: 'provider-paylah',
    matches(msg) {
      return msg.from === 'paylah.alerts@example.com';
    },
    parse(msg) {
      if (msg.subject.includes('THROW_CRASH')) {
        throw new Error('Unexpected parser crash');
      }
      if (msg.subject.includes('AMBIGUOUS')) {
        return {
          status: 'review',
          reason: 'MISSING_AMOUNT',
          partial: {
            providerId: 'provider-paylah',
            counterparty: 'Mystery Stall',
          },
        };
      }
      const isRefund = msg.subject.includes('REFUND');
      const counterparty = msg.bodyText.includes('Grab')
        ? 'Grab Example'
        : 'Kopitiam Example';
      return {
        status: 'ok',
        txn: {
          providerId: 'provider-paylah',
          providerRef: `PAYLAH-${msg.sourceMessageId.replace(/^dup-ref-/, '')}`,
          kind: isRefund ? 'refund' : 'merchant_payment',
          amountMinor: isRefund ? 500 : 1250,
          currency: 'SGD',
          counterparty,
          occurredAt: msg.receivedAt,
          parserVersion: 'provider-paylah@1.0.0',
        },
      };
    },
  };

  const parserB: ProviderParser = {
    id: 'provider-card',
    matches(msg) {
      return msg.from === 'card.alerts@example.invalid';
    },
    parse(msg) {
      return {
        status: 'ok',
        txn: {
          providerId: 'provider-card',
          providerRef: `CARD-${msg.sourceMessageId}`,
          kind: 'bill_payment',
          amountMinor: 4200,
          currency: 'SGD',
          counterparty: 'Unknown Utility Co',
          occurredAt: msg.receivedAt,
          parserVersion: 'provider-card@1.0.0',
        },
      };
    },
  };

  return new ProviderParserRegistry([parserA, parserB]);
}

describe('M2 end-to-end SQLite ingestion pipeline', () => {
  it('routes two SourceAdapters x two ProviderParsers, auto-categorizes, deduplicates preserving user edits, and queues Needs-Review', async () => {
    const ctx = await createIntegrationContext();
    try {
      const registry = createTwoAxisParsers();
      let tick = 0;
      let idSeq = 0;
      const orchestrator = new SyncOrchestrator({
        parsers: registry,
        storage: ctx.storage,
        now: () => `2026-12-14T10:00:${String(++tick).padStart(2, '0')}.000Z`,
        generateId: () => `int_id_${++idSeq}`,
      });

      const sourceA = new FakeSourceAdapter({
        id: 'source_gmail_primary',
        pageSize: 2,
        messages: [
          {
            sourceId: 'source_gmail_primary',
            sourceMessageId: 'msg-a1',
            receivedAt: '2026-12-10T08:00:00.000Z',
            from: 'paylah.alerts@example.com',
            subject: 'PayLah! Merchant Receipt',
            bodyText: 'You paid SGD 12.50 to Kopitiam Example',
          },
          {
            sourceId: 'source_gmail_primary',
            sourceMessageId: 'msg-a2-review',
            receivedAt: '2026-12-10T09:00:00.000Z',
            from: 'paylah.alerts@example.com',
            subject: 'PayLah! AMBIGUOUS Notice',
            bodyText: 'PayLah transaction alert missing amount',
          },
          {
            sourceId: 'source_gmail_primary',
            sourceMessageId: 'msg-a3-ignored',
            receivedAt: '2026-12-10T10:00:00.000Z',
            from: 'promo.newsletter@example.invalid',
            subject: 'Weekly deals',
            bodyText: 'Save 10% today',
          },
        ],
      });

      const sourceB = new FakeSourceAdapter({
        id: 'source_icloud_backup',
        pageSize: 10,
        messages: [
          {
            sourceId: 'source_icloud_backup',
            sourceMessageId: 'msg-b1-card',
            receivedAt: '2026-12-11T11:00:00.000Z',
            from: 'card.alerts@example.invalid',
            subject: 'Card Bill Payment',
            bodyText: 'Paid SGD 42.00 to Unknown Utility Co',
          },
          {
            sourceId: 'source_icloud_backup',
            sourceMessageId: 'msg-b2-refund',
            receivedAt: '2026-12-11T12:00:00.000Z',
            from: 'paylah.alerts@example.com',
            subject: 'PayLah! REFUND Notice',
            bodyText: 'Refund from Grab Example',
          },
          {
            sourceId: 'source_icloud_backup',
            sourceMessageId: 'msg-b3-crash',
            receivedAt: '2026-12-11T13:00:00.000Z',
            from: 'paylah.alerts@example.com',
            subject: 'PayLah! THROW_CRASH',
            bodyText: 'Malformed body causing throw',
          },
        ],
      });

      const reportA = await orchestrator.sync(sourceA);
      expect(reportA).toEqual({
        status: 'completed',
        sourceId: 'source_gmail_primary',
        insertedCount: 1,
        duplicateCount: 0,
        reviewCount: 1,
        ignoredCount: 1,
        pagesFetched: 3,
        checkpointCursor: '3',
        errorCode: null,
      });

      const reportB = await orchestrator.sync(sourceB);
      expect(reportB).toEqual({
        status: 'completed',
        sourceId: 'source_icloud_backup',
        insertedCount: 2,
        duplicateCount: 0,
        reviewCount: 1,
        ignoredCount: 0,
        pagesFetched: 2,
        checkpointCursor: '3',
        errorCode: null,
      });

      const decTxns = ctx.transactions.listByMonth('2026-12');
      expect(decTxns).toHaveLength(3);

      const paylahTxn = decTxns.find(
        (t) => t.sourceMessageId === 'msg-a1',
      );
      const cardTxn = decTxns.find(
        (t) => t.sourceMessageId === 'msg-b1-card',
      );
      const refundTxn = decTxns.find(
        (t) => t.sourceMessageId === 'msg-b2-refund',
      );

      expect(paylahTxn?.categoryId).toBe('cat_food_dining');
      expect(paylahTxn?.countsTowardSpend).toBe(true);
      expect(cardTxn?.categoryId).toBe(UNCATEGORIZED_CATEGORY_ID);
      expect(cardTxn?.countsTowardSpend).toBe(true);
      expect(refundTxn?.categoryId).toBe('cat_transport');
      expect(refundTxn?.countsTowardSpend).toBe(false);

      // Spend total = 1250 + 4200 = 5450 (refund excluded by TxnKind)
      expect(ctx.transactions.getMonthlySpendTotalMinor('2026-12', 'SGD')).toBe(
        5450,
      );

      // Two Needs-Review items (AMBIGUOUS + PARSER_EXCEPTION)
      expect(ctx.reviews.countPending()).toBe(2);
      const pendingReviews = ctx.reviews.listPending();
      expect(pendingReviews.map((r) => r.reason)).toEqual([
        'PARSER_EXCEPTION',
        'MISSING_AMOUNT',
      ]);

      // User edits paylahTxn (category, note, excluded) -> spend total drops to 4200
      ctx.transactions.updateUserFields(paylahTxn!.id, {
        categoryId: 'cat_shopping',
        note: 'User edited note',
        isExcluded: true,
      });
      expect(ctx.transactions.getMonthlySpendTotalMinor('2026-12', 'SGD')).toBe(
        4200,
      );

      // Enqueue duplicate (provider_id, provider_ref) via a new sourceMessageId on sourceB
      const dupByRefMsg: RawMessage = {
        sourceId: 'source_icloud_backup',
        sourceMessageId: 'dup-ref-msg-a1',
        receivedAt: '2026-12-10T08:00:00.000Z',
        from: 'paylah.alerts@example.com',
        subject: 'PayLah! Merchant Receipt',
        bodyText: 'You paid SGD 12.50 to Kopitiam Example',
      };
      sourceB.enqueueMessages([dupByRefMsg]);
      const reportBDup = await orchestrator.sync(sourceB);
      expect(reportBDup.insertedCount).toBe(0);
      expect(reportBDup.duplicateCount).toBe(1);
      expect(reportBDup.checkpointCursor).toBe('4');

      // Re-verify user edits and spend total remained untouched
      const persistedAfterDup = ctx.transactions.getById(paylahTxn!.id);
      expect(persistedAfterDup).toMatchObject({
        categoryId: 'cat_shopping',
        note: 'User edited note',
        isExcluded: true,
      });
      expect(ctx.transactions.getMonthlySpendTotalMinor('2026-12', 'SGD')).toBe(
        4200,
      );

      // Resolve one review item and verify re-syncing after CHECKPOINT_EXPIRED does not resurrect it or duplicate txns
      const ambiguousReview = pendingReviews.find(
        (r) => r.reason === 'MISSING_AMOUNT',
      )!;
      const resolvedTxn = ctx.transactions.insertIfNew({
        id: 'txn_manual_resolved',
        sourceId: 'source_gmail_primary',
        sourceMessageId: 'msg-a2-review',
        providerId: 'provider-paylah',
        providerRef: null,
        kind: 'merchant_payment',
        amountMinor: 850,
        currency: 'SGD',
        counterparty: 'Mystery Stall',
        occurredAt: '2026-12-10T09:00:00.000Z',
        parserVersion: 'manual-review@1.0.0',
      });
      expect(resolvedTxn.inserted).toBe(true);
      ctx.reviews.markResolved(ambiguousReview.id, 'txn_manual_resolved');
      expect(ctx.reviews.countPending()).toBe(1);

      // Enqueue one new message on sourceA and inject CHECKPOINT_EXPIRED
      sourceA.enqueueMessages([
        {
          sourceId: 'source_gmail_primary',
          sourceMessageId: 'msg-a4-new',
          receivedAt: '2026-12-12T14:00:00.000Z',
          from: 'paylah.alerts@example.com',
          subject: 'PayLah! Merchant Receipt',
          bodyText: 'You paid SGD 12.50 to Kopitiam Example',
        },
      ]);
      sourceA.injectNextError(new SourceAdapterError('CHECKPOINT_EXPIRED', 404));

      const recoveredA = await orchestrator.sync(sourceA);
      expect(recoveredA).toEqual({
        status: 'completed',
        sourceId: 'source_gmail_primary',
        insertedCount: 1,
        duplicateCount: 1,
        reviewCount: 1, // msg-a2-review re-processed by parser, upsertPending stays resolved (no-op)
        ignoredCount: 1,
        pagesFetched: 3,
        checkpointCursor: '4',
        errorCode: null,
      });
      // Resolved review item stays resolved; only msg-b3-crash remains pending
      expect(ctx.reviews.getById(ambiguousReview.id)?.status).toBe('resolved');
      expect(ctx.reviews.countPending()).toBe(1);

      // Inject AUTH_REQUIRED on sourceA -> preserves cursor '4' and lastSuccessAt
      const preAuthState = ctx.syncState.getBySourceId('source_gmail_primary');
      expect(preAuthState?.cursor).toBe('4');
      expect(preAuthState?.lastSuccessAt).not.toBeNull();

      sourceA.injectNextError(new SourceAdapterError('AUTH_REQUIRED', 401));
      const authReport = await orchestrator.sync(sourceA);
      expect(authReport).toEqual({
        status: 'auth_required',
        sourceId: 'source_gmail_primary',
        insertedCount: 0,
        duplicateCount: 0,
        reviewCount: 0,
        ignoredCount: 0,
        pagesFetched: 0,
        checkpointCursor: '4',
        errorCode: 'AUTH_REQUIRED',
      });

      const postAuthState = ctx.syncState.getBySourceId('source_gmail_primary');
      expect(postAuthState).toMatchObject({
        cursor: '4',
        status: 'auth_required',
        lastSuccessAt: preAuthState?.lastSuccessAt,
        lastErrorCode: 'AUTH_REQUIRED',
      });
    } finally {
      ctx.nodeDb.closeSync();
    }
  });
});
