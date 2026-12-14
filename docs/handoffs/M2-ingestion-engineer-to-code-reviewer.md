# Handoff: M2 — ingestion-engineer to code-reviewer

- **Date:** 2026-12-14
- **Milestone / Task:** M2 (`M2-T01`–`M2-T05` — Stage 3 Implementation)
- **Stage Transition:** Implement -> Verify
- **Branch & Head Commit:** `feat/m2-provider-framework` @ `ec46767`
- **Acceptance Criteria Covered:** AC-03, AC-09, AC-10, AC-12, AC-15, AC-18, AC-20

## Summary of Completed Work

- Implemented sanitized transport error taxonomy (`SourceErrorCode`, `SourceAdapterError`, `classifySourceError`) in `src/ingestion/errors.ts` and decoupled storage ports (`IngestionStoragePorts`, `ParserLookup`) in `src/ingestion/ports.ts`.
- Implemented `ProviderParserRegistry` (`src/ingestion/parserRegistry.ts`) enforcing duplicate-ID rejection, registration-order first-match, and exception-safe fallback routing unexpected parser throws to `{ status: 'review', reason: 'PARSER_EXCEPTION' }`.
- Implemented deterministic `FakeSourceAdapter` (`src/ingestion/fakeSourceAdapter.ts`) supporting cursor pagination, dynamic incremental enqueueing, one-shot error injection, invalid cursor `CHECKPOINT_EXPIRED`, and `AbortSignal` cancellation (`SYNC_ABORTED`).
- Implemented `SyncOrchestrator` (`src/ingestion/syncOrchestrator.ts`) with per-`sourceId` in-process skip mutex (`already_running`), single `CHECKPOINT_EXPIRED` `cp = null` full-resync retry, `AUTH_REQUIRED` mapping, auto-categorization, dual-dedupe transaction routing, Needs-Review routing, post-batch checkpoint durability, and `maxPages` safety cap.
- Wired barrel exports in `src/ingestion/index.ts` and verified end-to-end two-axis ingestion (`2 SourceAdapters x 2 ProviderParsers`) against real `node:sqlite` + Drizzle repositories in `src/ingestion/__tests__/pipelineIntegration.test.ts`.

## Committed Files

- `src/ingestion/errors.ts`, `src/ingestion/ports.ts`, `src/ingestion/parserRegistry.ts`, `src/ingestion/fakeSourceAdapter.ts`, `src/ingestion/syncOrchestrator.ts`, `src/ingestion/index.ts`
- `src/ingestion/__tests__/errors.test.ts`, `src/ingestion/__tests__/parserRegistry.test.ts`, `src/ingestion/__tests__/fakeSourceAdapter.test.ts`, `src/ingestion/__tests__/syncOrchestrator.test.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ingestion/__tests__/pipelineIntegration.test.ts`

## Known Risks, Assumptions & Open Questions

- Production `src/ingestion/` modules intentionally import zero `src/persistence/` or `drizzle-orm` code; wiring uses structural `IngestionStoragePorts`.
- `DbsPaylahParser` templates (`M3`) and `GmailSourceAdapter` OAuth HTTP (`M4`) build directly on these contracts.

## TDD & Verification Evidence

- **TDD Red Evidence:**
  - `M2-T01` (`errors.test.ts`): `Cannot find module '../errors' from 'src/ingestion/__tests__/errors.test.ts'`
  - `M2-T02` (`parserRegistry.test.ts`): `Cannot find module '../parserRegistry' from 'src/ingestion/__tests__/parserRegistry.test.ts'`
  - `M2-T03` (`fakeSourceAdapter.test.ts`): `Cannot find module '../fakeSourceAdapter' from 'src/ingestion/__tests__/fakeSourceAdapter.test.ts'`
  - `M2-T04` (`syncOrchestrator.test.ts`): `Cannot find module '../syncOrchestrator' from 'src/ingestion/__tests__/syncOrchestrator.test.ts'`
  - `M2-T05` (`pipelineIntegration.test.ts`): `TypeError: _index.ProviderParserRegistry is not a constructor`
- **Checks Run:** `npm run typecheck` (0 errors), `npm run lint` (0 errors), `npm run test:coverage` (20/20 suites, 92/92 tests; `src/domain/`: `100%`, `src/ingestion/`: `100%` Stmts/Branch/Funcs/Lines, overall: `98.79%` lines), `npm run test:scripts` (10/10), `npm run privacy-lint` (104 files, 0 errors), `npm run validate:docs` (0 errors), `npx expo config --type prebuild --json` (exit 0), `gitleaks detect --source . --verbose` (86 commits, 0 leaks).
- **Git Working Tree:** Clean (`git status --porcelain` empty after handoff commit)

## Receiving Agent Next Steps

1. `m2-reviewer`: Execute two-axis Standards & Spec review on `git diff feat/m1-domain-persistence..HEAD` against `docs/PLAN.md` M2, `ADR-0006`, `ADR-0008`, `docs/architecture.md`, and `AC-03`/`09`/`10`/`12`/`15`/`20`.
2. `m2-privacy`: Audit all applicable M2 privacy pillars (`privacy-checklist.md`) including `SyncReport` / `SourceAdapterError` / `last_error_code` PII hygiene, zero sensitive logs, `@example.com` test domains, `privacy-lint`, and `gitleaks`.

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` (`m2-reviewer`) & `privacy-auditor` (`m2-privacy`)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-14 @ `77018fe`
- **Findings Summary:** 0 Blockers, 0 Majors, 1 Minor non-blocking note (`ProviderParserRegistry.parse` leaves `parser.matches(msg)` outside `try/catch` per M2 Design §4.3). Initial Blocker (`syncOrchestrator.ts` mutex leak when `getBySourceId` threw before `try/finally`) was fixed via TDD (`77018fe`) and re-verified on `77018fe` (`93/93` Jest tests, `100%` Stmts/Branch/Funcs/Lines across `src/domain/` and `src/ingestion/`, `0` `gitleaks` leaks).
