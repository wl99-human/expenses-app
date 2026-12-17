import { describe, expect, it } from '@jest/globals';
import type { RawMessage } from '../index';
import {
  DBS_PAYLAH_PARSER_VERSION,
  DBS_PAYLAH_PROVIDER_ID,
  DbsPaylahParser,
} from '../dbsPaylahParser';

function buildDbsSender(localPart: string): string {
  const dbsHost = ['dbs', 'com'].join('.');
  return `${localPart}@${dbsHost}`;
}

function makeMessage(overrides: Partial<RawMessage> = {}): RawMessage {
  return {
    sourceId: 'gmail',
    sourceMessageId: 'msg-001',
    receivedAt: '2026-01-01T04:31:00.000Z',
    from: buildDbsSender('paylah.alert'),
    subject: 'PayLah! Transaction Alert',
    bodyText: [
      'Payment Made via PayLah!',
      'Merchant: Kopitiam Example',
      'Amount: S$12.50',
      'Date & Time: 01 Jan 2026 12:30 SGT',
      'Transaction Ref: PAYLAH-REF-001',
    ].join('\n'),
    ...overrides,
  };
}

describe('DbsPaylahParser', () => {
  it('exposes canonical provider id and parser version constants', () => {
    const parser = new DbsPaylahParser();
    expect(parser.id).toBe('dbs-paylah');
    expect(DBS_PAYLAH_PROVIDER_ID).toBe('dbs-paylah');
    expect(DBS_PAYLAH_PARSER_VERSION).toBe('dbs-paylah@1.0.0');
  });

  describe('matches()', () => {
    it('accepts official DBS alert senders with PayLah! marker by default and rejects synthetic/unknown senders', () => {
      const parser = new DbsPaylahParser();

      expect(
        parser.matches(
          makeMessage({
            from: buildDbsSender('paylah.alert'),
            subject: 'DBS PayLah! Alert',
            bodyText: 'Payment details',
          }),
        ),
      ).toBe(true);

      expect(
        parser.matches(
          makeMessage({
            from: `DBS PayLah! <${buildDbsSender('ibanking.alert')}>`,
            subject: 'Transaction Alert',
            bodyText: 'Payment Made via PayLah!',
          }),
        ),
      ).toBe(true);

      expect(
        parser.matches(
          makeMessage({
            from: 'paylah.alert@example.com',
          }),
        ),
      ).toBe(false);

      expect(
        parser.matches(
          makeMessage({
            from: 'ibanking.alert@example.invalid',
          }),
        ),
      ).toBe(false);

      expect(
        parser.matches(
          makeMessage({
            from: buildDbsSender('promo'),
          }),
        ),
      ).toBe(false);

      expect(
        parser.matches(
          makeMessage({
            from: 'not-an-email-address',
          }),
        ),
      ).toBe(false);

      expect(
        parser.matches(
          makeMessage({
            from: 'paylah.alert@',
          }),
        ),
      ).toBe(false);

      expect(
        parser.matches(
          makeMessage({
            from: '@example.com',
          }),
        ),
      ).toBe(false);

      expect(
        parser.matches(
          makeMessage({
            from: `${buildDbsSender('paylah.alert')}@extra`,
          }),
        ),
      ).toBe(false);

      expect(
        parser.matches(
          makeMessage({
            subject: 'Monthly Statement',
            bodyText: 'Your statement is ready.',
          }),
        ),
      ).toBe(false);
    });

    it('accepts synthetic @example.com and @example.invalid alert senders only when allowSyntheticSenders is true', () => {
      const syntheticParser = new DbsPaylahParser({
        allowSyntheticSenders: true,
      });

      expect(
        syntheticParser.matches(
          makeMessage({
            from: 'paylah.alert@example.com',
          }),
        ),
      ).toBe(true);

      expect(
        syntheticParser.matches(
          makeMessage({
            from: 'DBS Alert <ibanking.alert@example.invalid>',
          }),
        ),
      ).toBe(true);

      expect(
        syntheticParser.matches(
          makeMessage({
            from: 'promo@example.invalid',
          }),
        ),
      ).toBe(false);

      expect(
        syntheticParser.matches(
          makeMessage({
            from: `paylah.alert@${['other-bank', 'invalid'].join('.')}`,
          }),
        ),
      ).toBe(false);

      expect(
        syntheticParser.matches(
          makeMessage({
            from: 'paylah.alert@example.com',
            subject: 'Weekly digest',
            bodyText: 'No matching marker here',
          }),
        ),
      ).toBe(false);
    });
  });

  describe('parse() — all five TxnKinds and formats', () => {
    const parser = new DbsPaylahParser({ allowSyntheticSenders: true });

    it('parses merchant_payment with S$ amount and CRLF line endings', () => {
      const msg = makeMessage({
        from: 'paylah.alert@example.com',
        bodyText: [
          'Payment Made via PayLah!',
          '',
          'Merchant:   Kopitiam   Example  ',
          'Amount: S$12.50',
          'Date & Time: 01 Jan 2026 12:30 SGT',
          'Transaction Ref: PAYLAH-20260101-0001',
        ].join('\r\n'),
      });

      expect(parser.parse(msg)).toEqual({
        status: 'ok',
        txn: {
          providerId: 'dbs-paylah',
          providerRef: 'PAYLAH-20260101-0001',
          kind: 'merchant_payment',
          amountMinor: 1250,
          currency: 'SGD',
          counterparty: 'Kopitiam Example',
          occurredAt: '2026-01-01T04:30:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        },
      });
    });

    it('parses bill_payment with comma-grouped SGD amount and Reference No. label', () => {
      const msg = makeMessage({
        from: 'paylah.alert@example.com',
        bodyText: [
          'Bill Payment via PayLah!',
          'Biller: SP Services Example',
          'Amount: SGD 1,234.50',
          'Date & Time: 02 Jan 2026, 2:15 PM SGT',
          'Reference No.: BILL-20260102-0002',
        ].join('\n'),
      });

      expect(parser.parse(msg)).toEqual({
        status: 'ok',
        txn: {
          providerId: 'dbs-paylah',
          providerRef: 'BILL-20260102-0002',
          kind: 'bill_payment',
          amountMinor: 123450,
          currency: 'SGD',
          counterparty: 'SP Services Example',
          occurredAt: '2026-01-02T06:15:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        },
      });
    });

    it('parses transfer_sent with Recipient or To label and non-SGD currency', () => {
      const msgRecipient = makeMessage({
        from: 'paylah.alert@example.com',
        bodyText: [
          'Transfer Sent via PayLah!',
          'Recipient: Alex Tan Example',
          'Amount: USD 10.00',
          'Date & Time: 2026-01-03 19:45:30 +08:00',
          'Ref: TXF-0003',
        ].join('\n'),
      });

      expect(parser.parse(msgRecipient)).toEqual({
        status: 'ok',
        txn: {
          providerId: 'dbs-paylah',
          providerRef: 'TXF-0003',
          kind: 'transfer_sent',
          amountMinor: 1000,
          currency: 'USD',
          counterparty: 'Alex Tan Example',
          occurredAt: '2026-01-03T11:45:30.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        },
      });

      const msgTo = makeMessage({
        from: 'paylah.alert@example.com',
        bodyText: [
          'Transfer Sent via PayLah!',
          'To: Jamie Lim Example',
          'Amount: SGD 25.00',
          'Date: 04 Jan 2026 09:00 SGT',
        ].join('\n'),
      });

      expect(parser.parse(msgTo)).toEqual({
        status: 'ok',
        txn: {
          providerId: 'dbs-paylah',
          providerRef: null,
          kind: 'transfer_sent',
          amountMinor: 2500,
          currency: 'SGD',
          counterparty: 'Jamie Lim Example',
          occurredAt: '2026-01-04T01:00:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        },
      });
    });

    it('parses refund with Merchant or From label', () => {
      const msg = makeMessage({
        from: 'paylah.alert@example.com',
        bodyText: [
          'Refund Credited to PayLah!',
          'From: Example Mart',
          'Amount: SGD 10.00',
          'Date & Time: 05 Jan 2026 10:15 SGT',
          'Transaction Ref: REFUND-0004',
        ].join('\n'),
      });

      expect(parser.parse(msg)).toEqual({
        status: 'ok',
        txn: {
          providerId: 'dbs-paylah',
          providerRef: 'REFUND-0004',
          kind: 'refund',
          amountMinor: 1000,
          currency: 'SGD',
          counterparty: 'Example Mart',
          occurredAt: '2026-01-05T02:15:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        },
      });
    });

    it('parses inflow with Sender or From label and null providerRef when omitted', () => {
      const msg = makeMessage({
        from: 'paylah.alert@example.com',
        bodyText: [
          'You Received Money on PayLah!',
          'Sender: Pat Lee Example',
          'Amount: SGD 50.00',
          'Date & Time: 06 Jan 2026 18:00 SGT',
        ].join('\n'),
      });

      expect(parser.parse(msg)).toEqual({
        status: 'ok',
        txn: {
          providerId: 'dbs-paylah',
          providerRef: null,
          kind: 'inflow',
          amountMinor: 5000,
          currency: 'SGD',
          counterparty: 'Pat Lee Example',
          occurredAt: '2026-01-06T10:00:00.000Z',
          parserVersion: 'dbs-paylah@1.0.0',
        },
      });
    });
  });

  describe('parse() — Needs-Review routing without throwing or undefined partial keys', () => {
    const parser = new DbsPaylahParser({ allowSyntheticSenders: true });

    it('routes unrecognized templates to review with available partial fields and no undefined values', () => {
      const msg = makeMessage({
        from: 'paylah.alert@example.com',
        subject: 'PayLah! Security Notice',
        bodyText: [
          'Unrecognized PayLah! Activity Alert',
          'Merchant: Example Store',
          'Amount: SGD 18.00',
          'Date & Time: 07 Jan 2026 12:00 SGT',
        ].join('\n'),
      });

      const result = parser.parse(msg);
      expect(result).toEqual({
        status: 'review',
        reason: 'UNRECOGNIZED_TEMPLATE',
        partial: {
          providerId: 'dbs-paylah',
          parserVersion: 'dbs-paylah@1.0.0',
          amountMinor: 1800,
          currency: 'SGD',
          counterparty: 'Example Store',
          occurredAt: '2026-01-07T04:00:00.000Z',
        },
      });
      if (result.status === 'review' && result.partial) {
        expect(Object.values(result.partial)).not.toContain(undefined);
      }
    });

    it('routes conflicting TxnKind markers to CONFLICTING_TXN_KIND', () => {
      const msg = makeMessage({
        from: 'paylah.alert@example.com',
        bodyText: [
          'Payment Made via PayLah!',
          'Refund Credited to PayLah!',
          'Merchant: Example Store',
          'Amount: SGD 15.00',
          'Date & Time: 07 Jan 2026 12:00 SGT',
          'Transaction Ref: CONF-001',
        ].join('\n'),
      });

      expect(parser.parse(msg)).toEqual({
        status: 'review',
        reason: 'CONFLICTING_TXN_KIND',
        partial: {
          providerId: 'dbs-paylah',
          parserVersion: 'dbs-paylah@1.0.0',
          providerRef: 'CONF-001',
          amountMinor: 1500,
          currency: 'SGD',
          counterparty: 'Example Store',
          occurredAt: '2026-01-07T04:00:00.000Z',
        },
      });
    });

    it('routes missing, zero, negative, or malformed amounts to INVALID_AMOUNT', () => {
      const badAmounts = [
        undefined,
        '',
        'SGD UNKNOWN',
        'SGD 0.00',
        '-SGD 5.00',
        'SGD -5.00',
        '12.50',
        'SGD 12.345',
      ];

      for (const rawAmount of badAmounts) {
        const lines = [
          'Payment Made via PayLah!',
          'Merchant: Kopitiam Example',
          ...(rawAmount !== undefined ? [`Amount: ${rawAmount}`] : []),
          'Date & Time: 07 Jan 2026 12:00 SGT',
        ];
        const result = parser.parse(
          makeMessage({
            from: 'paylah.alert@example.com',
            bodyText: lines.join('\n'),
          }),
        );
        expect(result).toEqual({
          status: 'review',
          reason: 'INVALID_AMOUNT',
          partial: {
            providerId: 'dbs-paylah',
            parserVersion: 'dbs-paylah@1.0.0',
            kind: 'merchant_payment',
            counterparty: 'Kopitiam Example',
            occurredAt: '2026-01-07T04:00:00.000Z',
          },
        });
      }
    });

    it('routes missing or invalid calendar timestamps to INVALID_TIMESTAMP', () => {
      const missingDate = parser.parse(
        makeMessage({
          from: 'paylah.alert@example.com',
          bodyText: [
            'Payment Made via PayLah!',
            'Merchant: Kopitiam Example',
            'Amount: S$9.90',
          ].join('\n'),
        }),
      );
      expect(missingDate).toEqual({
        status: 'review',
        reason: 'INVALID_TIMESTAMP',
        partial: {
          providerId: 'dbs-paylah',
          parserVersion: 'dbs-paylah@1.0.0',
          kind: 'merchant_payment',
          amountMinor: 990,
          currency: 'SGD',
          counterparty: 'Kopitiam Example',
        },
      });

      const invalidCalendar = parser.parse(
        makeMessage({
          from: 'paylah.alert@example.com',
          bodyText: [
            'Payment Made via PayLah!',
            'Merchant: Kopitiam Example',
            'Amount: S$9.90',
            'Date & Time: 31 Feb 2026 12:00 SGT',
          ].join('\n'),
        }),
      );
      expect(invalidCalendar).toEqual({
        status: 'review',
        reason: 'INVALID_TIMESTAMP',
        partial: {
          providerId: 'dbs-paylah',
          parserVersion: 'dbs-paylah@1.0.0',
          kind: 'merchant_payment',
          amountMinor: 990,
          currency: 'SGD',
          counterparty: 'Kopitiam Example',
        },
      });
    });

    it('routes missing or whitespace-only counterparty to MISSING_COUNTERPARTY', () => {
      const missingCounterparty = parser.parse(
        makeMessage({
          from: 'paylah.alert@example.com',
          bodyText: [
            'Bill Payment via PayLah!',
            'Amount: SGD 42.00',
            'Date & Time: 08 Jan 2026 09:30 SGT',
          ].join('\n'),
        }),
      );
      expect(missingCounterparty).toEqual({
        status: 'review',
        reason: 'MISSING_COUNTERPARTY',
        partial: {
          providerId: 'dbs-paylah',
          parserVersion: 'dbs-paylah@1.0.0',
          kind: 'bill_payment',
          amountMinor: 4200,
          currency: 'SGD',
          occurredAt: '2026-01-08T01:30:00.000Z',
        },
      });

      const blankCounterparty = parser.parse(
        makeMessage({
          from: 'paylah.alert@example.com',
          bodyText: [
            'Bill Payment via PayLah!',
            'Biller:    ',
            'Amount: SGD 42.00',
            'Date & Time: 08 Jan 2026 09:30 SGT',
          ].join('\n'),
        }),
      );
      expect(blankCounterparty).toEqual({
        status: 'review',
        reason: 'MISSING_COUNTERPARTY',
        partial: {
          providerId: 'dbs-paylah',
          parserVersion: 'dbs-paylah@1.0.0',
          kind: 'bill_payment',
          amountMinor: 4200,
          currency: 'SGD',
          occurredAt: '2026-01-08T01:30:00.000Z',
        },
      });
    });
  });
});
