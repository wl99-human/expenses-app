import { GMAIL_SOURCE_ID, type RawMessage } from '../ingestion';

const SYNTHETIC_SENDER = 'DBS PayLah! <paylah.alert@example.com>';

/**
 * Deterministic initial batch of synthetic PayLah! email receipts in 2026-12 SGT
 * covering all five TxnKinds plus one malformed receipt routed to Needs-Review.
 */
export function createE2EInitialBatchMessages(): RawMessage[] {
  return [
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-001',
      receivedAt: '2026-12-15T04:31:00.000Z',
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transaction Alert',
      bodyText: [
        'Payment Made via PayLah!',
        'Merchant: Kopitiam Example',
        'Amount: S$12.50',
        'Date & Time: 15 Dec 2026, 12:30 SGT',
        'Transaction Ref: PAYLAH-E2E-001',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-002',
      receivedAt: '2026-12-14T01:16:00.000Z',
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Bill Payment Alert',
      bodyText: [
        'Bill Payment via PayLah!',
        'Biller: SP Group Example',
        'Amount: S$84.00',
        'Date & Time: 14 Dec 2026, 09:15 SGT',
        'Reference No.: PAYLAH-E2E-002',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-003',
      receivedAt: '2026-12-13T11:46:00.000Z',
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transfer Alert',
      bodyText: [
        'Transfer Sent via PayLah!',
        'Recipient: Alex Lim',
        'Amount: S$25.00',
        'Date & Time: 13 Dec 2026, 19:45 SGT',
        'Transaction Ref: PAYLAH-E2E-003',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-004',
      receivedAt: '2026-12-12T08:01:00.000Z',
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Refund Alert',
      bodyText: [
        'Refund Credited to PayLah!',
        'Merchant: Merchant Refund Example',
        'Amount: S$10.00',
        'Date & Time: 12 Dec 2026, 16:00 SGT',
        'Transaction Ref: PAYLAH-E2E-004',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-005',
      receivedAt: '2026-12-11T02:01:00.000Z',
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Inflow Alert',
      bodyText: [
        'You Received Money on PayLah!',
        'Sender: Wallet Top-Up Example',
        'Amount: S$50.00',
        'Date & Time: 11 Dec 2026, 10:00 SGT',
        'Transaction Ref: PAYLAH-E2E-005',
      ].join('\n'),
    },
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-006',
      receivedAt: '2026-12-15T10:01:00.000Z',
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transaction Alert',
      bodyText: [
        'PayLah! Alert Notice',
        'Merchant: Cafe Example',
        'Amount: S$18.90',
        'Date & Time: 15 Dec 2026, 18:00 SGT',
        'Transaction Ref: PAYLAH-E2E-REV-006',
      ].join('\n'),
    },
  ];
}

/**
 * Deterministic follow-up synthetic merchant_payment receipt for pull-to-refresh E2E testing.
 */
export function createE2ERefreshBatchMessages(): RawMessage[] {
  return [
    {
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-007',
      receivedAt: '2026-12-16T00:46:00.000Z',
      from: SYNTHETIC_SENDER,
      subject: 'PayLah! Transaction Alert',
      bodyText: [
        'Payment Made via PayLah!',
        'Merchant: Toast Box Example',
        'Amount: S$6.80',
        'Date & Time: 16 Dec 2026, 08:45 SGT',
        'Transaction Ref: PAYLAH-E2E-007',
      ].join('\n'),
    },
  ];
}
