import {
  BackgroundSyncScheduler,
  DbsPaylahParser,
  GmailAuthService,
  GmailSourceAdapter,
  ProviderParserRegistry,
  SyncCoordinator,
  SyncOrchestrator,
  type BackgroundSyncExecutor,
  type BackgroundSyncSchedulerOptions,
  type GmailFetchImpl,
  type GmailTokenProvider,
  type SyncCoordinatorOutcome,
} from '../ingestion';
import type * as PersistenceModule from '../persistence';

type PersistenceNamespace = typeof PersistenceModule;

function loadPersistence(): PersistenceNamespace {
  // Lazy-require keeps expo-sqlite/drizzle-orm out of cold module load and UI tests.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('../persistence') as PersistenceNamespace;
}

export type BackgroundGmailAuthPort = GmailTokenProvider &
  Pick<GmailAuthService, 'getConnectedAccountEmail'>;

export interface BackgroundGmailSyncRunnerDeps {
  readonly authService?: BackgroundGmailAuthPort | undefined;
  readonly openDb?:
    | (() => Promise<PersistenceModule.EncryptedDatabaseHandle>)
    | undefined;
  readonly fetchImpl?: GmailFetchImpl | undefined;
  readonly allowSyntheticSenders?: boolean | undefined;
  readonly backgroundTimeoutMs?: number | undefined;
  readonly maxPages?: number | undefined;
  readonly now?: (() => string) | undefined;
  readonly nowMs?: (() => number) | undefined;
}

export interface DefineBackgroundGmailSyncTaskOptions {
  readonly scheduler?: BackgroundSyncScheduler | undefined;
  readonly schedulerOptions?: BackgroundSyncSchedulerOptions | undefined;
  readonly runSync?: BackgroundSyncExecutor | undefined;
  readonly runnerDeps?: BackgroundGmailSyncRunnerDeps | undefined;
}

/**
 * Builds the on-device background Gmail sync executor.
 * Exits before loading persistence or opening SQLCipher when unauthenticated.
 */
export function createBackgroundGmailSyncRunner(
  deps: BackgroundGmailSyncRunnerDeps = {},
): BackgroundSyncExecutor {
  return async (signal: AbortSignal): Promise<SyncCoordinatorOutcome> => {
    const authService = deps.authService ?? new GmailAuthService();
    const accountEmail = await authService.getConnectedAccountEmail();
    if (accountEmail === null) {
      return {
        kind: 'skipped_unauthenticated',
        trigger: 'background',
      };
    }

    const persistence = loadPersistence();
    const openDb = deps.openDb ?? (() => persistence.openEncryptedDatabase());
    const handle = await openDb();
    try {
      const transactions = new persistence.TransactionRepository(handle.db);
      const reviews = new persistence.ReviewRepository(handle.db);
      const categories = new persistence.CategoryRepository(handle.db);
      const syncState = new persistence.SyncStateRepository(handle.db);
      categories.seedDefaults(deps.now?.());

      const parsers = new ProviderParserRegistry([
        new DbsPaylahParser({
          allowSyntheticSenders: deps.allowSyntheticSenders,
        }),
      ]);
      const adapter = new GmailSourceAdapter({
        tokenProvider: authService,
        fetchImpl: deps.fetchImpl,
        allowSyntheticSenders: deps.allowSyntheticSenders,
        now: deps.now,
      });
      const orchestrator = new SyncOrchestrator({
        parsers,
        storage: { transactions, reviews, categories, syncState },
        now: deps.now,
      });
      const coordinator = new SyncCoordinator({
        adapter,
        orchestrator,
        syncState,
        isAuthenticated: () => true,
        backgroundTimeoutMs: deps.backgroundTimeoutMs,
        maxPages: deps.maxPages,
        nowMs: deps.nowMs,
      });

      return await coordinator.onBackgroundTask({ signal });
    } finally {
      try {
        await handle.sqliteDb.closeAsync();
      } catch {
        // Best-effort SQLite handle close on background task completion.
      }
    }
  };
}

/**
 * Idempotently defines the iOS BGTaskScheduler Gmail sync task at module scope.
 */
export function defineBackgroundGmailSyncTask(
  options: DefineBackgroundGmailSyncTaskOptions = {},
): boolean {
  const scheduler =
    options.scheduler ?? new BackgroundSyncScheduler(options.schedulerOptions);
  const runSync =
    options.runSync ?? createBackgroundGmailSyncRunner(options.runnerDeps);
  return scheduler.defineTask(runSync);
}
