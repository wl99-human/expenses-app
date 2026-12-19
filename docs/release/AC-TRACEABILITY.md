# Acceptance Criteria Traceability Matrix (`AC-01` – `AC-20`)

- **Milestone:** M7 — Hardening, Maestro E2E & MVP Release
- **Baseline Branch & Commit (Wave 1 Verification):** `feat/m7-hardening-release` @ `a66d9cf`
- **Canonical Spec:** [docs/acceptance-criteria.md](../acceptance-criteria.md)
- **Skill Gate:** [skills/acceptance-validation/SKILL.md](../../skills/acceptance-validation/SKILL.md)

---

## 1. Wave 1 Automated Verification Summary (`feat/m7-hardening-release` @ `a66d9cf`)

All automated checks below were executed on `feat/m7-hardening-release` (`a66d9cf`) and must remain green before merge to `main`:

| Check | Command | Result |
| --- | --- | --- |
| TypeScript | `npm run typecheck` (`tsc --noEmit`) | **PASS** (0 errors) |
| ESLint | `npm run lint` (`eslint .`) | **PASS** (0 errors) |
| Jest Unit & Integration | `npm run test:coverage` | **PASS** (42/42 suites, 254/254 tests) |
| Overall Coverage | `npm run test:coverage` | **PASS** (97.76% Stmts / 93.47% Branch / 97.44% Funcs / 97.74% Lines) |
| Critical Coverage (`src/domain/**`) | `npm run test:coverage` | **PASS** (100% S/B/F/L) |
| Critical Coverage (`src/ingestion/**`) | `npm run test:coverage` | **PASS** (100% S/B/F/L) |
| Persistence Coverage (`src/persistence/**`) | `npm run test:coverage` | **PASS** (96.69% Lines; `repositories` 98.88% L, `migrations` 100% L) |
| UI Coverage (`src/ui/**`) | `npm run test:coverage` | **PASS** (94.38% Lines; `e2eSyntheticFixtures.ts` 100% L, `appRuntime.ts` 97.23% L, `screens/**` 95.86% L) |
| Script Unit Tests | `npm run test:scripts` | **PASS** (19/19: `eslint-boundaries.test.mjs` 4, `maestro-flows.test.mjs` 8, `privacy-lint.test.mjs` 7) |
| Maestro Static Validation | `npm run validate:maestro` | **PASS** (5 flow(s) scanned, 0 errors: `01-onboarding.yaml` .. `05-settings-wipe.yaml`) |
| Privacy Lint | `npm run privacy-lint` | **PASS** (205 file(s) scanned, 0 errors across Checks #1–#7) |
| Agent Docs & Links | `npm run validate:docs` | **PASS** (87 markdownFiles, 458 relativeLinks, 0 errors at `a66d9cf`; re-verified after M7-T04 additions) |

> [!NOTE]
> **Maestro Simulator E2E Status (`AC-01`–`AC-03`, `AC-05`–`AC-16`):**
> All five `.maestro/*.yaml` flows are statically validated (`5/5`, 0 errors) on Windows via [`scripts/validate-maestro-flows.mjs`](../../scripts/validate-maestro-flows.mjs) and wired for runtime iOS Simulator execution on GitHub Actions `macos-26` (Xcode 26.4+ / Swift 6.3+ for Expo SDK 58) in [`.github/workflows/maestro-e2e.yml`](../../.github/workflows/maestro-e2e.yml) (nightly `0 3 * * *`, `workflow_dispatch`, and release PRs to `main`) or a local macOS workstation. Hardware/OS-only behaviors (`AC-02` real Google OAuth consent, `AC-04` locked `BGTaskScheduler` refresh, and `AC-17` on-device SQLCipher binary file header & Keychain flag check) require physical iOS device sign-off in Section 3.

---

## 2. Full Traceability Matrix (`AC-01` – `AC-20`)

| AC ID | Criterion Summary | Unit / Integration / RNTL Evidence | Maestro E2E & Static / CI Evidence | Status |
| --- | --- | --- | --- | --- |
| `AC-01` | First-run Onboarding & privacy explainer | [OnboardingScreen.test.tsx](../../src/ui/__tests__/OnboardingScreen.test.tsx), [App.test.tsx](../../src/ui/__tests__/App.test.tsx), [appRuntime.test.ts](../../src/ui/__tests__/appRuntime.test.ts) | [01-onboarding.yaml](../../.maestro/01-onboarding.yaml), [maestro-flows.test.mjs](../../scripts/__tests__/maestro-flows.test.mjs) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-02` | Minimal-scope `gmail.readonly` OAuth & initial sync | [gmailAuth.test.ts](../../src/ingestion/__tests__/gmailAuth.test.ts), [OnboardingScreen.test.tsx](../../src/ui/__tests__/OnboardingScreen.test.tsx), [appRuntime.test.ts](../../src/ui/__tests__/appRuntime.test.ts) | [01-onboarding.yaml](../../.maestro/01-onboarding.yaml) (stubbed fake adapter) + Section 3.1 Physical Device Test | Automated PASS / **PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF** |
| `AC-03` | Incremental sync on app open & pull-to-refresh | [gmailSourceAdapter.test.ts](../../src/ingestion/__tests__/gmailSourceAdapter.test.ts), [gmailPipelineIntegration.test.ts](../../src/ingestion/__tests__/gmailPipelineIntegration.test.ts), [syncCoordinator.test.ts](../../src/ingestion/__tests__/syncCoordinator.test.ts), [syncOrchestrator.test.ts](../../src/ingestion/__tests__/syncOrchestrator.test.ts), [ExpenseListScreen.test.tsx](../../src/ui/__tests__/ExpenseListScreen.test.tsx), [appRuntime.test.ts](../../src/ui/__tests__/appRuntime.test.ts) | [02-expense-list-totals.yaml](../../.maestro/02-expense-list-totals.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-04` | Background sync via `BGTaskScheduler` | [backgroundSync.test.ts](../../src/ingestion/__tests__/backgroundSync.test.ts), [backgroundSyncRuntime.test.ts](../../src/ui/__tests__/backgroundSyncRuntime.test.ts), [keychain.test.ts](../../src/persistence/__tests__/keychain.test.ts) | [app.config.ts](../../app.config.ts) (`BGTaskSchedulerPermittedIdentifiers`), [privacy-lint.mjs](../../scripts/privacy-lint.mjs) Check #3 + Section 3.2 Physical Device Test | Automated PASS / **PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF** |
| `AC-05` | Merchant payment recording (`merchant_payment`) | [dbsPaylahParser.test.ts](../../src/ingestion/__tests__/dbsPaylahParser.test.ts), [dbsPaylahGolden.test.ts](../../src/ingestion/__tests__/dbsPaylahGolden.test.ts), [pipelineIntegration.test.ts](../../src/ingestion/__tests__/pipelineIntegration.test.ts), [merchant-payment.eml](../../fixtures/dbs-paylah/v1/merchant-payment.eml) | [02-expense-list-totals.yaml](../../.maestro/02-expense-list-totals.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-06` | Bill payment recording (`bill_payment`) | [dbsPaylahParser.test.ts](../../src/ingestion/__tests__/dbsPaylahParser.test.ts), [dbsPaylahGolden.test.ts](../../src/ingestion/__tests__/dbsPaylahGolden.test.ts), [pipelineIntegration.test.ts](../../src/ingestion/__tests__/pipelineIntegration.test.ts), [bill-payment.eml](../../fixtures/dbs-paylah/v1/bill-payment.eml) | [02-expense-list-totals.yaml](../../.maestro/02-expense-list-totals.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-07` | Outgoing transfer recording (`transfer_sent`) | [dbsPaylahParser.test.ts](../../src/ingestion/__tests__/dbsPaylahParser.test.ts), [dbsPaylahGolden.test.ts](../../src/ingestion/__tests__/dbsPaylahGolden.test.ts), [pipelineIntegration.test.ts](../../src/ingestion/__tests__/pipelineIntegration.test.ts), [transfer-sent.eml](../../fixtures/dbs-paylah/v1/transfer-sent.eml) | [02-expense-list-totals.yaml](../../.maestro/02-expense-list-totals.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-08` | Refund & inflow exclusion (`refund`, `inflow`) | [spend.test.ts](../../src/domain/__tests__/spend.test.ts), [money.test.ts](../../src/domain/__tests__/money.test.ts), [dbsPaylahGolden.test.ts](../../src/ingestion/__tests__/dbsPaylahGolden.test.ts), [pipelineIntegration.test.ts](../../src/ingestion/__tests__/pipelineIntegration.test.ts), [refund.eml](../../fixtures/dbs-paylah/v1/refund.eml), [inflow.eml](../../fixtures/dbs-paylah/v1/inflow.eml) | [02-expense-list-totals.yaml](../../.maestro/02-expense-list-totals.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-09` | Idempotent dedupe by `providerRef` & `sourceMessageId` | [transactionRepository.test.ts](../../src/persistence/__tests__/transactionRepository.test.ts), [migrations.test.ts](../../src/persistence/__tests__/migrations.test.ts), [syncOrchestrator.test.ts](../../src/ingestion/__tests__/syncOrchestrator.test.ts), [pipelineIntegration.test.ts](../../src/ingestion/__tests__/pipelineIntegration.test.ts) | [0000_lethal_victor_mancha.sql](../../src/persistence/migrations/0000_lethal_victor_mancha.sql) unique indexes | Automated PASS |
| `AC-10` | Unparsed / low-confidence -> Needs-Review queue | [dbsPaylahParser.test.ts](../../src/ingestion/__tests__/dbsPaylahParser.test.ts), [dbsPaylahGolden.test.ts](../../src/ingestion/__tests__/dbsPaylahGolden.test.ts), [syncOrchestrator.test.ts](../../src/ingestion/__tests__/syncOrchestrator.test.ts), [reviewAndSyncState.test.ts](../../src/persistence/__tests__/reviewAndSyncState.test.ts), [ExpenseListScreen.test.tsx](../../src/ui/__tests__/ExpenseListScreen.test.tsx) | [02-expense-list-totals.yaml](../../.maestro/02-expense-list-totals.yaml), [04-needs-review.yaml](../../.maestro/04-needs-review.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-11` | Resolving a Needs-Review item | [reviewAndSyncState.test.ts](../../src/persistence/__tests__/reviewAndSyncState.test.ts), [NeedsReviewScreen.test.tsx](../../src/ui/__tests__/NeedsReviewScreen.test.tsx), [appRuntime.test.ts](../../src/ui/__tests__/appRuntime.test.ts), [App.test.tsx](../../src/ui/__tests__/App.test.tsx) | [04-needs-review.yaml](../../.maestro/04-needs-review.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-12` | Keyword auto-categorization & "Remember my choice" | [categorization.test.ts](../../src/domain/__tests__/categorization.test.ts), [categoryRepository.test.ts](../../src/persistence/__tests__/categoryRepository.test.ts), [pipelineIntegration.test.ts](../../src/ingestion/__tests__/pipelineIntegration.test.ts), [ExpenseDetailScreen.test.tsx](../../src/ui/__tests__/ExpenseDetailScreen.test.tsx), [appRuntime.test.ts](../../src/ui/__tests__/appRuntime.test.ts) | [03-expense-detail-edit.yaml](../../.maestro/03-expense-detail-edit.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-13` | Expense List grouping by day & monthly total | [spend.test.ts](../../src/domain/__tests__/spend.test.ts), [money.test.ts](../../src/domain/__tests__/money.test.ts), [formatters.test.ts](../../src/ui/__tests__/formatters.test.ts), [ExpenseListScreen.test.tsx](../../src/ui/__tests__/ExpenseListScreen.test.tsx), [e2eSyntheticFixtures.test.ts](../../src/ui/__tests__/e2eSyntheticFixtures.test.ts), [App.test.tsx](../../src/ui/__tests__/App.test.tsx) | [02-expense-list-totals.yaml](../../.maestro/02-expense-list-totals.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-14` | Expense Detail edit & exclude toggle | [transactionRepository.test.ts](../../src/persistence/__tests__/transactionRepository.test.ts), [ExpenseDetailScreen.test.tsx](../../src/ui/__tests__/ExpenseDetailScreen.test.tsx), [appRuntime.test.ts](../../src/ui/__tests__/appRuntime.test.ts), [App.test.tsx](../../src/ui/__tests__/App.test.tsx) | [03-expense-detail-edit.yaml](../../.maestro/03-expense-detail-edit.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-15` | Settings sync status & error recovery (`401`/`429`/offline) | [syncStatus.test.ts](../../src/ingestion/__tests__/syncStatus.test.ts), [syncCoordinator.test.ts](../../src/ingestion/__tests__/syncCoordinator.test.ts), [gmailSourceAdapter.test.ts](../../src/ingestion/__tests__/gmailSourceAdapter.test.ts), [reviewAndSyncState.test.ts](../../src/persistence/__tests__/reviewAndSyncState.test.ts), [SettingsScreen.test.tsx](../../src/ui/__tests__/SettingsScreen.test.tsx), [ExpenseListScreen.test.tsx](../../src/ui/__tests__/ExpenseListScreen.test.tsx) | [05-settings-wipe.yaml](../../.maestro/05-settings-wipe.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-16` | Disconnect & wipe complete data removal | [wipe.test.ts](../../src/persistence/__tests__/wipe.test.ts), [gmailAuth.test.ts](../../src/ingestion/__tests__/gmailAuth.test.ts), [SettingsScreen.test.tsx](../../src/ui/__tests__/SettingsScreen.test.tsx), [appRuntime.test.ts](../../src/ui/__tests__/appRuntime.test.ts), [App.test.tsx](../../src/ui/__tests__/App.test.tsx) | [05-settings-wipe.yaml](../../.maestro/05-settings-wipe.yaml) | Automated PASS (Simulator E2E via `macos-26` CI) |
| `AC-17` | SQLCipher encryption & `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` | [keychain.test.ts](../../src/persistence/__tests__/keychain.test.ts), [database.test.ts](../../src/persistence/__tests__/database.test.ts), [gmailAuth.test.ts](../../src/ingestion/__tests__/gmailAuth.test.ts) | [privacy-lint.mjs](../../scripts/privacy-lint.mjs) Checks #2 & #3, [privacy-lint.test.mjs](../../scripts/__tests__/privacy-lint.test.mjs) + Section 3.3 Physical Device Test | Automated PASS / **PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF** |
| `AC-18` | Outbound network allowlist, zero analytics & log hygiene | [index.test.ts](../../src/ingestion/__tests__/index.test.ts), [gmailSourceAdapter.test.ts](../../src/ingestion/__tests__/gmailSourceAdapter.test.ts) | [privacy-lint.mjs](../../scripts/privacy-lint.mjs) Checks #1, #4, #5, #7, [PRIVACY-AUDIT-M7.md](./PRIVACY-AUDIT-M7.md), [app-ci.yml](../../.github/workflows/app-ci.yml) | Automated PASS |
| `AC-19` | Public-repo secret & synthetic-fixture hygiene | [emlFixtureLoader.test.ts](../../src/ingestion/__tests__/emlFixtureLoader.test.ts), [maestro-flows.test.mjs](../../scripts/__tests__/maestro-flows.test.mjs), [privacy-lint.test.mjs](../../scripts/__tests__/privacy-lint.test.mjs) | [privacy-lint.mjs](../../scripts/privacy-lint.mjs) Check #6, [validate-agent-docs.mjs](../../scripts/validate-agent-docs.mjs), [validate-maestro-flows.mjs](../../scripts/validate-maestro-flows.mjs), [docs-ci.yml](../../.github/workflows/docs-ci.yml) (`gitleaks`) | Automated PASS |
| `AC-20` | Pluggable `SourceAdapter` & `ProviderParser` extensibility | [parserRegistry.test.ts](../../src/ingestion/__tests__/parserRegistry.test.ts), [fakeSourceAdapter.test.ts](../../src/ingestion/__tests__/fakeSourceAdapter.test.ts), [syncOrchestrator.test.ts](../../src/ingestion/__tests__/syncOrchestrator.test.ts), [pipelineIntegration.test.ts](../../src/ingestion/__tests__/pipelineIntegration.test.ts) | [eslint-boundaries.test.mjs](../../scripts/__tests__/eslint-boundaries.test.mjs) | Automated PASS |

---

## 3. Physical iOS Device Manual Verification (`PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF`)

The three hardware/OS behaviors below cannot be fully exercised on Windows or mocked Jest environments and **MUST** be executed and signed off on a physical iOS device running an EAS `development` or `preview` build prior to final release sign-off.

### 3.1 `AC-02`: Real Google OAuth Testing-Mode Consent (`gmail.readonly` Only)

- **Status:** `PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF`
- **Target Build:** EAS `development` or `preview` iOS build (`EXPO_PUBLIC_E2E_FAKE_GMAIL` unset) with valid `GOOGLE_IOS_URL_SCHEME`.
- **Step-by-Step Procedure:**
  1. Confirm the tester's Google account is listed in Google Cloud Console under **OAuth consent screen -> Test users** (total test users `<= 100`).
  2. Install the EAS iOS build on a physical iPhone and launch cleanly (no prior app data).
  3. On **Onboarding**, verify the privacy explainer appears and no network activity occurs before tapping **Connect Gmail**.
  4. Tap **Connect Gmail**, sign in with the allowlisted Google test account, and inspect the Google OAuth consent sheet.
  5. Also test once with a non-allowlisted Google account (expected: Google blocks access / app displays sanitized `access_denied` recovery message without crashing).
  6. Approve consent with the allowlisted account and wait for initial sync to finish.
- **Expected Pass Criteria:**
  - Consent screen requests **strictly** read-only Gmail access (`https://www.googleapis.com/auth/gmail.readonly`) and no `gmail.modify` / `gmail.send` / Drive / Contacts scopes.
  - App navigates to **Expense List**, populates parsed synthetic/real PayLah! transactions (if present within lookback), and **Settings** displays the connected email and successful sync timestamp.
  - Non-allowlisted test account fails closed and remains on Onboarding with a sanitized message.

| Field | Value |
| --- | --- |
| Tester | _PENDING_ |
| Date (UTC) | _PENDING_ |
| Device Model | _PENDING_ |
| iOS Version | _PENDING_ |
| EAS Build ID / Git SHA | _PENDING_ |
| Outcome (`PASS` / `FAIL`) | _PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF_ |

---

### 3.2 `AC-04`: iOS `BGTaskScheduler` Locked-Device Background Sync (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`)

- **Status:** `PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF`
- **Target Build:** EAS `development` iOS build attached to Xcode / Console.app on macOS, or EAS `preview` build on physical iPhone.
- **Step-by-Step Procedure:**
  1. Complete OAuth sign-in (`AC-02`) on a physical iPhone with Background App Refresh enabled for `Expenses`.
  2. Background the app and lock the iPhone screen (after first unlock since boot).
  3. Trigger `com.wl99human.expensesapp.gmail-sync` via Xcode debugger (`e -l objc -- (void)[[BGTaskScheduler sharedScheduler] _simulateLaunchForTaskWithIdentifier:@"com.wl99human.expensesapp.gmail-sync"]`) while locked, or allow iOS `BGProcessingTask` to fire overnight on charger + Wi-Fi.
  4. Send or wait for a new PayLah! receipt in the test Gmail inbox, then unlock the phone and open **Expenses** -> **Settings**.
- **Expected Pass Criteria:**
  - Background task reads `expenses_db_key_v1` and `expenses_gmail_oauth_v1` from Keychain (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) without Keychain access errors while locked.
  - `sync_state.last_success_at` advances in **Settings** and new transactions/review items appear in **Expense List** / **Needs-Review Inbox** without duplicate rows or UI side effects.
  - Device Console logs contain zero PII, email bodies, merchants, amounts, OAuth tokens, or SQLCipher keys.

| Field | Value |
| --- | --- |
| Tester | _PENDING_ |
| Date (UTC) | _PENDING_ |
| Device Model | _PENDING_ |
| iOS Version | _PENDING_ |
| EAS Build ID / Git SHA | _PENDING_ |
| Outcome (`PASS` / `FAIL`) | _PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF_ |

---

### 3.3 `AC-17`: Physical Device SQLCipher Binary Header & Keychain Accessibility Verification

- **Status:** `PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF`
- **Target Build:** EAS `development` iOS build on physical iPhone (with Xcode Devices & Simulators app container download enabled).
- **Step-by-Step Procedure:**
  1. Complete Onboarding + initial sync so `expenses.db` is created and populated on the physical iPhone.
  2. In Xcode -> **Window -> Devices and Simulators**, select the device and `com.wl99human.expensesapp`, then choose **Download Container...**.
  3. Inspect the downloaded `.xcappdata` SQLite directory and read the first 16 bytes of `expenses.db` (e.g., `head -c 16 expenses.db | xxd`).
  4. Attempt to open `expenses.db` with standard unencrypted `sqlite3 expenses.db ".tables"` without a key.
  5. Verify in code/build manifest that all `SecureStore.setItemAsync` calls use `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (not backed up to iCloud Keychain).
- **Expected Pass Criteria:**
  - First 16 bytes of `expenses.db` are pseudorandom ciphertext and **do NOT** start with ASCII `SQLite format 3\0` (`53 51 4c 69 74 65 20 66 6f 72 6d 61 74 20 33 00`).
  - Standard unencrypted `sqlite3` fails with `file is not a database`.
  - After running **Settings -> Disconnect & Wipe** (`AC-16`), re-downloading the container confirms `expenses.db`, `expenses.db-wal`, and `expenses.db-shm` are removed.

| Field | Value |
| --- | --- |
| Tester | _PENDING_ |
| Date (UTC) | _PENDING_ |
| Device Model | _PENDING_ |
| iOS Version | _PENDING_ |
| EAS Build ID / Git SHA | _PENDING_ |
| Outcome (`PASS` / `FAIL`) | _PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF_ |
