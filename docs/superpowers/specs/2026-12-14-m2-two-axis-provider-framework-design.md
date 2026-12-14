# M2: Two-Axis Provider Framework — Design Specification

- **Date:** 2026-12-14
- **Milestone:** M2 (Two-Axis Provider Framework)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch:** `feat/m2-provider-framework` (stacked on `feat/m1-domain-persistence` @ `0805aa1`)
- **Governing Docs:** [AGENTS.md](../../../AGENTS.md) · [PLAN.md](../../PLAN.md) · [GLOSSARY.md](../../GLOSSARY.md) · [architecture.md](../../architecture.md) · [privacy.md](../../privacy.md) · [acceptance-criteria.md](../../acceptance-criteria.md) · [ADR-0006](../../adr/0006-two-axis-pluggable-provider-model.md) · [ADR-0008](../../adr/0008-strict-quality-gates.md)

---

## 1. Intent & Why

Implement the decoupled two-axis ingestion pipeline (`SourceAdapter` -> `RawMessage` -> `ProviderParserRegistry` -> `ParseResult` -> storage ports) and a deterministic `FakeSourceAdapter` in `src/ingestion/` so bank parsers (`DbsPaylahParser` in M3), Gmail transport (`GmailSourceAdapter` in M4), background sync (`M5`), and Maestro E2E (`M7`) plug in without modifying domain totals, deduplication, or repository implementations.

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Define sanitized error taxonomy (`SourceErrorCode`, `SourceAdapterError`, `classifySourceError`) in `src/ingestion/errors.ts` (`AC-15`, `AC-18`).
- Define pure TypeScript storage port contracts (`IngestionStoragePorts`) in `src/ingestion/ports.ts` structurally satisfied by M1's concrete repositories without importing `src/persistence/` or `drizzle-orm` in production `src/ingestion/*.ts` (`AC-20`).
- Implement `ProviderParserRegistry` in `src/ingestion/parserRegistry.ts` with duplicate-ID rejection, registration-order first-match, and defensive exception catching converting unexpected parser throws into `{ status: 'review', reason: 'PARSER_EXCEPTION' }` (`AC-10`, `AC-20`).
- Implement `FakeSourceAdapter` in `src/ingestion/fakeSourceAdapter.ts` conforming to `SourceAdapter`, supporting cursor-paginated deterministic fetches, dynamic incremental enqueueing, one-shot error injection, and `AbortSignal` cancellation (`AC-03`, `AC-20`).
- Implement `SyncOrchestrator` in `src/ingestion/syncOrchestrator.ts` with per-`sourceId` in-process skip mutex (`{ status: 'already_running' }`), at-most-once `CHECKPOINT_EXPIRED` `cp = null` full-resync retry, `AUTH_REQUIRED` status mapping, auto-categorization via `src/domain/`, dual-dedupe transaction persistence, Needs-Review routing, and post-batch checkpoint durability (`AC-03`, `AC-09`, `AC-10`, `AC-12`, `AC-15`, `AC-20`).

### Non-Goals (Deferred to Later Milestones)
- `DbsPaylahParser` templates and golden email fixtures (`M3`).
- Google OAuth sign-in and `GmailSourceAdapter` HTTP client (`M4`).
- `expo-background-task` / `BGTaskScheduler` registration (`M5`).
- The 5 MVP screens (`M6`) and Maestro E2E flows (`M7`).

### Anti-Goals
- Never import `src/persistence/`, `drizzle-orm`, `react`, `react-native`, or `src/ui/` inside production `src/ingestion/` modules.
- Never silently drop receipts when `ProviderParser.matches(msg)` returns `true` and parsing fails or throws.
- Never leak raw exception messages, email subjects/bodies, counterparties, or amounts in `SyncReport`, `SourceAdapterError`, or `sync_state.last_error_code`.
- Never advance `sync_state.cursor` before every message in the fetched page has persisted cleanly.

---

## 3. Approaches Considered & Locked Decisions

Resolved via `/grill-me`:

| Branch | Considered Options | Locked Choice & Rationale |
| --- | --- | --- |
| **1. Branch Base** | Stacked off M1 PR `#2` vs wait for manual merge | **Branch `feat/m2-provider-framework` off `feat/m1-domain-persistence`** while PR `#2` remains open for Human PO merge. |
| **2. `ProviderParserRegistry`** | Registration-order first-match + catch throw -> `'review'` vs multi-match ambiguity error vs fail-fast throw | **First-match in registration order** (rejecting duplicate parser IDs on `register`) + catch any unexpected `parse(msg)` exception as `{ status: 'review', reason: 'PARSER_EXCEPTION' }`. |
| **3. `SyncOrchestrator` Mutex & Errors** | Per-`sourceId` skip mutex (`already_running`) vs await in-flight vs throw | **Per-`sourceId` mutex skipping overlaps (`status: 'already_running'`)**, typed `SourceAdapterError` (`AUTH_REQUIRED`, `CHECKPOINT_EXPIRED`, `RATE_LIMITED`, `NETWORK_OFFLINE`, `SYNC_ABORTED`, `SYNC_FAILED`), max **1** `cp = null` retry on `CHECKPOINT_EXPIRED`. |
| **4. Storage Ports & Checkpoints** | Typed `IngestionStoragePorts` (zero `src/persistence/` imports) + post-batch checkpoint vs direct repo imports vs multi-repo Drizzle tx refactor | **Decoupled `IngestionStoragePorts`** structurally satisfied by M1 repositories; save `sync_state.cursor` strictly after every message in the batch persists cleanly (mid-batch crash retries idempotently via dual dedupe). |
| **5. Delivery Scope** | Complete all 4 M2 stages locally vs auto-open PR | **Complete all 4 M2 stages locally on `feat/m2-provider-framework`** via `/swarm` + TDD + signed handoffs + fresh 9-gate `VERIFICATION REPORT`, stopping before push/PR for Human PO review. |

---

## 4. Technical Design & Module Contracts

### 4.1 `src/ingestion/errors.ts`
- `SourceErrorCode = 'AUTH_REQUIRED' | 'CHECKPOINT_EXPIRED' | 'RATE_LIMITED' | 'NETWORK_OFFLINE' | 'SYNC_ABORTED' | 'SYNC_FAILED'`.
- `SourceAdapterError extends Error`: carries `readonly code: SourceErrorCode` and `readonly httpStatus: number | undefined` (never stores raw email PII).
- `classifySourceError(error: unknown, signal?: AbortSignal): SourceErrorCode`:
  - Returns `error.code` if `error instanceof SourceAdapterError`.
  - Returns `'SYNC_ABORTED'` if `signal?.aborted` is `true` or `error instanceof Error && error.name === 'AbortError'`.
  - Otherwise returns `'SYNC_FAILED'`.

### 4.2 `src/ingestion/ports.ts`
Defines pure TypeScript interfaces matching M1's repository contracts verbatim:
- `TransactionStoragePort` (`insertIfNew(input)` returning `{ inserted: boolean; duplicateBy?: ... }`)
- `ReviewStoragePort` (`upsertPending(input)`)
- `CategoryRuleStoragePort` (`listRules()`)
- `SyncStateStoragePort` (`getBySourceId(sourceId)`, `upsertState(input)`)
- `IngestionStoragePorts` (`transactions`, `reviews`, `categories`, `syncState`)
- `ParserLookup` (`parse(msg: RawMessage): RegistryParseOutcome`)

### 4.3 `src/ingestion/parserRegistry.ts`
- `RegistryParseOutcome = { readonly matched: false } | { readonly matched: true; readonly parserId: string; readonly result: ParseResult }`.
- `ProviderParserRegistry`:
  - `register(parser: ProviderParser): this` — validates non-empty `parser.id` and rejects duplicate `id`.
  - `list(): readonly ProviderParser[]`
  - `match(msg: RawMessage): ProviderParser | null` — returns first parser where `parser.matches(msg)` is `true` (or `null`).
  - `parse(msg: RawMessage): RegistryParseOutcome` — locates matching parser; wraps `parser.parse(msg)` in `try/catch` returning `{ status: 'review', reason: 'PARSER_EXCEPTION' }` on throw so a single malformed receipt never drops or aborts sync.

### 4.4 `src/ingestion/fakeSourceAdapter.ts`
- `FakeSourceAdapter implements SourceAdapter`:
  - Constructor accepts `{ id?: string; messages?: readonly RawMessage[]; pageSize?: number; now?: () => string }`.
  - Maintains ordered message log and deterministic cursor (`'0'`-based string index).
  - `enqueueMessages(messages: readonly RawMessage[]): void` appends messages for incremental sync tests.
  - `injectNextError(error: Error): void` queues a one-shot error for testing `CHECKPOINT_EXPIRED`, `AUTH_REQUIRED`, `RATE_LIMITED`, and `NETWORK_OFFLINE`.
  - `fetchSince(cp, signal)`: checks `signal.aborted` (throwing `SourceAdapterError('SYNC_ABORTED')`), triggers any queued injected error, validates cursor (if out-of-bounds/negative/non-integer, throws `SourceAdapterError('CHECKPOINT_EXPIRED', 404)`), and returns a slice of at most `pageSize` messages plus `next: { sourceId, cursor: String(nextOffset), updatedAt }`.

### 4.5 `src/ingestion/syncOrchestrator.ts`
- `SyncReport` (`status: 'completed' | 'already_running' | 'auth_required' | 'error'`, `sourceId`, `insertedCount`, `duplicateCount`, `reviewCount`, `ignoredCount`, `pagesFetched`, `checkpointCursor: string | null`, `errorCode: SourceErrorCode | null`).
- `SyncOrchestrator`:
  - Constructor accepts `{ parsers: ParserLookup; storage: IngestionStoragePorts; now?: () => string; generateId?: () => string }`.
  - `sync(adapter: SourceAdapter, options?: { signal?: AbortSignal; maxPages?: number }): Promise<SyncReport>` follows the exact flow in [docs/architecture.md](../../architecture.md) §2:
    1. Per-`adapter.id` mutex (`Set<string>`): returns `{ status: 'already_running', ... }` if active.
    2. Loads `sync_state` checkpoint; writes `status: 'syncing'`, `lastSyncAt = now` (preserving existing `cursor`, `lastSuccessAt`, `lastErrorCode`).
    3. Page loop (`pagesFetched < maxPages`, default `50`): checks `signal?.aborted`, calls `adapter.fetchSince(cp, effectiveSignal)` with max 1 retry resetting `cp = null` if `classifySourceError === 'CHECKPOINT_EXPIRED'`.
    4. Loads category rules once per page (`storage.categories.listRules()`), iterates `messages`, checks `signal?.aborted`, and dispatches via `parsers.parse(msg)` -> `insertIfNew` or `upsertPending`.
    5. Persists `sync_state` checkpoint (`cursor: next.cursor`, `status: 'syncing'`, `lastSyncAt`, `lastSuccessAt: now`, `lastErrorCode: null`) strictly AFTER all messages in the page succeed.
    6. Marks `status: 'idle'` when loop finishes (`messages.length === 0` or `next.cursor === currentCursor` or `pagesFetched >= maxPages`), or `'auth_required'` / `'error'` (with sanitized `lastErrorCode`) on failure without overwriting `cursor` or `lastSuccessAt`.
    7. Releases mutex in `finally`.
