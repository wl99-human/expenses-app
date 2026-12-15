# M3: DBS PayLah! Parser & Synthetic Fixtures — Implementation Plan

- **Date:** 2026-12-15
- **Milestone:** M3 (DBS PayLah! Parser & Synthetic Fixtures)
- **Stage:** Stage 2 — Plan (`orchestrator`)
- **Design Input:** [2026-12-15-m3-dbs-paylah-parser-design.md](../specs/2026-12-15-m3-dbs-paylah-parser-design.md)
- **Branch:** `feat/m3-paylah-parser`

---

### Task M3-T01: Author 13 synthetic DBS PayLah! v1 golden `.eml` + `.expected.json` pairs and `.eml` loader
- **Owner:** `m3-fixtures`
- **Owned Files:** `fixtures/dbs-paylah/v1/**`, `src/ingestion/__tests__/helpers/emlFixtureLoader.ts`, `src/ingestion/__tests__/emlFixtureLoader.test.ts`
- **Acceptance Criteria:** AC-05, AC-06, AC-07, AC-08, AC-10, AC-19
- **Red Test:** `npm test -- src/ingestion/__tests__/emlFixtureLoader.test.ts` -> expected failure: `Cannot find module './helpers/emlFixtureLoader'`
- **Green Implementation:** Create all 13 synthetic `.eml` + `.expected.json` pairs under `fixtures/dbs-paylah/v1/` (`@example.com` / `@example.invalid` only, zero real PII/tokens/URLs) plus `emlFixtureLoader.ts` (`loadEmlFixture`, `listGoldenFixtures`) normalizing `\r\n` -> `\n` and parsing RFC-5322 headers into `RawMessage`.
- **Commit:** `test(parser): add redacted synthetic DBS PayLah v1 golden fixtures and loader`

### Task M3-T02: Implement deterministic SGT-to-UTC PayLah! timestamp parser (`src/ingestion/dbsPaylahTime.ts`)
- **Owner:** `m3-parser` (Wave 1)
- **Owned Files:** `src/ingestion/dbsPaylahTime.ts`, `src/ingestion/__tests__/dbsPaylahTime.test.ts`
- **Acceptance Criteria:** AC-05, AC-10
- **Red Test:** `npm test -- src/ingestion/__tests__/dbsPaylahTime.test.ts` -> expected failure: `Cannot find module '../dbsPaylahTime'`
- **Green Implementation:** Implement `parsePaylahTimestampToUtc(rawTimestamp)` supporting 24h (`DD Mon YYYY HH:mm[:ss] SGT|+08:00`), 12h AM/PM (`DD Mon YYYY, h:mm[:ss] AM|PM SGT|+08:00`), and ISO-like (`YYYY-MM-DD HH:mm[:ss] SGT|+08:00`) with strict Gregorian calendar round-trip validation (`100%` lines).
- **Commit:** `feat(parser): add deterministic SGT-to-UTC PayLah timestamp parser`

### Task M3-T03: Implement `DbsPaylahParser` across all five `TxnKind`s and Needs-Review paths (`src/ingestion/dbsPaylahParser.ts`)
- **Owner:** `m3-parser` (Wave 1)
- **Owned Files:** `src/ingestion/dbsPaylahParser.ts`, `src/ingestion/__tests__/dbsPaylahParser.test.ts`
- **Acceptance Criteria:** AC-05, AC-06, AC-07, AC-08, AC-10
- **Red Test:** `npm test -- src/ingestion/__tests__/dbsPaylahParser.test.ts` -> expected failure: `Cannot find module '../dbsPaylahParser'`
- **Green Implementation:** Implement `DbsPaylahParser` (`id: 'dbs-paylah'`, `parserVersion: 'dbs-paylah@1.0.0'`, strict `dbs.com` alert senders by default + `{ allowSyntheticSenders: true }`, pure amount parsing via `parseMajorToMinor` & `normalizeCurrency`, all 5 `TxnKind`s, optional `providerRef`, and explicit `review` routing for unrecognized/conflicting/invalid-amount/invalid-timestamp/missing-counterparty with `partial`) (`100%` lines).
- **Commit:** `feat(parser): implement deterministic DbsPaylahParser for all five TxnKinds`

### Task M3-T04: Wire `DbsPaylahParser` exports, golden fixture suite, and end-to-end SQLite pipeline test
- **Owner:** `m3-parser` (Wave 2, after cherry-picking `m3-fixtures`)
- **Owned Files:** `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ingestion/__tests__/dbsPaylahGolden.test.ts`
- **Acceptance Criteria:** AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-19
- **Red Test:** `npm test -- src/ingestion/__tests__/dbsPaylahGolden.test.ts` -> expected failure: `DbsPaylahParser` not exported from `../index`
- **Green Implementation:** Export `DbsPaylahParser`, `DBS_PAYLAH_PROVIDER_ID`, `DBS_PAYLAH_PARSER_VERSION`, and `parsePaylahTimestampToUtc` from `src/ingestion/index.ts`; update `src/ingestion/__tests__/index.test.ts`; run all 13 golden `.eml` + `.expected.json` pairs and verify `FakeSourceAdapter -> ProviderParserRegistry(DbsPaylahParser) -> SyncOrchestrator -> node:sqlite` spend totals (`refund`/`inflow` excluded), dual dedupe, and review routing (`100%` lines on `src/ingestion/**`).
- **Commit:** `feat(parser): wire DbsPaylahParser exports, golden suite, and SQLite E2E test`
