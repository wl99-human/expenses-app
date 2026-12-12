# Privacy Verification Checklist

Every item below must pass (`PASS`) before `privacy-auditor` or `release-verifier` signs off on a handoff or release PR. See [privacy.md](../../../docs/privacy.md) and [acceptance-criteria.md](../../../docs/acceptance-criteria.md).

## 1. Outbound Network Allowlist (`AC-18`)
- [ ] Static scan of `src/` shows outbound URLs/hosts limited strictly to `accounts.google.com` and `*.googleapis.com`.
- [ ] No developer backend URL, proxy, LLM API, webhook, or third-party merchant-logo fetcher exists.
- [ ] No Expo update / telemetry endpoint sends user or transaction data off-device.

## 2. Zero Analytics & Telemetry SDKs (`AC-18`)
- [ ] `package.json` and lockfile contain zero analytics, A/B testing, attribution, or remote crash-reporting packages (e.g., Sentry, Crashlytics, Amplitude, Mixpanel, Segment, Firebase Analytics, PostHog).
- [ ] `app.json` / `app.config.*` and iOS `Podfile` register zero analytics/tracking plugins.

## 3. Log Hygiene (`AC-18`)
- [ ] Zero `console.*` or logger calls print `RawMessage.from`, `RawMessage.subject`, `RawMessage.bodyText`, `counterparty`, `note`, `providerRef`, or `amountMinor`.
- [ ] Zero logs print OAuth access tokens, refresh tokens, authorization codes, or the 32-byte SQLCipher key.
- [ ] Error UI and Settings sync errors display sanitized codes/messages only (no raw stack traces or message excerpts).

## 4. SQLCipher Encryption & Header Verification (`AC-17`)
- [ ] Database initialization generates a 32-byte random key on first setup and stores it in Keychain.
- [ ] Database open applies `PRAGMA key` before any query or migration runs.
- [ ] Encrypted DB file verification test confirms the file header on disk does **not** begin with plaintext ASCII `SQLite format 3\0`.
- [ ] Missing Keychain key or failed `PRAGMA key` aborts DB open cleanly (fail-closed; zero fallback to unencrypted SQLite).
- [ ] No iCloud / iTunes backup of the unencrypted or encrypted DB is enabled in MVP.

## 5. Keychain Accessibility (`AC-02`, `AC-04`, `AC-17`)
- [ ] Every `expo-secure-store` `setItemAsync` / `getItemAsync` call uses `SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`.
- [ ] Zero occurrences of `WHEN_UNLOCKED`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`, `ALWAYS`, or non-`THIS_DEVICE_ONLY` constants in `src/`.
- [ ] Background sync test (`BGTaskScheduler` / `expo-background-task`) confirms Keychain read succeeds when device is locked after first unlock.

## 6. Minimal Google OAuth Scope (`AC-02`)
- [ ] OAuth scope array contains strictly `https://www.googleapis.com/auth/gmail.readonly`.
- [ ] No `gmail.modify`, `gmail.send`, `gmail.compose`, `mail.google.com`, or Drive/Contacts scopes are requested.
- [ ] OAuth consent configuration aligns with Google OAuth Testing mode (`<= 100` test users).

## 7. Disconnect & Wipe Verification (`AC-16`)
- [ ] Confirming **Disconnect & Wipe** triggers best-effort token revocation against `accounts.google.com` without failing local wipe when offline.
- [ ] Active Drizzle / `expo-sqlite` connections close before file deletion.
- [ ] SQLCipher database file plus any `-wal` and `-shm` files are deleted from disk.
- [ ] Keychain DB key and OAuth tokens are deleted via `SecureStore.deleteItemAsync`.
- [ ] In-memory state resets to **Onboarding**, and relaunching the app shows zero retained `transactions`, `review_items`, `category_rules`, or `sync_state`.

## 8. Public-Repo Synthetic Fixtures & Secrets (`AC-19`)
- [ ] `gitleaks detect` reports `0` leaks across full git history and working tree.
- [ ] All fixture emails and test examples use `@example.com` or `@example.invalid` only (zero real Gmail/bank/personal addresses).
- [ ] Zero real PayLah! receipts, real merchant receipts, real account numbers, or real OAuth client secrets are committed.
- [ ] `.gitignore` covers `.env*`, `fixtures/private/**`, and `**/*.local.eml`.
