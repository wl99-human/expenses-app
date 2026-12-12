# Privacy & Security Specification

This document defines the privacy architecture, threat model, storage security invariants, network allowlist, public-repository rules, and verification requirements for `expenses-app`. It is normative for all implementation, review, and release gates alongside [AGENTS.md](../AGENTS.md) and [architecture.md](./architecture.md).

## 1. Core Privacy Principle

All financial email ingestion, parsing, categorization, and storage happen **strictly on-device**. There is no backend server, no telemetry pipeline, and no cloud sync or cloud backup in the MVP ([ADR-0002](./adr/0002-on-device-gmail-ingestion.md), [ADR-0005](./adr/0005-keychain-accessibility-and-backup.md)). Gmail remains the upstream source of truth for original messages.

## 2. On-Device Data Flow

```mermaid
flowchart LR
    G["Gmail API (googleapis.com)\ngmail.readonly"] -->|"TLS 1.2+ OAuth2"| SA["SourceAdapter\n(GmailAdapter)"]
    SA -->|"RawMessage (in-memory)"| PP["ProviderParser\n(DbsPaylahParser)"]
    PP -->|"ParseResult"| ING["Ingestion & Categorizer\n(in-memory)"]
    ING -->|"SQLCipher write"| DB[("SQLCipher DB\n(expo-sqlite)")]
    KC["iOS Keychain\n(expo-secure-store)\nAFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY"] -->|"32-byte DB key\n& OAuth tokens"| DB
    KC -->|"OAuth access/refresh"| SA
    DB -->|"Read/Update"| UI["5 MVP Screens\n(Local UI Only)"]
```

- `RawMessage` bodies exist in memory only long enough for deterministic parsing and deduplication, and are never persisted wholesale in logs or unencrypted files.
- `transactions`, `review_items`, `categories`, `category_rules`, and `sync_state` reside exclusively inside the SQLCipher-encrypted SQLite database.

## 3. Threat Model

| Threat | Impact | Mitigation & Invariant |
| --- | --- | --- |
| **Unencrypted local database exfiltration** (device backup, filesystem inspection, jailbreak) | Exposure of amounts, merchants, notes, and sync state | SQLCipher encryption enabled on `expo-sqlite`; 32-byte random key stored in iOS Keychain (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`); no iCloud/iTunes backup of DB key (`THIS_DEVICE_ONLY`) and no cloud backup of DB in MVP ([ADR-0004](./adr/0004-sqlcipher-drizzle-minor-units.md), [ADR-0005](./adr/0005-keychain-accessibility-and-backup.md)). |
| **Background task key access failure** | Sync silently fails or falls back to unencrypted storage | Keychain accessibility MUST be `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (never `WHEN_UNLOCKED`) so `expo-background-task` (`BGTaskScheduler`) can decrypt the DB after first unlock. Missing key aborts sync rather than opening an unencrypted DB. |
| **Over-privileged Google OAuth scope** | App or token compromise can modify/delete/send user email | OAuth scope is strictly minimal: `https://www.googleapis.com/auth/gmail.readonly` only. App operates in Google OAuth Testing mode (`<= 100` test users, [ADR-0007](./adr/0007-testing-mode-oauth-distribution.md)). |
| **Data leakage to third-party servers or analytics** | Financial behavior leaked off-device | Outbound network allowlist restricted to `*.googleapis.com` and `accounts.google.com` only. Zero analytics, crash-reporting, or ad SDKs permitted. |
| **PII / financial data in device or CI logs** | Account numbers, merchants, or amounts leaked in console/crash logs | Logging ban on PII, email addresses, email subjects/bodies, merchants/counterparties, `providerRef`, and `amountMinor`. Logs may emit only sanitized error codes, counts, timings, and opaque message IDs when strictly necessary. |
| **Real user receipts or secrets committed to public repo** | Permanent exposure of personal financial data or OAuth secrets | Only synthetic fixtures using `@example.com` / `@example.invalid` are allowed in git. Enforced by `.gitignore`, `gitleaks`, and privacy lint in CI ([ADR-0008](./adr/0008-strict-quality-gates.md)). |
| **Incomplete disconnect / account switch** | Residual transactions or tokens left on device | Settings **Disconnect & Wipe** revokes/clears OAuth tokens, deletes the SQLCipher database file, removes the Keychain DB key and token entries, resets in-memory state, and returns to Onboarding. |

## 4. Outbound Network Allowlist

In MVP, the application binary MUST NOT initiate outbound network requests to any host outside:

1. `accounts.google.com` — Google OAuth 2.0 authorization and token exchange/revocation.
2. `*.googleapis.com` — Gmail REST API (`gmail.googleapis.com`) for `gmail.readonly` message listing and retrieval.

Prohibited outbound targets:
- Any analytics, telemetry, error-monitoring, A/B testing, or attribution endpoint (e.g., Sentry, Amplitude, Mixpanel, Segment, Firebase Analytics, Crashlytics).
- Any developer-hosted backend, proxy, or LLM endpoint.
- Any third-party image/favicon fetcher for merchant logos.

## 5. Keychain & SQLCipher Invariants

1. **Key generation:** On first DB initialization, generate 32 cryptographically random bytes (`256`-bit key).
2. **Keychain accessibility:** Store the DB key and OAuth tokens in `expo-secure-store` using `SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`.
   - `WHEN_UNLOCKED` and `WHEN_UNLOCKED_THIS_DEVICE_ONLY` are **banned** because iOS `BGTaskScheduler` runs while the device may be locked after initial unlock.
   - Non-`_THIS_DEVICE_ONLY` constants are **banned** so secrets never migrate via iCloud Keychain/device backups.
3. **SQLCipher enforcement:** Every database open must apply `PRAGMA key` before schema access and verify encryption is active (file header must not start with the plaintext `SQLite format 3` magic bytes).
4. **No unencrypted fallback:** If Keychain read fails or SQLCipher pragma fails, fail closed with a recoverable user error; never create or query an unencrypted SQLite file.
5. **Minor-unit representation:** Store monetary values strictly as integer minor units (`amount_minor`) plus 3-letter ISO currency code (`currency`), avoiding floating-point drift.

## 6. Logging, Telemetry, and Error-Reporting Bans

- **Zero analytics SDKs:** `package.json` and native iOS `Podfile` / Expo config plugins must contain zero analytics, tracking, or remote crash-reporting packages.
- **Zero PII in logs:** `console.log`, `console.info`, `console.warn`, `console.error`, and any logger wrapper must NEVER log:
  - Email addresses, `from`, `subject`, `bodyText`, or raw PayLah! snippets
  - Merchant/counterparty names, notes, `providerRef`, or `amountMinor`
  - OAuth access tokens, refresh tokens, authorization codes, or the SQLCipher key
- **Allowed operational telemetry (local-only console in dev):** Sync duration, message count fetched, counts of `ok` vs `review` vs `deduped`, and sanitized error category codes (e.g., `AUTH_EXPIRED`, `NETWORK_OFFLINE`, `RATE_LIMITED`).

## 7. Public-Repository & Synthetic-Fixture Policy

This repository is public. Contributors and agents MUST obey:

1. **No real receipts or PII:** Never commit real DBS PayLah! emails, `.eml` exports, screenshots containing real transactions, real names, real account numbers, or real email addresses.
2. **Synthetic fixtures only:** Golden fixtures under `fixtures/` MUST be hand-crafted or thoroughly scrubbed synthetic examples using only `@example.com` or `@example.invalid` domains, synthetic reference IDs (e.g., `SYNTH-REF-0001`), and generic merchant names (e.g., `Kopitiam Example`).
3. **Local overrides ignored:** `.gitignore` ignores `.env*`, `fixtures/private/**`, and `**/*.local.eml`.
4. **Automated scanning:** Every push and PR runs `gitleaks` and the docs/code privacy lint checks.

## 8. Disconnect & Wipe Verification Contract

When the user triggers **Disconnect & Wipe** in Settings and confirms the destructive action:

1. Attempt best-effort OAuth token revocation with `accounts.google.com` (do not block local wipe if offline).
2. Close all active Drizzle / `expo-sqlite` handles.
3. Delete the SQLCipher database file (and any `-wal` / `-shm` companion files) from disk.
4. Delete the DB encryption key and OAuth tokens from `expo-secure-store` (`Keychain`).
5. Clear all in-memory stores/caches and reset navigation to the **Onboarding** screen.
6. Re-opening the app immediately after wipe must present Onboarding with zero retained transactions, review items, category rules, or sync cursors.

## 9. Verification & Audit

Privacy compliance is verified at every PR and release gate using [privacy-verification/SKILL.md](../skills/privacy-verification/SKILL.md) and [verification-loop/SKILL.md](../skills/verification-loop/SKILL.md). Acceptance requirements for privacy and wipe behavior are formalized in [acceptance-criteria.md](./acceptance-criteria.md) (`AC-16` through `AC-19`).
