import { describe, expect, it } from '@jest/globals';
import type { ReviewItemRow, TransactionRow } from '../../persistence';
import {
  SGT_OFFSET_MINUTES,
  extractPartialDraftFromReviewItem,
  formatCurrentSgtYearMonth,
  formatSgtDateTime,
  formatSgtDayHeading,
  formatYearMonthLabel,
  getTxnKindLabel,
  groupTransactionsBySgtDay,
  shiftYearMonth,
  toSgtDateKey,
} from '../formatters';
import { TEST_IDS, expenseRowTestId, reviewRowTestId } from '../testIds';
import { colors, radius, spacing, typography } from '../theme';

function makeTransactionRow(
  overrides: Partial<TransactionRow> & { readonly id: string; readonly occurredAt: string },
): TransactionRow {
  return {
    sourceId: 'gmail',
    sourceMessageId: `msg-${overrides.id}`,
    providerId: 'dbs-paylah',
    providerRef: `REF-${overrides.id}`,
    kind: 'merchant_payment',
    amountMinor: 1250,
    currency: 'SGD',
    counterparty: 'Kopitiam Example',
    parserVersion: 'dbs-paylah@1.0.0',
    countsTowardSpend: true,
    isExcluded: false,
    categoryId: 'cat_food_dining',
    note: null,
    createdAt: overrides.occurredAt,
    updatedAt: overrides.occurredAt,
    ...overrides,
  };
}

function makeReviewItemRow(
  overrides: Partial<ReviewItemRow> = {},
): ReviewItemRow {
  return {
    id: 'rev-1',
    sourceId: 'gmail',
    sourceMessageId: 'msg-rev-1',
    providerId: 'dbs-paylah',
    receivedAt: '2026-12-15T10:00:00.000Z',
    subject: 'PayLah! Transaction Alert',
    bodyText: 'PayLah! Alert Notice',
    reason: 'UNRECOGNIZED_TEMPLATE',
    partialJson: null,
    status: 'pending',
    resolvedTransactionId: null,
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-15T10:00:00.000Z',
    ...overrides,
  };
}

describe('UI SGT formatters', () => {
  it('exposes SGT_OFFSET_MINUTES = 480 and formats current SGT year-month across UTC boundaries', () => {
    expect(SGT_OFFSET_MINUTES).toBe(480);

    // 2026-11-30T15:59:59.000Z == 2026-11-30 23:59:59 SGT -> 2026-11
    expect(
      formatCurrentSgtYearMonth(Date.parse('2026-11-30T15:59:59.000Z')),
    ).toBe('2026-11');

    // 2026-11-30T16:00:00.000Z == 2026-12-01 00:00:00 SGT -> 2026-12
    expect(
      formatCurrentSgtYearMonth(Date.parse('2026-11-30T16:00:00.000Z')),
    ).toBe('2026-12');

    expect(() => formatCurrentSgtYearMonth(Number.NaN)).toThrow(
      /Invalid timestamp/,
    );
    expect(typeof formatCurrentSgtYearMonth()).toBe('string');
  });

  it('shifts and formats year-month labels and rejects malformed yearMonth inputs', () => {
    expect(shiftYearMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftYearMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftYearMonth('2026-06', -18)).toBe('2024-12');
    expect(formatYearMonthLabel('2026-12')).toBe('Dec 2026');
    expect(formatYearMonthLabel('2026-01')).toBe('Jan 2026');

    expect(() => shiftYearMonth('2026-13', 1)).toThrow(/Invalid yearMonth/);
    expect(() => shiftYearMonth('2026-12', 1.5)).toThrow(/Invalid month delta/);
    expect(() => formatYearMonthLabel('bad')).toThrow(/Invalid yearMonth/);
  });

  it('converts UTC timestamps to SGT date keys, day headings, and datetime strings', () => {
    expect(toSgtDateKey('2026-11-30T16:00:00.000Z')).toBe('2026-12-01');
    expect(toSgtDateKey('2026-11-30T15:59:59.000Z')).toBe('2026-11-30');
    expect(() => toSgtDateKey('not-a-date')).toThrow(/Invalid ISO timestamp/);

    expect(formatSgtDayHeading('2026-12-15')).toBe('15 Dec 2026');
    expect(formatSgtDayHeading('2026-12-01')).toBe('1 Dec 2026');
    expect(() => formatSgtDayHeading('2026-99-01')).toThrow(/Invalid dateKey/);

    expect(formatSgtDateTime('2026-12-15T06:30:00.000Z')).toBe(
      '15 Dec 2026, 14:30 SGT',
    );
    expect(formatSgtDateTime('2026-12-01T00:05:00.000Z')).toBe(
      '1 Dec 2026, 08:05 SGT',
    );
    expect(formatSgtDateTime(null)).toBe('Never');
    expect(formatSgtDateTime('invalid-iso')).toBe('Never');
  });

  it('returns user-facing labels for all five TxnKind variants', () => {
    expect(getTxnKindLabel('merchant_payment')).toBe('Merchant Payment');
    expect(getTxnKindLabel('bill_payment')).toBe('Bill Payment');
    expect(getTxnKindLabel('transfer_sent')).toBe('Transfer Sent');
    expect(getTxnKindLabel('refund')).toBe('Refund');
    expect(getTxnKindLabel('inflow')).toBe('Inflow');
  });

  it('groups transactions by SGT day newest-first while preserving intra-day order', () => {
    const t1 = makeTransactionRow({
      id: 't1',
      occurredAt: '2026-12-14T15:00:00.000Z', // 14 Dec 23:00 SGT
    });
    const t2 = makeTransactionRow({
      id: 't2',
      occurredAt: '2026-12-14T16:30:00.000Z', // 15 Dec 00:30 SGT
    });
    const t3 = makeTransactionRow({
      id: 't3',
      occurredAt: '2026-12-15T04:00:00.000Z', // 15 Dec 12:00 SGT
    });
    const t4 = makeTransactionRow({
      id: 't4',
      occurredAt: '2026-12-12T08:00:00.000Z', // 12 Dec 16:00 SGT
    });

    const groups = groupTransactionsBySgtDay([t1, t3, t4, t2]);
    expect(groups.map((g) => g.dateKey)).toEqual([
      '2026-12-15',
      '2026-12-14',
      '2026-12-12',
    ]);
    expect(groups[0]?.title).toBe('15 Dec 2026');
    expect(groups[0]?.items.map((row) => row.id)).toEqual(['t3', 't2']);
    expect(groups[1]?.items.map((row) => row.id)).toEqual(['t1']);
    expect(groups[2]?.items.map((row) => row.id)).toEqual(['t4']);
    expect(groupTransactionsBySgtDay([])).toEqual([]);
  });

  it('extracts safe ReviewResolutionDraft from partialJson with full fallbacks', () => {
    const valid = makeReviewItemRow({
      partialJson: JSON.stringify({
        kind: 'bill_payment',
        amountMinor: 8450,
        currency: 'sgd',
        counterparty: 'SP Group Example',
        occurredAt: '2026-12-14T01:15:00.000Z',
      }),
    });

    expect(extractPartialDraftFromReviewItem(valid)).toEqual({
      kind: 'bill_payment',
      amountInput: '84.50',
      currency: 'SGD',
      counterparty: 'SP Group Example',
      occurredAt: '2026-12-14T01:15:00.000Z',
      categoryId: 'cat_uncategorized',
    });

    const nullPartial = makeReviewItemRow({ partialJson: null });
    expect(
      extractPartialDraftFromReviewItem(nullPartial, 'cat_food_dining'),
    ).toEqual({
      kind: 'merchant_payment',
      amountInput: '',
      currency: 'SGD',
      counterparty: '',
      occurredAt: '2026-12-15T10:00:00.000Z',
      categoryId: 'cat_food_dining',
    });

    const malformedJson = makeReviewItemRow({ partialJson: '{bad json' });
    expect(extractPartialDraftFromReviewItem(malformedJson)).toEqual({
      kind: 'merchant_payment',
      amountInput: '',
      currency: 'SGD',
      counterparty: '',
      occurredAt: '2026-12-15T10:00:00.000Z',
      categoryId: 'cat_uncategorized',
    });

    const arrayJson = makeReviewItemRow({ partialJson: '[]' });
    expect(extractPartialDraftFromReviewItem(arrayJson).kind).toBe(
      'merchant_payment',
    );

    const nullJson = makeReviewItemRow({ partialJson: 'null' });
    expect(extractPartialDraftFromReviewItem(nullJson).kind).toBe(
      'merchant_payment',
    );

    const blankJson = makeReviewItemRow({ partialJson: '   ' });
    expect(extractPartialDraftFromReviewItem(blankJson).kind).toBe(
      'merchant_payment',
    );

    const badFields = makeReviewItemRow({
      partialJson: JSON.stringify({
        kind: 'unknown_kind',
        amountMinor: 12.5,
        currency: 'INVALID',
        counterparty: 123,
        occurredAt: 'not-iso',
      }),
    });
    expect(extractPartialDraftFromReviewItem(badFields)).toEqual({
      kind: 'merchant_payment',
      amountInput: '',
      currency: 'SGD',
      counterparty: '',
      occurredAt: '2026-12-15T10:00:00.000Z',
      categoryId: 'cat_uncategorized',
    });
  });
});

describe('UI theme and testIds', () => {
  it('provides expected theme palette, spacing, radius, and tabularNums typography', () => {
    expect(colors.canvas).toBe('#F8FAFC');
    expect(colors.surface).toBe('#FFFFFF');
    expect(colors.accent).toBe('#0284C7');
    expect(colors.danger).toBe('#DC2626');
    expect(spacing.md).toBe(12);
    expect(radius.pill).toBe(999);
    expect(typography.tabularNums).toEqual({ fontVariant: ['tabular-nums'] });
  });

  it('provides frozen TEST_IDS and dynamic row/option helpers for all 5 screens', () => {
    expect(TEST_IDS.onboarding.connectButton).toBeTruthy();
    expect(TEST_IDS.expenseList.monthlyTotal).toBeTruthy();
    expect(TEST_IDS.expenseDetail.categoryOption('cat_food_dining')).toBe(
      'detail-category-cat_food_dining',
    );
    expect(TEST_IDS.needsReview.kindOption('refund')).toBe(
      'review-kind-refund',
    );
    expect(TEST_IDS.needsReview.categoryOption('cat_transport')).toBe(
      'review-category-cat_transport',
    );
    expect(TEST_IDS.settings.wipeConfirmButton).toBeTruthy();
    expect(expenseRowTestId('txn-1')).toBe('expense-row-txn-1');
    expect(reviewRowTestId('rev-1')).toBe('review-row-rev-1');
  });
});
