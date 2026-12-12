# Acceptance Criteria (`AC-01` – `AC-20`)

This document defines the canonical, testable acceptance criteria for the `expenses-app` MVP. Every criterion uses **Given / When / Then** format and must be mapped to automated unit/integration tests, Maestro E2E flows, or signed manual evidence per [acceptance-validation/SKILL.md](../skills/acceptance-validation/SKILL.md).

See [GLOSSARY.md](./GLOSSARY.md) for domain terms, [architecture.md](./architecture.md) for interfaces and Drizzle schema, [privacy.md](./privacy.md) for security invariants, and [PLAN.md](./PLAN.md) for milestone mapping.

---

## Onboarding, OAuth & Sync

### AC-01: First-Run Onboarding & Privacy Explainer
- **Given** the app is freshly installed or has been disconnected and wiped (no OAuth token and no sync state in SQLCipher)
- **When** the user launches the app
- **Then** the **Onboarding** screen is displayed with a concise on-device privacy explanation (`gmail.readonly` scope, on-device SQLCipher storage, no external server) and a **Connect Gmail** action, and no Gmail network request is issued prior to user action.

### AC-02: Minimal-Scope Google OAuth Consent & Initial Sync
- **Given** the user is on the **Onboarding** screen
- **When** the user completes Google OAuth sign-in consenting strictly to `https://www.googleapis.com/auth/gmail.readonly`
- **Then** OAuth tokens are stored in iOS Keychain via `expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, an initial bounded sync runs through the `GmailSourceAdapter`, parsed transactions populate SQLCipher, and the user lands on the **Expense List** screen.

### AC-03: Incremental Sync on App Open & Pull-to-Refresh
- **Given** the user is authenticated and `sync_state` holds a valid `SyncCheckpoint`
- **When** the app returns to the foreground (app open) or the user triggers pull-to-refresh on the **Expense List**
- **Then** `SourceAdapter.fetchSince(checkpoint, signal)` fetches only messages newer than the saved checkpoint, advances `sync_state` atomically only after persisting parsed results, and updates the visible list without duplicating existing records.

### AC-04: Background Sync via `BGTaskScheduler`
- **Given** the app is authenticated, the device has unlocked at least once since reboot, and `expo-background-task` triggers a scheduled background refresh
- **When** the background task runs while the screen may be locked
- **Then** the app reads the 32-byte DB key and OAuth tokens from Keychain (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), executes incremental sync via `SourceAdapter.fetchSince`, persists any new transactions or `review_items`, and exits cleanly without UI side effects.

---

## Parsing, Spend Semantics & Deduplication

### AC-05: Merchant Payment Recording (`merchant_payment`)
- **Given** a synthetic PayLah! email receipt matching a `merchant_payment` template (e.g., QR/merchant debit of SGD 12.50 at `Kopitiam Example`)
- **When** `DbsPaylahParser.parse(rawMessage)` processes the message and ingestion persists it
- **Then** a row is inserted into `transactions` with `kind = 'merchant_payment'`, `amount_minor = 1250`, `currency = 'SGD'`, `counts_toward_spend = true`, `is_excluded = false`, and the transaction appears in the **Expense List** and increases the monthly spend total by `SGD 12.50`.

### AC-06: Bill Payment Recording (`bill_payment`)
- **Given** a synthetic PayLah! email receipt matching a `bill_payment` template (e.g., biller debit of SGD 84.00)
- **When** `DbsPaylahParser.parse(rawMessage)` processes the message and ingestion persists it
- **Then** a row is inserted into `transactions` with `kind = 'bill_payment'`, `amount_minor = 8400`, `currency = 'SGD'`, `counts_toward_spend = true`, `is_excluded = false`, and the monthly spend total increases by `SGD 84.00`.

### AC-07: Outgoing Transfer Recording (`transfer_sent`)
- **Given** a synthetic PayLah! email receipt matching a `transfer_sent` template (e.g., peer PayLah!/PayNow transfer sent of SGD 25.00)
- **When** `DbsPaylahParser.parse(rawMessage)` processes the message and ingestion persists it
- **Then** a row is inserted into `transactions` with `kind = 'transfer_sent'`, `amount_minor = 2500`, `currency = 'SGD'`, `counts_toward_spend = true`, `is_excluded = false`, and the monthly spend total increases by `SGD 25.00`.

### AC-08: Refund & Inflow Exclusion from Spend Totals (`refund`, `inflow`)
- **Given** synthetic PayLah! email receipts matching `refund` (e.g., SGD 10.00) and `inflow` (e.g., SGD 50.00 received) templates
- **When** `DbsPaylahParser.parse(rawMessage)` processes them and ingestion persists them
- **Then** both rows are stored in `transactions` with `counts_toward_spend = false`, are visible in transaction history clearly labeled as refund/inflow, and contribute `0` to the monthly and daily spend totals.

### AC-09: Idempotent Deduplication by `providerRef` and `sourceMessageId`
- **Given** a transaction with `(provider_id, provider_ref)` or `(source_id, source_message_id)` already exists in `transactions`
- **When** the same message or a duplicate notification referencing the same `(provider_id, provider_ref)` is re-ingested during re-sync or overlap
- **Then** the unique database indexes prevent a second transaction row from being created, existing user edits (category, note, `is_excluded` flag) are preserved, and monthly spend totals remain unchanged.

---

## Needs-Review Queue & Categorization

### AC-10: Unparsed or Low-Confidence Messages Route to Needs-Review Queue
- **Given** a `RawMessage` matches `DbsPaylahParser.matches(msg)` (e.g., from the PayLah! sender pattern) but fails deterministic extraction (`ParseResult` has `status: 'review'`)
- **When** ingestion runs
- **Then** the message is never silently dropped: a pending row is created in `review_items` containing the failure `reason`, any partial fields, and source reference, and the **Needs-Review Inbox** badge increments.

### AC-11: Resolving a Needs-Review Item
- **Given** a pending item exists in the **Needs-Review Inbox**
- **When** the user opens the item, supplies or confirms the required transaction fields (kind, amount, currency, counterparty, date, category), and saves (or marks it as `dismissed` / not an expense)
- **Then** saving creates the normalized `transactions` row (with `counts_toward_spend` derived from `kind`), marks the `review_items` record as `resolved` (or `dismissed`), removes it from the pending inbox, and updates **Expense List** totals accordingly.

### AC-12: Keyword Auto-Categorization & "Remember My Choice" Rule Creation
- **Given** `category_rules` contains keyword rules and the user edits a transaction's category on **Expense Detail** with **"Remember my choice"** enabled
- **When** the user saves the category change
- **Then** a matching keyword rule is persisted in `category_rules` for that counterparty pattern, the current transaction's category updates immediately, and subsequent newly ingested transactions matching that keyword are automatically assigned the remembered category.

---

## Expense List, Detail & Settings

### AC-13: Expense List Grouping by Day & Monthly Total
- **Given** multiple transactions exist across multiple days in the active month, including excluded transactions, `refund`, and `inflow` items
- **When** the user views the **Expense List** screen
- **Then** transactions are grouped chronologically by day (newest first), the monthly spend total sums only rows where `counts_toward_spend = true AND is_excluded = false` in integer minor units formatted cleanly, and empty states render gracefully when no expenses exist.

### AC-14: Expense Detail Edit (Category, Note) & Exclude Toggle
- **Given** a recorded transaction is selected from the **Expense List**
- **When** the user edits its category or note or toggles **Exclude from totals** on the **Expense Detail** screen and saves
- **Then** the updated `category_id`, `note`, and `is_excluded` flag persist in SQLCipher, navigating back to **Expense List** immediately reflects the updated category/note, and toggling `is_excluded = true` removes its `amount_minor` from the monthly spend total without deleting the row.

### AC-15: Settings Sync Status & Recoverable Error Handling
- **Given** the user is authenticated and navigates to the **Settings** screen
- **When** a prior sync succeeded or failed (e.g., offline, Gmail rate limit `429`, or expired/revoked OAuth token `401`)
- **Then** **Settings** displays the last sync timestamp, current sync status, and a sanitized actionable error state (with retry or re-authenticate action) without exposing raw tokens, PII, or stack traces.

---

## Privacy, Security & Extensibility

### AC-16: Disconnect & Wipe Complete Data Removal
- **Given** the user is authenticated with persisted `transactions`, `review_items`, `category_rules`, `sync_state`, Keychain DB key, and OAuth tokens
- **When** the user taps **Disconnect & Wipe** in **Settings** and confirms
- **Then** OAuth tokens are revoked (best-effort if online) and deleted from Keychain, the 32-byte DB key is deleted from Keychain, the SQLCipher database file (including WAL/SHM files) is deleted from disk, in-memory state resets, and the app returns to **Onboarding** with zero retained data on relaunch.

### AC-17: SQLCipher Encryption & Keychain Accessibility Invariant
- **Given** the app creates or opens its local database on iOS
- **When** the database file on disk and Keychain storage calls are inspected
- **Then** the database file does not begin with plaintext `SQLite format 3` header bytes, the 32-byte encryption key is stored via `expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, and failure to access the key aborts DB open rather than falling back to unencrypted SQLite.

### AC-18: Outbound Network Allowlist, Zero Analytics & Log Hygiene
- **Given** the app executes onboarding, sync, background refresh, categorization, and error paths
- **When** outbound network calls, dependencies, and application logs are audited
- **Then** all network traffic targets `accounts.google.com` or `*.googleapis.com` only, zero analytics/crash-reporting SDKs are bundled, and zero PII, email subjects/bodies, merchants, `providerRef`, tokens, or `amountMinor` values appear in logs.

### AC-19: Public-Repo Secret & Fixture Hygiene
- **Given** any commit or pull request in the repository
- **When** CI runs `gitleaks`, privacy lint, and `validate-agent-docs.mjs`
- **Then** zero real email addresses (outside `@example.com`, `@example.invalid`, `@users.noreply.github.com`), real PayLah! receipts, account numbers, or credentials exist anywhere in git history or working tree.

### AC-20: Pluggable `SourceAdapter` & `ProviderParser` Extensibility
- **Given** a developer adds a second `SourceAdapter` or a second `ProviderParser` implementing the canonical interfaces in [architecture.md](./architecture.md)
- **When** the ingestion pipeline runs with the registered adapter and parser
- **Then** messages flow through `SourceAdapter` -> `RawMessage` -> `ProviderParser` registry -> `ParseResult` -> SQLCipher persistence without modifying core domain totals, deduplication logic, or UI screens.
