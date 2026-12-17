import {
  formatMinor,
  normalizeCurrency,
  type TxnKind,
} from '../domain';
import type { ReviewItemRow, TransactionRow } from '../persistence';
import type { ReviewResolutionDraft } from './types';

export const SGT_OFFSET_MINUTES = 480 as const;

const SGT_OFFSET_MS = SGT_OFFSET_MINUTES * 60_000;
const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const MONTH_ABBR = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const TXN_KIND_LABELS: Readonly<Record<TxnKind, string>> = {
  merchant_payment: 'Merchant Payment',
  bill_payment: 'Bill Payment',
  transfer_sent: 'Transfer Sent',
  refund: 'Refund',
  inflow: 'Inflow',
};

const VALID_TXN_KINDS = new Set<string>(Object.keys(TXN_KIND_LABELS));

export interface TxnDayGroup {
  readonly dateKey: string;
  readonly title: string;
  readonly items: readonly TransactionRow[];
}

function parseYearMonth(yearMonth: string): {
  readonly year: number;
  readonly month: number;
} {
  const match = YEAR_MONTH_RE.exec(yearMonth);
  if (!match) {
    throw new Error(`Invalid yearMonth "${yearMonth}"; expected YYYY-MM`);
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
  };
}

/** Formats a UTC epoch timestamp (ms) into its `YYYY-MM` month in SGT (+08:00). */
export function formatCurrentSgtYearMonth(nowMs = Date.now()): string {
  if (!Number.isFinite(nowMs)) {
    throw new Error(`Invalid timestamp: ${String(nowMs)}`);
  }
  const sgt = new Date(nowMs + SGT_OFFSET_MS);
  const year = String(sgt.getUTCFullYear()).padStart(4, '0');
  const month = String(sgt.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/** Shifts a `YYYY-MM` string by `deltaMonths` calendar months. */
export function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  if (!Number.isInteger(deltaMonths)) {
    throw new Error(`Invalid month delta: ${String(deltaMonths)}`);
  }
  const { year, month } = parseYearMonth(yearMonth);
  const totalMonths = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = (((totalMonths % 12) + 12) % 12) + 1;
  return `${String(nextYear).padStart(4, '0')}-${String(nextMonth).padStart(2, '0')}`;
}

/** Formats `'2026-12'` as `'Dec 2026'`. */
export function formatYearMonthLabel(yearMonth: string): string {
  const { year, month } = parseYearMonth(yearMonth);
  return `${String(MONTH_ABBR[month - 1])} ${String(year).padStart(4, '0')}`;
}

/** Converts an ISO-8601 UTC timestamp to a `YYYY-MM-DD` date key in SGT (+08:00). */
export function toSgtDateKey(isoUtc: string): string {
  const ms = Date.parse(isoUtc);
  if (!Number.isFinite(ms)) {
    throw new Error(`Invalid ISO timestamp: "${isoUtc}"`);
  }
  const sgt = new Date(ms + SGT_OFFSET_MS);
  const year = String(sgt.getUTCFullYear()).padStart(4, '0');
  const month = String(sgt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(sgt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Formats a `YYYY-MM-DD` date key as `'15 Dec 2026'`. */
export function formatSgtDayHeading(dateKey: string): string {
  const match = DATE_KEY_RE.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid dateKey "${dateKey}"; expected YYYY-MM-DD`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return `${day} ${String(MONTH_ABBR[month - 1])} ${String(year).padStart(4, '0')}`;
}

/** Formats an ISO-8601 UTC timestamp as `'15 Dec 2026, 14:30 SGT'`, or `'Never'` if null/invalid. */
export function formatSgtDateTime(isoUtc: string | null): string {
  if (isoUtc === null) {
    return 'Never';
  }
  const ms = Date.parse(isoUtc);
  if (!Number.isFinite(ms)) {
    return 'Never';
  }
  const sgt = new Date(ms + SGT_OFFSET_MS);
  const day = sgt.getUTCDate();
  const month = String(MONTH_ABBR[sgt.getUTCMonth()]);
  const year = String(sgt.getUTCFullYear()).padStart(4, '0');
  const hour = String(sgt.getUTCHours()).padStart(2, '0');
  const minute = String(sgt.getUTCMinutes()).padStart(2, '0');
  return `${day} ${month} ${year}, ${hour}:${minute} SGT`;
}

/** Returns the human-readable display label for a `TxnKind`. */
export function getTxnKindLabel(kind: TxnKind): string {
  return TXN_KIND_LABELS[kind];
}

/** Groups transactions by SGT calendar day sorted newest-first, preserving row order inside each day. */
export function groupTransactionsBySgtDay(
  transactions: readonly TransactionRow[],
): readonly TxnDayGroup[] {
  const grouped = new Map<string, TransactionRow[]>();
  for (const txn of transactions) {
    const dateKey = toSgtDateKey(txn.occurredAt);
    const bucket = grouped.get(dateKey);
    if (bucket === undefined) {
      grouped.set(dateKey, [txn]);
    } else {
      bucket.push(txn);
    }
  }

  return Array.from(grouped.entries())
    .sort(([a], [b]) => (b > a ? 1 : -1))
    .map(([dateKey, items]) => ({
      dateKey,
      title: formatSgtDayHeading(dateKey),
      items,
    }));
}

function parsePartialObject(partialJson: string | null): Record<string, unknown> {
  if (partialJson === null || partialJson.trim().length === 0) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(partialJson);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return {};
  } catch {
    return {};
  }
}

/** Safely extracts a prefilled `ReviewResolutionDraft` from `item.partialJson` without float arithmetic. */
export function extractPartialDraftFromReviewItem(
  item: ReviewItemRow,
  fallbackCategoryId = 'cat_uncategorized',
): ReviewResolutionDraft {
  const partial = parsePartialObject(item.partialJson);

  const rawKind = partial['kind'];
  const kind: TxnKind =
    typeof rawKind === 'string' && VALID_TXN_KINDS.has(rawKind)
      ? (rawKind as TxnKind)
      : 'merchant_payment';

  const rawCurrency = partial['currency'];
  let currency = 'SGD';
  if (typeof rawCurrency === 'string') {
    try {
      currency = normalizeCurrency(rawCurrency);
    } catch {
      currency = 'SGD';
    }
  }

  const rawAmountMinor = partial['amountMinor'];
  let amountInput = '';
  if (typeof rawAmountMinor === 'number' && Number.isSafeInteger(rawAmountMinor)) {
    amountInput = String(formatMinor(rawAmountMinor, currency).split(' ')[1]);
  }

  const rawCounterparty = partial['counterparty'];
  const counterparty = typeof rawCounterparty === 'string' ? rawCounterparty : '';

  const rawOccurredAt = partial['occurredAt'];
  const occurredAt =
    typeof rawOccurredAt === 'string' && Number.isFinite(Date.parse(rawOccurredAt))
      ? rawOccurredAt
      : item.receivedAt;

  return {
    kind,
    amountInput,
    currency,
    counterparty,
    occurredAt,
    categoryId: fallbackCategoryId,
  };
}
