# Handoff: M5 — ingestion-engineer to code-reviewer

- **Date:** 2026-12-16
- **Milestone / Task:** M5 (`M5-T01`–`M5-T04` — Stage 3 Implementation)
- **Stage Transition:** Implement -> Verify
- **Branch & Head Commit:** `feat/m5-sync-scheduling` @ `df4dc9b`
- **Acceptance Criteria Covered:** AC-03, AC-04, AC-15, AC-16, AC-18

## Summary of Completed Work

- Implemented sanitized Settings sync status presenter (`src/ingestion/syncStatus.ts`): `isKnownSourceErrorCode()`, `getSanitizedSyncMessage()`, and `buildSyncStatusSummary()` collapsing arbitrary strings to `'SYNC_FAILED'` and never exposing raw tokens, PII, or stack traces (`AC-15`).
- Implemented `SyncCoordinator` (`src/ingestion/syncCoordinator.ts`): unauthenticated early skip, configurable `60_000ms` `app_open` cooldown when `'idle'` (bypassed on `pull_to_refresh`, `manual_retry`, `background`, or error states), `20_000ms` background / `60_000ms` foreground `AbortController` budgets, external signal forwarding, and `abortActiveSync()` for `disconnectAndWipe()` (`AC-03`, `AC-04`, `AC-16`).
- Implemented lazy `BackgroundSyncScheduler` (`src/ingestion/backgroundSync.ts`): lazy-loads `expo-background-task` & `expo-task-manager` inside default port factories, enforces integer `minimumInterval >= 15` minutes, hooks iOS `addExpirationListener(() => controller.abort())` cleaned up in `finally`, maps `Success (1)` / `Failed (2)` cleanly, and supports `unregister()` (`AC-04`, `AC-16`).
- Exported all M5 public APIs in `src/ingestion/index.ts`, added `createBackgroundGmailSyncRunner()` & `defineBackgroundGmailSyncTask()` in `src/ui/backgroundSyncRuntime.ts` importing ONLY `../ingestion` and `../persistence` (unauthenticated cold-boot no-op, lazy SQLCipher open via `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, incremental sync, close DB in `finally`), exported from `src/ui/index.ts`, and wired `defineBackgroundGmailSyncTask()` in root [index.ts](../../index.ts) before `registerRootComponent(App)` (`AC-04`, `AC-18`).

## Committed Files

- `src/ingestion/syncStatus.ts`, `src/ingestion/__tests__/syncStatus.test.ts`
- `src/ingestion/syncCoordinator.ts`, `src/ingestion/__tests__/syncCoordinator.test.ts`
- `src/ingestion/backgroundSync.ts`, `src/ingestion/__tests__/backgroundSync.test.ts`
- `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`
- `src/ui/backgroundSyncRuntime.ts`, `src/ui/index.ts`, `src/ui/__tests__/backgroundSyncRuntime.test.ts`, `index.ts`

## Known Risks, Assumptions & Open Questions

- iOS real-device opportunistic `BGTaskScheduler` trigger timing and post-reboot Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` access are verified via port/SQLCipher integration in M5 and deferred for manual dev-build validation in M7.

## TDD & Verification Evidence

- **TDD Red Evidence:**
  - `M5-T01` (`syncStatus.test.ts`): `Cannot find module '../syncStatus' from 'src/ingestion/__tests__/syncStatus.test.ts'`
  - `M5-T02` (`syncCoordinator.test.ts`): `Cannot find module '../syncCoordinator' from 'src/ingestion/__tests__/syncCoordinator.test.ts'`
  - `M5-T03` (`backgroundSync.test.ts`): `Cannot find module '../backgroundSync' from 'src/ingestion/__tests__/backgroundSync.test.ts'`
  - `M5-T04` (`backgroundSyncRuntime.test.ts` & `index.test.ts`): `Cannot find module '../backgroundSyncRuntime'` & `Expected 60000 Received undefined`
  - Stage 4 review fix (`syncCoordinator.test.ts`): `TypeError: coordinator.getStatusSummary is not a function`
- **Checks Run:** `npm run typecheck` (0 errors), `npm run lint` (0 errors), `npm run test:coverage` (33/33 suites, 209/209 tests; `domain: 100%`, `ingestion: 100%`, `ui: 100%` Stmts/Branch/Funcs/Lines; overall: `99.52%` lines), `npm run test:scripts` (10/10), `npm run privacy-lint` (171 files, 0 errors), `npm run validate:docs` (76 markdown, 427 links), `gitleaks detect --source . --verbose` (138 commits, 0 leaks).
- **Git Working Tree:** Clean after handoff commit

## Receiving Agent Next Steps

1. `m5-reviewer`: Execute two-axis Standards & Spec review on `git diff feat/m4-gmail-ingestion..HEAD` against `docs/PLAN.md` M5, `ADR-0002`, `ADR-0005`, `dev-gmail-ingestion/SKILL.md`, and `AC-03`, `AC-04`, `AC-15`, `AC-16`, `AC-18`.
2. `m5-privacy`: Execute full privacy audit of `syncStatus.ts`, `syncCoordinator.ts`, `backgroundSync.ts`, `backgroundSyncRuntime.ts`, root `index.ts`, tests, and docs (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, unauthenticated no-op, sanitized errors, `privacy-lint`, `validate:docs`, `expo config`, `gitleaks`).

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` (`m5-reviewer`) & `privacy-auditor` (`m5-privacy`)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-16 @ `058d077`
- **Findings Summary:** 0 Blockers, 0 Majors, 0 Minors (re-verified on board #95 and #96 after `SyncCoordinator.getStatusSummary()` fix).
