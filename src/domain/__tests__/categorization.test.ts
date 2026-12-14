import { describe, expect, it } from '@jest/globals';
import {
  buildUserCategoryRuleDraft,
  DEFAULT_SEED_CATEGORY_RULES,
  matchCategoryRule,
  normalizePattern,
  resolveCategoryId,
  SYSTEM_CATEGORIES,
  UNCATEGORIZED_CATEGORY_ID,
  type CategoryRule,
} from '../categorization';

describe('categorization', () => {
  describe('SYSTEM_CATEGORIES', () => {
    it('defines the 7 canonical Glossary system categories with unique ids, names, and sortOrders', () => {
      expect(SYSTEM_CATEGORIES).toHaveLength(7);
      expect(
        SYSTEM_CATEGORIES.map((c) => ({ id: c.id, name: c.name, isSystem: c.isSystem })),
      ).toEqual([
        { id: 'cat_food_dining', name: 'Food & Dining', isSystem: true },
        { id: 'cat_transport', name: 'Transport', isSystem: true },
        { id: 'cat_groceries', name: 'Groceries', isSystem: true },
        { id: 'cat_bills_utilities', name: 'Bills & Utilities', isSystem: true },
        { id: 'cat_transfers', name: 'Transfers', isSystem: true },
        { id: 'cat_shopping', name: 'Shopping', isSystem: true },
        { id: 'cat_uncategorized', name: 'Uncategorized', isSystem: true },
      ]);

      const ids = new Set(SYSTEM_CATEGORIES.map((c) => c.id));
      const names = new Set(SYSTEM_CATEGORIES.map((c) => c.name));
      const sortOrders = new Set(SYSTEM_CATEGORIES.map((c) => c.sortOrder));
      expect(ids.size).toBe(7);
      expect(names.size).toBe(7);
      expect(sortOrders.size).toBe(7);
      expect(UNCATEGORIZED_CATEGORY_ID).toBe('cat_uncategorized');
    });
  });

  describe('DEFAULT_SEED_CATEGORY_RULES', () => {
    it('contains conservative Singapore seed rules referencing valid system categories', () => {
      const validCategoryIds = new Set<string>(SYSTEM_CATEGORIES.map((c) => c.id));
      const patterns = DEFAULT_SEED_CATEGORY_RULES.map((r) => r.pattern);

      for (const expectedPattern of [
        'kopitiam',
        'grabfood',
        'foodpanda',
        'toast box',
        'ya kun',
        'simplygo',
        'grab',
        'comfortdelgro',
        'fairprice',
        'cold storage',
        'sheng siong',
        'sp group',
        'singtel',
        'starhub',
        'paynow',
        'paylah',
        'shopee',
        'lazada',
        'uniqlo',
      ]) {
        expect(patterns).toContain(expectedPattern);
      }

      for (const rule of DEFAULT_SEED_CATEGORY_RULES) {
        expect(rule.source).toBe('seed');
        expect(rule.priority).toBe(100);
        expect(validCategoryIds.has(rule.categoryId)).toBe(true);
        expect(normalizePattern(rule.pattern)).toBe(rule.pattern);
      }
    });
  });

  describe('normalizePattern', () => {
    it('trims, collapses internal whitespace, and lowercases', () => {
      expect(normalizePattern('  Kopitiam   Example  ')).toBe('kopitiam example');
      expect(normalizePattern('\tYa\nKun  Kaya Toast ')).toBe('ya kun kaya toast');
      expect(normalizePattern('   ')).toBe('');
    });
  });

  describe('matchCategoryRule', () => {
    it('returns null for empty counterparty or rules with empty patterns', () => {
      expect(matchCategoryRule('   ', DEFAULT_SEED_CATEGORY_RULES)).toBeNull();
      expect(
        matchCategoryRule('Kopitiam Example', [
          {
            id: 'empty_rule',
            pattern: '   ',
            matchType: 'contains',
            categoryId: 'cat_food_dining',
            priority: 1,
            source: 'user',
          },
        ]),
      ).toBeNull();
    });

    it('prefers higher-priority user rules over seed rules', () => {
      const rules: CategoryRule[] = [
        ...DEFAULT_SEED_CATEGORY_RULES,
        {
          id: 'user_kopitiam',
          pattern: 'kopitiam example',
          matchType: 'exact',
          categoryId: 'cat_shopping',
          priority: 10,
          source: 'user',
        },
      ];

      expect(matchCategoryRule('  Kopitiam   Example ', rules)?.id).toBe('user_kopitiam');
      expect(matchCategoryRule('Other Merchant', rules)).toBeNull();
    });

    it('prefers exact over contains at equal priority, then longer pattern, then id ASC', () => {
      const exactVsContains: CategoryRule[] = [
        {
          id: 'a_contains',
          pattern: 'grabfood example',
          matchType: 'contains',
          categoryId: 'cat_transport',
          priority: 10,
          source: 'user',
        },
        {
          id: 'z_exact',
          pattern: 'grabfood example',
          matchType: 'exact',
          categoryId: 'cat_food_dining',
          priority: 10,
          source: 'user',
        },
      ];
      expect(matchCategoryRule('GrabFood Example', exactVsContains)?.id).toBe('z_exact');
      expect(matchCategoryRule('GrabFood Example', [...exactVsContains].reverse())?.id).toBe(
        'z_exact',
      );

      // Longer pattern ('grabfood') beats shorter pattern ('grab') at equal priority/matchType
      expect(matchCategoryRule('GRABFOOD SG', DEFAULT_SEED_CATEGORY_RULES)?.categoryId).toBe(
        'cat_food_dining',
      );
      expect(
        matchCategoryRule('GRABFOOD SG', [...DEFAULT_SEED_CATEGORY_RULES].reverse())?.categoryId,
      ).toBe('cat_food_dining');
      expect(matchCategoryRule('GRAB RIDE', DEFAULT_SEED_CATEGORY_RULES)?.categoryId).toBe(
        'cat_transport',
      );

      // Tie-breaker by id ASC
      const tieRules: CategoryRule[] = [
        {
          id: 'rule_b',
          pattern: 'coffee',
          matchType: 'contains',
          categoryId: 'cat_shopping',
          priority: 50,
          source: 'user',
        },
        {
          id: 'rule_a',
          pattern: 'bakery',
          matchType: 'contains',
          categoryId: 'cat_food_dining',
          priority: 50,
          source: 'user',
        },
      ];
      expect(matchCategoryRule('coffee bakery', tieRules)?.id).toBe('rule_a');
      expect(matchCategoryRule('coffee bakery', [...tieRules].reverse())?.id).toBe('rule_a');
      expect(
        matchCategoryRule('coffee', [
          tieRules[0]!,
          { ...tieRules[0]!, categoryId: 'cat_groceries' },
        ])?.categoryId,
      ).toBe('cat_shopping');
    });
  });

  describe('resolveCategoryId', () => {
    it('returns matched categoryId or falls back to Uncategorized', () => {
      expect(resolveCategoryId('FairPrice Finest', DEFAULT_SEED_CATEGORY_RULES)).toBe(
        'cat_groceries',
      );
      expect(resolveCategoryId('Unknown Stall', DEFAULT_SEED_CATEGORY_RULES)).toBe(
        'cat_uncategorized',
      );
      expect(resolveCategoryId('Unknown Stall', DEFAULT_SEED_CATEGORY_RULES, 'cat_shopping')).toBe(
        'cat_shopping',
      );
      expect(resolveCategoryId('Unknown Stall', DEFAULT_SEED_CATEGORY_RULES, '   ')).toBe(
        'cat_uncategorized',
      );
    });
  });

  describe('buildUserCategoryRuleDraft', () => {
    it('builds a normalized exact user rule draft at priority 10', () => {
      expect(buildUserCategoryRuleDraft('  Kopitiam   Example ', ' cat_food_dining ')).toEqual({
        pattern: 'kopitiam example',
        matchType: 'exact',
        categoryId: 'cat_food_dining',
        priority: 10,
        source: 'user',
      });
    });

    it('throws if counterparty or categoryId normalizes to empty', () => {
      expect(() => buildUserCategoryRuleDraft('   ', 'cat_food_dining')).toThrow();
      expect(() => buildUserCategoryRuleDraft('Kopitiam', '   ')).toThrow();
    });
  });
});
