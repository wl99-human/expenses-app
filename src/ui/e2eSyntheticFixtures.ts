import { GMAIL_SOURCE_ID, type RawMessage } from '../ingestion';

const SYNTHETIC_SENDER = 'DBS PayLah! <paylah.alert@example.com>';
const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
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

interface ParsedSgtYearMonth {
  readonly year: number;
  readonly month: number;
  readonly yearStr: string;
  readonly monthAbbr: string;
}

function parseSgtYearMonth(yearMonth: string): ParsedSgtYearMonth {
  const match = YEAR_MONTH_RE.exec(yearMonth);
  if (!match) {
    throw new Error(`Invalid yearMonth "${yearMonth}"; expected YYYY-MM`);
  }
  const yearStr = String(match[1]);
  const year = Number(yearStr);
  const month = Number(match[2]);
  const monthAbbr = String(MONTH_ABBR[month - 1]);
  return { year, month, yearStr, monthAbbr };
}

function sgtToUtcIso(
  parsed: ParsedSgtYearMonth,
  day: number,
  hour: number,
  minute: number,
): string {
  return new Date(
    Date.UTC(parsed.year, parsed.month - 1, day, hour - 8, minute),
  ).toISOString();
}

function formatSgtBodyTimestamp(
  parsed: ParsedSgtYearMonth,
  day: number,
  hour: number,
  minute: number,
): string {
  const hh = String(hour).padStart(2, '0');
  const mm = String(minute).padStart(2, '0');
  return `${day} ${parsed.monthAbbr} ${parsed.yearStr}, ${hh}:${mm} SGT`;
}

/**
 * Deterministic initial batch of synthetic PayLah! email receipts in the requested SGT `YYYY-MM`
 * month covering all five TxnKinds plus one malformed receipt routed to Needs-Review.
 */
export function createE2EInitialBatchMessages(
  yearMonth = '2026-12',
): RawMessage[] {
  const parsed = parseSgtYearMonth(yearMonth);
  return [
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-001',
      receivedAt: sgtToUtcIso(parsed, 15, 12, 31),
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transaction Alert',
      bodyText: [
        'Payment Made via PayLah!',
        'Merchant: Kopitiam Example',
        'Amount: S$12.50',
        `Date & Time: ${formatSgtBodyTimestamp(parsed, 15, 12, 30)}`,
        'Transaction Ref: PAYLAH-E2E-001',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-002',
      receivedAt: sgtToUtcIso(parsed, 14, 9, 16),
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Bill Payment Alert',
      bodyText: [
        'Bill Payment via PayLah!',
        'Biller: SP Group Example',
        'Amount: S$84.00',
        `Date & Time: ${formatSgtBodyTimestamp(parsed, 14, 9, 15)}`,
        'Reference No.: PAYLAH-E2E-002',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-003',
      receivedAt: sgtToUtcIso(parsed, 13, 19, 46),
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transfer Alert',
      bodyText: [
        'Transfer Sent via PayLah!',
        'Recipient: Alex Lim',
        'Amount: S$25.00',
        `Date & Time: ${formatSgtBodyTimestamp(parsed, 13, 19, 45)}`,
        'Transaction Ref: PAYLAH-E2E-003',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-004',
      receivedAt: sgtToUtcIso(parsed, 12, 16, 1),
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Refund Alert',
      bodyText: [
        'Refund Credited to PayLah!',
        'Merchant: Merchant Refund Example',
        'Amount: S$10.00',
        `Date & Time: ${formatSgtBodyTimestamp(parsed, 12, 16, 0)}`,
        'Transaction Ref: PAYLAH-E2E-004',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-005',
      receivedAt: sgtToUtcIso(parsed, 11, 10, 1),
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Inflow Alert',
      bodyText: [
        'You Received Money on PayLah!',
        'Sender: Wallet Top-Up Example',
        'Amount: S$50.00',
        `Date & Time: ${formatSgtBodyTimestamp(parsed, 11, 10, 0)}`,
        'Transaction Ref: PAYLAH-E2E-005',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-006',
      receivedAt: sgtToUtcIso(parsed, 15, 18, 1),
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transaction Alert',
      bodyText: [
        'PayLah! Alert Notice',
        'Merchant: Cafe Example',
        'Amount: S$18.90',
        `Date & Time: ${formatSgtBodyTimestamp(parsed, 15, 18, 0)}`,
        'Transaction Ref: PAYLAH-E2E-REV-006',
      ].join('\n'),
    },
  ];
}

/**
 * Deterministic follow-up synthetic merchant_payment receipt for pull-to-refresh E2E testing.
 */
export function createE2ERefreshBatchMessages(
  yearMonth = '2026-12',
): RawMessage[] {
  const parsed = parseSgtYearMonth(yearMonth);
  return [
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-007',
      receivedAt: sgtToUtcIso(parsed, 16, 8, 46),
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transaction Alert',
      bodyText: [
        'Payment Made via PayLah!',
        'Merchant: Toast Box Example',
        'Amount: S$6.80',
        `Date & Time: ${formatSgtBodyTimestamp(parsed, 16, 8, 45)}`,
        'Transaction Ref: PAYLAH-E2E-007',
      ].join('\n'),
    },
  ];
}
