# ADR-0004: SQLCipher, Drizzle ORM, and Integer Minor-Unit Money

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Local storage on the device holds sensitive financial history (amounts, counterparties, notes, and unparsed receipt bodies in `review_items`), must enforce strict idempotency across sync retries, and must calculate exact daily/monthly spend totals without floating-point drift.

## Decision

1. **Encrypted Storage:** Use `expo-sqlite` with **SQLCipher enabled** (`useSQLCipher: true`), keyed with a 32-byte random key stored in the iOS Keychain ([ADR-0005](0005-keychain-accessibility-and-backup.md)).
2. **ORM & Migrations:** Use **Drizzle ORM** with versioned SQL migrations over the five canonical tables: `transactions`, `review_items`, `categories`, `category_rules`, and `sync_state`.
3. **Money Representation:** Represent all monetary values as **integer minor units** (`amount_minor: integer`) paired with an ISO-4217 currency code (`currency: text`, e.g. `'SGD'`).
4. **Deduplication:** Enforce two unique indexes on `transactions`: `(provider_id, provider_ref)` and `(source_id, source_message_id)`.

## Consequences

- **Positive:**
  - AES-256 encryption at rest ensures raw database files extracted from the app container are unreadable without the Keychain key.
  - Integer minor units eliminate `0.1 + 0.2 !== 0.3` rounding errors in monthly totals and comparisons.
  - Dual unique indexes guarantee idempotent ingestion whether a provider supplies a transaction reference (`provider_ref`) or not.
  - Versioned Drizzle migrations provide deterministic schema upgrades across app releases.
- **Negative / Trade-offs:**
  - Requires Expo dev build ([ADR-0003](0003-expo-typescript-eas.md)) for SQLCipher native support.
  - Display formatting must convert minor units using currency-specific exponent rules (e.g., 2 decimal places for `SGD`).

## Alternatives Rejected

1. **Plaintext SQLite (`useSQLCipher: false`):** Leaves financial records and raw email excerpts in `review_items` unencrypted inside the app sandbox SQLite file.
2. **AsyncStorage / JSON Flat Files:** Lacks transactional atomicity, unique constraint enforcement for deduplication, indexed date-range queries, and structured migrations.
3. **IEEE-754 `REAL` / JS `number` Dollars:** Introduces floating-point precision errors in financial aggregation.
4. **String Decimals Without Minor-Unit Integers:** Complicates SQLite `SUM(...)` aggregations and indexing.
