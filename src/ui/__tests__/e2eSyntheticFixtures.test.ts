import { describe, expect, it } from '@jest/globals';
import { DbsPaylahParser } from '../../ingestion';
import {
  createE2EInitialBatchMessages,
  createE2ERefreshBatchMessages,
} from '../e2eSyntheticFixtures';
import { toSgtDateKey } from '../formatters';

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

  it('parameterizes initial and refresh batches for any valid SGT yearMonth and throws on invalid input', () => {
    const parser = new DbsPaylahParser({ allowSyntheticSenders: true });
    const initialJuly = createE2EInitialBatchMessages('2026-07');

    expect(initialJuly).toHaveLength(6);
    const parsedInitial = initialJuly.map((msg) => {
      expect(toSgtDateKey(msg.receivedAt).startsWith('2026-07-')).toBe(true);
      expect(parser.matches(msg)).toBe(true);
      return parser.parse(msg);
    });

    const okResults = parsedInitial.filter((r) => r.status === 'ok');
    const reviewResults = parsedInitial.filter((r) => r.status === 'review');
    expect(okResults).toHaveLength(5);
    expect(reviewResults).toHaveLength(1);
    expect(okResults.map((r) => toSgtDateKey(r.txn.occurredAt))).toEqual([
      '2026-07-15',
      '2026-07-14',
      '2026-07-13',
      '2026-07-12',
      '2026-07-11',
    ]);
    expect(toSgtDateKey(reviewResults[0]?.partial?.occurredAt ?? '')).toBe(
      '2026-07-15',
    );

    const refreshJan = createE2ERefreshBatchMessages('2027-01');
    expect(refreshJan).toHaveLength(1);
    const refreshMsg = refreshJan[0]!;
    expect(toSgtDateKey(refreshMsg.receivedAt)).toBe('2027-01-16');
    const refreshParsed = parser.parse(refreshMsg);
    expect(refreshParsed.status).toBe('ok');
    if (refreshParsed.status === 'ok') {
      expect(toSgtDateKey(refreshParsed.txn.occurredAt)).toBe('2027-01-16');
      expect(refreshParsed.txn.counterparty).toBe('Toast Box Example');
      expect(refreshParsed.txn.amountMinor).toBe(680);
    }

    for (const invalid of ['2026-13', '2026-00', '26-07', '2026-7', 'invalid']) {
      expect(() => createE2EInitialBatchMessages(invalid)).toThrow(Error);
      expect(() => createE2ERefreshBatchMessages(invalid)).toThrow(Error);
    }
  });
});
