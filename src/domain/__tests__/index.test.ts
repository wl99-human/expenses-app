import { describe, expect, it } from '@jest/globals';
import {
  addMinor,
  assertNever,
  assertSafeIntegerMinor,
  buildUserCategoryRuleDraft,
  calculateSpendTotal,
  countsTowardSpend,
  DEFAULT_CURRENCY,
  DEFAULT_SEED_CATEGORY_RULES,
  DOMAIN_LAYER,
  formatMinor,
  getCurrencyMinorExponent,
  matchCategoryRule,
  normalizeCurrency,
  normalizePattern,
  parseMajorToMinor,
  resolveCategoryId,
  sumMinor,
  SYSTEM_CATEGORIES,
  UNCATEGORIZED_CATEGORY_ID,
  type TxnKind,
} from '../index';

describe('domain foundation and barrel exports', () => {
  it('exposes layer and currency constants', () => {
    expect(DOMAIN_LAYER).toBe('domain');
    expect(DEFAULT_CURRENCY).toBe('SGD');
    expect(UNCATEGORIZED_CATEGORY_ID).toBe('cat_uncategorized');
  });

  it('supports all canonical TxnKind union members exhaustively', () => {
    const kinds: TxnKind[] = [
      'merchant_payment',
      'bill_payment',
      'transfer_sent',
      'refund',
      'inflow',
    ];

    const labels = kinds.map((kind) => {
      switch (kind) {
        case 'merchant_payment':
        case 'bill_payment':
        case 'transfer_sent':
        case 'refund':
        case 'inflow':
          return kind;
        default:
          return assertNever(kind);
      }
    });

    expect(labels).toEqual([
      'merchant_payment',
      'bill_payment',
      'transfer_sent',
      'refund',
      'inflow',
    ]);
  });

  it('throws when assertNever is called with an unexpected runtime value', () => {
    expect(() => assertNever('unexpected_kind' as never)).toThrow(
      'Unexpected value: unexpected_kind',
    );
  });

  it('re-exports money, spend, and categorization helpers', () => {
    expect(normalizeCurrency('sgd')).toBe('SGD');
    expect(getCurrencyMinorExponent('SGD')).toBe(2);
    expect(() => assertSafeIntegerMinor(100)).not.toThrow();
    expect(parseMajorToMinor('12.50', 'SGD')).toBe(1250);
    expect(formatMinor(1250, 'SGD')).toBe('SGD 12.50');
    expect(
      addMinor({ amountMinor: 10, currency: 'SGD' }, { amountMinor: 20, currency: 'SGD' }),
    ).toEqual({ amountMinor: 30, currency: 'SGD' });
    expect(sumMinor([{ amountMinor: 30, currency: 'SGD' }], 'SGD')).toEqual({
      amountMinor: 30,
      currency: 'SGD',
    });

    expect(countsTowardSpend('merchant_payment')).toBe(true);
    expect(
      calculateSpendTotal(
        [{ kind: 'merchant_payment', amountMinor: 1250, currency: 'SGD', isExcluded: false }],
        'SGD',
      ),
    ).toBe(1250);

    expect(SYSTEM_CATEGORIES).toHaveLength(7);
    expect(DEFAULT_SEED_CATEGORY_RULES.length).toBeGreaterThan(0);
    expect(normalizePattern(' GrabFood ')).toBe('grabfood');
    expect(matchCategoryRule('GrabFood', DEFAULT_SEED_CATEGORY_RULES)?.categoryId).toBe(
      'cat_food_dining',
    );
    expect(resolveCategoryId('GrabFood', DEFAULT_SEED_CATEGORY_RULES)).toBe('cat_food_dining');
    expect(buildUserCategoryRuleDraft('Kopitiam Example', 'cat_food_dining').priority).toBe(10);
  });
});
