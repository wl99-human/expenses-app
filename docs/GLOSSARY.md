# Domain Glossary

Canonical ubiquitous language for the `expenses-app` codebase, ADRs, acceptance criteria, and agent skills. Every TypeScript symbol, database column, UI label, and test fixture must use these exact terms consistently.

> Related docs: [Architecture](architecture.md) · [Privacy & Threat Model](privacy.md) · [Acceptance Criteria](acceptance-criteria.md) · [ADRs](adr/0001-email-receipt-capture.md)

---

## Core Ingestion & Pluggable Pipeline

### `SourceAdapter`
A pluggable transport adapter that fetches raw receipt messages from a single external or local channel (e.g., Gmail API in MVP; iOS SMS filter, Shortcuts, or Share Sheet in future versions) without knowing anything about bank-specific email formats. Exposes `readonly id: string` and `fetchSince(cp: SyncCheckpoint | null, signal: AbortSignal)`. See [ADR-0006](adr/0006-two-axis-pluggable-provider-model.md).

### `RawMessage`
The channel-agnostic envelope emitted by a `SourceAdapter` and passed into the `ProviderParser` registry. Contains `sourceId`, `sourceMessageId`, `receivedAt`, `from`, `subject`, and `bodyText`. Never persisted to plaintext logs.

### `SyncCheckpoint`
An opaque-to-domain cursor persisted in `sync_state` per `sourceId` so incremental sync resumes without re-downloading full message history. For Gmail in MVP, the checkpoint wraps the Gmail `historyId` cursor and timestamp.

### `ProviderParser`
A deterministic, stateless parser registered for a specific financial institution or payment rail (e.g., `DbsPaylahParser` in MVP). Exposes `readonly id: string`, `matches(msg: RawMessage): boolean`, and `parse(msg: RawMessage): ParseResult`.

### `parserVersion`
A semantic version tag embedded on every `ParsedTransaction` (for example, `dbs-paylah@1.0.0`) identifying the exact template ruleset that produced it, enabling targeted re-parsing or audit when a bank changes email formatting.

### `ParsedTransaction`
The normalized domain output of a successful `ProviderParser.parse` call: `providerId`, `providerRef: string | null`, `kind: TxnKind`, `amountMinor: number`, `currency`, `counterparty`, `occurredAt`, and `parserVersion`.

### `ParseResult`
A discriminated union returned by `ProviderParser.parse`:
- `{ status: 'ok'; txn: ParsedTransaction }` — all required fields extracted with deterministic confidence; ready to persist into `transactions`.
- `{ status: 'review'; reason: string; partial?: Partial<ParsedTransaction> }` — ambiguous, partial, or unrecognized format; routed to the **Needs-Review Queue** (`review_items`) rather than silently dropped.

### Golden Fixture
A synthetic or thoroughly redacted email/payload sample stored under `fixtures/` (with real PII, account numbers, and real email addresses stripped and replaced with `@example.com` or `@example.invalid` domains) used to regression-test `ProviderParser` implementations for every `TxnKind` and failure mode.

---

## Transactions, Spend Semantics & Deduplication

### `TxnKind`
The five canonical transaction classifications:
- `'merchant_payment'` — PayLah! payment to a merchant (`counts_toward_spend = true`).
- `'bill_payment'` — PayLah! bill payment (`counts_toward_spend = true`).
- `'transfer_sent'` — Outgoing peer-to-peer transfer (`counts_toward_spend = true`).
- `'refund'` — Merchant or payment reversal credited back (`counts_toward_spend = false`).
- `'inflow'` — Incoming transfer or wallet top-up (`counts_toward_spend = false`).

### `counts_toward_spend`
A boolean attribute derived from `TxnKind` on ingestion (`true` for `merchant_payment`, `bill_payment`, `transfer_sent`; `false` for `refund`, `inflow`). Records with `counts_toward_spend = false` are still parsed, stored, and visible in the feed for transparency, but never added to daily or monthly expense totals.

### `excluded` (`is_excluded`)
A user-controlled boolean toggle on the **Expense Detail** screen allowing the user to manually exclude an individual `counts_toward_spend = true` transaction from monthly and daily spend totals (for example, a split bill later reimbursed) without deleting the record.

### Minor Unit (`amountMinor` / `amount_minor`)
Integer representation of a monetary amount in the smallest indivisible unit of its ISO-4217 currency (e.g., `1250` for `SGD 12.50`, `500` for `JPY 500`). Eliminates IEEE-754 floating-point rounding bugs. See [ADR-0004](adr/0004-sqlcipher-drizzle-minor-units.md).

### Dedupe Key
Either of the two unique database constraints on `transactions` that guarantee idempotent ingestion across retries, background syncs, and full resyncs:
1. `(provider_id, provider_ref)` — prevents duplicate rows when the same bank reference is seen across messages or re-synced (when `provider_ref` is non-null).
2. `(source_id, source_message_id)` — prevents re-ingesting the exact same source message even when `provider_ref` is null.

### Needs-Review Queue (`review_items`)
The persistent inbox of messages where `ProviderParser.parse` returned `{ status: 'review', ... }`. Ensures zero silent drops when DBS or a future provider introduces an unexpected email template. Users inspect and resolve or dismiss items in the **Needs-Review Inbox** screen.

---

## Categorization & Rules

### `Category` (`categories`)
A spending classification (e.g., Food & Dining, Transport, Groceries, Bills & Utilities, Transfers, Shopping, Uncategorized) assigned to a transaction manually or via keyword rules.

### Keyword Auto-Categorization & `category_rules`
Deterministic, on-device keyword matching (`exact` or case-insensitive `contains`) evaluated against `counterparty` when a transaction is ingested. When a user changes a transaction's category on **Expense Detail** and selects **"Remember my choice"**, a high-priority `user` rule is upserted into `category_rules` for future matching transactions.

---

## Storage, Security & Lifecycle

### SQLCipher
AES-256 encrypted SQLite database engine enabled via `expo-sqlite` (`useSQLCipher: true`). Stores all financial records locally on-device; never synced to cloud backups in MVP. See [ADR-0004](adr/0004-sqlcipher-drizzle-minor-units.md).

### Keychain Accessibility (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`)
The mandatory iOS `expo-secure-store` accessibility constant for storing the 32-byte SQLCipher key and OAuth tokens. Permits iOS `BGTaskScheduler` background syncs after the device has unlocked once since reboot while preventing extraction onto other devices or unencrypted backups. (`WHEN_UNLOCKED` is forbidden because it breaks background sync.) See [ADR-0005](adr/0005-keychain-accessibility-and-backup.md).

### Disconnect & Wipe
The atomic destructive action on the **Settings** screen that revokes the Google OAuth grant, clears Google Sign-In session state, closes and deletes the SQLCipher database file (plus WAL/SHM sidecars), deletes Keychain secrets, and returns the app to the **Onboarding** screen.

### Testing Mode (Google OAuth)
The Google Cloud OAuth consent screen publishing state capped at `<= 100` explicitly allowlisted test users, allowing `gmail.readonly` usage for personal/team distribution without triggering a third-party CASA security assessment. See [ADR-0007](adr/0007-testing-mode-oauth-distribution.md).
