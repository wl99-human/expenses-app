import { describe, expect, it } from '@jest/globals';
import {
  assertNever,
  DEFAULT_CURRENCY,
  DOMAIN_LAYER,
  type TxnKind,
} from '../index';

describe('domain foundation', () => {
  it('exposes layer and currency constants', () => {
    expect(DOMAIN_LAYER).toBe('domain');
    expect(DEFAULT_CURRENCY).toBe('SGD');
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
});
