import { describe, expect, it } from '@jest/globals';
import {
  classifySourceError,
  DBS_PAYLAH_PARSER_VERSION,
  DBS_PAYLAH_PROVIDER_ID,
  DbsPaylahParser,
  FakeSourceAdapter,
  isAllowedNetworkHost,
  parsePaylahTimestampToUtc,
  ProviderParserRegistry,
  SourceAdapterError,
  SyncOrchestrator,
  type DbsPaylahParserOptions,
  type IngestionStoragePorts,
  type ParsedTransaction,
  type ParseResult,
  type ProviderParser,
  type RawMessage,
  type SourceAdapter,
  type SyncCheckpoint,
  type SyncReport,
} from '../index';

describe('ingestion network allowlist', () => {
  it('accepts allowlisted Google OAuth and Gmail API HTTPS URLs', () => {
    expect(
      isAllowedNetworkHost('https://accounts.google.com/o/oauth2/v2/auth'),
    ).toBe(true);
    expect(
      isAllowedNetworkHost(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages',
      ),
    ).toBe(true);
    expect(
      isAllowedNetworkHost('https://www.googleapis.com/oauth2/v4/token'),
    ).toBe(true);
  });

  it('rejects non-HTTPS, spoofed, non-allowlisted, and invalid URLs', () => {
    expect(isAllowedNetworkHost('http://gmail.googleapis.com')).toBe(false);
    expect(isAllowedNetworkHost('https://evil-googleapis.com')).toBe(false);
    expect(isAllowedNetworkHost('https://googleapis.com.evil.com')).toBe(false);
    expect(isAllowedNetworkHost('https://example.com')).toBe(false);
    expect(isAllowedNetworkHost('')).toBe(false);
    expect(isAllowedNetworkHost('not-a-valid-url')).toBe(false);
  });
});

describe('ingestion provider contracts', () => {
  it('supports canonical SourceAdapter and ProviderParser interfaces', async () => {
    const rawMessage: RawMessage = {
      sourceId: 'gmail',
      sourceMessageId: 'synth-msg-001',
      receivedAt: '2026-12-13T10:00:00.000Z',
      from: 'paylah.alert@example.com',
      subject: 'PayLah! payment receipt',
      bodyText: 'You paid SGD 12.50 to Kopitiam Example',
    };

    const checkpoint: SyncCheckpoint = {
      sourceId: 'gmail',
      cursor: '1001',
      updatedAt: '2026-12-13T10:00:00.000Z',
    };

    const adapter: SourceAdapter = {
      id: 'gmail',
      async fetchSince(cp) {
        return {
          messages: [rawMessage],
          next: cp ?? checkpoint,
        };
      },
    };

    const expectedTxn: ParsedTransaction = {
      providerId: 'dbs-paylah',
      providerRef: 'SYNTH-REF-0001',
      kind: 'merchant_payment',
      amountMinor: 1250,
      currency: 'SGD',
      counterparty: 'Kopitiam Example',
      occurredAt: '2026-12-13T10:00:00.000Z',
      parserVersion: 'dbs-paylah@1.0.0',
    };

    const parser: ProviderParser = {
      id: 'dbs-paylah',
      matches(msg) {
        return msg.from.endsWith('@example.com');
      },
      parse(msg): ParseResult {
        if (!msg.bodyText) {
          return { status: 'review', reason: 'EMPTY_BODY' };
        }
        return { status: 'ok', txn: expectedTxn };
      },
    };

    const controller = new AbortController();
    const fetched = await adapter.fetchSince(null, controller.signal);
    expect(fetched.messages).toHaveLength(1);
    expect(fetched.next.cursor).toBe('1001');
    expect(parser.matches(rawMessage)).toBe(true);
    expect(parser.parse(rawMessage)).toEqual({
      status: 'ok',
      txn: expectedTxn,
    });
  });

  it('re-exports M2 framework and M3 DBS PayLah parser exports from src/ingestion/index.ts', () => {
    expect(typeof FakeSourceAdapter).toBe('function');
    expect(typeof ProviderParserRegistry).toBe('function');
    expect(typeof SyncOrchestrator).toBe('function');
    expect(typeof SourceAdapterError).toBe('function');
    expect(typeof DbsPaylahParser).toBe('function');
    expect(typeof parsePaylahTimestampToUtc).toBe('function');
    expect(DBS_PAYLAH_PROVIDER_ID).toBe('dbs-paylah');
    expect(DBS_PAYLAH_PARSER_VERSION).toBe('dbs-paylah@1.0.0');
    expect(classifySourceError(new SourceAdapterError('AUTH_REQUIRED'))).toBe(
      'AUTH_REQUIRED',
    );
    expect(parsePaylahTimestampToUtc('01 Jan 2026 12:30 SGT')).toBe(
      '2026-01-01T04:30:00.000Z',
    );

    const optionsTypeCheck: DbsPaylahParserOptions = {
      allowSyntheticSenders: false,
    };
    const parserInstance = new DbsPaylahParser(optionsTypeCheck);
    expect(parserInstance.id).toBe('dbs-paylah');

    const portsTypeCheck: IngestionStoragePorts | null = null;
    const reportTypeCheck: SyncReport | null = null;
    expect(portsTypeCheck).toBeNull();
    expect(reportTypeCheck).toBeNull();
  });
});
