/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import * as schema from '../schema';
import { BUNDLED_MIGRATIONS } from '../migrations/migrations';
import { createNodeSqliteTestDatabase } from './helpers/nodeSqliteAdapter';

jest.mock('expo-sqlite', () => ({}));

declare const require: (id: string) => unknown;
declare const __dirname: string;

const fs = require('node:fs') as {
  readFileSync(filePath: string, encoding: string): string;
};
const path = require('node:path') as {
  resolve(...paths: string[]): string;
  join(...paths: string[]): string;
};

function applyBundledMigrationsForTest(
  db: ReturnType<typeof createNodeSqliteTestDatabase>,
): void {
  db.execSync('PRAGMA foreign_keys = ON;');
  for (const migration of BUNDLED_MIGRATIONS) {
    db.execSync(migration.sql);
  }
}

describe('persistence schema and bundled migrations', () => {
  it('keeps BUNDLED_MIGRATIONS synchronized with drizzle-kit journal and SQL files', () => {
    const migrationsDir = path.resolve(__dirname, '../migrations');
    const journalPath = path.join(migrationsDir, 'meta', '_journal.json');
    const journalRaw = fs.readFileSync(journalPath, 'utf8');
    const journal = JSON.parse(journalRaw) as {
      entries: { tag: string }[];
    };

    expect(BUNDLED_MIGRATIONS.length).toBeGreaterThan(0);
    expect(BUNDLED_MIGRATIONS.map((m) => m.id)).toEqual(
      journal.entries.map((entry) => entry.tag),
    );

    for (const migration of BUNDLED_MIGRATIONS) {
      const diskSql = fs.readFileSync(
        path.join(migrationsDir, `${migration.id}.sql`),
        'utf8',
      );
      expect(migration.sql.replace(/\r\n/g, '\n')).toBe(
        diskSql.replace(/\r\n/g, '\n'),
      );
    }
  });

  it('creates all 5 canonical tables and enforces foreign keys and dedupe constraints', () => {
    const sqliteDb = createNodeSqliteTestDatabase();
    try {
      applyBundledMigrationsForTest(sqliteDb);
      const db = drizzle(sqliteDb, { schema });

      const tableRows = sqliteDb.getAllSync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      );
      expect(tableRows.map((row) => row.name)).toEqual([
        'categories',
        'category_rules',
        'review_items',
        'sync_state',
        'transactions',
      ]);

      expect(sqliteDb.executedPragmas).toContain('PRAGMA foreign_keys = ON;');

      // Foreign keys enforced: category_rules referencing missing category_id must fail
      expect(() =>
        db
          .insert(schema.categoryRules)
          .values({
            id: 'rule_orphan',
            pattern: 'kopitiam',
            matchType: 'contains',
            categoryId: 'cat_missing',
            priority: 100,
            source: 'seed',
            createdAt: '2026-12-13T00:00:00.000Z',
            updatedAt: '2026-12-13T00:00:00.000Z',
          })
          .run(),
      ).toThrow();

      // Insert baseline transaction with NULL providerRef
      db.insert(schema.transactions)
        .values({
          id: 'txn_1',
          sourceId: 'gmail_default',
          sourceMessageId: 'msg_1',
          providerId: 'dbs_paylah',
          providerRef: null,
          kind: 'merchant_payment',
          amountMinor: 1250,
          currency: 'SGD',
          counterparty: 'Kopitiam Example',
          occurredAt: '2026-12-13T01:00:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
          countsTowardSpend: true,
          isExcluded: false,
          categoryId: null,
          note: null,
          createdAt: '2026-12-13T01:00:01.000Z',
          updatedAt: '2026-12-13T01:00:01.000Z',
        })
        .run();

      // Multiple NULL providerRef rows allowed when sourceMessageId differs
      expect(() =>
        db
          .insert(schema.transactions)
          .values({
            id: 'txn_2',
            sourceId: 'gmail_default',
            sourceMessageId: 'msg_2',
            providerId: 'dbs_paylah',
            providerRef: null,
            kind: 'merchant_payment',
            amountMinor: 500,
            currency: 'SGD',
            counterparty: 'Hawker Example',
            occurredAt: '2026-12-13T02:00:00.000Z',
            parserVersion: 'dbs-paylah@1.0.0',
            countsTowardSpend: true,
            isExcluded: false,
            categoryId: null,
            note: null,
            createdAt: '2026-12-13T02:00:01.000Z',
            updatedAt: '2026-12-13T02:00:01.000Z',
          })
          .run(),
      ).not.toThrow();

      // Duplicate (source_id, source_message_id) rejected
      expect(() =>
        db
          .insert(schema.transactions)
          .values({
            id: 'txn_dup_msg',
            sourceId: 'gmail_default',
            sourceMessageId: 'msg_1',
            providerId: 'dbs_paylah',
            providerRef: 'REF-NEW',
            kind: 'merchant_payment',
            amountMinor: 1250,
            currency: 'SGD',
            counterparty: 'Kopitiam Example',
            occurredAt: '2026-12-13T01:00:00.000Z',
            parserVersion: 'dbs-paylah@1.0.0',
            countsTowardSpend: true,
            isExcluded: false,
            categoryId: null,
            note: null,
            createdAt: '2026-12-13T01:00:01.000Z',
            updatedAt: '2026-12-13T01:00:01.000Z',
          })
          .run(),
      ).toThrow();

      // Insert non-null providerRef and reject duplicate non-null (provider_id, provider_ref)
      db.insert(schema.transactions)
        .values({
          id: 'txn_3',
          sourceId: 'gmail_default',
          sourceMessageId: 'msg_3',
          providerId: 'dbs_paylah',
          providerRef: 'PAYLAH-REF-001',
          kind: 'bill_payment',
          amountMinor: 8400,
          currency: 'SGD',
          counterparty: 'SP Group Example',
          occurredAt: '2026-12-13T03:00:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
          countsTowardSpend: true,
          isExcluded: false,
          categoryId: null,
          note: null,
          createdAt: '2026-12-13T03:00:01.000Z',
          updatedAt: '2026-12-13T03:00:01.000Z',
        })
        .run();

      expect(() =>
        db
          .insert(schema.transactions)
          .values({
            id: 'txn_dup_ref',
            sourceId: 'gmail_default',
            sourceMessageId: 'msg_4',
            providerId: 'dbs_paylah',
            providerRef: 'PAYLAH-REF-001',
            kind: 'bill_payment',
            amountMinor: 8400,
            currency: 'SGD',
            counterparty: 'SP Group Example',
            occurredAt: '2026-12-13T03:00:00.000Z',
            parserVersion: 'dbs-paylah@1.0.0',
            countsTowardSpend: true,
            isExcluded: false,
            categoryId: null,
            note: null,
            createdAt: '2026-12-13T03:00:01.000Z',
            updatedAt: '2026-12-13T03:00:01.000Z',
          })
          .run(),
      ).toThrow();
    } finally {
      sqliteDb.closeSync();
    }
  });
});
