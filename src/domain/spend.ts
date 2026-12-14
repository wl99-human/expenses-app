import { assertNever, type TxnKind } from './index';
import { assertSafeIntegerMinor, normalizeCurrency } from './money';

export interface SpendCalculable {
  kind: TxnKind;
  amountMinor: number;
  currency: string;
  isExcluded: boolean;
  countsTowardSpend?: boolean | undefined;
}

/** Returns whether a transaction kind counts toward daily and monthly spend totals. */
export function countsTowardSpend(kind: TxnKind): boolean {
  switch (kind) {
    case 'merchant_payment':
    case 'bill_payment':
    case 'transfer_sent':
      return true;
    case 'refund':
    case 'inflow':
      return false;
    default:
      return assertNever(kind);
  }
}

/** Sums minor-unit amounts for non-excluded, spend-eligible records in a single currency. */
export function calculateSpendTotal(
  records: readonly SpendCalculable[],
  currency: string,
): number {
  const targetCurrency = normalizeCurrency(currency);
  let total = 0;

  for (const record of records) {
    const recordCurrency = normalizeCurrency(record.currency);
    if (recordCurrency !== targetCurrency) {
      throw new Error(
        `Currency mismatch in calculateSpendTotal: expected ${targetCurrency}, got ${recordCurrency}`,
      );
    }
    assertSafeIntegerMinor(record.amountMinor);

    if (
      countsTowardSpend(record.kind) &&
      record.countsTowardSpend !== false &&
      !record.isExcluded
    ) {
      total += record.amountMinor;
      assertSafeIntegerMinor(total);
    }
  }

  return total;
}
