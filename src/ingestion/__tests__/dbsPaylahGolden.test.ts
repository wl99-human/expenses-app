/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import { UNCATEGORIZED_CATEGORY_ID } from '../../domain';
import { openEncryptedDatabase } from '../../persistence';
import {
  DB_KEYCHAIN_ITEM,
  type SecureStoreAdapter,
} from '../../persistence/keychain';
import { CategoryRepository } from '../../persistence/repositories/categoryRepository';
import { ReviewRepository } from '../../persistence/repositories/reviewRepository';
import { SyncStateRepository } from '../../persistence/repositories/syncStateRepository';
import { TransactionRepository } from '../../persistence/repositories/transactionRepository';
import { createNodeSqliteTestDatabase } from '../../persistence/__tests__/helpers/nodeSqliteAdapter';
import {
  DBS_PAYLAH_PARSER_VERSION,
  DBS_PAYLAH_PROVIDER_ID,
  DbsPaylahParser,
  FakeSourceAdapter,
  ProviderParserRegistry,
  SyncOrchestrator,
} from '../index';
import { listGoldenFixtures } from './helpers/emlFixtureLoader';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn(),
}));

declare const require: (id: string) => unknown;
declare const __dirname: string;

interface NodePath {
  resolve(...paths: string[]): string;
}

const path = require('node:path') as NodePath;
const FIXTURES_V1_DIR = path.resolve(
  __dirname,
  '../../../fixtures/dbs-paylah/v1',
);

async function createSqlitePipelineContext() {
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

  categories.seedDefaults('2026-01-01T00:00:00.000Z');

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

describe('DBS PayLah! v1 golden fixtures & SQLite pipeline E2E', () => {
  it('matches and parses every golden .eml + .expected.json fixture verbatim', () => {
    const entries = listGoldenFixtures(FIXTURES_V1_DIR);
    expect(entries).toHaveLength(13);

    const syntheticParser = new DbsPaylahParser({
      allowSyntheticSenders: true,
    });
    const strictParser = new DbsPaylahParser();

    expect(syntheticParser.id).toBe(DBS_PAYLAH_PROVIDER_ID);
    expect(DBS_PAYLAH_PARSER_VERSION).toBe('dbs-paylah@1.0.0');

    for (const entry of entries) {
      expect(strictParser.matches(entry.message)).toBe(false);
      expect(syntheticParser.matches(entry.message)).toBe(
        entry.expected.matches,
      );

      if (entry.expected.matches) {
        expect(syntheticParser.parse(entry.message)).toEqual(
          entry.expected.parseResult,
        );
      }
    }
  });

  it('ingests all 13 golden fixtures through SyncOrchestrator into node:sqlite with accurate spend totals, categories, review routing, and dual dedupe', async () => {
    const entries = listGoldenFixtures(FIXTURES_V1_DIR);
    const messages = entries.map((entry) => entry.message);
    const ctx = await createSqlitePipelineContext();

    try {
      let idCounter = 0;
      const adapter = new FakeSourceAdapter({
        id: 'fixture-eml',
        pageSize: 5,
        messages,
        now: () => '2026-01-12T00:00:00.000Z',
      });
      const registry = new ProviderParserRegistry([
        new DbsPaylahParser({ allowSyntheticSenders: true }),
      ]);
      const orchestrator = new SyncOrchestrator({
        parsers: registry,
        storage: ctx.storage,
        now: () => '2026-01-12T00:00:00.000Z',
        generateId: () => `id_${String(++idCounter).padStart(4, '0')}`,
      });

      const report = await orchestrator.sync(adapter);
      expect(report).toEqual({
        status: 'completed',
        sourceId: 'fixture-eml',
        insertedCount: 6,
        duplicateCount: 0,
        reviewCount: 5,
        ignoredCount: 2,
        pagesFetched: 4,
        checkpointCursor: '13',
        errorCode: null,
      });

      const janTransactions = ctx.transactions.listByMonth('2026-01');
      expect(janTransactions).toHaveLength(6);

      const kopitiamTxn = janTransactions.find(
        (t) => t.counterparty === 'Kopitiam Example',
      );
      const powerTxn = janTransactions.find(
        (t) => t.counterparty === 'Example Power Ltd',
      );
      const refundTxn = janTransactions.find((t) => t.kind === 'refund');
      const inflowTxn = janTransactions.find((t) => t.kind === 'inflow');

      expect(kopitiamTxn?.categoryId).toBe('cat_food_dining');
      expect(powerTxn?.categoryId).toBe(UNCATEGORIZED_CATEGORY_ID);
      expect(refundTxn?.countsTowardSpend).toBe(false);
      expect(inflowTxn?.countsTowardSpend).toBe(false);

      ctx.categories.upsertUserRule({
        id: 'rule_example_power',
        counterparty: 'Example Power Ltd',
        categoryId: 'cat_bills_utilities',
        nowIso: '2026-01-12T00:10:00.000Z',
      });
      const febBillAdapter = new FakeSourceAdapter({
        id: 'fixture-eml',
        messages: [
          {
            sourceId: 'fixture-eml',
            sourceMessageId: 'feb-bill-001',
            receivedAt: '2026-02-02T06:15:00.000Z',
            from: 'DBS PayLah! <paylah.alert@example.com>',
            subject: 'PayLah! Bill Payment Alert',
            bodyText: [
              'Bill Payment via PayLah!',
              'Biller: Example Power Ltd',
              'Amount: SGD 91.00',
              'Date & Time: 02 Feb 2026, 2:15 PM SGT',
              'Reference No.: TXN20260202000099',
            ].join('\n'),
          },
        ],
        now: () => '2026-02-02T06:16:00.000Z',
      });
      ctx.syncState.upsertState({
        sourceId: 'fixture-eml',
        cursor: null,
        status: 'idle',
        nowIso: '2026-02-02T06:14:00.000Z',
      });
      const febReport = await orchestrator.sync(febBillAdapter);
      expect(febReport.insertedCount).toBe(1);
      const febTxns = ctx.transactions.listByMonth('2026-02');
      expect(febTxns).toHaveLength(1);
      expect(febTxns[0]?.categoryId).toBe('cat_bills_utilities');

      expect(ctx.transactions.getMonthlySpendTotalMinor('2026-01', 'SGD')).toBe(
        1250 + 8400 + 2500 + 480,
      );
      expect(ctx.reviews.countPending()).toBe(5);

      const merchantFixture = entries.find(
        (e) => e.name === 'merchant-payment',
      );
      const billFixture = entries.find((e) => e.name === 'bill-payment');
      expect(merchantFixture).toBeDefined();
      expect(billFixture).toBeDefined();

      const dupAdapter = new FakeSourceAdapter({
        id: 'fixture-eml',
        messages: [
          merchantFixture!.message,
          {
            ...billFixture!.message,
            sourceMessageId: 'replayed-different-msg-id',
          },
        ],
        now: () => '2026-01-12T01:00:00.000Z',
      });

      ctx.syncState.upsertState({
        sourceId: 'fixture-eml',
        cursor: null,
        status: 'idle',
        nowIso: '2026-01-12T00:30:00.000Z',
      });

      const dupReport = await orchestrator.sync(dupAdapter);
      expect(dupReport.status).toBe('completed');
      expect(dupReport.insertedCount).toBe(0);
      expect(dupReport.duplicateCount).toBe(2);
      expect(ctx.transactions.listByMonth('2026-01')).toHaveLength(6);
    } finally {
      ctx.nodeDb.closeSync();
    }
  });
});
