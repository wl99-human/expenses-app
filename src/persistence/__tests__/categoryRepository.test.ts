/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import {
  DEFAULT_SEED_CATEGORY_RULES,
  SYSTEM_CATEGORIES,
  resolveCategoryId,
} from '../../domain';
import { openEncryptedDatabase } from '../database';
import { DB_KEYCHAIN_ITEM, type SecureStoreAdapter } from '../keychain';
import { CategoryRepository } from '../repositories/categoryRepository';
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
    [DB_KEYCHAIN_ITEM, '33'.repeat(32)],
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
    repo: new CategoryRepository(handle.db),
  };
}

describe('CategoryRepository', () => {
  it('seeds system categories and default rules idempotently and orders lists deterministically', async () => {
    const { nodeDb, repo } = await createTestContext();
    try {
      repo.seedDefaults('2026-12-01T00:00:00.000Z');
      // Repeat call must be completely idempotent
      repo.seedDefaults('2026-12-02T00:00:00.000Z');

      const categories = repo.listCategories();
      expect(categories).toHaveLength(SYSTEM_CATEGORIES.length);
      expect(categories.map((c) => c.id)).toEqual(
        [...SYSTEM_CATEGORIES]
          .sort((a, b) => a.sortOrder - b.sortOrder)
          .map((c) => c.id),
      );

      const rules = repo.listRules();
      expect(rules).toHaveLength(DEFAULT_SEED_CATEGORY_RULES.length);
      expect(rules.every((r) => r.priority === 100 && r.source === 'seed')).toBe(
        true,
      );
      expect(resolveCategoryId('Kopitiam Example', rules)).toBe(
        'cat_food_dining',
      );
    } finally {
      nodeDb.closeSync();
    }
  });

  it('upserts user remember-my-choice rules at priority 10 and updates categoryId idempotently', async () => {
    const { nodeDb, repo } = await createTestContext();
    try {
      repo.seedDefaults('2026-12-01T00:00:00.000Z');

      const created = repo.upsertUserRule({
        id: 'user_rule_1',
        counterparty: '  Kopitiam   Example ',
        categoryId: 'cat_shopping',
        nowIso: '2026-12-10T01:00:00.000Z',
      });

      expect(created.pattern).toBe('kopitiam example');
      expect(created.matchType).toBe('exact');
      expect(created.priority).toBe(10);
      expect(created.source).toBe('user');
      expect(created.categoryId).toBe('cat_shopping');

      // Re-upserting with different whitespace/casing updates existing rule without creating a duplicate
      const updated = repo.upsertUserRule({
        id: 'user_rule_2_ignored',
        counterparty: 'KOPITIAM EXAMPLE',
        categoryId: 'cat_transfers',
        nowIso: '2026-12-11T01:00:00.000Z',
      });

      expect(updated.id).toBe('user_rule_1');
      expect(updated.categoryId).toBe('cat_transfers');
      expect(updated.priority).toBe(10);
      expect(updated.source).toBe('user');

      const rules = repo.listRules();
      expect(rules).toHaveLength(DEFAULT_SEED_CATEGORY_RULES.length + 1);
      // Priority 10 user rule appears first in priority ASC order and wins over seed rule
      expect(rules[0]?.id).toBe('user_rule_1');
      expect(resolveCategoryId('Kopitiam Example', rules)).toBe(
        'cat_transfers',
      );
    } finally {
      nodeDb.closeSync();
    }
  });
});
