# M1: Domain & Encrypted Persistence — Design Specification

- **Date:** 2026-12-13
- **Milestone:** M1 (Domain & Encrypted Persistence)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch:** `feat/m1-domain-persistence` (stacked on `feat/m0-foundation-bootstrap` @ `1e0b151`)
- **Governing Docs:** [AGENTS.md](../../../AGENTS.md) · [PLAN.md](../../PLAN.md) · [GLOSSARY.md](../../GLOSSARY.md) · [architecture.md](../../architecture.md) · [privacy.md](../../privacy.md) · [acceptance-criteria.md](../../acceptance-criteria.md) · [ADR-0004](../../adr/0004-sqlcipher-drizzle-minor-units.md) · [ADR-0005](../../adr/0005-keychain-accessibility-and-backup.md) · [ADR-0008](../../adr/0008-strict-quality-gates.md)

---

## 1. Intent & Why

Implement the pure TypeScript financial domain (`src/domain/`) and the fail-closed SQLCipher + Drizzle ORM encrypted persistence layer (`src/persistence/`) so that all subsequent ingestion (`M2`–`M5`) and UI (`M6`) work operates exclusively on integer minor-unit money, deterministic `TxnKind` spend semantics, dual-deduplicated storage, Keychain-managed 256-bit keys (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), and atomic **Disconnect & Wipe**.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Implement pure integer minor-unit money arithmetic and deterministic ISO-4217 formatting (`src/domain/money.ts`) with zero floating-point math (`AC-08`, `AC-13`).
- Implement `countsTowardSpend(kind: TxnKind)` and `calculateSpendTotal(records)` (`src/domain/spend.ts`) respecting `counts_toward_spend` and `is_excluded` (`AC-08`, `AC-13`).
- Define the 7 canonical Glossary system categories, conservative Singapore keyword seed rules (`priority: 100`, `source: 'seed'`), and deterministic rule matcher + "remember my choice" user-rule builder (`priority: 10`, `source: 'user'`, `matchType: 'exact'`) in `src/domain/categorization.ts` (`AC-12`).
- Define the 5 canonical Drizzle SQLite tables (`categories`, `transactions`, `review_items`, `category_rules`, `sync_state`) in `src/persistence/schema.ts` with versioned `drizzle-kit` SQL migrations bundled as TypeScript modules (`AC-09`, `AC-17`).
- Implement 32-byte Keychain key provisioning via `expo-crypto` + `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, key `expenses_db_key_v1`) in `src/persistence/keychain.ts` (`AC-17`).
- Implement fail-closed SQLCipher database opening (`PRAGMA key = "x'<64-hex>'"`, `PRAGMA foreign_keys = ON`, `SELECT count(*) FROM sqlite_master;`, `assertEncryptedSqliteHeader`) and migration execution in `src/persistence/database.ts` (`AC-17`).
- Implement clean repositories (`TransactionRepository`, `ReviewRepository`, `SyncStateRepository`, `CategoryRepository`) preserving user edits on duplicate ingestion (`AC-09`, `AC-10`, `AC-12`, `AC-13`, `AC-15`) and `disconnectAndWipe` (`AC-16`).

### Non-Goals (Deferred to Later Milestones)
- `ProviderParser` registry, `SyncOrchestrator`, and fake `SourceAdapter` (`M2`).
- `DbsPaylahParser` and redacted golden email fixtures (`M3`).
- Live Google Sign-In OAuth and `GmailSourceAdapter` (`M4`).
- `BGTaskScheduler` background scheduling (`M5`).
- The 5 MVP screens (`M6`) and Maestro E2E flows (`M7`).

### Anti-Goals
- Never store or sum monetary values with IEEE-754 floats.
- Never fall back to unencrypted SQLite when Keychain access or `PRAGMA key` fails.
- Never use `WHEN_UNLOCKED` or iCloud-backed Keychain accessibility constants anywhere in `src/` (including tests).
- Never emit `console.*` logs containing financial fields, tokens, keys, or raw receipt data.

---

## 3. Approaches Considered & Locked Decisions

Resolved via `/grill-me` with the Human Product Owner:

| Branch | Considered Options | Locked Choice & Rationale |
| --- | --- | --- |
| **1. Branch Base** | Stacked off M0 PR branch vs wait for manual merge | **Branch `feat/m1-domain-persistence` off `feat/m0-foundation-bootstrap`** while M0 PR `#1` remains open for Human PO merge. |
| **2. Seeded Categories & Rules** | 7 Glossary categories + SG seed rules vs 7 categories only vs expanded categories | **7 Glossary system categories** (`Food & Dining`, `Transport`, `Groceries`, `Bills & Utilities`, `Transfers`, `Shopping`, `Uncategorized`) + conservative SG keyword rules (`priority: 100`, `source: 'seed'`); user "remember my choice" rules at `priority: 10`, `source: 'user'`. |
| **3. Money & ISO-4217 Formatting** | Multi-currency ISO exponents + deterministic format vs SGD-only vs `Intl` | **ISO-4217 exponents** (`0`-decimal `JPY`/`KRW`/`VND`, `3`-decimal `BHD`/`KWD`/`OMR`, default `2`-decimal `SGD`/etc.), strict integer & same-currency arithmetic guards, deterministic `formatMinor` (`SGD 12.50`, `-SGD 12.50`, `JPY 500`, `KWD 1.250`). |
| **4. Migrations & SQLite Test Harness** | Bundled TS migrations + `node:sqlite` Jest adapter vs `better-sqlite3` vs `sql.js` | **Bundled TS migrations (`drizzle-kit generate`) + `node:sqlite` (`DatabaseSync`) adapter** implementing `expo-sqlite`'s `SQLiteDatabase` contract for real `drizzle-orm/expo-sqlite` integration tests in Jest with zero C++ native build deps. |
| **5. Delivery Scope** | Complete all 4 M1 stages locally vs auto-push PR | **Complete all 4 M1 stages locally on `feat/m1-domain-persistence`** via `/swarm` + TDD + signed handoffs + fresh 9-gate `VERIFICATION REPORT`, stopping before push/PR for Human PO review. |

---

## 4. Technical Design & Module Contracts

### 4.1 Pure Domain Layer (`src/domain/`)
- **`src/domain/money.ts`:**
  - `Money` (`{ amountMinor: number; currency: string }`).
  - `getCurrencyMinorExponent(currency: string): 0 | 2 | 3` (`JPY`/`KRW`/`VND`/`CLP`/`ISK`/`PYG`/`UGX`/`RWF` -> `0`; `BHD`/`IQD`/`JOD`/`KWD`/`LYD`/`OMR`/`TND` -> `3`; standard 3-letter ISO-4217 uppercase -> `2`; invalid currency codes throw).
  - `assertSafeIntegerMinor(amountMinor: number)`, `normalizeCurrency(currency: string): string`.
  - `addMinor(a: Money, b: Money): Money`, `sumMinor(items: readonly Money[], currency: string): Money` (throw on mixed currency or unsafe integer).
  - `parseMajorToMinor(majorInput: string, currency: string): number` (pure string/BigInt/integer digit parsing without `parseFloat`, rejecting scientific notation, excessive decimal places, or non-numeric characters).
  - `formatMinor(amountMinor: number, currency: string): string` (deterministic `'SGD 12.50'`, `'-SGD 12.50'`, `'JPY 500'`, `'KWD 1.250'`).
- **`src/domain/spend.ts`:**
  - `countsTowardSpend(kind: TxnKind): boolean` (`true` for `'merchant_payment' | 'bill_payment' | 'transfer_sent'`; `false` for `'refund' | 'inflow'`).
  - `SpendCalculable` (`{ kind: TxnKind; amountMinor: number; currency: string; isExcluded: boolean; countsTowardSpend?: boolean }`).
  - `calculateSpendTotal(records: readonly SpendCalculable[], currency: string): number` (filters `countsTowardSpend(record.kind) && !record.isExcluded` — also honors explicit `record.countsTowardSpend === false` if provided — and enforces single-currency integer sum).
- **`src/domain/categorization.ts`:**
  - `SystemCategorySeed` and `SYSTEM_CATEGORIES` (7 Glossary categories with deterministic slug IDs `cat_food_dining`, `cat_transport`, `cat_groceries`, `cat_bills_utilities`, `cat_transfers`, `cat_shopping`, `cat_uncategorized`, `isSystem: true`, `sortOrder: 10..70`).
  - `CategoryRuleMatchType = 'exact' | 'contains'`, `CategoryRuleSource = 'seed' | 'user'`, `CategoryRule`, `DEFAULT_SEED_CATEGORY_RULES` (`priority: 100`, `source: 'seed'`, e.g., `kopitiam`, `grabfood`, `fairprice`, `simplygo`, `sp group`, `singtel`).
  - `normalizePattern(value: string): string` (trim + collapse whitespace + lowercase).
  - `matchCategoryRule(counterparty: string, rules: readonly CategoryRule[]): CategoryRule | null` (deterministic sort by `priority ASC`, then `'exact'` before `'contains'`, then longer normalized pattern first, then rule `id ASC`).
  - `resolveCategoryId(counterparty: string, rules: readonly CategoryRule[], fallbackCategoryId = 'cat_uncategorized'): string`.
  - `buildUserCategoryRuleDraft(counterparty: string, categoryId: string): { pattern: string; matchType: 'exact'; categoryId: string; priority: 10; source: 'user' }`.

### 4.2 Encrypted Persistence Layer (`src/persistence/`)
- **`src/persistence/schema.ts`:** Exact 5 Drizzle `sqliteTable` definitions from [docs/architecture.md](../../architecture.md):
  1. `categories` (`id`, `name` UNIQUE, `icon`, `color`, `is_system`, `sort_order`, `created_at`)
  2. `transactions` (`id`, `source_id`, `source_message_id`, `provider_id`, `provider_ref`, `kind`, `amount_minor`, `currency`, `counterparty`, `occurred_at`, `parser_version`, `counts_toward_spend`, `is_excluded`, `category_id` FK `ON DELETE SET NULL`, `note`, `created_at`, `updated_at`), indexes:
     - `uniqueIndex('transactions_provider_ref_uidx').on(t.providerId, t.providerRef).where(sql\`${t.providerRef} IS NOT NULL\`)`
     - `uniqueIndex('transactions_source_msg_uidx').on(t.sourceId, t.sourceMessageId)`
     - `index('transactions_occurred_at_idx').on(t.occurredAt)`
  3. `reviewItems` (`review_items`: `id`, `source_id`, `source_message_id`, `provider_id`, `received_at`, `subject`, `body_text`, `reason`, `partial_json`, `status`, `resolved_transaction_id` FK `ON DELETE SET NULL`, `created_at`, `updated_at`), indexes: `UNIQUE (source_id, source_message_id)`, `INDEX (status, received_at)`.
  4. `categoryRules` (`category_rules`: `id`, `pattern`, `match_type`, `category_id` FK `ON DELETE CASCADE`, `priority`, `source`, `created_at`, `updated_at`), indexes: `UNIQUE (pattern, match_type)`, `INDEX (priority)`.
  5. `syncState` (`sync_state`: `source_id` PK, `cursor`, `status`, `last_sync_at`, `last_success_at`, `last_error_code`, `updated_at`).
- **`src/persistence/migrations/`:** `drizzle.config.ts` (`dialect: 'sqlite'`, `driver: 'expo'`) generating versioned SQL under `src/persistence/migrations/` + TypeScript bundle (`migrations.ts`) executed safely after `PRAGMA key`.
- **`src/persistence/keychain.ts`:**
  - `DB_KEYCHAIN_ITEM = 'expenses_db_key_v1'`, `KEYCHAIN_ACCESSIBILITY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY'`.
  - Injectable `SecureStoreAdapter` & `RandomBytesProvider` defaulting to `expo-secure-store` (`SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`) and `expo-crypto.getRandomBytes(32)`.
  - `getOrProvisionDatabaseKeyHex(...)`: returns validated 64-char hex key, generating & storing 32 random bytes on first run; fails closed if stored key is malformed rather than silently overwriting or degrading.
- **`src/persistence/database.ts`:**
  - `openEncryptedDatabase({ dbName, directory, secureStore, sqliteOpener, randomBytes, fileHeaderReader })`:
    1. Obtains 64-hex key from Keychain (aborts if Keychain read/provision fails — fail-closed).
    2. Opens SQLite DB, executes `PRAGMA key = "x'<64-hex>'"`, `PRAGMA foreign_keys = ON;`, and verifies readability (`SELECT count(*) FROM sqlite_master;`).
    3. Verifies disk header via optional `fileHeaderReader` if DB file exists: rejects plaintext `SQLite format 3\0` magic bytes (`assertEncryptedSqliteHeader`).
    4. Runs bundled Drizzle migrations cleanly in a versioned `__drizzle_migrations` transaction.
- **Repositories (`src/persistence/repositories/`):**
  - `TransactionRepository`: `insertIfNew` (idempotent dual-dedupe via `(provider_id, provider_ref)` and `(source_id, source_message_id)` checking existing row or `SQLITE_CONSTRAINT_UNIQUE` — never overwriting user `category_id`, `note`, or `is_excluded`), `getById`, `listByMonth`, `updateUserFields`, `getMonthlySpendTotalMinor` (SQL `COALESCE(SUM(amount_minor), 0)` where `counts_toward_spend = 1 AND is_excluded = 0 AND currency = ?`).
  - `ReviewRepository`: `upsertPending` (on `(source_id, source_message_id)`), `listPending`, `countPending`, `markResolved`, `markDismissed`.
  - `SyncStateRepository`: `getBySourceId`, `upsertState` (enforcing sanitized `last_error_code` matching `/^[A-Z0-9_]{1,64}$/` when non-null so PII/stack traces never persist).
  - `CategoryRepository`: `seedDefaults` (idempotent insert of `SYSTEM_CATEGORIES` + `DEFAULT_SEED_CATEGORY_RULES`), `listCategories`, `listRules`, `upsertUserRule`.
- **`src/persistence/wipe.ts`:**
  - `disconnectAndWipe(...)`: cancels active sync (`AbortController`), calls best-effort `revokeOAuth()` (ignoring offline/already-revoked errors), closes DB handle (`closeAsync`), deletes DB + `-wal` + `-shm` files, deletes all app Keychain keys (`expenses_db_key_v1`, plus injected extra Keychain keys), and runs `resetInMemoryState()`.
