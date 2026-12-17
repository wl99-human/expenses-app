# M4 Implementation Plan: Gmail `SourceAdapter` & OAuth (Testing Mode)

- **Date:** 2026-12-16
- **Milestone:** M4 (`Gmail SourceAdapter & OAuth`)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Spec:** [2026-12-16-m4-gmail-source-adapter-design.md](../specs/2026-12-16-m4-gmail-source-adapter-design.md)
- **Prerequisite Handoff:** [M4-architect-to-orchestrator.md](../../handoffs/M4-architect-to-orchestrator.md) (`APPROVED`)
- **Acceptance Criteria:** `AC-02`, `AC-03`, `AC-15`, `AC-16`, `AC-18`, `AC-19`

---

## Wave & File Ownership Matrix

| Task ID | Swarm Worker | Wave | Owned Files (Strict Disjoint) | AC Mapping |
| --- | --- | --- | --- | --- |
| `M4-T01` | `m4-auth` | Wave 1 | `src/ingestion/gmailAuth.ts`, `src/ingestion/__tests__/gmailAuth.test.ts` | `AC-02`, `AC-15`, `AC-16`, `AC-18`, `AC-19` |
| `M4-T02` | `m4-mime` | Wave 1 | `src/ingestion/gmailMime.ts`, `src/ingestion/__tests__/gmailMime.test.ts` | `AC-02`, `AC-03`, `AC-19` |
| `M4-T03` | `m4-adapter` | Wave 2 | `src/ingestion/gmailSourceAdapter.ts`, `src/ingestion/__tests__/gmailSourceAdapter.test.ts` | `AC-02`, `AC-03`, `AC-15`, `AC-18`, `AC-19` |
| `M4-T04` | `m4-adapter` | Wave 2 | `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ingestion/__tests__/gmailPipelineIntegration.test.ts` | `AC-02`, `AC-03`, `AC-15`, `AC-18`, `AC-19` |

All production files must hit **100% Stmts / Branch / Funcs / Lines** in Jest coverage, pass `npm run typecheck`, `npm run lint`, and `npm run privacy-lint`, contain zero `console.*` calls, and avoid literal non-example email addresses or forbidden Keychain constants.

---

## Atomic TDD Tasks

### Task `M4-T01`: Minimal-Scope Google Sign-In & Keychain OAuth Session Service (`m4-auth`)

- **Files:** `src/ingestion/gmailAuth.ts`, `src/ingestion/__tests__/gmailAuth.test.ts`
- **Red:** Write failing Jest tests before `gmailAuth.ts` exists covering:
  - `configure()` strictly enforcing `[GMAIL_READONLY_SCOPE]` only and rejecting any extra/non-readonly scope.
  - `signIn()` handling `authenticated`, `cancelled`, Testing-mode `access_denied`, missing `gmail.readonly` grant (`scope_missing` + best-effort cleanup), empty `accessToken`, and writing `{ accessToken, accountEmail }` to `GMAIL_OAUTH_KEYCHAIN_ITEM` via `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`.
  - Default `createExpoOAuthSecureStore()` wrapper delegating to `expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` and failing closed on invalid accessibility.
  - `getAccessToken()` (cache hit, malformed JSON cache fallback to `sdk.getTokens()`, throwing `SourceAdapterError('AUTH_REQUIRED')` on failure/empty token).
  - `refreshAccessToken(expiredToken?)` (`clearCachedAccessToken`, `signInSilently()`, `getTokens()`, Keychain update, throwing `AUTH_REQUIRED` on `noSavedCredentialFound` / error).
  - `getConnectedAccountEmail()` and `revokeAndSignOut()` (always deletes Keychain item even when `revokeAccess()`/`signOut()` reject).
  - Verify RED failure (`Cannot find module '../gmailAuth'`).
- **Green:** Implement `src/ingestion/gmailAuth.ts` cleanly with `100%` Stmts/Branch/Funcs/Lines coverage.
- **Verify:** `npm run test:coverage -- src/ingestion/__tests__/gmailAuth.test.ts; npm run typecheck; npm run lint; npm run privacy-lint`.
- **Commit:** `feat(ingestion): add minimal-scope GmailAuthService with Keychain session cache`.

### Task `M4-T02`: Pure JS Gmail MIME & Base64url Decoder (`m4-mime`)

- **Files:** `src/ingestion/gmailMime.ts`, `src/ingestion/__tests__/gmailMime.test.ts`
- **Red:** Write failing Jest tests before `gmailMime.ts` exists covering:
  - `decodeBase64UrlToUtf8()` (URL-safe `-` / `_`, missing `=` padding, whitespace, ASCII + multi-byte UTF-8 including SGD/Chinese/emoji symbols, malformed UTF-8 sequences).
  - `stripHtmlToPlainText()` (removes `<script>`/`<style>`, converts `<br>` / closing block tags to newlines, decodes entities `&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&nbsp;`, decimal/hex numeric entities, collapses blank lines).
  - `extractGmailHeader()` (case-insensitive header lookup, missing headers).
  - `extractGmailBodyText()` (nested `multipart/alternative` inside `multipart/mixed`, preferring first non-empty `text/plain`, falling back to stripped `text/html`, single-part payloads, empty/missing payload data).
  - `mapGmailMessageToRawMessage()` (`internalDate` ms to ISO-8601 UTC, fallback to `Date` header, defaulting empty subject/from/body safely).
  - Verify RED failure (`Cannot find module '../gmailMime'`).
- **Green:** Implement `src/ingestion/gmailMime.ts` cleanly with `100%` Stmts/Branch/Funcs/Lines coverage and zero Node `Buffer` dependency.
- **Verify:** `npm run test:coverage -- src/ingestion/__tests__/gmailMime.test.ts; npm run typecheck; npm run lint; npm run privacy-lint`.
- **Commit:** `feat(ingestion): add pure JS Gmail MIME decoder and RawMessage mapper`.

### Task `M4-T03`: `GmailSourceAdapter` with Scoped Query, `historyId` Sync & Metadata Filter (`m4-adapter`)

- **Files:** `src/ingestion/gmailSourceAdapter.ts`, `src/ingestion/__tests__/gmailSourceAdapter.test.ts`
- **Red:** Write failing Jest tests before `gmailSourceAdapter.ts` exists covering:
  - Dynamic `buildDbsPaylahGmailQuery()` (`90d` default lookback, synthetic domains optional) and `isVerifiedDbsAlertSender()`.
  - Host allowlist rejection (`isAllowedNetworkHost`) in constructor and per-request.
  - Initial sync (`cp === null`): `/profile` baseline `historyId`, paginated `/messages?q=...`, `format=full` fetch, skipping deleted 404 messages, `BigInt` max `historyId` checkpoint return.
  - Incremental sync (`cp !== null`): paginated `/history?startHistoryId=...&historyTypes=messageAdded`, deduplicated IDs, metadata-first `?format=metadata` filter skipping non-DBS messages without fetching `format=full`, fetching `format=full` only for verified DBS senders.
  - `401` single silent refresh via `tokenProvider.refreshAccessToken(token)` and retry; double `401` / `403` -> `SourceAdapterError('AUTH_REQUIRED')`.
  - `404` on `/history` -> `SourceAdapterError('CHECKPOINT_EXPIRED', 404)`.
  - `429` -> `SourceAdapterError('RATE_LIMITED', 429)`, unexpected `500` -> `SourceAdapterError('SYNC_FAILED', 500)`, network reject -> `SourceAdapterError('NETWORK_OFFLINE')`, `AbortSignal` -> `SourceAdapterError('SYNC_ABORTED')`.
  - Verify RED failure (`Cannot find module '../gmailSourceAdapter'`).
- **Green:** Implement `src/ingestion/gmailSourceAdapter.ts` cleanly with `100%` Stmts/Branch/Funcs/Lines coverage.
- **Verify:** `npm run test:coverage -- src/ingestion/__tests__/gmailSourceAdapter.test.ts; npm run typecheck; npm run lint; npm run privacy-lint`.
- **Commit:** `feat(ingestion): implement GmailSourceAdapter with historyId sync and metadata filter`.

### Task `M4-T04`: Barrel Exports & SQLite End-to-End Integration (`m4-adapter`)

- **Files:** `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ingestion/__tests__/gmailPipelineIntegration.test.ts`
- **Red:** Write failing barrel export assertions in `index.test.ts` (`GmailAuthService`, `GmailSourceAdapter`, `decodeBase64UrlToUtf8`, `buildDbsPaylahGmailQuery`, etc.) and an end-to-end integration test (`/** @jest-environment node */`) wiring mocked Gmail API HTTP responses -> `GmailAuthService` -> `GmailSourceAdapter` -> `ProviderParserRegistry(new DbsPaylahParser({ allowSyntheticSenders: true }))` -> `SyncOrchestrator` -> `node:sqlite` + Drizzle verifying initial sync, incremental `historyId` sync with metadata filtering of non-bank emails, `404` `CHECKPOINT_EXPIRED` automatic single `cp = null` resync recovery without duplicates, `401` silent refresh vs double `401` `auth_required`, and `revokeAndSignOut()`. Verify RED failure before editing `src/ingestion/index.ts`.
- **Green:** Export M4 modules from `src/ingestion/index.ts` and ensure full Jest coverage passes (`100%` Stmts/Branch/Funcs/Lines on `src/domain/**` and `src/ingestion/**`, `>= 80%` overall).
- **Verify:** `npm run typecheck; npm run lint; npm run test:coverage; npm run test:scripts; npm run privacy-lint`.
- **Commit:** `feat(ingestion): export M4 Gmail ingestion API and verify SQLite E2E pipeline`.
