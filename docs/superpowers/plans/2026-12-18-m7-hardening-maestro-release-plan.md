# M7 Implementation Plan: Hardening, Maestro E2E & MVP Release

- **Date:** 2026-12-18
- **Milestone:** M7 (`Hardening, Maestro E2E & MVP Release`)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Spec:** [2026-12-18-m7-hardening-maestro-release-design.md](../specs/2026-12-18-m7-hardening-maestro-release-design.md)
- **Prerequisite Handoff:** [M7-architect-to-orchestrator.md](../../handoffs/M7-architect-to-orchestrator.md) (`APPROVED`)
- **Acceptance Criteria:** `AC-01`–`AC-20`

---

## Wave & File Ownership Matrix

| Task ID | Swarm Worker | Wave | Owned Files (Strict Disjoint) | AC Mapping |
| --- | --- | --- | --- | --- |
| `M7-T01` | `m7-hardening` | Wave 1 | `src/ui/e2eSyntheticFixtures.ts`, `src/ui/__tests__/e2eSyntheticFixtures.test.ts`, `src/ui/appRuntime.ts`, `src/ui/__tests__/appRuntime.test.ts`, `src/ui/App.tsx`, `src/ui/__tests__/App.test.tsx`, `src/ui/screens/ExpenseListScreen.tsx`, `src/ui/__tests__/ExpenseListScreen.test.tsx` | `AC-01`–`AC-03`, `AC-05`–`AC-16` |
| `M7-T02` | `m7-maestro` | Wave 1 | `.maestro/01-onboarding.yaml`, `.maestro/02-expense-list-totals.yaml`, `.maestro/03-expense-detail-edit.yaml`, `.maestro/04-needs-review.yaml`, `.maestro/05-settings-wipe.yaml`, `scripts/validate-maestro-flows.mjs`, `scripts/__tests__/maestro-flows.test.mjs` | `AC-01`–`AC-03`, `AC-05`–`AC-08`, `AC-10`–`AC-16`, `AC-19` |
| `M7-T03` | `m7-ci-guard` | Wave 1 | `eas.json`, `scripts/privacy-lint.mjs`, `scripts/__tests__/privacy-lint.test.mjs`, `.github/workflows/maestro-e2e.yml`, `.github/workflows/app-ci.yml`, `package.json` | `AC-18`, `AC-19`, `AC-01`–`AC-20` |
| `M7-T04` | `m7-release-docs` | Wave 2 | `docs/release/AC-TRACEABILITY.md`, `docs/release/PRIVACY-AUDIT-M7.md`, `docs/release/MVP-RELEASE-RUNBOOK.md` | `AC-01`–`AC-20` |

All production code in `src/domain/**` & `src/ingestion/**` must stay at **100% Stmts/Branch/Funcs/Lines**, overall line coverage **>= 80%**, zero `console.*` in production files, zero forbidden Keychain constants in `src/`, and strictly `@example.com` / `@example.invalid` / `@users.noreply.github.com` emails across the repo.

---

## Atomic TDD Tasks

### Task `M7-T01`: Active-Month E2E Fixtures & M6 Minor Hardening (`m7-hardening`)

- **Red:**
  - Add failing tests in `e2eSyntheticFixtures.test.ts` calling `createE2EInitialBatchMessages('2026-07')` & `createE2ERefreshBatchMessages('2026-07')` (expecting `2026-07-*` occurredAt dates and `Error` on invalid `'2026-13'`) + `appRuntime.test.ts` (`nowMs` in July 2026 producing `2026-07` E2E snapshot).
  - Add failing test in `App.test.tsx` where `loadMonthSnapshot` rejects after tapping `monthPrevButton`, then `AppState` resumes `'active'` — asserting `syncNow('app_open', ...)` still passes the reverted original `yearMonth` rather than the failed month.
  - Add failing tests in `ExpenseListScreen.test.tsx` when `transactions === []`, `lastSuccessAt === null`, and `syncStatus.status` is `'error'` or `'auth_required'` — asserting empty state shows `"No PayLah! receipts found for ..."` instead of `"Syncing initial receipts…"`.
- **Green:** Implement parameterized `yearMonth` fixtures (`100%` coverage on `e2eSyntheticFixtures.ts`), `appRuntime.ts` active-SGT-month wiring, `App.tsx` ref rollback in `catch`, and `ExpenseListScreen.tsx` initial-sync condition.
- **Commit:** `fix(ui): harden dynamic SGT E2E fixtures and month/error UI states`.

### Task `M7-T02`: Maestro 5-Screen E2E Flows & Static Validator (`m7-maestro`)

- **Red:** Write failing Node test suite `scripts/__tests__/maestro-flows.test.mjs` testing `validateMaestroFlows(rootDir)` against temporary fixtures (missing `.maestro/` flow, missing `clearState: true`, forbidden sleep, unknown `id:` selector not exported in `src/ui/testIds.ts`, real email leak) AND verifying the repo's `.maestro/` directory passes. Confirm RED failure (`ERR_MODULE_NOT_FOUND` for `scripts/validate-maestro-flows.mjs`).
- **Green:** Implement `scripts/validate-maestro-flows.mjs` + all 5 Maestro YAML flows under `.maestro/` (`01-onboarding.yaml` through `05-settings-wipe.yaml`) using exact `src/ui/testIds.ts` IDs, `clearState: true`, `extendedWaitUntil`/`assertVisible`, and `@example.com` synthetic values.
- **Commit:** `test(e2e): add Maestro 5-screen iOS E2E flows and static flow validator`.

### Task `M7-T03`: EAS Isolation, `privacy-lint` Check #7 & macOS CI Workflow (`m7-ci-guard`)

- **Red:** Add failing test `7. rejects EXPO_PUBLIC_E2E_FAKE_GMAIL in eas.json preview or production profiles and allows e2e-simulator` in `scripts/__tests__/privacy-lint.test.mjs`. Confirm RED failure.
- **Green:** Add Check #7 (`checkEasConfig`) in `scripts/privacy-lint.mjs`, add `e2e-simulator` profile with `EXPO_PUBLIC_E2E_FAKE_GMAIL: "1"` in `eas.json` (keeping `preview`/`production` clean), add `"validate:maestro": "node scripts/validate-maestro-flows.mjs"` to `package.json`, run `npm run validate:maestro` inside `.github/workflows/app-ci.yml`, and create `.github/workflows/maestro-e2e.yml` on `macos-15`.
- **Commit:** `ci(release): add macOS Maestro workflow and eas.json fake-flag privacy guard`.

### Task `M7-T04`: Full `AC-01`–`AC-20` Traceability, 8-Pillar Privacy Audit & Release Runbook (`m7-release-docs`)

- **Files:** `docs/release/AC-TRACEABILITY.md`, `docs/release/PRIVACY-AUDIT-M7.md`, `docs/release/MVP-RELEASE-RUNBOOK.md`.
- **Action:** Author complete release documentation referencing observed Wave 1 test/script/flow paths, exact `VERIFICATION REPORT` evidence, all 8 privacy checklist pillars, Google OAuth Testing-mode setup (`<= 100` test users), EAS build profiles, and Human PO manual device sign-off steps (`AC-02`, `AC-04`, `AC-17`). Validate with `node scripts/validate-agent-docs.mjs` and `npm run privacy-lint`.
- **Commit:** `docs(release): add AC-01..AC-20 traceability, 8-pillar privacy audit, and release runbook`.
