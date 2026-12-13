# M1: Domain & Encrypted Persistence — Implementation Plan

- **Date:** 2026-12-13
- **Milestone:** M1 (Domain & Encrypted Persistence)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Input:** [2026-12-13-m1-domain-persistence-design.md](../specs/2026-12-13-m1-domain-persistence-design.md)
- **Branch:** `feat/m1-domain-persistence`

---

### Task M1-T01: Add Drizzle ORM, Drizzle Kit, and `expo-crypto` dependencies
- **Owner:** `orchestrator` (pre-swarm baseline)
- **Owned Files:** `package.json`, `package-lock.json`
- **Acceptance Criteria:** AC-17
- **Red Test:** `node -e "require('drizzle-orm')"` -> expected failure: `Cannot find module 'drizzle-orm'`
- **Green Implementation:** Install `drizzle-orm`, `expo-crypto@~58.0.9`, and devDependency `drizzle-kit`, add `"db:generate": "drizzle-kit generate"` script, verify `npx expo install --check` and existing suite pass.
- **Commit:** `build(persistence): add drizzle-orm, drizzle-kit, and expo-crypto dependencies`

### Task M1-T02: Implement ISO-4217 minor-unit money helpers (`src/domain/money.ts`)
- **Owner:** `m1-domain`
- **Owned Files:** `src/domain/money.ts`, `src/domain/__tests__/money.test.ts`
- **Acceptance Criteria:** AC-08, AC-13
- **Red Test:** `npm test -- src/domain/__tests__/money.test.ts` -> expected failure: `Cannot find module '../money'`
- **Green Implementation:** Implement `Money`, `getCurrencyMinorExponent`, `normalizeCurrency`, `assertSafeIntegerMinor`, `addMinor`, `sumMinor`, pure string `parseMajorToMinor`, and deterministic `formatMinor` (`100%` lines).
- **Commit:** `feat(domain): implement integer minor-unit money helpers and ISO-4217 formatting`

### Task M1-T03: Implement `TxnKind` spend-inclusion and spend-total rules (`src/domain/spend.ts`)
- **Owner:** `m1-domain`
- **Owned Files:** `src/domain/spend.ts`, `src/domain/__tests__/spend.test.ts`
- **Acceptance Criteria:** AC-08, AC-13
- **Red Test:** `npm test -- src/domain/__tests__/spend.test.ts` -> expected failure: `Cannot find module '../spend'`
- **Green Implementation:** Implement `countsTowardSpend(kind: TxnKind)` (`true` for `merchant_payment`, `bill_payment`, `transfer_sent`; `false` for `refund`, `inflow`) and `calculateSpendTotal(records, currency)` respecting `countsTowardSpend` and `isExcluded` (`100%` lines).
- **Commit:** `feat(domain): implement TxnKind spend semantics and total calculation`

### Task M1-T04: Implement Glossary categories, seed rules, and matcher (`src/domain/categorization.ts`)
- **Owner:** `m1-domain`
- **Owned Files:** `src/domain/categorization.ts`, `src/domain/index.ts`, `src/domain/__tests__/categorization.test.ts`, `src/domain/__tests__/index.test.ts`
- **Acceptance Criteria:** AC-12
- **Red Test:** `npm test -- src/domain/__tests__/categorization.test.ts` -> expected failure: `Cannot find module '../categorization'`
- **Green Implementation:** Implement `SYSTEM_CATEGORIES` (7 Glossary categories), `DEFAULT_SEED_CATEGORY_RULES` (`priority: 100`, `source: 'seed'`), `normalizePattern`, `matchCategoryRule`, `resolveCategoryId`, `buildUserCategoryRuleDraft` (`priority: 10`, `source: 'user'`), and re-export from `src/domain/index.ts` (`100%` lines).
- **Commit:** `feat(domain): add Glossary categories, seed rules, and deterministic rule matcher`

### Task M1-T05: Define 5-table Drizzle schema, bundled migrations, and `node:sqlite` test adapter
- **Owner:** `m1-persistence`
- **Owned Files:** `drizzle.config.ts`, `src/persistence/schema.ts`, `src/persistence/migrations/**`, `src/persistence/__tests__/helpers/nodeSqliteAdapter.ts`, `src/persistence/__tests__/migrations.test.ts`
- **Acceptance Criteria:** AC-09, AC-17
- **Red Test:** `npm test -- src/persistence/__tests__/migrations.test.ts` -> expected failure: `Cannot find module '../schema'`
- **Green Implementation:** Implement the 5 canonical tables in `src/persistence/schema.ts` with partial unique `(provider_id, provider_ref) WHERE provider_ref IS NOT NULL` and `(source_id, source_message_id)` indexes, generate SQL via `npx drizzle-kit generate`, export bundled TS migrations, and verify against in-memory `node:sqlite` `DatabaseSync` adapter.
- **Commit:** `feat(persistence): define Drizzle schema and versioned SQLite migrations`

### Task M1-T06: Implement 32-byte Keychain key provisioning (`src/persistence/keychain.ts`)
- **Owner:** `m1-persistence`
- **Owned Files:** `src/persistence/keychain.ts`, `src/persistence/__tests__/keychain.test.ts`
- **Acceptance Criteria:** AC-17
- **Red Test:** `npm test -- src/persistence/__tests__/keychain.test.ts` -> expected failure: `Cannot find module '../keychain'`
- **Green Implementation:** Implement `DB_KEYCHAIN_ITEM = 'expenses_db_key_v1'`, `getOrProvisionDatabaseKeyHex`, and `deleteDatabaseKey` using `expo-crypto` + `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), failing closed on corrupted keys.
- **Commit:** `feat(persistence): add 256-bit Keychain key provisioning and validation`

### Task M1-T07: Implement fail-closed SQLCipher open and migration runner (`src/persistence/database.ts`)
- **Owner:** `m1-persistence`
- **Owned Files:** `src/persistence/database.ts`, `src/persistence/__tests__/database.test.ts`
- **Acceptance Criteria:** AC-17
- **Red Test:** `npm test -- src/persistence/__tests__/database.test.ts` -> expected failure: `Cannot find module '../database'`
- **Green Implementation:** Implement `assertEncryptedSqliteHeader` (rejects `'SQLite format 3\0'`), `runBundledMigrations` (idempotent `__drizzle_migrations` tracking), and `openEncryptedDatabase` (`PRAGMA key`, `PRAGMA foreign_keys = ON`, `SELECT count(*) FROM sqlite_master;`).
- **Commit:** `feat(persistence): add fail-closed SQLCipher opener and migration runner`

### Task M1-T08: Implement `TransactionRepository` with dual dedupe and spend SQL (`src/persistence/repositories/transactionRepository.ts`)
- **Owner:** `m1-persistence`
- **Owned Files:** `src/persistence/repositories/transactionRepository.ts`, `src/persistence/__tests__/transactionRepository.test.ts`
- **Acceptance Criteria:** AC-08, AC-09, AC-13, AC-14
- **Red Test:** `npm test -- src/persistence/__tests__/transactionRepository.test.ts` -> expected failure: `Cannot find module '../repositories/transactionRepository'`
- **Green Implementation:** Implement idempotent `insertIfNew` (deduping on both `(provider_id, provider_ref)` and `(source_id, source_message_id)` while preserving user edits), `getById`, `listByMonth`, `updateUserFields`, and `getMonthlySpendTotalMinor`.
- **Commit:** `feat(persistence): implement TransactionRepository with dual dedupe and spend queries`

### Task M1-T09: Implement `ReviewRepository` and `SyncStateRepository`
- **Owner:** `m1-persistence`
- **Owned Files:** `src/persistence/repositories/reviewRepository.ts`, `src/persistence/repositories/syncStateRepository.ts`, `src/persistence/__tests__/reviewAndSyncState.test.ts`
- **Acceptance Criteria:** AC-09, AC-10, AC-11, AC-15
- **Red Test:** `npm test -- src/persistence/__tests__/reviewAndSyncState.test.ts` -> expected failure: `Cannot find module '../repositories/reviewRepository'`
- **Green Implementation:** Implement idempotent `upsertPending`, `listPending`, `countPending`, `markResolved`, `markDismissed`, and `SyncStateRepository` enforcing sanitized `last_error_code` codes (`/^[A-Z0-9_]{1,64}$/`).
- **Commit:** `feat(persistence): implement ReviewRepository and SyncStateRepository`

### Task M1-T11 (Wave 1): Implement Disconnect & Wipe service (`src/persistence/wipe.ts`)
- **Owner:** `m1-persistence`
- **Owned Files:** `src/persistence/wipe.ts`, `src/persistence/__tests__/wipe.test.ts`
- **Acceptance Criteria:** AC-16, AC-17
- **Red Test:** `npm test -- src/persistence/__tests__/wipe.test.ts` -> expected failure: `Cannot find module '../wipe'`
- **Green Implementation:** Implement `disconnectAndWipe` (cancel sync, best-effort OAuth revocation tolerating offline, close DB, delete DB + `-wal`/`-shm`, delete Keychain keys, reset memory state).
- **Commit:** `feat(persistence): implement Disconnect and Wipe service`

### Task M1-T10 (Wave 2, after `m1-domain` cherry-pick): Implement `CategoryRepository` and `src/persistence/index.ts` exports
- **Owner:** `m1-persistence`
- **Owned Files:** `src/persistence/repositories/categoryRepository.ts`, `src/persistence/__tests__/categoryRepository.test.ts`, `src/persistence/index.ts`, `src/persistence/__tests__/index.test.ts`
- **Acceptance Criteria:** AC-12
- **Red Test:** `npm test -- src/persistence/__tests__/categoryRepository.test.ts` -> expected failure: `Cannot find module '../repositories/categoryRepository'`
- **Green Implementation:** Implement `seedDefaults` consuming `SYSTEM_CATEGORIES` and `DEFAULT_SEED_CATEGORY_RULES` from `../domain`, `listCategories`, `listRules`, `upsertUserRule` ("remember my choice"), and update `src/persistence/index.ts` public barrel exports.
- **Commit:** `feat(persistence): implement CategoryRepository and export M1 persistence API`
