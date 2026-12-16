import { describe, expect, it } from '@jest/globals';
import type { ParsedTransaction, ProviderParser, RawMessage } from '../index';
import { ProviderParserRegistry } from '../parserRegistry';

function makeRawMessage(overrides: Partial<RawMessage> = {}): RawMessage {
  return {
    sourceId: 'gmail',
    sourceMessageId: 'msg-001',
    receivedAt: '2026-12-14T10:00:00.000Z',
    from: 'paylah.alert@example.com',
    subject: 'PayLah! receipt',
    bodyText: 'You paid SGD 12.50 to Kopitiam Example',
    ...overrides,
  };
}

function makeParsedTxn(
  overrides: Partial<ParsedTransaction> = {},
): ParsedTransaction {
  return {
    providerId: 'dbs-paylah',
    providerRef: 'REF-001',
    kind: 'merchant_payment',
    amountMinor: 1250,
    currency: 'SGD',
    counterparty: 'Kopitiam Example',
    occurredAt: '2026-12-14T10:00:00.000Z',
    parserVersion: 'dbs-paylah@1.0.0',
    ...overrides,
  };
}

function makeParser(
  id: string,
  overrides: Partial<Omit<ProviderParser, 'id'>> = {},
): ProviderParser {
  return {
    id,
    matches: () => true,
    parse: () => ({ status: 'ok', txn: makeParsedTxn({ providerId: id }) }),
    ...overrides,
  };
}

describe('ProviderParserRegistry', () => {
  it('registers parsers in order, exposes a readonly snapshot, and rejects blank or duplicate IDs', () => {
    const registry = new ProviderParserRegistry();
    const first = makeParser('dbs-paylah');
    const second = makeParser('ocbc-paynow');

    registry.register(first);
    registry.register(second);

    const snapshot = registry.list();
    expect(snapshot).toEqual([first, second]);
    expect(Object.isFrozen(snapshot)).toBe(true);

    expect(() => registry.register(makeParser(''))).toThrow();
    expect(() => registry.register(makeParser('   \t\n  '))).toThrow();
    expect(() => registry.register(makeParser('dbs-paylah'))).toThrow(
      /dbs-paylah/,
    );
    expect(registry.list()).toEqual([first, second]);
  });

  it('supports optional initial parsers in constructor', () => {
    const first = makeParser('dbs-paylah');
    const registry = new ProviderParserRegistry([first]);
    expect(registry.list()).toEqual([first]);
  });

  it('match() returns null when no parser matches and returns first matching parser in registration order', () => {
    const msg = makeRawMessage();
    const nonMatching = makeParser('non-matching', { matches: () => false });
    const firstMatch = makeParser('first-match', { matches: () => true });
    const secondMatch = makeParser('second-match', { matches: () => true });

    const emptyRegistry = new ProviderParserRegistry([nonMatching]);
    expect(emptyRegistry.match(msg)).toBeNull();

    const multiRegistry = new ProviderParserRegistry([
      nonMatching,
      firstMatch,
      secondMatch,
    ]);
    expect(multiRegistry.match(msg)).toBe(firstMatch);
  });

  it('parse() returns unmatched outcome when no parser matches', () => {
    const registry = new ProviderParserRegistry([
      makeParser('other', { matches: () => false }),
    ]);
    expect(registry.parse(makeRawMessage())).toEqual({ matched: false });
  });

  it('parse() returns matched ok and review outcomes from the first matching parser', () => {
    const okTxn = makeParsedTxn({ providerId: 'parser-ok' });
    const okRegistry = new ProviderParserRegistry([
      makeParser('parser-ok', {
        parse: () => ({ status: 'ok', txn: okTxn }),
      }),
    ]);

    expect(okRegistry.parse(makeRawMessage())).toEqual({
      matched: true,
      parserId: 'parser-ok',
      result: { status: 'ok', txn: okTxn },
    });

    const reviewRegistry = new ProviderParserRegistry([
      makeParser('parser-review', {
        parse: () => ({
          status: 'review',
          reason: 'MISSING_AMOUNT',
          partial: { counterparty: 'Kopitiam Example' },
        }),
      }),
    ]);

    expect(reviewRegistry.parse(makeRawMessage())).toEqual({
      matched: true,
      parserId: 'parser-review',
      result: {
        status: 'review',
        reason: 'MISSING_AMOUNT',
        partial: { counterparty: 'Kopitiam Example' },
      },
    });
  });

  it('catches unexpected Error or non-Error thrown by parser.parse() and routes to review without leaking error text', () => {
    const errorRegistry = new ProviderParserRegistry([
      makeParser('throwing-error', {
        parse: () => {
          throw new Error('sensitive bodyText SGD 99.00');
        },
      }),
    ]);

    const errorOutcome = errorRegistry.parse(makeRawMessage());
    expect(errorOutcome).toEqual({
      matched: true,
      parserId: 'throwing-error',
      result: {
        status: 'review',
        reason: 'PARSER_EXCEPTION',
      },
    });
    expect(JSON.stringify(errorOutcome)).not.toContain('sensitive');

    const nonErrorRegistry = new ProviderParserRegistry([
      makeParser('throwing-string', {
        parse: () => {
          throw 'raw secret string failure';
        },
      }),
    ]);

    expect(nonErrorRegistry.parse(makeRawMessage())).toEqual({
      matched: true,
      parserId: 'throwing-string',
      result: {
        status: 'review',
        reason: 'PARSER_EXCEPTION',
      },
    });
  });
});
