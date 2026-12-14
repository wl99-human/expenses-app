export type SystemCategoryId =
  | 'cat_food_dining'
  | 'cat_transport'
  | 'cat_groceries'
  | 'cat_bills_utilities'
  | 'cat_transfers'
  | 'cat_shopping'
  | 'cat_uncategorized';

export const UNCATEGORIZED_CATEGORY_ID: SystemCategoryId = 'cat_uncategorized';

export interface SystemCategorySeed {
  readonly id: SystemCategoryId;
  readonly name: string;
  readonly icon: string | null;
  readonly color: string | null;
  readonly isSystem: true;
  readonly sortOrder: number;
}

export const SYSTEM_CATEGORIES: readonly SystemCategorySeed[] = [
  {
    id: 'cat_food_dining',
    name: 'Food & Dining',
    icon: 'utensils',
    color: '#D97706',
    isSystem: true,
    sortOrder: 10,
  },
  {
    id: 'cat_transport',
    name: 'Transport',
    icon: 'car',
    color: '#2563EB',
    isSystem: true,
    sortOrder: 20,
  },
  {
    id: 'cat_groceries',
    name: 'Groceries',
    icon: 'shopping-basket',
    color: '#16A34A',
    isSystem: true,
    sortOrder: 30,
  },
  {
    id: 'cat_bills_utilities',
    name: 'Bills & Utilities',
    icon: 'receipt',
    color: '#7C3AED',
    isSystem: true,
    sortOrder: 40,
  },
  {
    id: 'cat_transfers',
    name: 'Transfers',
    icon: 'arrow-left-right',
    color: '#0891B2',
    isSystem: true,
    sortOrder: 50,
  },
  {
    id: 'cat_shopping',
    name: 'Shopping',
    icon: 'shopping-bag',
    color: '#DB2777',
    isSystem: true,
    sortOrder: 60,
  },
  {
    id: 'cat_uncategorized',
    name: 'Uncategorized',
    icon: 'tag',
    color: '#6B7280',
    isSystem: true,
    sortOrder: 70,
  },
] as const;

export type CategoryRuleMatchType = 'exact' | 'contains';

export type CategoryRuleSource = 'seed' | 'user';

export interface CategoryRule {
  readonly id: string;
  readonly pattern: string;
  readonly matchType: CategoryRuleMatchType;
  readonly categoryId: string;
  readonly priority: number;
  readonly source: CategoryRuleSource;
}

export interface UserCategoryRuleDraft {
  readonly pattern: string;
  readonly matchType: 'exact';
  readonly categoryId: string;
  readonly priority: 10;
  readonly source: 'user';
}

export const DEFAULT_SEED_CATEGORY_RULES: readonly CategoryRule[] = [
  {
    id: 'seed_kopitiam',
    pattern: 'kopitiam',
    matchType: 'contains',
    categoryId: 'cat_food_dining',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_grabfood',
    pattern: 'grabfood',
    matchType: 'contains',
    categoryId: 'cat_food_dining',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_foodpanda',
    pattern: 'foodpanda',
    matchType: 'contains',
    categoryId: 'cat_food_dining',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_toast_box',
    pattern: 'toast box',
    matchType: 'contains',
    categoryId: 'cat_food_dining',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_ya_kun',
    pattern: 'ya kun',
    matchType: 'contains',
    categoryId: 'cat_food_dining',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_simplygo',
    pattern: 'simplygo',
    matchType: 'contains',
    categoryId: 'cat_transport',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_grab',
    pattern: 'grab',
    matchType: 'contains',
    categoryId: 'cat_transport',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_comfortdelgro',
    pattern: 'comfortdelgro',
    matchType: 'contains',
    categoryId: 'cat_transport',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_fairprice',
    pattern: 'fairprice',
    matchType: 'contains',
    categoryId: 'cat_groceries',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_cold_storage',
    pattern: 'cold storage',
    matchType: 'contains',
    categoryId: 'cat_groceries',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_sheng_siong',
    pattern: 'sheng siong',
    matchType: 'contains',
    categoryId: 'cat_groceries',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_sp_group',
    pattern: 'sp group',
    matchType: 'contains',
    categoryId: 'cat_bills_utilities',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_singtel',
    pattern: 'singtel',
    matchType: 'contains',
    categoryId: 'cat_bills_utilities',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_starhub',
    pattern: 'starhub',
    matchType: 'contains',
    categoryId: 'cat_bills_utilities',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_paynow',
    pattern: 'paynow',
    matchType: 'contains',
    categoryId: 'cat_transfers',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_paylah',
    pattern: 'paylah',
    matchType: 'contains',
    categoryId: 'cat_transfers',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_shopee',
    pattern: 'shopee',
    matchType: 'contains',
    categoryId: 'cat_shopping',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_lazada',
    pattern: 'lazada',
    matchType: 'contains',
    categoryId: 'cat_shopping',
    priority: 100,
    source: 'seed',
  },
  {
    id: 'seed_uniqlo',
    pattern: 'uniqlo',
    matchType: 'contains',
    categoryId: 'cat_shopping',
    priority: 100,
    source: 'seed',
  },
] as const;

interface RuleCandidate {
  readonly rule: CategoryRule;
  readonly patternLength: number;
}

/** Normalizes counterparty text or rule patterns by trimming, collapsing whitespace, and lowercasing. */
export function normalizePattern(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function compareRuleCandidates(a: RuleCandidate, b: RuleCandidate): number {
  if (a.rule.priority !== b.rule.priority) {
    return a.rule.priority - b.rule.priority;
  }
  if (a.rule.matchType !== b.rule.matchType) {
    return a.rule.matchType === 'exact' ? -1 : 1;
  }
  if (a.patternLength !== b.patternLength) {
    return b.patternLength - a.patternLength;
  }
  if (a.rule.id !== b.rule.id) {
    return a.rule.id < b.rule.id ? -1 : 1;
  }
  return 0;
}

/** Finds the highest-precedence category rule matching the given counterparty. */
export function matchCategoryRule(
  counterparty: string,
  rules: readonly CategoryRule[],
): CategoryRule | null {
  const normalizedCounterparty = normalizePattern(counterparty);
  if (normalizedCounterparty.length === 0) {
    return null;
  }

  let best: RuleCandidate | null = null;

  for (const rule of rules) {
    const normalizedPattern = normalizePattern(rule.pattern);
    if (normalizedPattern.length === 0) {
      continue;
    }

    const matches =
      rule.matchType === 'exact'
        ? normalizedCounterparty === normalizedPattern
        : normalizedCounterparty.includes(normalizedPattern);

    if (!matches) {
      continue;
    }

    const candidate: RuleCandidate = {
      rule,
      patternLength: normalizedPattern.length,
    };

    if (best === null || compareRuleCandidates(candidate, best) < 0) {
      best = candidate;
    }
  }

  return best?.rule ?? null;
}

/** Resolves a counterparty to a matching categoryId, falling back to Uncategorized. */
export function resolveCategoryId(
  counterparty: string,
  rules: readonly CategoryRule[],
  fallbackCategoryId: string = UNCATEGORIZED_CATEGORY_ID,
): string {
  const matched = matchCategoryRule(counterparty, rules);
  if (matched) {
    return matched.categoryId;
  }

  const trimmedFallback = fallbackCategoryId.trim();
  return trimmedFallback.length > 0 ? trimmedFallback : UNCATEGORIZED_CATEGORY_ID;
}

/** Creates a normalized exact-match user rule draft for "Remember my choice" persistence. */
export function buildUserCategoryRuleDraft(
  counterparty: string,
  categoryId: string,
): UserCategoryRuleDraft {
  const pattern = normalizePattern(counterparty);
  if (pattern.length === 0) {
    throw new Error('Cannot build category rule draft for empty counterparty');
  }

  const trimmedCategoryId = categoryId.trim();
  if (trimmedCategoryId.length === 0) {
    throw new Error('Cannot build category rule draft for empty categoryId');
  }

  return {
    pattern,
    matchType: 'exact',
    categoryId: trimmedCategoryId,
    priority: 10,
    source: 'user',
  };
}
