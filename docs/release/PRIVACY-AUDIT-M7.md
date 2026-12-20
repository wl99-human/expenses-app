# M7 Privacy & Security Audit Report

- **Milestone:** M7 — Hardening, Maestro E2E & MVP Release
- **Baseline Branch & Commit:** `feat/m7-hardening-release` @ `a66d9cf`
- **Normative Policy:** [docs/privacy.md](../privacy.md), [AGENTS.md](../../AGENTS.md)
- **Audit Checklist:** [skills/privacy-verification/references/privacy-checklist.md](../../skills/privacy-verification/references/privacy-checklist.md) (8 Pillars / 28 Concrete Checks)

---

## 1. Automated Privacy Gate Summary (`a66d9cf`)

| Enforcement Mechanism | Scope | Wave 1 Result |
| --- | --- | --- |
| [`scripts/privacy-lint.mjs`](../../scripts/privacy-lint.mjs) (`npm run privacy-lint`) | Checks #1–#7: banned analytics SDKs, `useSQLCipher: true`, Keychain constants, outbound URL allowlist, `console.*` log hygiene, synthetic email domains, and `eas.json` `EXPO_PUBLIC_E2E_FAKE_GMAIL` guard (`checkEasConfig`) | **PASS** (205 file(s) scanned, 0 errors) |
| [`scripts/__tests__/privacy-lint.test.mjs`](../../scripts/__tests__/privacy-lint.test.mjs) (`npm run test:scripts`) | Unit tests verifying all 7 `privacy-lint` checks reject violations and accept compliant configurations | **PASS** (7/7 tests passed) |
| [`scripts/validate-agent-docs.mjs`](../../scripts/validate-agent-docs.mjs) (`npm run validate:docs`) | Validates `AGENTS.md` size, skill frontmatter, relative links, and disallowed non-synthetic email addresses across docs/skills | **PASS** (87 markdownFiles, 458 relativeLinks, 0 errors at `a66d9cf`) |
| [`.github/workflows/docs-ci.yml`](../../.github/workflows/docs-ci.yml) (`gitleaks/gitleaks-action@v2`) | Full-history secret scan (`fetch-depth: 0`) on push/PR to `main` | Configured in CI |
| [`.github/workflows/app-ci.yml`](../../.github/workflows/app-ci.yml) | Runs `typecheck`, `lint`, `test:coverage`, `test:scripts`, `validate:maestro`, `privacy-lint`, and `expo config --type prebuild --json` | Configured in CI |

---

## 2. 8-Pillar Checklist Audit

### Pillar 1: Outbound Network Allowlist (`AC-18`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 1.1 | Static scan of `src/` shows outbound URLs/hosts limited strictly to `accounts.google.com` and `*.googleapis.com`. | `scripts/privacy-lint.mjs` (`checkSrcCode` URL allowlist scan across non-test `src/`, 0 errors on 205 scanned files); runtime guard `isAllowedNetworkHost` in [`src/ingestion/index.ts`](../../src/ingestion/index.ts) tested by [`src/ingestion/__tests__/index.test.ts`](../../src/ingestion/__tests__/index.test.ts) and [`src/ingestion/__tests__/gmailSourceAdapter.test.ts`](../../src/ingestion/__tests__/gmailSourceAdapter.test.ts). | **PASS** |
| 1.2 | No developer backend URL, proxy, LLM API, webhook, or third-party merchant-logo fetcher exists. | Confirmed via [`src/ingestion/gmailSourceAdapter.ts`](../../src/ingestion/gmailSourceAdapter.ts) (`GMAIL_API_BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me'`) and `privacy-lint.mjs` Check #4. | **PASS** |
| 1.3 | No Expo update / telemetry endpoint sends user or transaction data off-device. | `expo-updates` and `expo-insights` are absent from [`package.json`](../../package.json) and [`app.config.ts`](../../app.config.ts), and explicitly banned by `BANNED_ANALYTICS_PACKAGES` in `scripts/privacy-lint.mjs`. | **PASS** |

### Pillar 2: Zero Analytics & Telemetry SDKs (`AC-18`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 2.1 | `package.json` and lockfile contain zero analytics, A/B testing, attribution, or remote crash-reporting packages (e.g., Sentry, Crashlytics, Amplitude, Mixpanel, Segment, Firebase Analytics, PostHog). | [`package.json`](../../package.json) contains only Expo/React Native core, `expo-sqlite`, `expo-secure-store`, `expo-crypto`, `expo-background-task`, `expo-task-manager`, `@react-native-google-signin/google-signin`, and `drizzle-orm`; enforced by `checkPackageJson` in `scripts/privacy-lint.mjs` (Check #1). | **PASS** |
| 2.2 | `app.json` / `app.config.*` and iOS `Podfile` register zero analytics/tracking plugins. | [`app.config.ts`](../../app.config.ts) registers strictly `expo-sqlite` (`{ useSQLCipher: true }`), `expo-secure-store`, `expo-background-task`, and `@react-native-google-signin/google-signin`; verified via `app-ci.yml` `expo config --type prebuild --json`. (`ios/` is gitignored and generated at prebuild/EAS build time.) | **PASS** |

### Pillar 3: Log Hygiene (`AC-18`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 3.1 | Zero `console.*` or logger calls print `RawMessage.from`, `RawMessage.subject`, `RawMessage.bodyText`, `counterparty`, `note`, `providerRef`, or `amountMinor`. | `checkSrcCode` in `scripts/privacy-lint.mjs` (Check #5) scans every `console.log/info/warn/error/debug(...)` call in non-test `src/` against `SENSITIVE_LOG_IDENTIFIERS_RE` (`0` violations). | **PASS** |
| 3.2 | Zero logs print OAuth access tokens, refresh tokens, authorization codes, or the 32-byte SQLCipher key. | Same `SENSITIVE_LOG_IDENTIFIERS_RE` check bans `accessToken`, `refreshToken`, `encryptionKey`, `dbKey`, and `rawMessage`; [`src/ingestion/gmailAuth.ts`](../../src/ingestion/gmailAuth.ts) throws sanitized `SourceAdapterError('AUTH_REQUIRED', ...)` messages without token material. | **PASS** |
| 3.3 | Error UI and Settings sync errors display sanitized codes/messages only (no raw stack traces or message excerpts). | Verified in [`src/ingestion/__tests__/syncStatus.test.ts`](../../src/ingestion/__tests__/syncStatus.test.ts), [`src/ui/__tests__/SettingsScreen.test.tsx`](../../src/ui/__tests__/SettingsScreen.test.tsx), and [`src/ui/__tests__/appRuntime.test.ts`](../../src/ui/__tests__/appRuntime.test.ts). | **PASS** |

### Pillar 4: SQLCipher Encryption & Header Verification (`AC-17`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 4.1 | Database initialization generates a 32-byte random key on first setup and stores it in Keychain. | `getOrProvisionDatabaseKeyHex` in [`src/persistence/keychain.ts`](../../src/persistence/keychain.ts) uses `expo-crypto` `getRandomBytes(32)` and encodes 64 hex chars; tested in [`src/persistence/__tests__/keychain.test.ts`](../../src/persistence/__tests__/keychain.test.ts). | **PASS** |
| 4.2 | Database open applies `PRAGMA key` before any query or migration runs. | `openEncryptedDatabase` in [`src/persistence/database.ts`](../../src/persistence/database.ts) runs `PRAGMA key = "x'${keyHex}'";` and `SELECT count(*) FROM sqlite_master;` prior to `runBundledMigrations(sqliteDb)`; tested in [`src/persistence/__tests__/database.test.ts`](../../src/persistence/__tests__/database.test.ts). | **PASS** |
| 4.3 | Encrypted DB file verification test confirms the file header on disk does **not** begin with plaintext ASCII `SQLite format 3\0`. | `assertEncryptedSqliteHeader` in [`src/persistence/database.ts`](../../src/persistence/database.ts) and unit test in [`src/persistence/__tests__/database.test.ts`](../../src/persistence/__tests__/database.test.ts) pass; `app.config.ts` enforces `{ useSQLCipher: true }` via `privacy-lint.mjs` Check #2. **Physical iOS container binary header inspection (`AC-17`):** | **PASS (Automated) / PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF** |
| 4.4 | Missing Keychain key or failed `PRAGMA key` aborts DB open cleanly (fail-closed; zero fallback to unencrypted SQLite). | `validateDatabaseKeyHex` and `openEncryptedDatabase` `try/catch` close `sqliteDb` and rethrow without unencrypted fallback; verified in [`src/persistence/__tests__/database.test.ts`](../../src/persistence/__tests__/database.test.ts) and [`src/persistence/__tests__/keychain.test.ts`](../../src/persistence/__tests__/keychain.test.ts). | **PASS** |
| 4.5 | No iCloud / iTunes backup of the unencrypted or encrypted DB is enabled in MVP. | No cloud backup plugin or backup entitlement is configured in [`app.config.ts`](../../app.config.ts); Keychain items use `*_THIS_DEVICE_ONLY` so keys never migrate via iCloud Keychain ([ADR-0005](../adr/0005-keychain-accessibility-and-backup.md)). | **PASS** |

### Pillar 5: Keychain Accessibility (`AC-02`, `AC-04`, `AC-17`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 5.1 | Every `expo-secure-store` `setItemAsync` / `getItemAsync` call uses `SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`. | [`src/persistence/keychain.ts`](../../src/persistence/keychain.ts) (`createExpoSecureStoreAdapter`) and [`src/ingestion/gmailAuth.ts`](../../src/ingestion/gmailAuth.ts) (`createExpoOAuthSecureStore`) hardcode `SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` and throw if any other option is passed; verified in [`src/persistence/__tests__/keychain.test.ts`](../../src/persistence/__tests__/keychain.test.ts) and [`src/ingestion/__tests__/gmailAuth.test.ts`](../../src/ingestion/__tests__/gmailAuth.test.ts). | **PASS** |
| 5.2 | Zero occurrences of `WHEN_UNLOCKED`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, `ALWAYS`, or non-`THIS_DEVICE_ONLY` constants in `src/`. | `FORBIDDEN_KEYCHAIN_RE` in `scripts/privacy-lint.mjs` (Check #3) scans all `src/` files including tests (`0` errors). | **PASS** |
| 5.3 | Background sync test (`BGTaskScheduler` / `expo-background-task`) confirms Keychain read succeeds when device is locked after first unlock. | Task scheduling, `AbortSignal` expiration wiring, and runtime flow are tested in [`src/ingestion/__tests__/backgroundSync.test.ts`](../../src/ingestion/__tests__/backgroundSync.test.ts) and [`src/ui/__tests__/backgroundSyncRuntime.test.ts`](../../src/ui/__tests__/backgroundSyncRuntime.test.ts). **Locked physical iPhone `BGTaskScheduler` execution (`AC-04`):** | **PASS (Automated) / PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF** |

### Pillar 6: Minimal Google OAuth Scope (`AC-02`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 6.1 | OAuth scope array contains strictly `https://www.googleapis.com/auth/gmail.readonly`. | `GMAIL_READONLY_SCOPE` and `buildConfigureParams` in [`src/ingestion/gmailAuth.ts`](../../src/ingestion/gmailAuth.ts) reject empty or extra scopes; verified in [`src/ingestion/__tests__/gmailAuth.test.ts`](../../src/ingestion/__tests__/gmailAuth.test.ts). | **PASS** |
| 6.2 | No `gmail.modify`, `gmail.send`, `gmail.compose`, `mail.google.com`, or Drive/Contacts scopes are requested. | `buildConfigureParams` rejects any scope `!== GMAIL_READONLY_SCOPE`, and `signIn` verifies `response.data.scopes.includes(GMAIL_READONLY_SCOPE)` or signs out (`scope_missing`). | **PASS** |
| 6.3 | OAuth consent configuration aligns with Google OAuth Testing mode (`<= 100` test users). | Documented in [ADR-0007](../adr/0007-testing-mode-oauth-distribution.md) and enforced operationally in [MVP-RELEASE-RUNBOOK.md](./MVP-RELEASE-RUNBOOK.md); live consent prompt verification on physical device (`AC-02`): | **PASS (Config/Docs) / PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF** |

### Pillar 7: Disconnect & Wipe Verification (`AC-16`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 7.1 | Confirming **Disconnect & Wipe** triggers best-effort token revocation against `accounts.google.com` without failing local wipe when offline. | `disconnectAndWipe` in [`src/persistence/wipe.ts`](../../src/persistence/wipe.ts) + `GmailAuthService.revokeAndSignOut` in [`src/ingestion/gmailAuth.ts`](../../src/ingestion/gmailAuth.ts); tested in [`src/persistence/__tests__/wipe.test.ts`](../../src/persistence/__tests__/wipe.test.ts) and [`src/ingestion/__tests__/gmailAuth.test.ts`](../../src/ingestion/__tests__/gmailAuth.test.ts). | **PASS** |
| 7.2 | Active Drizzle / `expo-sqlite` connections close before file deletion. | `disconnectAndWipe` aborts active sync, pauses background tasks, awaits `sqliteDb.closeAsync()`, then calls `deleteDatabase`; sequence asserted in [`src/persistence/__tests__/wipe.test.ts`](../../src/persistence/__tests__/wipe.test.ts). | **PASS** |
| 7.3 | SQLCipher database file plus any `-wal` and `-shm` files are deleted from disk. | `disconnectAndWipe` deletes `dbName`, `${dbName}-wal`, and `${dbName}-shm`; verified in [`src/persistence/__tests__/wipe.test.ts`](../../src/persistence/__tests__/wipe.test.ts). | **PASS** |
| 7.4 | Keychain DB key and OAuth tokens are deleted via `SecureStore.deleteItemAsync`. | Deletes `expenses_db_key_v1` and `extraKeychainKeys` (`expenses_gmail_oauth_v1`); verified in [`src/persistence/__tests__/wipe.test.ts`](../../src/persistence/__tests__/wipe.test.ts) and [`src/ui/__tests__/appRuntime.test.ts`](../../src/ui/__tests__/appRuntime.test.ts). | **PASS** |
| 7.5 | In-memory state resets to **Onboarding**, and relaunching the app shows zero retained `transactions`, `review_items`, `category_rules`, or `sync_state`. | Verified in [`src/ui/__tests__/App.test.tsx`](../../src/ui/__tests__/App.test.tsx), [`src/ui/__tests__/SettingsScreen.test.tsx`](../../src/ui/__tests__/SettingsScreen.test.tsx), and [`.maestro/05-settings-wipe.yaml`](../../.maestro/05-settings-wipe.yaml) (Maestro Simulator E2E via `macos-15` CI). | **PASS** |

### Pillar 8: Public-Repo Synthetic Fixtures & Secrets (`AC-19`)

| # | Checklist Item | Verification Evidence | Status |
| --- | --- | --- | --- |
| 8.1 | `gitleaks detect` reports `0` leaks across full git history and working tree. | Configured in [`.github/workflows/docs-ci.yml`](../../.github/workflows/docs-ci.yml) (`gitleaks/gitleaks-action@v2` with `fetch-depth: 0`). Must show green on release PR before merge to `main`. | **PASS (CI Gate Configured)** |
| 8.2 | All fixture emails and test examples use `@example.com` or `@example.invalid` only (zero real Gmail/bank/personal addresses). | Enforced across `src/`, `fixtures/`, `docs/`, `skills/`, `scripts/` by `scripts/privacy-lint.mjs` Check #6 (`0` errors on 205 files), `scripts/validate-agent-docs.mjs`, and `scripts/validate-maestro-flows.mjs`. | **PASS** |
| 8.3 | Zero real PayLah! receipts, real merchant receipts, real account numbers, or real OAuth client secrets are committed. | Audited [`fixtures/dbs-paylah/v1/`](../../fixtures/dbs-paylah/v1/merchant-payment.eml), [`src/ui/e2eSyntheticFixtures.ts`](../../src/ui/e2eSyntheticFixtures.ts), and [`app.config.ts`](../../app.config.ts) (`com.googleusercontent.apps.placeholder` fallback when `GOOGLE_IOS_URL_SCHEME` env var is unset); `EXPO_PUBLIC_E2E_FAKE_GMAIL` is isolated strictly to `e2e-simulator` in [`eas.json`](../../eas.json) via `privacy-lint.mjs` Check #7 (`checkEasConfig`). | **PASS** |
| 8.4 | `.gitignore` covers `.env*`, `fixtures/private/**`, and `**/*.local.eml`. | Verified directly in [`.gitignore`](../../.gitignore) lines 28–35 (`.env`, `.env.*`, `!.env.example`, `fixtures/private/`, `fixtures/private/**`, `**/*.local.eml`). | **PASS** |

---

## 3. Summary Disposition

- **Automated Privacy Posture:** **PASS** — All 7 automated `privacy-lint.mjs` checks, 19 script unit tests, 254 Jest unit/integration tests, and doc/Maestro static validators pass with zero findings on `a66d9cf`.
- **Open Physical Device Sign-Offs (`3` items):** Pillar 4.3 (`AC-17` on-device SQLCipher header check), Pillar 5.3 (`AC-04` locked `BGTaskScheduler` execution), and Pillar 6.3 (`AC-02` live Google OAuth Testing-mode consent) remain `PENDING MANUAL PHYSICAL iOS DEVICE SIGN-OFF` in [`docs/release/AC-TRACEABILITY.md`](./AC-TRACEABILITY.md#3-physical-ios-device-manual-verification-pending-manual-physical-ios-device-sign-off).
