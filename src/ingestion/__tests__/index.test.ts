import { describe, expect, it } from '@jest/globals';
import {
  BACKGROUND_TASK_RESULT_FAILED,
  BACKGROUND_TASK_RESULT_SUCCESS,
  BackgroundSyncScheduler,
  buildDbsPaylahGmailQuery,
  buildSyncStatusSummary,
  classifySourceError,
  createExpoBackgroundTaskPort,
  createExpoOAuthSecureStore,
  createExpoTaskManagerPort,
  DBS_PAYLAH_PARSER_VERSION,
  DBS_PAYLAH_PROVIDER_ID,
  DbsPaylahParser,
  decodeBase64UrlToUtf8,
  DEFAULT_APP_OPEN_COOLDOWN_MS,
  DEFAULT_BACKGROUND_INTERVAL_MINUTES,
  DEFAULT_BACKGROUND_TIMEOUT_MS,
  DEFAULT_FOREGROUND_TIMEOUT_MS,
  DEFAULT_INITIAL_LOOKBACK_DAYS,
  DEFAULT_MAX_MESSAGES_PER_PAGE,
  extractGmailBodyText,
  extractGmailHeader,
  FakeSourceAdapter,
  getSanitizedSyncMessage,
  GMAIL_API_BASE_URL,
  GMAIL_BACKGROUND_SYNC_TASK,
  GMAIL_KEYCHAIN_ACCESSIBILITY,
  GMAIL_OAUTH_KEYCHAIN_ITEM,
  GMAIL_READONLY_SCOPE,
  GMAIL_SOURCE_ID,
  GmailAuthService,
  GmailSourceAdapter,
  isAllowedNetworkHost,
  isKnownSourceErrorCode,
  isVerifiedDbsAlertSender,
  mapGmailMessageToRawMessage,
  mapSyncOutcomeToBackgroundResult,
  MIN_BACKGROUND_INTERVAL_MINUTES,
  parsePaylahTimestampToUtc,
  ProviderParserRegistry,
  SourceAdapterError,
  stripHtmlToPlainText,
  SyncCoordinator,
  SyncOrchestrator,
  type BackgroundAvailability,
  type BackgroundSyncExecutor,
  type BackgroundSyncSchedulerOptions,
  type BackgroundTaskModulePort,
  type BackgroundTaskRegistrationResult,
  type BackgroundTaskResultCode,
  type BackgroundTaskStatusCode,
  type BuildDbsPaylahGmailQueryOptions,
  type BuildSyncStatusSummaryOptions,
  type DbsPaylahParserOptions,
  type GmailApiMessage,
  type GmailAuthConfigureOptions,
  type GmailAuthServiceOptions,
  type GmailFetchImpl,
  type GmailHttpRequestInit,
  type GmailHttpResponse,
  type GmailMessageHeader,
  type GmailMessagePart,
  type GmailMessagePartBody,
  type GmailSignInOutcome,
  type GmailSourceAdapterOptions,
  type GmailTokenProvider,
  type GoogleSigninSdkPort,
  type IngestionStoragePorts,
  type OAuthSecureStorePort,
  type ParsedTransaction,
  type ParseResult,
  type ProviderParser,
  type RawMessage,
  type RegisterBackgroundSyncOptions,
  type SourceAdapter,
  type SyncCheckpoint,
  type SyncCoordinatorOptions,
  type SyncCoordinatorOutcome,
  type SyncCoordinatorTriggerOptions,
  type SyncExecutor,
  type SyncReport,
  type SyncStatusSummary,
  type SyncTriggerReason,
  type TaskManagerModulePort,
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

  it('re-exports M4 Gmail OAuth, MIME, and GmailSourceAdapter exports from src/ingestion/index.ts', () => {
    expect(GMAIL_READONLY_SCOPE).toBe(
      'https://www.googleapis.com/auth/gmail.readonly',
    );
    expect(GMAIL_OAUTH_KEYCHAIN_ITEM).toBe('expenses_gmail_oauth_v1');
    expect(GMAIL_KEYCHAIN_ACCESSIBILITY).toBe(
      'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY',
    );
    expect(GMAIL_SOURCE_ID).toBe('gmail');
    expect(GMAIL_API_BASE_URL).toBe(
      'https://gmail.googleapis.com/gmail/v1/users/me',
    );
    expect(DEFAULT_INITIAL_LOOKBACK_DAYS).toBe(90);
    expect(DEFAULT_MAX_MESSAGES_PER_PAGE).toBe(50);

    expect(typeof createExpoOAuthSecureStore).toBe('function');
    expect(typeof GmailAuthService).toBe('function');
    expect(typeof decodeBase64UrlToUtf8).toBe('function');
    expect(typeof stripHtmlToPlainText).toBe('function');
    expect(typeof extractGmailHeader).toBe('function');
    expect(typeof extractGmailBodyText).toBe('function');
    expect(typeof mapGmailMessageToRawMessage).toBe('function');
    expect(typeof buildDbsPaylahGmailQuery).toBe('function');
    expect(typeof isVerifiedDbsAlertSender).toBe('function');
    expect(typeof GmailSourceAdapter).toBe('function');

    expect(decodeBase64UrlToUtf8('SGVsbG8')).toBe('Hello');
    expect(stripHtmlToPlainText('<p>S$&nbsp;12.50</p>')).toBe('S$ 12.50');
    expect(
      extractGmailHeader([{ name: 'From', value: 'paylah.alert@example.com' }], 'from'),
    ).toBe('paylah.alert@example.com');
    expect(isVerifiedDbsAlertSender('paylah.alert@example.com', true)).toBe(true);
    expect(buildDbsPaylahGmailQuery({ lookbackDays: 30 })).toContain('newer_than:30d');

    const typeChecks: {
      queryOpts: BuildDbsPaylahGmailQueryOptions | null;
      apiMsg: GmailApiMessage | null;
      authCfg: GmailAuthConfigureOptions | null;
      authSvcOpts: GmailAuthServiceOptions | null;
      fetchImpl: GmailFetchImpl | null;
      httpInit: GmailHttpRequestInit | null;
      httpRes: GmailHttpResponse | null;
      hdr: GmailMessageHeader | null;
      part: GmailMessagePart | null;
      partBody: GmailMessagePartBody | null;
      signInOutcome: GmailSignInOutcome | null;
      adapterOpts: GmailSourceAdapterOptions | null;
      tokenProvider: GmailTokenProvider | null;
      sdkPort: GoogleSigninSdkPort | null;
      storePort: OAuthSecureStorePort | null;
    } = {
      queryOpts: null,
      apiMsg: null,
      authCfg: null,
      authSvcOpts: null,
      fetchImpl: null,
      httpInit: null,
      httpRes: null,
      hdr: null,
      part: null,
      partBody: null,
      signInOutcome: null,
      adapterOpts: null,
      tokenProvider: null,
      sdkPort: null,
      storePort: null,
    };
    expect(typeChecks.adapterOpts).toBeNull();
    expect(extractGmailBodyText(undefined)).toBe('');
    expect(
      mapGmailMessageToRawMessage({ id: 'm1', internalDate: '0' }).sourceId,
    ).toBe('gmail');
  });

  it('re-exports M5 SyncStatusSummary, SyncCoordinator, and BackgroundSyncScheduler exports from src/ingestion/index.ts', () => {
    expect(DEFAULT_APP_OPEN_COOLDOWN_MS).toBe(60_000);
    expect(DEFAULT_FOREGROUND_TIMEOUT_MS).toBe(60_000);
    expect(DEFAULT_BACKGROUND_TIMEOUT_MS).toBe(20_000);
    expect(GMAIL_BACKGROUND_SYNC_TASK).toBe(
      'com.wl99human.expensesapp.gmail-sync',
    );
    expect(MIN_BACKGROUND_INTERVAL_MINUTES).toBe(15);
    expect(DEFAULT_BACKGROUND_INTERVAL_MINUTES).toBe(15);
    expect(BACKGROUND_TASK_RESULT_SUCCESS).toBe(1);
    expect(BACKGROUND_TASK_RESULT_FAILED).toBe(2);

    expect(typeof isKnownSourceErrorCode).toBe('function');
    expect(typeof getSanitizedSyncMessage).toBe('function');
    expect(typeof buildSyncStatusSummary).toBe('function');
    expect(typeof SyncCoordinator).toBe('function');
    expect(typeof createExpoBackgroundTaskPort).toBe('function');
    expect(typeof createExpoTaskManagerPort).toBe('function');
    expect(typeof mapSyncOutcomeToBackgroundResult).toBe('function');
    expect(typeof BackgroundSyncScheduler).toBe('function');

    expect(isKnownSourceErrorCode('NETWORK_OFFLINE')).toBe(true);
    expect(getSanitizedSyncMessage('idle', null)).toBe('Up to date.');
    expect(buildSyncStatusSummary(null).status).toBe('idle');
    expect(
      mapSyncOutcomeToBackgroundResult({
        kind: 'skipped_unauthenticated',
        trigger: 'background',
      }),
    ).toBe(BACKGROUND_TASK_RESULT_SUCCESS);

    const m5TypeChecks: {
      availability: BackgroundAvailability | null;
      summary: SyncStatusSummary | null;
      summaryOpts: BuildSyncStatusSummaryOptions | null;
      trigger: SyncTriggerReason | null;
      executor: SyncExecutor | null;
      triggerOpts: SyncCoordinatorTriggerOptions | null;
      coordOpts: SyncCoordinatorOptions | null;
      outcome: SyncCoordinatorOutcome | null;
      resultCode: BackgroundTaskResultCode | null;
      statusCode: BackgroundTaskStatusCode | null;
      bgPort: BackgroundTaskModulePort | null;
      tmPort: TaskManagerModulePort | null;
      bgExec: BackgroundSyncExecutor | null;
      regResult: BackgroundTaskRegistrationResult | null;
      regOpts: RegisterBackgroundSyncOptions | null;
      schedOpts: BackgroundSyncSchedulerOptions | null;
    } = {
      availability: null,
      summary: null,
      summaryOpts: null,
      trigger: null,
      executor: null,
      triggerOpts: null,
      coordOpts: null,
      outcome: null,
      resultCode: null,
      statusCode: null,
      bgPort: null,
      tmPort: null,
      bgExec: null,
      regResult: null,
      regOpts: null,
      schedOpts: null,
    };
    expect(m5TypeChecks.summary).toBeNull();
  });
});
