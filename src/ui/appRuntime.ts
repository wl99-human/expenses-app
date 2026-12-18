import {
  DEFAULT_CURRENCY,
  normalizeCurrency,
  parseMajorToMinor,
} from '../domain';
import {
  BackgroundSyncScheduler,
  buildSyncStatusSummary,
  DbsPaylahParser,
  FakeSourceAdapter,
  GMAIL_OAUTH_KEYCHAIN_ITEM,
  GMAIL_SOURCE_ID,
  GmailAuthService,
  GmailSourceAdapter,
  MIN_BACKGROUND_INTERVAL_MINUTES,
  ProviderParserRegistry,
  SyncCoordinator,
  SyncOrchestrator,
  type BackgroundAvailability,
  type GmailFetchImpl,
  type GmailSignInOutcome,
  type GoogleSigninSdkPort,
  type OAuthSecureStorePort,
  type SourceAdapter,
  type SyncCoordinatorOutcome,
  type SyncTriggerReason,
} from '../ingestion';
import type * as PersistenceModule from '../persistence';
import {
  createE2EInitialBatchMessages,
  createE2ERefreshBatchMessages,
} from './e2eSyntheticFixtures';
import { formatCurrentSgtYearMonth, SGT_OFFSET_MINUTES } from './formatters';
import type {
  AppRuntime,
  BootstrapSnapshot,
  ExpenseEditInput,
  ExpenseListSnapshot,
  OnboardingSignInResult,
  ResolveReviewInput,
} from './types';

type PersistenceNamespace = typeof PersistenceModule;

const E2E_SYNTHETIC_ACCOUNT_EMAIL = 'alex.tan@example.com' as const;
const MANUAL_REVIEW_PARSER_VERSION = 'manual-review@1.0.0' as const;
const MANUAL_REVIEW_PROVIDER_ID = 'manual-review' as const;

export type AppGmailAuthPort = Pick<
  GmailAuthService,
  | 'configure'
  | 'signIn'
  | 'getAccessToken'
  | 'refreshAccessToken'
  | 'getConnectedAccountEmail'
  | 'revokeAndSignOut'
>;

export interface CreateAppRuntimeOptions {
  readonly e2eFakeGmail?: boolean | undefined;
  readonly openDb?:
    | (() => Promise<PersistenceModule.EncryptedDatabaseHandle>)
    | undefined;
  readonly secureStore?: OAuthSecureStorePort | undefined;
  readonly authService?: AppGmailAuthPort | undefined;
  readonly sdk?: GoogleSigninSdkPort | undefined;
  readonly fetchImpl?: GmailFetchImpl | undefined;
  readonly scheduler?: BackgroundSyncScheduler | undefined;
  readonly deleteDatabase?: PersistenceModule.DeleteDatabaseFn | undefined;
  readonly now?: (() => string) | undefined;
  readonly nowMs?: (() => number) | undefined;
  readonly generateId?: (() => string) | undefined;
}

interface InitializedContext {
  readonly handle: PersistenceModule.EncryptedDatabaseHandle;
  readonly txRepo: PersistenceModule.TransactionRepository;
  readonly revRepo: PersistenceModule.ReviewRepository;
  readonly catRepo: PersistenceModule.CategoryRepository;
  readonly syncStateRepo: PersistenceModule.SyncStateRepository;
  readonly adapter: SourceAdapter;
  readonly fakeAdapter: FakeSourceAdapter | null;
  readonly orchestrator: SyncOrchestrator;
  readonly coordinator: SyncCoordinator;
}

type SignInFailureStatus =
  | 'cancelled'
  | 'access_denied'
  | 'scope_missing'
  | 'error';

type InternalSignInResult =
  | { readonly status: 'authenticated'; readonly accountEmail: string }
  | { readonly status: SignInFailureStatus; readonly message: string };

function loadPersistence(): PersistenceNamespace {
  // Lazy-require keeps expo-sqlite/drizzle-orm out of cold module load and UI tests.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../persistence') as PersistenceNamespace;
}

function defaultNow(): string {
  return new Date().toISOString();
}

function defaultNowMs(): number {
  return Date.now();
}

function defaultGenerateId(): string {
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function mapFailureMessage(status: SignInFailureStatus): string {
  switch (status) {
    case 'cancelled':
      return 'Gmail sign-in was cancelled.';
    case 'access_denied':
      return 'Access denied. Confirm this account is an approved Gmail test user.';
    case 'scope_missing':
      return 'Read-only Gmail permission is required to import PayLah! receipts.';
    case 'error':
      return 'Unable to sign in to Gmail right now. Please try again.';
  }
}

function createEmptySnapshot(yearMonth: string): ExpenseListSnapshot {
  return {
    yearMonth,
    currency: DEFAULT_CURRENCY,
    monthlyTotalMinor: 0,
    transactions: [],
    categories: [],
    pendingReviewCount: 0,
    syncStatus: buildSyncStatusSummary(null, { sourceId: GMAIL_SOURCE_ID }),
  };
}

function validateAndParseReviewInput(input: ResolveReviewInput): {
  readonly amountMinor: number;
  readonly currency: string;
  readonly counterparty: string;
  readonly occurredAt: string;
} {
  let normalizedCurrency: string;
  try {
    normalizedCurrency = normalizeCurrency(input.currency);
  } catch {
    throw new Error('Enter a valid 3-letter currency code.');
  }

  let amountMinor: number;
  try {
    amountMinor = parseMajorToMinor(input.amountInput, normalizedCurrency);
  } catch {
    throw new Error('Enter a valid positive amount.');
  }
  if (amountMinor <= 0) {
    throw new Error('Enter a valid positive amount.');
  }

  const counterparty = input.counterparty.trim();
  if (counterparty.length === 0) {
    throw new Error('Enter a merchant or counterparty name.');
  }

  const parsedMs = Date.parse(input.occurredAt);
  if (!Number.isFinite(parsedMs)) {
    throw new Error('Enter a valid date and time.');
  }

  return {
    amountMinor,
    currency: normalizedCurrency,
    counterparty,
    occurredAt: new Date(parsedMs).toISOString(),
  };
}

/**
 * Creates the on-device UI runtime bridging Expo screens, Gmail ingestion,
 * background sync scheduling, and encrypted SQLCipher persistence.
 */
export function createAppRuntime(
  options: CreateAppRuntimeOptions = {},
): AppRuntime {
  const isE2EFakeMode =
    options.e2eFakeGmail ??
    (typeof process !== 'undefined' &&
      process.env?.EXPO_PUBLIC_E2E_FAKE_GMAIL === '1');
  const now = options.now ?? defaultNow;
  const nowMs = options.nowMs ?? defaultNowMs;
  const generateId = options.generateId ?? defaultGenerateId;

  let ctx: InitializedContext | null = null;
  let initPromise: Promise<InitializedContext> | null = null;
  let cachedAuthService: AppGmailAuthPort | null = options.authService ?? null;
  let cachedScheduler: BackgroundSyncScheduler | null =
    options.scheduler ?? null;
  let e2eAccountEmail: string | null = null;
  let e2eInitialSeeded = false;
  let e2eRefreshEnqueued = false;

  const syntheticAuthPort: Pick<
    AppGmailAuthPort,
    'signIn' | 'getConnectedAccountEmail' | 'revokeAndSignOut'
  > = {
    async signIn(): Promise<GmailSignInOutcome> {
      e2eAccountEmail = E2E_SYNTHETIC_ACCOUNT_EMAIL;
      return {
        status: 'authenticated',
        accountEmail: E2E_SYNTHETIC_ACCOUNT_EMAIL,
      };
    },
    async getConnectedAccountEmail(): Promise<string | null> {
      return e2eAccountEmail;
    },
    async revokeAndSignOut(): Promise<void> {
      e2eAccountEmail = null;
    },
  };

  function getRealAuthService(): AppGmailAuthPort {
    if (cachedAuthService === null) {
      cachedAuthService = new GmailAuthService({
        sdk: options.sdk,
        secureStore: options.secureStore,
      });
    }
    return cachedAuthService;
  }

  function getAuthPort(): Pick<
    AppGmailAuthPort,
    'signIn' | 'getConnectedAccountEmail' | 'revokeAndSignOut'
  > {
    return isE2EFakeMode ? syntheticAuthPort : getRealAuthService();
  }

  function getScheduler(): BackgroundSyncScheduler | null {
    if (cachedScheduler !== null) {
      return cachedScheduler;
    }
    try {
      cachedScheduler = new BackgroundSyncScheduler();
      return cachedScheduler;
    } catch {
      return null;
    }
  }

  async function getBackgroundAvailability(): Promise<BackgroundAvailability> {
    const scheduler = getScheduler();
    if (scheduler === null) {
      return 'unknown';
    }
    try {
      return await scheduler.getAvailability();
    } catch {
      return 'unknown';
    }
  }

  async function registerBackgroundSyncBestEffort(): Promise<void> {
    const scheduler = getScheduler();
    if (scheduler === null) {
      return;
    }
    try {
      await scheduler.register({
        minimumIntervalMinutes: MIN_BACKGROUND_INTERVAL_MINUTES,
      });
    } catch {
      // Best-effort registration; BGTaskScheduler may be unavailable in tests or simulator.
    }
  }

  async function unregisterBackgroundSyncBestEffort(): Promise<void> {
    const scheduler = getScheduler();
    if (scheduler === null) {
      return;
    }
    try {
      await scheduler.unregister();
    } catch {
      // Best-effort unregister during disconnect & wipe.
    }
  }

  async function safeGetConnectedAccountEmail(): Promise<string | null> {
    try {
      return await getAuthPort().getConnectedAccountEmail();
    } catch {
      return null;
    }
  }

  function resetInternalState(): void {
    ctx = null;
    initPromise = null;
    e2eAccountEmail = null;
    e2eInitialSeeded = false;
    e2eRefreshEnqueued = false;
  }

  async function ensureInitialized(): Promise<InitializedContext> {
    if (ctx !== null) {
      return ctx;
    }
    if (initPromise !== null) {
      return initPromise;
    }

    initPromise = (async () => {
      const persistence = loadPersistence();
      const openDb =
        options.openDb ??
        (() =>
          persistence.openEncryptedDatabase({
            secureStore: options.secureStore,
          }));
      const handle = await openDb();
      try {
        const txRepo = new persistence.TransactionRepository(handle.db);
        const revRepo = new persistence.ReviewRepository(handle.db);
        const catRepo = new persistence.CategoryRepository(handle.db);
        const syncStateRepo = new persistence.SyncStateRepository(handle.db);
        catRepo.seedDefaults(now());

        const parsers = new ProviderParserRegistry([
          new DbsPaylahParser({ allowSyntheticSenders: isE2EFakeMode }),
        ]);

        const fakeAdapter = isE2EFakeMode
          ? new FakeSourceAdapter({ id: GMAIL_SOURCE_ID, now })
          : null;

        const adapter: SourceAdapter =
          fakeAdapter ??
          new GmailSourceAdapter({
            tokenProvider: getRealAuthService(),
            fetchImpl: options.fetchImpl,
            allowSyntheticSenders: isE2EFakeMode,
            now,
          });

        const orchestrator = new SyncOrchestrator({
          parsers,
          storage: {
            transactions: txRepo,
            reviews: revRepo,
            categories: catRepo,
            syncState: syncStateRepo,
          },
          now,
          generateId,
        });

        const coordinator = new SyncCoordinator({
          adapter,
          orchestrator,
          syncState: syncStateRepo,
          isAuthenticated: async () =>
            (await safeGetConnectedAccountEmail()) !== null,
          nowMs,
        });

        ctx = {
          handle,
          txRepo,
          revRepo,
          catRepo,
          syncStateRepo,
          adapter,
          fakeAdapter,
          orchestrator,
          coordinator,
        };
        return ctx;
      } catch (error) {
        try {
          await handle.sqliteDb.closeAsync();
        } catch {
          // Best-effort close on initialization error.
        }
        throw error;
      } finally {
        initPromise = null;
      }
    })();

    return initPromise;
  }

  async function buildSnapshot(
    activeCtx: InitializedContext,
    yearMonth: string,
  ): Promise<ExpenseListSnapshot> {
    const bgAvailability = await getBackgroundAvailability();
    return {
      yearMonth,
      currency: DEFAULT_CURRENCY,
      monthlyTotalMinor: activeCtx.txRepo.getMonthlySpendTotalMinor(
        yearMonth,
        DEFAULT_CURRENCY,
        SGT_OFFSET_MINUTES,
      ),
      transactions: activeCtx.txRepo.listByMonth(
        yearMonth,
        SGT_OFFSET_MINUTES,
      ),
      categories: activeCtx.catRepo.listCategories(),
      pendingReviewCount: activeCtx.revRepo.countPending(),
      syncStatus: activeCtx.coordinator.getStatusSummary(bgAvailability),
    };
  }

  async function runSignIn(): Promise<InternalSignInResult> {
    try {
      if (!isE2EFakeMode) {
        getRealAuthService().configure();
      }
      const outcome = await getAuthPort().signIn();
      if (outcome.status === 'authenticated') {
        return outcome;
      }
      return {
        status: outcome.status,
        message: mapFailureMessage(outcome.status),
      };
    } catch {
      return {
        status: 'error',
        message: mapFailureMessage('error'),
      };
    }
  }

  function seedE2EInitialBatchIfNeeded(activeCtx: InitializedContext): void {
    if (
      isE2EFakeMode &&
      !e2eInitialSeeded &&
      activeCtx.fakeAdapter !== null
    ) {
      activeCtx.fakeAdapter.enqueueMessages(
        createE2EInitialBatchMessages(formatCurrentSgtYearMonth(nowMs())),
      );
      e2eInitialSeeded = true;
    }
  }

  async function syncNow(
    trigger: SyncTriggerReason,
    yearMonth: string,
  ): Promise<{
    readonly outcome: SyncCoordinatorOutcome;
    readonly snapshot: ExpenseListSnapshot;
  }> {
    if (ctx === null && (await safeGetConnectedAccountEmail()) === null) {
      return {
        outcome: { kind: 'skipped_unauthenticated', trigger },
        snapshot: createEmptySnapshot(yearMonth),
      };
    }

    const activeCtx = await ensureInitialized();
    if (
      isE2EFakeMode &&
      trigger === 'pull_to_refresh' &&
      !e2eRefreshEnqueued &&
      activeCtx.fakeAdapter !== null
    ) {
      activeCtx.fakeAdapter.enqueueMessages(
        createE2ERefreshBatchMessages(formatCurrentSgtYearMonth(nowMs())),
      );
      e2eRefreshEnqueued = true;
    }

    const outcome = await activeCtx.coordinator.triggerSync(trigger);
    return {
      outcome,
      snapshot: await buildSnapshot(activeCtx, yearMonth),
    };
  }

  return {
    isE2EFakeMode,

    async bootstrap(): Promise<BootstrapSnapshot> {
      const currentMonth = formatCurrentSgtYearMonth(nowMs());
      const accountEmail = await safeGetConnectedAccountEmail();
      if (accountEmail === null) {
        return {
          authenticated: false,
          accountEmail: null,
          snapshot: createEmptySnapshot(currentMonth),
        };
      }

      const activeCtx = await ensureInitialized();
      return {
        authenticated: true,
        accountEmail,
        snapshot: await buildSnapshot(activeCtx, currentMonth),
      };
    },

    async connectGmail(): Promise<OnboardingSignInResult> {
      const signInResult = await runSignIn();
      if (signInResult.status !== 'authenticated') {
        return signInResult;
      }

      const activeCtx = await ensureInitialized();
      seedE2EInitialBatchIfNeeded(activeCtx);
      await activeCtx.coordinator.onPullToRefresh();
      if (!isE2EFakeMode) {
        await registerBackgroundSyncBestEffort();
      }

      const currentMonth = formatCurrentSgtYearMonth(nowMs());
      return {
        status: 'authenticated',
        accountEmail: signInResult.accountEmail,
        snapshot: await buildSnapshot(activeCtx, currentMonth),
      };
    },

    async loadMonthSnapshot(yearMonth: string): Promise<ExpenseListSnapshot> {
      const activeCtx = await ensureInitialized();
      return buildSnapshot(activeCtx, yearMonth);
    },

    syncNow,

    async reauthenticate(yearMonth: string) {
      const signInResult = await runSignIn();
      if (signInResult.status === 'authenticated') {
        const { snapshot } = await syncNow('manual_retry', yearMonth);
        return {
          status: 'authenticated' as const,
          accountEmail: signInResult.accountEmail,
          snapshot,
        };
      }

      const accountEmail = await safeGetConnectedAccountEmail();
      const snapshot =
        ctx !== null || accountEmail !== null
          ? await buildSnapshot(await ensureInitialized(), yearMonth)
          : createEmptySnapshot(yearMonth);

      return {
        status: signInResult.status,
        message: signInResult.message,
        snapshot,
        accountEmail,
      };
    },

    getAccountEmail: safeGetConnectedAccountEmail,

    async saveExpenseEdit(
      input: ExpenseEditInput,
      yearMonth: string,
    ): Promise<ExpenseListSnapshot> {
      const activeCtx = await ensureInitialized();
      const timestamp = now();
      const updated = activeCtx.txRepo.updateUserFields(
        input.transactionId,
        {
          categoryId: input.categoryId,
          note: input.note,
          isExcluded: input.isExcluded,
        },
        timestamp,
      );
      if (updated === null) {
        throw new Error('Transaction not found');
      }

      if (
        input.rememberChoice &&
        input.categoryId !== null &&
        input.categoryId.trim().length > 0
      ) {
        activeCtx.catRepo.upsertUserRule({
          id: generateId(),
          counterparty: updated.counterparty,
          categoryId: input.categoryId,
          nowIso: timestamp,
        });
      }

      return buildSnapshot(activeCtx, yearMonth);
    },

    async listPendingReviews() {
      const activeCtx = await ensureInitialized();
      return activeCtx.revRepo.listPending();
    },

    async resolveReviewItem(input: ResolveReviewInput, yearMonth: string) {
      const validated = validateAndParseReviewInput(input);
      const activeCtx = await ensureInitialized();
      const review = activeCtx.revRepo.getById(input.reviewId);
      if (review === null) {
        throw new Error('Review item not found.');
      }

      const timestamp = now();
      const inserted = activeCtx.txRepo.insertIfNew({
        id: generateId(),
        sourceId: review.sourceId,
        sourceMessageId: review.sourceMessageId,
        providerId: review.providerId ?? MANUAL_REVIEW_PROVIDER_ID,
        providerRef: null,
        kind: input.kind,
        amountMinor: validated.amountMinor,
        currency: validated.currency,
        counterparty: validated.counterparty,
        occurredAt: validated.occurredAt,
        parserVersion: MANUAL_REVIEW_PARSER_VERSION,
        categoryId: input.categoryId,
        nowIso: timestamp,
      });

      activeCtx.revRepo.markResolved(
        input.reviewId,
        inserted.transaction.id,
        timestamp,
      );

      return {
        snapshot: await buildSnapshot(activeCtx, yearMonth),
        pendingReviews: activeCtx.revRepo.listPending(),
      };
    },

    async dismissReviewItem(reviewId: string, yearMonth: string) {
      const activeCtx = await ensureInitialized();
      activeCtx.revRepo.markDismissed(reviewId, now());
      return {
        snapshot: await buildSnapshot(activeCtx, yearMonth),
        pendingReviews: activeCtx.revRepo.listPending(),
      };
    },

    async disconnectAndWipe(): Promise<void> {
      const persistence = loadPersistence();
      ctx?.coordinator.abortActiveSync();
      await persistence.disconnectAndWipe({
        pauseBackgroundTasks: () => unregisterBackgroundSyncBestEffort(),
        revokeOAuth: () => getAuthPort().revokeAndSignOut(),
        sqliteDb: ctx?.handle.sqliteDb ?? null,
        extraKeychainKeys: [GMAIL_OAUTH_KEYCHAIN_ITEM],
        secureStore: options.secureStore,
        deleteDatabase: options.deleteDatabase,
        resetInMemoryState: () => resetInternalState(),
      });
    },
  };
}
