# M7 Design Spec: Hardening, Maestro E2E & MVP Release

- **Date:** 2026-12-18
- **Milestone:** M7 (`Hardening, Maestro E2E & MVP Release`)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch Base:** `feat/m6-mvp-ui` (`5024f83`)
- **ADRs & Criteria:** [ADR 0007](../../adr/0007-testing-mode-oauth-distribution.md), [ADR 0008](../../adr/0008-strict-quality-gates.md), [test-e2e-maestro](../../../skills/test-e2e-maestro/SKILL.md), [acceptance-validation](../../../skills/acceptance-validation/SKILL.md), [privacy-verification](../../../skills/privacy-verification/SKILL.md), `AC-01`–`AC-20`

---

## 1. Goal & Locked M7 Decisions

Complete MVP hardening, deterministic Maestro iOS E2E coverage, CI automation, and the signed release verification package across `AC-01`–`AC-20`:

1. **Code & E2E Hardening (`M7-T01`):**
   - **Dynamic Active-SGT-Month Synthetic Fixtures (`src/ui/e2eSyntheticFixtures.ts`, `src/ui/appRuntime.ts`):**
     - `createE2EInitialBatchMessages(yearMonth = '2026-12')` and `createE2ERefreshBatchMessages(yearMonth = '2026-12')` accept a validated `YYYY-MM` string and anchor their 6 initial + 1 refresh PayLah! receipts on days `11`–`16` of that month (safe in all calendar months) with synchronized UTC ISO timestamps (`YYYY-MM-DD`).
     - `appRuntime.ts` passes `formatCurrentSgtYearMonth(nowMs())` when enqueueing E2E synthetic batches so `EXPO_PUBLIC_E2E_FAKE_GMAIL=1` runs in any current calendar month without empty-month mismatches in Maestro.
   - **M6 Minor #1 (`src/ui/App.tsx`):** Revert `activeYearMonthRef.current` back to `snapshot.yearMonth` inside `catch` if `effectiveRuntime.loadMonthSnapshot(nextMonth)` throws during month switching.
   - **M6 Minor #2 (`src/ui/screens/ExpenseListScreen.tsx`):** Set `isInitialSync = isSyncing || (snapshot.syncStatus.lastSuccessAt === null && snapshot.syncStatus.status !== 'error' && snapshot.syncStatus.status !== 'auth_required')` so failed initial syncs never display `"Syncing initial receipts…"` indefinitely.

2. **Maestro 5-Screen E2E Suite & Static Flow Validator (`M7-T02`):**
   - Five deterministic Maestro YAML flows under `.maestro/` targeting `appId: com.wl99human.expensesapp` (`clearState: true` on each flow, `extendedWaitUntil` / `assertVisible` without fixed sleeps, synthetic `@example.com` data only, referencing exact `testID` strings from `src/ui/testIds.ts`):
     - `.maestro/01-onboarding.yaml` (`AC-01`, `AC-02`)
     - `.maestro/02-expense-list-totals.yaml` (`AC-03`, `AC-05`–`AC-08`, `AC-13`)
     - `.maestro/03-expense-detail-edit.yaml` (`AC-12`, `AC-14`)
     - `.maestro/04-needs-review.yaml` (`AC-10`, `AC-11`)
     - `.maestro/05-settings-wipe.yaml` (`AC-15`, `AC-16`)
   - Static integrity script `scripts/validate-maestro-flows.mjs` + unit tests `scripts/__tests__/maestro-flows.test.mjs` verifying all 5 required files exist, contain `appId: com.wl99human.expensesapp` + `clearState: true`, avoid `sleep` / arbitrary waits, disallow real email addresses, and verify every `id:` selector resolves against `src/ui/testIds.ts` (including dynamic prefixes `expense-row-*` / `review-row-*` / `detail-category-*` / `review-category-*` / `review-kind-*`).

3. **EAS Isolation, `privacy-lint` Guard & macOS CI Workflow (`M7-T03`):**
   - `eas.json`: add `e2e-simulator` extending `development-simulator` with `env: { "EXPO_PUBLIC_E2E_FAKE_GMAIL": "1" }`; keep `preview` and `production` strictly free of `EXPO_PUBLIC_E2E_FAKE_GMAIL`.
   - `scripts/privacy-lint.mjs` (Check #7) + `scripts/__tests__/privacy-lint.test.mjs`: fail if `eas.json` `preview` or `production` build profiles define `EXPO_PUBLIC_E2E_FAKE_GMAIL`.
   - `.github/workflows/maestro-e2e.yml`: `macos-15` runner executing nightly cron (`0 3 * * *`), `workflow_dispatch`, and release PRs targeting `main` (label `release` or head ref `release/**`), running prebuild/build with `EXPO_PUBLIC_E2E_FAKE_GMAIL=1`, running `.maestro/`, and uploading `.maestro/artifacts` logs/screenshots.
   - `package.json` (`"validate:maestro": "node scripts/validate-maestro-flows.mjs"`) & `.github/workflows/app-ci.yml` running `npm run validate:maestro`.

4. **MVP Release Package (`M7-T04`):**
   - `docs/release/AC-TRACEABILITY.md`: full `AC-01`–`AC-20` matrix mapping unit/integration tests, RNTL suites, `.maestro/*.yaml` flows, CI checks, and signed manual device verification records (`AC-02` live OAuth consent in Testing mode, `AC-04` locked `BGTaskScheduler` wake, `AC-17` physical SQLCipher binary file header check).
   - `docs/release/PRIVACY-AUDIT-M7.md`: completed 8-pillar audit covering all 24 checklist items in [privacy-checklist.md](../../../skills/privacy-verification/references/privacy-checklist.md).
   - `docs/release/MVP-RELEASE-RUNBOOK.md`: Google Cloud OAuth Testing-mode (`<= 100` test users) checklist, `GOOGLE_IOS_URL_SCHEME`, `EAS_PROJECT_ID`, `eas build --profile preview --platform ios`, and Human PO manual device sign-off procedure.
