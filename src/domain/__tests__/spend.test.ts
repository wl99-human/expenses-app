import { describe, expect, it } from '@jest/globals';
import {
  calculateSpendTotal,
  countsTowardSpend,
  type SpendCalculable,
} from '../spend';

describe('spend semantics', () => {
  describe('countsTowardSpend', () => {
    it('returns true for merchant_payment, bill_payment, and transfer_sent', () => {
      expect(countsTowardSpend('merchant_payment')).toBe(true);
      expect(countsTowardSpend('bill_payment')).toBe(true);
      expect(countsTowardSpend('transfer_sent')).toBe(true);
    });

    it('returns false for refund and inflow', () => {
      expect(countsTowardSpend('refund')).toBe(false);
      expect(countsTowardSpend('inflow')).toBe(false);
    });

    it('throws on an unknown runtime TxnKind', () => {
      expect(() => countsTowardSpend('unknown_kind' as never)).toThrow(
        'Unexpected value: unknown_kind',
      );
    });
  });

  describe('calculateSpendTotal', () => {
    it('sums integer minor amounts only for spend-eligible, non-excluded records', () => {
      const records: SpendCalculable[] = [
        { kind: 'merchant_payment', amountMinor: 1250, currency: 'SGD', isExcluded: false },
        { kind: 'bill_payment', amountMinor: 8400, currency: 'sgd', isExcluded: false },
        { kind: 'transfer_sent', amountMinor: 2500, currency: 'SGD', isExcluded: false, countsTowardSpend: true },
        { kind: 'refund', amountMinor: 1000, currency: 'SGD', isExcluded: false },
        { kind: 'inflow', amountMinor: 5000, currency: 'SGD', isExcluded: false },
        { kind: 'merchant_payment', amountMinor: 3000, currency: 'SGD', isExcluded: true },
        { kind: 'merchant_payment', amountMinor: 900, currency: 'SGD', isExcluded: false, countsTowardSpend: false },
      ];

      expect(calculateSpendTotal(records, 'sgd')).toBe(12150);
      expect(calculateSpendTotal([], 'SGD')).toBe(0);
    });

    it('throws on mixed currencies or non-safe integer amounts', () => {
      expect(() =>
        calculateSpendTotal(
          [{ kind: 'merchant_payment', amountMinor: 100, currency: 'USD', isExcluded: false }],
          'SGD',
        ),
      ).toThrow();

      expect(() =>
        calculateSpendTotal(
          [{ kind: 'refund', amountMinor: 100, currency: 'USD', isExcluded: false }],
          'SGD',
        ),
      ).toThrow();

      expect(() =>
        calculateSpendTotal(
          [{ kind: 'merchant_payment', amountMinor: 12.5, currency: 'SGD', isExcluded: false }],
          'SGD',
        ),
      ).toThrow();

      expect(() =>
        calculateSpendTotal(
          [
            { kind: 'merchant_payment', amountMinor: Number.MAX_SAFE_INTEGER, currency: 'SGD', isExcluded: false },
            { kind: 'merchant_payment', amountMinor: 1, currency: 'SGD', isExcluded: false },
          ],
          'SGD',
        ),
      ).toThrow();
    });
  });
});
