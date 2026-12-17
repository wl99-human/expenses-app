import { describe, expect, it } from '@jest/globals';
import { DbsPaylahParser } from '../../ingestion';
import {
  createE2EInitialBatchMessages,
  createE2ERefreshBatchMessages,
} from '../e2eSyntheticFixtures';

const EXAMPLE_EMAIL_RE = /@(example\.com|example\.invalid)\b/i;

describe('e2eSyntheticFixtures', () => {
  it('produces deterministic 2026-12 SGT initial messages covering all 5 TxnKinds plus 1 UNRECOGNIZED_TEMPLATE review item', () => {
    const parser = new DbsPaylahParser({ allowSyntheticSenders: true });
    const initial = createE2EInitialBatchMessages();

    expect(initial).toHaveLength(6);
    expect(createE2EInitialBatchMessages()).toEqual(initial);

    const parsedResults = initial.map((msg) => {
      expect(msg.from).toMatch(EXAMPLE_EMAIL_RE);
      expect(parser.matches(msg)).toBe(true);
      return parser.parse(msg);
    });

    const okResults = parsedResults.filter((r) => r.status === 'ok');
    const reviewResults = parsedResults.filter((r) => r.status === 'review');

    expect(okResults).toHaveLength(5);
    expect(reviewResults).toHaveLength(1);

    expect(okResults.map((r) => r.txn.kind)).toEqual([
      'merchant_payment',
      'bill_payment',
      'transfer_sent',
      'refund',
      'inflow',
    ]);
    expect(okResults.map((r) => [r.txn.counterparty, r.txn.amountMinor])).toEqual([
      ['Kopitiam Example', 1250],
      ['SP Group Example', 8400],
      ['Alex Lim', 2500],
      ['Merchant Refund Example', 1000],
      ['Wallet Top-Up Example', 5000],
    ]);
    for (const ok of okResults) {
      expect(ok.txn.currency).toBe('SGD');
      expect(ok.txn.occurredAt.startsWith('2026-12-')).toBe(true);
    }

    expect(reviewResults[0]?.reason).toBe('UNRECOGNIZED_TEMPLATE');
  });

  it('produces a deterministic follow-up merchant_payment message for pull-to-refresh E2E testing', () => {
    const parser = new DbsPaylahParser({ allowSyntheticSenders: true });
    const refreshBatch = createE2ERefreshBatchMessages();

    expect(refreshBatch).toHaveLength(1);
    const msg = refreshBatch[0];
    expect(msg).toBeDefined();
    if (!msg) return;

    expect(msg.from).toMatch(EXAMPLE_EMAIL_RE);
    expect(parser.matches(msg)).toBe(true);

    const result = parser.parse(msg);
    expect(result.status).toBe('ok');
    if (result.status === 'ok') {
      expect(result.txn.kind).toBe('merchant_payment');
      expect(result.txn.counterparty).toBe('Toast Box Example');
      expect(result.txn.amountMinor).toBe(680);
      expect(result.txn.currency).toBe('SGD');
      expect(result.txn.occurredAt.startsWith('2026-12-')).toBe(true);
    }
  });
});
