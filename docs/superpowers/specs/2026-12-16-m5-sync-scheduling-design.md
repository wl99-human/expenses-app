# M5 Design Spec: Sync Scheduling & Background Refresh (`BGTaskScheduler`)

- **Date:** 2026-12-16
- **Milestone:** M5 (`Sync Scheduling & Background Refresh`)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch Base:** `feat/m4-gmail-ingestion` (`d8b7104`)
- **ADRs & Criteria:** [ADR 0002](../../adr/0002-on-device-gmail-ingestion.md), [ADR 0005](../../adr/0005-keychain-accessibility-and-backup.md), [ADR 0006](../../adr/0006-two-axis-pluggable-provider-model.md), `AC-03`, `AC-04`, `AC-15`, `AC-16`, `AC-18`

---

## 1. Goal & Locked Architecture Decisions

Wire foreground (`app_open`, `pull_to_refresh`, `manual_retry`) and iOS background (`expo-background-task` / `BGTaskScheduler`) sync triggers cleanly into `SyncOrchestrator`, while exposing sanitized **Settings** sync status (`AC-15`) and a lazy, zero-PII background wake entrypoint:

1. **Foreground Trigger Cooldown (`AC-03`):**
   - `app_open` auto-sync enforces a configurable `60_000ms` (60s) cooldown relative to `lastSuccessAt` **only when** `sync_state.status === 'idle'`, skipping redundant Gmail calls on quick app switches.
   - `pull_to_refresh`, `manual_retry`, and `background` always bypass the cooldown, and `app_open` bypasses cooldown if `status` is `'error'` or `'auth_required'` or `lastSuccessAt` is missing/invalid.
   - All triggers share `SyncOrchestrator`'s per-`sourceId` mutex and register a single active `AbortController` so `disconnectAndWipe()` can abort in-flight syncs immediately (`AC-16`).
2. **Background Execution & iOS `BGTaskScheduler` (`AC-04`):**
   - Minimum interval defaults to `15` minutes (`MIN_BACKGROUND_INTERVAL_MINUTES = 15`), rejecting values `< 15` or non-integers (`RangeError`).
   - Background timeout budget is `20_000ms` (20s), plus `BackgroundTask.addExpirationListener(() => controller.abort())` cleaned up in `finally`; foreground triggers default to `60_000ms`.
   - Background task result mapping:
     - Returns `BackgroundTaskResult.Success` (`1`) for `completed`, `already_running`, `skipped_unauthenticated`, `skipped_cooldown`, and `auth_required` (re-auth requires user interaction, so retrying overnight wastes battery).
     - Returns `BackgroundTaskResult.Failed` (`2`) for transient sync failures (`RATE_LIMITED`, `NETWORK_OFFLINE`, `SYNC_ABORTED`, `SYNC_FAILED`) or uncaught exceptions.
3. **Settings Status Presenter & Root Task Wiring (`AC-04`, `AC-15`):**
   - `buildSyncStatusSummary()` converts persisted `SyncStateRecordPort | null` + optional `BackgroundAvailability` into sanitized Settings copy with zero raw tokens, emails, merchants, amounts, or stack traces.
   - `defineBackgroundGmailSyncTask()` registers `com.wl99human.expensesapp.gmail-sync` at module scope in root [index.ts](../../../index.ts). When unauthenticated (`getConnectedAccountEmail() === null`), background wakes no-op before opening SQLCipher or issuing any network call; when authenticated, they open SQLCipher via `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, run incremental sync, and close the DB handle in `finally`.

---

## 2. Module Specifications

### 2.1 `src/ingestion/syncStatus.ts` (`M5-T01`)

- **Types:**
  - `BackgroundAvailability = 'available' | 'restricted' | 'unknown'`
  - `SyncStatusSummary`:
    - `sourceId: string`
    - `status: SyncStateStatusPort`
    - `lastSyncAt: string | null`
    - `lastSuccessAt: string | null`
    - `hasCheckpoint: boolean`
    - `needsReconnect: boolean` (`status === 'auth_required'`)
    - `canRetry: boolean` (`status !== 'syncing'`)
    - `sanitizedErrorCode: SourceErrorCode | null`
    - `userMessage: string`
    - `backgroundAvailability: BackgroundAvailability`
- **Functions:**
  - `isKnownSourceErrorCode(code: string | null | undefined): code is SourceErrorCode`
  - `getSanitizedSyncMessage(status: SyncStateStatusPort, errorCode: SourceErrorCode | null): string`: maps `'syncing'`, `'auth_required'`, `'idle'`, and bounded `SourceErrorCode` values (`AUTH_REQUIRED`, `CHECKPOINT_EXPIRED`, `RATE_LIMITED`, `NETWORK_OFFLINE`, `SYNC_ABORTED`, `SYNC_FAILED`) to concise, user-safe messages. Unknown raw error strings collapse cleanly to `'SYNC_FAILED'`.
  - `buildSyncStatusSummary(state: SyncStateRecordPort | null, options?: BuildSyncStatusSummaryOptions): SyncStatusSummary`.

### 2.2 `src/ingestion/syncCoordinator.ts` (`M5-T02`)

- **Constants:**
  - `DEFAULT_APP_OPEN_COOLDOWN_MS = 60_000 as const`
  - `DEFAULT_FOREGROUND_TIMEOUT_MS = 60_000 as const`
  - `DEFAULT_BACKGROUND_TIMEOUT_MS = 20_000 as const`
- **Ports & Contracts:**
  - `SyncTriggerReason = 'app_open' | 'pull_to_refresh' | 'manual_retry' | 'background'`
  - `SyncExecutor`: `{ sync(adapter: SourceAdapter, options?: SyncRunOptions): Promise<SyncReport> }` (satisfied by `SyncOrchestrator`)
  - `SyncCoordinatorOutcome`:
    - `{ readonly kind: 'executed'; readonly trigger: SyncTriggerReason; readonly report: SyncReport }`
    - `{ readonly kind: 'skipped_cooldown'; readonly trigger: 'app_open'; readonly nextEligibleAt: string }`
    - `{ readonly kind: 'skipped_unauthenticated'; readonly trigger: SyncTriggerReason }`
- **Class `SyncCoordinator`:**
  - Constructor dependencies: `{ adapter, orchestrator, syncState, isAuthenticated, appOpenCooldownMs?, foregroundTimeoutMs?, backgroundTimeoutMs?, maxPages?, nowMs? }`.
  - `triggerSync(trigger, options?: { signal?, maxPages? }): Promise<SyncCoordinatorOutcome>`:
    1. If `!(await isAuthenticated())` -> `{ kind: 'skipped_unauthenticated', trigger }`.
    2. If `trigger === 'app_open'` -> inspect `syncState.getBySourceId(adapter.id)`; if `status === 'idle'` and `lastSuccessAt` parses to finite epoch ms where `nowMs() - lastSuccessMs < appOpenCooldownMs`, return `{ kind: 'skipped_cooldown', trigger: 'app_open', nextEligibleAt }`.
    3. Create internal `AbortController`, link external `options?.signal` (if already aborted, abort immediately; otherwise attach `{ once: true }` listener), arm timeout timer (`backgroundTimeoutMs` for `'background'`, `foregroundTimeoutMs` for foreground triggers, when timeoutMs > 0), store in `activeControllers` set.
    4. Execute `await orchestrator.sync(adapter, { signal: controller.signal, maxPages })`; in `finally`, clear timer, detach external abort listener, and remove controller from `activeControllers`.
  - Convenience methods: `onAppOpen(opts?)`, `onPullToRefresh(opts?)`, `onManualRetry(opts?)`, `onBackgroundTask(opts?)`.
  - `abortActiveSync(): number`: aborts all tracked `activeControllers` and returns count aborted (used by `disconnectAndWipe()`).
  - `getStatusSummary(backgroundAvailability?)`: reads `syncState.getBySourceId(adapter.id)` and delegates to `buildSyncStatusSummary()`.

### 2.3 `src/ingestion/backgroundSync.ts` (`M5-T03`)

- **Constants:**
  - `GMAIL_BACKGROUND_SYNC_TASK = 'com.wl99human.expensesapp.gmail-sync' as const`
  - `MIN_BACKGROUND_INTERVAL_MINUTES = 15 as const`
  - `DEFAULT_BACKGROUND_INTERVAL_MINUTES = 15 as const`
  - `BACKGROUND_TASK_RESULT_SUCCESS = 1 as const`
  - `BACKGROUND_TASK_RESULT_FAILED = 2 as const`
- **Lazy Native Ports:**
  - `BackgroundTaskModulePort`: `getStatusAsync()`, `registerTaskAsync(taskName, options?)`, `unregisterTaskAsync(taskName)`, `addExpirationListener(listener)`. Default `createExpoBackgroundTaskPort()` lazy-requires `'expo-background-task'` inside the factory (zero top-level native side effects in Node-env tests).
  - `TaskManagerModulePort`: `defineTask(taskName, executor)`, `isTaskDefined(taskName)`, `isTaskRegisteredAsync(taskName)`. Default `createExpoTaskManagerPort()` lazy-requires `'expo-task-manager'` inside the factory.
- **Mapping & Scheduler:**
  - `mapSyncOutcomeToBackgroundResult(outcome: SyncCoordinatorOutcome): 1 | 2`: `Success (1)` for `skipped_*`, `completed`, `already_running`, `auth_required`; `Failed (2)` for `error`.
  - `BackgroundSyncScheduler`:
    - `defineTask(runSync: BackgroundSyncExecutor): boolean`: idempotent via `taskManager.isTaskDefined(taskName)`. Task executor creates per-execution `AbortController`, subscribes `backgroundTask.addExpirationListener(() => controller.abort())`, invokes `await runSync(controller.signal)`, maps via `mapSyncOutcomeToBackgroundResult`, catches any thrown error -> `Failed (2)`, and removes the expiration listener in `finally`.
    - `register(options?: { minimumIntervalMinutes?: number }): Promise<'registered' | 'restricted' | 'task_not_defined'>`: validates integer `>= 15` (`RangeError` otherwise), checks `taskManager.isTaskDefined(taskName)`, checks `backgroundTask.getStatusAsync()` (status `2` = Available; returns `'restricted'` otherwise), and registers `taskName` with `{ minimumInterval }`.
    - `unregister(): Promise<boolean>`: checks `isTaskRegisteredAsync(taskName)`; unregisters via `backgroundTask.unregisterTaskAsync(taskName)` when registered and returns `true`, else `false`.
    - `getAvailability(): Promise<BackgroundAvailability>`: maps status `2` -> `'available'`, status `1` -> `'restricted'`, errors -> `'unknown'`.

### 2.4 `src/ui/backgroundSyncRuntime.ts` & Root `index.ts` (`M5-T04`)

- Layering compliance (`eslint.config.mjs`): `src/ui/**` imports ONLY from `../ingestion` and `../persistence` (never direct `expo-sqlite`, `drizzle-orm`, or `expo-secure-store`).
- `createBackgroundGmailSyncRunner(deps?)`:
  1. Checks `(authService.getConnectedAccountEmail()) !== null`; if unauthenticated, returns `{ kind: 'skipped_unauthenticated', trigger: 'background' }` immediately without opening SQLCipher or making network calls.
  2. Opens encrypted database via `openEncryptedDatabase()` (reading 32-byte key from Keychain with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), constructs `TransactionRepository`, `ReviewRepository`, `CategoryRepository`, `SyncStateRepository`, `ProviderParserRegistry` with `[new DbsPaylahParser()]`, `GmailSourceAdapter`, `SyncOrchestrator`, and `SyncCoordinator`.
  3. Calls `await coordinator.onBackgroundTask({ signal })`.
  4. In `finally`, closes `sqliteDb.closeAsync()` safely even if closing throws.
- `defineBackgroundGmailSyncTask(options?)`: instantiates `BackgroundSyncScheduler` and defines `GMAIL_BACKGROUND_SYNC_TASK` calling `createBackgroundGmailSyncRunner()`.
- Root [index.ts](../../../index.ts): invokes `defineBackgroundGmailSyncTask()` before `registerRootComponent(App)`.
