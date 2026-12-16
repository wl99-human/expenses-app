# M2: Two-Axis Provider Framework — Implementation Plan

- **Date:** 2026-12-14
- **Milestone:** M2 (Two-Axis Provider Framework)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Input:** [2026-12-14-m2-two-axis-provider-framework-design.md](../specs/2026-12-14-m2-two-axis-provider-framework-design.md)
- **Branch:** `feat/m2-provider-framework`

---

### Task M2-T01: Define sanitized `SourceAdapterError` taxonomy and decoupled `IngestionStoragePorts`
- **Owner:** `orchestrator` (pre-swarm baseline)
- **Owned Files:** `src/ingestion/errors.ts`, `src/ingestion/ports.ts`, `src/ingestion/__tests__/errors.test.ts`
- **Acceptance Criteria:** AC-15, AC-18, AC-20
- **Red Test:** `npm test -- src/ingestion/__tests__/errors.test.ts` -> expected failure: `Cannot find module '../errors'`
- **Green Implementation:** Implement `SourceErrorCode`, `SourceAdapterError`, and `classifySourceError` in `src/ingestion/errors.ts` (`100%` lines) and typed structural port contracts (`IngestionStoragePorts`, `ParserLookup`) in `src/ingestion/ports.ts` with zero imports from `src/persistence/` or `drizzle-orm`.
- **Commit:** `feat(ingestion): define sanitized source error taxonomy and storage ports`

### Task M2-T02: Implement `ProviderParserRegistry` with exception-safe review routing
- **Owner:** `m2-registry`
- **Owned Files:** `src/ingestion/parserRegistry.ts`, `src/ingestion/__tests__/parserRegistry.test.ts`
- **Acceptance Criteria:** AC-10, AC-20
- **Red Test:** `npm test -- src/ingestion/__tests__/parserRegistry.test.ts` -> expected failure: `Cannot find module '../parserRegistry'`
- **Green Implementation:** Implement `ProviderParserRegistry` (`register`, `list`, `match`, `parse`) rejecting blank/duplicate parser IDs, matching in registration order, and catching unexpected parser throws as `{ status: 'review', reason: 'PARSER_EXCEPTION' }` (`100%` lines).
- **Commit:** `feat(ingestion): implement ProviderParserRegistry with exception-safe review routing`

### Task M2-T03: Implement deterministic `FakeSourceAdapter` for testing and E2E
- **Owner:** `m2-registry`
- **Owned Files:** `src/ingestion/fakeSourceAdapter.ts`, `src/ingestion/__tests__/fakeSourceAdapter.test.ts`
- **Acceptance Criteria:** AC-03, AC-20
- **Red Test:** `npm test -- src/ingestion/__tests__/fakeSourceAdapter.test.ts` -> expected failure: `Cannot find module '../fakeSourceAdapter'`
- **Green Implementation:** Implement `FakeSourceAdapter` conforming to `SourceAdapter`, supporting cursor pagination, `enqueueMessages`, one-shot `injectNextError`, invalid cursor `CHECKPOINT_EXPIRED` error, and `AbortSignal` (`SYNC_ABORTED`) (`100%` lines).
- **Commit:** `feat(ingestion): implement deterministic FakeSourceAdapter for testing and E2E`

### Task M2-T04: Implement `SyncOrchestrator` with mutex, checkpoint retry, and routing
- **Owner:** `m2-orchestrator` (Wave 1)
- **Owned Files:** `src/ingestion/syncOrchestrator.ts`, `src/ingestion/__tests__/syncOrchestrator.test.ts`
- **Acceptance Criteria:** AC-03, AC-09, AC-10, AC-12, AC-15, AC-20
- **Red Test:** `npm test -- src/ingestion/__tests__/syncOrchestrator.test.ts` -> expected failure: `Cannot find module '../syncOrchestrator'`
- **Green Implementation:** Implement `SyncOrchestrator` with per-`sourceId` skip mutex (`already_running`), `CHECKPOINT_EXPIRED` single `cp = null` retry, `AUTH_REQUIRED` status mapping, auto-categorization, dual-dedupe persistence, Needs-Review routing, mid-batch failure checkpoint protection, and `maxPages` loop guard (`100%` lines).
- **Commit:** `feat(ingestion): implement SyncOrchestrator with mutex, checkpoint retry, and routing`

### Task M2-T05: Wire M2 exports and end-to-end SQLite pipeline integration tests
- **Owner:** `m2-orchestrator` (Wave 2, after cherry-picking `m2-registry`)
- **Owned Files:** `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ingestion/__tests__/pipelineIntegration.test.ts`
- **Acceptance Criteria:** AC-03, AC-09, AC-10, AC-12, AC-15, AC-20
- **Red Test:** `npm test -- src/ingestion/__tests__/pipelineIntegration.test.ts` -> expected failure: missing `SyncOrchestrator` / `ProviderParserRegistry` / `FakeSourceAdapter` exports from `../index`
- **Green Implementation:** Re-export all M2 modules from `src/ingestion/index.ts`, update `src/ingestion/__tests__/index.test.ts`, and verify end-to-end two-axis ingestion (`2 SourceAdapters x 2 ProviderParsers`), dual dedupe preserving user edits, Needs-Review resolution, auto-categorization, and checkpoint recovery against real `node:sqlite` + Drizzle repositories (`100%` lines on `src/ingestion/**`).
- **Commit:** `feat(ingestion): wire M2 exports and end-to-end SQLite pipeline integration tests`
