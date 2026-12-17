# M6 Implementation Plan: MVP UI (5 Screens) & Categorization

- **Date:** 2026-12-17
- **Milestone:** M6 (`MVP UI — 5 Screens & Categorization`)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Spec:** [2026-12-17-m6-mvp-ui-design.md](../specs/2026-12-17-m6-mvp-ui-design.md)
- **Prerequisite Handoff:** [M6-architect-to-orchestrator.md](../../handoffs/M6-architect-to-orchestrator.md) (`APPROVED`)
- **Acceptance Criteria:** `AC-01`, `AC-02`, `AC-03`, `AC-05`–`AC-16`, `AC-18`, `AC-19`

---

## Wave & File Ownership Matrix

| Task ID | Swarm Worker | Wave | Owned Files (Strict Disjoint) | AC Mapping |
| --- | --- | --- | --- | --- |
| `M6-T01` | `m6-foundation` | Wave 1 | `src/persistence/repositories/transactionRepository.ts`, `src/persistence/__tests__/transactionRepository.test.ts`, `src/ui/theme.ts`, `src/ui/testIds.ts`, `src/ui/types.ts`, `src/ui/formatters.ts`, `src/ui/__tests__/formatters.test.ts`, `src/ui/e2eSyntheticFixtures.ts`, `src/ui/__tests__/e2eSyntheticFixtures.test.ts` | `AC-05`–`AC-08`, `AC-10`–`AC-16`, `AC-19` |
| `M6-T02` | `m6-runtime` | Wave 2 | `src/ui/appRuntime.ts`, `src/ui/__tests__/appRuntime.test.ts` | `AC-01`–`AC-03`, `AC-09`–`AC-16`, `AC-18`, `AC-19` |
| `M6-T03` | `m6-screens-core` | Wave 2 | `src/ui/screens/OnboardingScreen.tsx`, `src/ui/screens/ExpenseListScreen.tsx`, `src/ui/screens/ExpenseDetailScreen.tsx`, `src/ui/__tests__/OnboardingScreen.test.tsx`, `src/ui/__tests__/ExpenseListScreen.test.tsx`, `src/ui/__tests__/ExpenseDetailScreen.test.tsx` | `AC-01`–`AC-03`, `AC-05`–`AC-08`, `AC-12`–`AC-15` |
| `M6-T04` | `m6-screens-ops` | Wave 2 | `src/ui/screens/NeedsReviewScreen.tsx`, `src/ui/screens/SettingsScreen.tsx`, `src/ui/__tests__/NeedsReviewScreen.test.tsx`, `src/ui/__tests__/SettingsScreen.test.tsx` | `AC-10`, `AC-11`, `AC-15`, `AC-16`, `AC-18` |
| `M6-T05` | `m6-app-shell` | Wave 3 | `src/ui/App.tsx`, `src/ui/index.ts`, `src/ui/__tests__/helpers/inMemoryAppRuntime.ts`, `src/ui/__tests__/App.test.tsx` | `AC-01`–`AC-03`, `AC-05`–`AC-16` |

All production files in `src/domain/**` & `src/ingestion/**` must stay at **100% lines**, overall coverage **>= 80%**, ESLint boundaries clean (zero direct `expo-sqlite` / `drizzle-orm` / `expo-secure-store` in `src/ui/**`), zero `console.*` in production files, zero float money math, and `@example.com` / `@example.invalid` only.

---

## Atomic TDD Tasks

### Task `M6-T01`: Foundation Contracts, SGT Formatters, Repo Offset & E2E Fixtures (`m6-foundation`)

- **Red:** Write failing tests in `transactionRepository.test.ts` (SGT `+480` month boundary for `2026-11-30T16:00:00.000Z` -> Dec SGT, invalid offset check), `formatters.test.ts`, and `e2eSyntheticFixtures.test.ts`. Confirm RED failure.
- **Green:**
  - Add optional `timezoneOffsetMinutes = 0` to `TransactionRepository.listByMonth` and `getMonthlySpendTotalMinor`.
  - Implement `src/ui/theme.ts`, `src/ui/testIds.ts`, `src/ui/types.ts`, `src/ui/formatters.ts` (`SGT_OFFSET_MINUTES = 480`, month navigation, SGT day grouping, `extractPartialDraftFromReviewItem`), and `src/ui/e2eSyntheticFixtures.ts`.
- **Commit:** `feat(ui): add M6 UI contracts, SGT formatters, theme, testIDs, and E2E fixtures`.

### Task `M6-T02`: Real SQLCipher + Gmail & Deterministic `EXPO_PUBLIC_E2E_FAKE_GMAIL=1` Runtime (`m6-runtime`)

- **Red:** Write failing `/** @jest-environment node */` tests in `src/ui/__tests__/appRuntime.test.ts` against real `node:sqlite` + Drizzle covering unauthenticated cold-boot (`authenticated: false`, zero Gmail fetch), `EXPO_PUBLIC_E2E_FAKE_GMAIL=1` onboarding/initial sync/pull-to-refresh/review flow, real-mode `connectGmail()` (`cancelled`, `access_denied`, `authenticated`), `saveExpenseEdit` + `rememberChoice` auto-categorizing newly ingested receipts, `resolveReviewItem` (`parseMajorToMinor` validation & `resolved` status), `dismissReviewItem`, `reauthenticate`, and `disconnectAndWipe`. Confirm RED failure.
- **Green:** Implement `src/ui/appRuntime.ts` lazy-loading `../persistence` and importing only `../domain` and `../ingestion` public APIs.
- **Commit:** `feat(ui): implement AppRuntime with SQLCipher and E2E fake Gmail mode`.

### Task `M6-T03`: Onboarding, Expense List & Expense Detail Screens (`m6-screens-core`)

- **Red:** Write failing RNTL specs in `OnboardingScreen.test.tsx`, `ExpenseListScreen.test.tsx`, and `ExpenseDetailScreen.test.tsx` covering privacy explainer copy, OAuth loading/error states, SGT month switcher, monthly spend header total, day-grouped `SectionList`, `"Not counted in spend"` (`refund`/`inflow`) & `"Excluded"` badges, `auth_required` reconnect banner, `"Syncing initial receipts…"` vs empty state, pull-to-refresh, category chips, `"Remember my choice"` switch, note edit, and **Exclude from totals** switch. Confirm RED failure.
- **Green:** Implement `OnboardingScreen.tsx`, `ExpenseListScreen.tsx`, and `ExpenseDetailScreen.tsx` using `TEST_IDS` and `theme.ts`.
- **Commit:** `feat(ui): implement Onboarding, Expense List, and Expense Detail screens`.

### Task `M6-T04`: Needs-Review Inbox & Settings Screens (`m6-screens-ops`)

- **Red:** Write failing RNTL specs in `NeedsReviewScreen.test.tsx` and `SettingsScreen.test.tsx` covering pending list, prefilled partial fields, expandable receipt text, inline amount/counterparty/timestamp validation, **Confirm & Save**, **Dismiss**, `"All receipts reviewed"` empty state, sanitized `SyncStatusSummary` (`lastSuccessAt` SGT, `backgroundAvailability`, `>= 15m` explainer), **Sync Now**, **Re-authenticate**, and **Disconnect & Wipe** confirmation modal + confirm/cancel flows. Confirm RED failure.
- **Green:** Implement `NeedsReviewScreen.tsx` and `SettingsScreen.tsx` using `TEST_IDS` and `theme.ts`.
- **Commit:** `feat(ui): implement Needs-Review Inbox and Settings screens`.

### Task `M6-T05`: App Router Shell, Foreground Sync & RNTL End-to-End Journeys (`m6-app-shell`)

- **Red:** Write failing RNTL journey tests in `src/ui/__tests__/App.test.tsx` using an in-memory `AppRuntime` test helper (`inMemoryAppRuntime.ts` with a smoke `describe` test) covering all 5 screen transitions (`Onboarding` -> `Expense List` -> `Expense Detail` with `"Remember my choice"` + exclude recalculating monthly total -> `Needs-Review Inbox` resolve/dismiss -> `Settings` Sync Now + Re-auth + Disconnect & Wipe -> `Onboarding`) and `AppState` foreground auto-sync trigger. Confirm RED failure.
- **Green:** Implement typed 5-screen state router in `src/ui/App.tsx` and update `src/ui/index.ts`.
- **Commit:** `feat(ui): wire 5-screen App router and end-to-end RNTL journey tests`.
