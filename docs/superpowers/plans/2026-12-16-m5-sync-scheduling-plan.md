# M5 Implementation Plan: Sync Scheduling & Background Refresh

- **Date:** 2026-12-16
- **Milestone:** M5 (`Sync Scheduling & Background Refresh`)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Spec:** [2026-12-16-m5-sync-scheduling-design.md](../specs/2026-12-16-m5-sync-scheduling-design.md)
- **Prerequisite Handoff:** [M5-architect-to-orchestrator.md](../../handoffs/M5-architect-to-orchestrator.md) (`APPROVED`)
- **Acceptance Criteria:** `AC-03`, `AC-04`, `AC-15`, `AC-16`, `AC-18`

---

## Wave & File Ownership Matrix

| Task ID | Swarm Worker | Wave | Owned Files (Strict Disjoint) | AC Mapping |
| --- | --- | --- | --- | --- |
| `M5-T01` | `m5-status` | Wave 1 | `src/ingestion/syncStatus.ts`, `src/ingestion/__tests__/syncStatus.test.ts` | `AC-15`, `AC-18` |
| `M5-T02` | `m5-coordinator` | Wave 1 | `src/ingestion/syncCoordinator.ts`, `src/ingestion/__tests__/syncCoordinator.test.ts` | `AC-03`, `AC-04`, `AC-15`, `AC-16` |
| `M5-T03` | `m5-bgtask` | Wave 2 | `src/ingestion/backgroundSync.ts`, `src/ingestion/__tests__/backgroundSync.test.ts` | `AC-04`, `AC-15`, `AC-16` |
| `M5-T04` | `m5-bgtask` | Wave 2 | `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ui/backgroundSyncRuntime.ts`, `src/ui/index.ts`, `src/ui/__tests__/backgroundSyncRuntime.test.ts`, `index.ts` | `AC-03`, `AC-04`, `AC-15`, `AC-16`, `AC-18` |

Every production file in `src/ingestion/` must reach **100% Stmts / Branch / Funcs / Lines**, `src/ui/backgroundSyncRuntime.ts` must reach 100% lines and import zero direct SQLite/Drizzle/SecureStore packages, zero `console.*` in production files, and zero forbidden Keychain identifiers anywhere in `src/`.

---

## Atomic TDD Tasks

### Task `M5-T01`: Sanitized `SyncStatusSummary` Presenter (`m5-status`)

- **Files:** `src/ingestion/syncStatus.ts`, `src/ingestion/__tests__/syncStatus.test.ts`
- **Red:** Write failing Jest tests before `syncStatus.ts` exists covering:
  - `state === null` -> `status: 'idle'`, `hasCheckpoint: false`, `needsReconnect: false`, `canRetry: true`, `sanitizedErrorCode: null`, default `sourceId: 'gmail'`, `backgroundAvailability: 'unknown'`.
  - `'syncing'`, `'auth_required'`, and `'error'` for every `SourceErrorCode` (`AUTH_REQUIRED`, `CHECKPOINT_EXPIRED`, `RATE_LIMITED`, `NETWORK_OFFLINE`, `SYNC_ABORTED`, `SYNC_FAILED`).
  - Unknown raw `lastErrorCode` strings collapse cleanly to `'SYNC_FAILED'` so unapproved strings/PII can never leak to UI.
  - `backgroundAvailability` propagation (`'available'`, `'restricted'`, `'unknown'`).
  - Verify RED failure (`Cannot find module '../syncStatus'`).
- **Green:** Implement `src/ingestion/syncStatus.ts` cleanly with `100%` Stmts/Branch/Funcs/Lines.
- **Verify:** `npx jest src/ingestion/__tests__/syncStatus.test.ts --runInBand --coverage --collectCoverageFrom='src/ingestion/syncStatus.ts'; npm run typecheck; npm run lint; npm run privacy-lint`.
- **Commit:** `feat(sync): add sanitized Settings SyncStatusSummary presenter`.

### Task `M5-T02`: Foreground & Background `SyncCoordinator` (`m5-coordinator`)

- **Files:** `src/ingestion/syncCoordinator.ts`, `src/ingestion/__tests__/syncCoordinator.test.ts`
- **Red:** Write failing Jest tests before `syncCoordinator.ts` exists covering:
  - Unauthenticated (`isAuthenticated() === false`) -> skips immediately with `skipped_unauthenticated` without touching `orchestrator.sync()`.
  - `onAppOpen()`: enforces `60_000ms` cooldown when `status === 'idle'` and `lastSuccessAt` is within window (`skipped_cooldown` + `nextEligibleAt`); bypasses cooldown when elapsed >= `60s`, when `status` is `'error'` or `'auth_required'`, when `lastSuccessAt` is null/invalid, or for `onPullToRefresh()`, `onManualRetry()`, and `onBackgroundTask()`.
  - Per-run `AbortController`: enforces `20_000ms` timeout on `background` and `60_000ms` timeout on foreground triggers using Jest fake timers, links external `AbortSignal` cleanly (both pre-aborted and runtime abort), and tracks active controllers so `abortActiveSync()` cancels in-flight syncs (`AC-16`).
  - `getStatusSummary()` returns sanitized `SyncStatusSummary` (`status`, `hasCheckpoint`, `needsReconnect`, `userMessage`, zero PII).
  - Verify RED failure (`Cannot find module '../syncCoordinator'`).
- **Green:** Implement `src/ingestion/syncCoordinator.ts` cleanly with `100%` Stmts/Branch/Funcs/Lines.
- **Verify:** `npx jest src/ingestion/__tests__/syncCoordinator.test.ts --runInBand --coverage --collectCoverageFrom='src/ingestion/syncCoordinator.ts'; npm run typecheck; npm run lint; npm run privacy-lint`.
- **Commit:** `feat(sync): add SyncCoordinator with app-open cooldown and AbortSignal timeouts`.

### Task `M5-T03`: Lazy `BackgroundSyncScheduler` (`m5-bgtask`)

- **Files:** `src/ingestion/backgroundSync.ts`, `src/ingestion/__tests__/backgroundSync.test.ts`
- **Red:** Write failing Jest tests before `backgroundSync.ts` exists covering:
  - Lazy default native factories (`createExpoBackgroundTaskPort()`, `createExpoTaskManagerPort()`) exercised via `jest.mock` (zero top-level native side effects in Node-env).
  - `mapSyncOutcomeToBackgroundResult()`: `Success (1)` for `skipped_*`, `completed`, `already_running`, `auth_required`; `Failed (2)` for `error`.
  - `defineTask()` idempotency (`isTaskDefined`), wiring `addExpirationListener(() => controller.abort())`, removing listener in `finally`, and returning `Failed (2)` on uncaught exception.
  - `register()`: enforces integer `minimumIntervalMinutes >= 15` (`RangeError` on `14` or `15.5`), checks `isTaskDefined`, handles `Restricted` vs `Available` platform status.
  - `unregister()` & `getAvailability()`.
  - Verify RED failure (`Cannot find module '../backgroundSync'`).
- **Green:** Implement `src/ingestion/backgroundSync.ts` cleanly with `100%` Stmts/Branch/Funcs/Lines.
- **Commit:** `feat(sync): add lazy BackgroundSyncScheduler for iOS BGTaskScheduler`.

### Task `M5-T04`: Ingestion Exports, UI Background Runtime & Root Registration (`m5-bgtask`)

- **Files:** `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ui/backgroundSyncRuntime.ts`, `src/ui/index.ts`, `src/ui/__tests__/backgroundSyncRuntime.test.ts`, `index.ts`
- **Red:**
  - Add failing barrel export tests in `src/ingestion/__tests__/index.test.ts`.
  - Write failing tests in `src/ui/__tests__/backgroundSyncRuntime.test.ts` covering unauthenticated cold-boot no-op (zero DB open, zero Gmail fetch), authenticated SQLCipher background sync cycle (opening encrypted DB, running incremental Gmail sync, closing SQLite in `finally`), SQLite close-failure safety, and `defineBackgroundGmailSyncTask()` idempotent registration. Verify RED failures before implementing `backgroundSyncRuntime.ts`, `src/ui/index.ts`, `src/ingestion/index.ts`, and root `index.ts`.
- **Green:** Wire M5 exports in `src/ingestion/index.ts` & `src/ui/index.ts`, implement `src/ui/backgroundSyncRuntime.ts` importing ONLY `../ingestion` and `../persistence`, and invoke `defineBackgroundGmailSyncTask()` before `registerRootComponent(App)` in `index.ts`. Keep existing `src/ui/__tests__/App.test.tsx` green!
- **Verify:** `npm run typecheck; npm run lint; npm test -- src/ --coverage; npm run test:scripts; npm run privacy-lint`.
- **Commit:** `feat(sync): export M5 scheduler API and wire root background Gmail task`.
