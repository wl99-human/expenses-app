---
name: dev-persistence
description: Implements encrypted local storage using expo-sqlite with SQLCipher, Keychain key management (AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY), Drizzle ORM schema and versioned migrations, unique dedupe indexes, integer minor-unit money helpers, and disconnect-and-wipe. Use when creating or modifying database schema, migrations, repositories, or key/wipe logic.
---

# Encrypted Local Persistence (SQLCipher + Drizzle + Keychain)

## Keychain & SQLCipher Initialization

Follow [ADR 0004](../../docs/adr/0004-sqlcipher-drizzle-minor-units.md) and [ADR 0005](../../docs/adr/0005-keychain-accessibility-and-backup.md):

1. **First-Launch 32-Byte Random Key**:
   - On first launch, check `expo-secure-store` for the database key (`expenses_db_key_v1`).
   - If absent, generate **32 cryptographically random bytes** (`expo-crypto` `getRandomBytes(32)`), hex-encode (64 hex chars), and persist with:
     ```ts
     keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY
     ```
   - **NEVER** use `WHEN_UNLOCKED` (blocks background `BGTaskScheduler` sync when the device is locked) and **NEVER** allow iCloud Keychain sync (`THIS_DEVICE_ONLY` is mandatory).
2. **Opening SQLCipher (`expo-sqlite`)**:
   - Open the database with `useSQLCipher: true` enabled in `app.config.ts` ([dev-expo-ios](../dev-expo-ios/SKILL.md)).
   - Immediately execute `PRAGMA key = "x'<64-hex-chars>'"` as the **first** statement after opening, followed by `PRAGMA foreign_keys = ON;`.
   - Verify the encrypted database opens cleanly with `SELECT count(*) FROM sqlite_master;` before running migrations. Never log the key.

## Drizzle Schema & Versioned Migrations

Define the 5 canonical tables in `src/persistence/schema.ts` matching [architecture.md](../../docs/architecture.md):

1. `transactions` — parsed expenses, refunds, and inflows (`id`, `source_id`, `source_message_id`, `provider_id`, `provider_ref`, `kind`, `amount_minor`, `currency`, `counterparty`, `occurred_at`, `parser_version`, `counts_toward_spend`, `is_excluded`, `category_id`, `note`, `created_at`, `updated_at`).
2. `review_items` — failed/ambiguous parses queued for user resolution (`id`, `source_id`, `source_message_id`, `provider_id`, `received_at`, `subject`, `body_text`, `reason`, `partial_json`, `status`, `resolved_transaction_id`, `created_at`, `updated_at`).
3. `categories` — seeded and user expense categories (`id`, `name`, `icon`, `color`, `is_system`, `sort_order`, `created_at`).
4. `category_rules` — keyword auto-categorization and "remember my choice" rules (`id`, `pattern`, `match_type`, `category_id`, `priority`, `source`, `created_at`, `updated_at`).
5. `sync_state` — per-source checkpoint (`source_id`, `cursor`, `status`, `last_sync_at`, `last_success_at`, `last_error_code`, `updated_at`).

### Mandatory Unique Deduplication Indexes

Enforce idempotent ingestion at the database layer:
- Unique index on `(provider_id, provider_ref)` (where `provider_ref IS NOT NULL` as a partial unique index so multiple `null` refs never collide).
- Unique index on `(source_id, source_message_id)`.

### Versioned Migrations

- Generate and bundle Drizzle SQL migrations (`drizzle-kit` + `useMigrations` / programmatic runner on startup after `PRAGMA key`).
- Never use destructive runtime `DROP TABLE` / schema push in production code; every schema change must be an additive, tested migration file.

## Repository Pattern & Minor-Unit Money Helpers

- Expose clean repository interfaces (`TransactionRepository`, `ReviewRepository`, `CategoryRepository`, `SyncStateRepository`) in `src/persistence/` so `src/ingestion/**` and `src/ui/**` never write raw SQL.
- All monetary columns use integer `amount_minor` + ISO-4217 `currency` string (e.g., `1250` + `'SGD'`).
- Spend total queries must filter `counts_toward_spend = 1 AND is_excluded = 0` (`'merchant_payment'`, `'bill_payment'`, `'transfer_sent'` count; `'refund'` and `'inflow'` have `counts_toward_spend = 0`).
- Put pure integer money arithmetic (`addMinor`, `parseMajorToMinor`, `formatMinor`) in `src/domain/` with zero floating-point rounding drift.

## Disconnect & Wipe Protocol

When the user triggers **Disconnect & Wipe** in Settings ([privacy.md](../../docs/privacy.md)):

1. Cancel any active sync (`AbortController`) and pause background task registration.
2. Revoke / sign out Google Sign-In session (`GoogleSignin.revokeAccess()` + `signOut()`, tolerating offline/already-revoked states so local wipe still completes).
3. Close the SQLite handle cleanly.
4. Delete the SQLCipher database file (plus `-wal` / `-shm` sidecar files if present).
5. Delete all Keychain items created by the app (`SecureStore.deleteItemAsync(...)`).
6. Reset in-memory state and navigate back to Onboarding.

## TDD & Quality Gate

Follow [test-driven-development](../test-driven-development/SKILL.md) for migrations, dedupe constraint tests, minor-unit math, and wipe tests. Line coverage must be **100%** on `src/domain/**` and `src/ingestion/**` and **>=80%** overall. Commit every completed change immediately as an atomic Conventional Commit.

## Validation

- Migration and repository integration tests verify all 5 tables (`transactions`, `review_items`, `categories`, `category_rules`, `sync_state`), partial unique `(provider_id, provider_ref)` deduplication, and unique `(source_id, source_message_id)` deduplication.
- Unit tests verify minor-unit money helpers without floating-point drift and `counts_toward_spend` totals exclude `refund`, `inflow`, and `is_excluded = 1` rows.
- Keychain accessibility is verified as `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (never `WHEN_UNLOCKED`).
- Disconnect & Wipe test verifies DB file removal, Keychain key deletion, and Google session revocation.
- On iOS build verification, inspect the raw `.db` file header to confirm SQLCipher encryption (non-plaintext SQLite header).
