# M6 Design Spec: MVP UI (5 Screens) & Categorization

- **Date:** 2026-12-17
- **Milestone:** M6 (`MVP UI — 5 Screens & Categorization`)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch Base:** `feat/m5-sync-scheduling` (`05fcfd5`)
- **ADRs, UX & Criteria:** [ADR 0003](../../adr/0003-expo-typescript-eas.md), [design-ux-flows](../../../skills/design-ux-flows/SKILL.md), [screen-states](../../../skills/design-ux-flows/references/screen-states.md), `AC-01`, `AC-02`, `AC-03`, `AC-05`–`AC-16`, `AC-18`, `AC-19`

---

## 1. Goal & Locked Architectural Decisions

Deliver the **strictly 5-screen MVP UI** and interactive categorization / resolution / settings flows on top of M1–M5:

1. **Lightweight Typed Navigation & State (`src/ui/App.tsx`, `src/ui/types.ts`):**
   - Typed `AppRoute` hub-and-spoke state router (`onboarding`, `expense-list`, `expense-detail`, `needs-review`, `settings`) backed by React Context/hooks in `src/ui/`. Zero extra native navigation dependencies or pod changes.
   - `AppState` foreground listener calls `syncOnAppOpen()` when transitioning to `'active'` while authenticated (`AC-03`).
2. **Runtime Container & Deterministic E2E Flag (`src/ui/appRuntime.ts`):**
   - Lazy-loads `../persistence` (respecting ESLint `src/ui/**` boundaries: zero direct `expo-sqlite`, `drizzle-orm`, or `expo-secure-store` imports).
   - Real mode uses SQLCipher (`openEncryptedDatabase()`), `GmailAuthService`, `GmailSourceAdapter`, `ProviderParserRegistry([new DbsPaylahParser()])`, `SyncOrchestrator`, `SyncCoordinator`, `BackgroundSyncScheduler`, and `disconnectAndWipe()`.
   - Deterministic `EXPO_PUBLIC_E2E_FAKE_GMAIL=1` mode (strictly opt-in via env flag, disabled in preview/production EAS builds) swaps in a stubbed `GmailAuthService` (`alex.tan@example.com`, zero external network), `FakeSourceAdapter` seeded from synthetic `@example.com` / `@example.invalid` PayLah! fixtures covering `merchant_payment`, `bill_payment`, `transfer_sent`, `refund`, `inflow`, pull-to-refresh follow-up receipt, and 1 malformed receipt routing to Needs-Review (`DbsPaylahParser({ allowSyntheticSenders: true })`).
3. **Visual Style, Integer Minor Units & `Asia/Singapore` (`+08:00`) Grouping (`src/ui/theme.ts`, `src/ui/formatters.ts`, `src/persistence/repositories/transactionRepository.ts`):**
   - Clean iOS-native fintech palette (`#F8FAFC` canvas, `#FFFFFF` cards, `#E2E8F0` hairline borders, `#0F172A` slate ink, `#0284C7` accent, `#DC2626` destructive), `fontVariant: ['tabular-nums']` on amounts.
   - Extend `TransactionRepository.listByMonth(yearMonth, timezoneOffsetMinutes?)` and `TransactionRepository.getMonthlySpendTotalMinor(yearMonth, currency?, timezoneOffsetMinutes?)` with optional `timezoneOffsetMinutes = 0` (backward compatible with all M1–M5 callers/tests) so month boundaries shift cleanly by `+480` minutes for `Asia/Singapore` (`+08:00`).
   - Day grouping (`YYYY-MM-DD`), active month (`YYYY-MM`), and display timestamps all use deterministic pure JS `SGT_OFFSET_MINUTES = 480` arithmetic — zero device-locale flakiness across iOS Simulators/CI runners.
4. **Strict 5-Screen Scope (`AC-01`–`AC-03`, `AC-05`–`AC-16`) & Maestro `testID`s (`src/ui/testIds.ts`):**
   - Manual expense creation and custom category creation stay out of MVP scope per [PLAN.md](../../PLAN.md).
   - Every screen, header total, row, badge, switch, input, modal, and error banner carries a stable constant `testID` from `src/ui/testIds.ts` for RNTL and M7 Maestro flows `01`–`05`.

---

## 2. Screen & Module Specifications

### 2.1 `TransactionRepository` SGT Support (`src/persistence/repositories/transactionRepository.ts`)

- `getMonthRangeUtc(yearMonth: string, timezoneOffsetMinutes = 0)`: subtracts `timezoneOffsetMinutes * 60_000` from the calendar month's `00:00:00.000Z` start and next month's `00:00:00.000Z` end (e.g., for `'2026-12'` and `+480`, `[2026-11-30T16:00:00.000Z, 2026-12-31T16:00:00.000Z)`). Rejects non-finite `timezoneOffsetMinutes`.
- Signature additions keep default `0`:
  - `listByMonth(yearMonth: string, timezoneOffsetMinutes = 0): TransactionRow[]`
  - `getMonthlySpendTotalMinor(yearMonth: string, currency = 'SGD', timezoneOffsetMinutes = 0): number`

### 2.2 Foundation Modules (`src/ui/`)

- `src/ui/theme.ts`: Colors, spacing, radius, typography scale (`tabularNums`), semantic badge styles (`spend`, `nonSpend`, `excluded`, `warning`, `error`).
- `src/ui/testIds.ts`: Frozen `TEST_IDS` map for all 5 screens (`onboarding.*`, `expenseList.*`, `expenseDetail.*`, `needsReview.*`, `settings.*`) plus dynamic row helpers `expenseRow(id)` and `reviewRow(id)`.
- `src/ui/types.ts`:
  - `AppRoute` (`'onboarding' | 'expense-list' | 'expense-detail' | 'needs-review' | 'settings'`)
  - `BootstrapSnapshot` (`authenticated`, `accountEmail`, `initialYearMonth`, `snapshot: ExpenseListSnapshot`)
  - `ExpenseListSnapshot` (`yearMonth`, `currency`, `monthlyTotalMinor`, `transactions`, `categories`, `pendingReviewCount`, `syncStatus`)
  - `OnboardingSignInResult`, `ExpenseEditInput`, `ResolveReviewInput`, `ReviewResolutionDraft`, `AppRuntime` interface.
- `src/ui/formatters.ts` (pure TS, 100% covered):
  - `SGT_OFFSET_MINUTES = 480`
  - `formatCurrentSgtYearMonth(nowMs?)`, `shiftYearMonth(yearMonth, delta)`, `formatYearMonthLabel(yearMonth)`
  - `toSgtDateKey(isoUtc)`, `formatSgtDayHeading(dateKey)`, `formatSgtDateTime(isoUtc)`
  - `getTxnKindLabel(kind)`, `groupTransactionsBySgtDay(transactions)` (groups newest-day first, preserving newest-first row order inside each day), `extractPartialDraftFromReviewItem(item)` (safely parses `partialJson` into prefilled `ReviewResolutionDraft` strings).
- `src/ui/e2eSyntheticFixtures.ts` (100% covered, strictly `@example.com` / `@example.invalid`):
  - `createE2EInitialBatchMessages()`, `createE2ERefreshBatchMessages()` covering `merchant_payment`, `bill_payment`, `transfer_sent`, `refund`, `inflow`, pull-to-refresh merchant receipt, and malformed review receipt (`UNRECOGNIZED_TEMPLATE` with partial fields).

### 2.3 `src/ui/appRuntime.ts` (`AppRuntime`)

- `createAppRuntime(options?)`:
  - Detects `isE2EFakeMode = options?.e2eFakeGmail ?? (env['EXPO_PUBLIC_E2E_FAKE_GMAIL'] === '1')`.
  - When unauthenticated at `bootstrap()`, opens encrypted SQLCipher DB safely (or detects no OAuth session via `authService.getConnectedAccountEmail() === null`) and returns `{ authenticated: false, ... }` **with zero Gmail API calls**.
  - On `connectGmail()` (Onboarding CTA):
    - In real mode: configures `[GMAIL_READONLY_SCOPE]`, invokes `authService.signIn()`. On `{ status: 'authenticated' }`, runs `coordinator.onPullToRefresh()` + `scheduler.register({ minimumIntervalMinutes: 15 })` + returns `ExpenseListSnapshot`. Maps `'cancelled'`, `'access_denied'`, `'scope_missing'`, or `SourceAdapterError` to sanitized inline error messages.
    - In `EXPO_PUBLIC_E2E_FAKE_GMAIL=1` mode: seeds synthetic initial batch via `FakeSourceAdapter`, marks authenticated (`alex.tan@example.com`), runs `SyncCoordinator`, skips native `BackgroundTaskScheduler` if unavailable.
  - Operations exposed to UI:
    - `loadMonthSnapshot(yearMonth, currency?)`: fetches `listByMonth(yearMonth, 480)`, `getMonthlySpendTotalMinor(yearMonth, 'SGD', 480)`, `categories.listCategories()`, `reviews.countPending()`, and `coordinator.getStatusSummary(backgroundAvailability)`.
    - `syncNow(trigger)`: runs `coordinator.onAppOpen()` or `coordinator.onPullToRefresh()` or `coordinator.onManualRetry()`, returning refreshed snapshot (and in E2E fake mode enqueues `createE2ERefreshBatchMessages()` on the first explicit `pull_to_refresh`!).
    - `reauthenticate()`: re-runs `authService.signIn()` and clears `'auth_required'` via `syncNow('manual_retry')`.
    - `saveExpenseEdit(input)`: calls `TransactionRepository.updateUserFields(id, { categoryId, note, isExcluded })`; if `input.rememberChoice && input.categoryId`, calls `CategoryRepository.upsertUserRule({ id, counterparty, categoryId })` so future matching receipts auto-categorize (`AC-12`, `AC-14`).
    - `listPendingReviews()`, `resolveReviewItem(input)`: parses major-unit `amountInput` via `parseMajorToMinor(input.amountInput, input.currency)`, validates non-empty counterparty & valid ISO timestamp (`occurredAt`), runs `TransactionRepository.insertIfNew(...)` + `ReviewRepository.markResolved(...)` (`AC-11`).
    - `dismissReviewItem(reviewId)`: calls `ReviewRepository.markDismissed(reviewId)` (`AC-11`).
    - `disconnectAndWipe()`: calls `coordinator.abortActiveSync()`, `scheduler.unregister()`, `disconnectAndWipe({ revokeOAuth: () => authService.revokeAndSignOut(), extraKeychainKeys: [GMAIL_OAUTH_KEYCHAIN_ITEM], sqliteDb })`, resets in-memory runtime handle so relaunch/Onboarding starts completely clean (`AC-16`).

### 2.4 Strictly 5 MVP Screens (`src/ui/screens/`)

1. **`OnboardingScreen.tsx` (`AC-01`, `AC-02`):** Privacy explainer card (`gmail.readonly`, encrypted on-device SQLCipher, zero external server/analytics, OAuth Testing-mode note), `Connect Gmail` button, loading spinner while connecting, inline sanitized retryable error banner (`cancelled` / `access_denied` / offline).
2. **`ExpenseListScreen.tsx` (`AC-03`, `AC-05`–`AC-08`, `AC-13`, `AC-15`):** Header with **Settings** and conditional **Needs Review (N)** badge (`pendingReviewCount > 0`), month selector (`<`, label, `>`), monthly total card (`formatMinor(monthlyTotalMinor, currency)`), persistent `auth_required` reconnect banner linking to **Settings**, non-blocking syncing strip, pull-to-refresh `SectionList` grouped by SGT day with distinct badges for **Not counted in spend** (`refund` / `inflow`) and **Excluded** (`isExcluded`), plus `"Syncing initial receipts…"` vs `"No PayLah! receipts found for …"` empty states.
3. **`ExpenseDetailScreen.tsx` (`AC-12`, `AC-14`):** Back button, formatted minor-unit amount, counterparty, `TxnKind` pill, SGT timestamp, `parserVersion`, category chip selector, **"Remember my choice"** `Switch` (default `false`), note `TextInput`, **Exclude from totals** `Switch`, validation/save error banner, and **Save** CTA.
4. **`NeedsReviewScreen.tsx` (`AC-10`, `AC-11`):** Pending inbox list (newest first) showing subject, SGT `receivedAt`, failure reason badge, prefilled `partial` draft, expandable raw preview text, resolution form (`TxnKind` selector, amount input, currency input, counterparty input, occurred-at ISO input, category selector), **Confirm & Save**, **Dismiss**, inline validation error banner (`INVALID_AMOUNT`, `MISSING_COUNTERPARTY`, `INVALID_TIMESTAMP`), and `"All receipts reviewed"` empty state.
5. **`SettingsScreen.tsx` (`AC-15`, `AC-16`):** Account status row, sanitized `SyncStatusSummary` badge + message + last sync SGT timestamp + `backgroundAvailability` (`>= 15 min` iOS heuristic copy), **Sync Now**, **Re-authenticate Gmail**, and **Disconnect & Wipe** button opening an explicit confirmation `Modal` explaining permanent local wipe (while Gmail stays untouched) -> triggers wipe and returns to **Onboarding**.
