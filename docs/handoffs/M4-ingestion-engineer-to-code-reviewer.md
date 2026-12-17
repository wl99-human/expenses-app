# Handoff: M4 — ingestion-engineer to code-reviewer

- **Date:** 2026-12-16
- **Milestone / Task:** M4 (`M4-T01`–`M4-T04` — Stage 3 Implementation)
- **Stage Transition:** Implement -> Verify
- **Branch & Head Commit:** `feat/m4-gmail-ingestion` @ `950ddf3`
- **Acceptance Criteria Covered:** AC-02, AC-03, AC-15, AC-16, AC-18, AC-19

## Summary of Completed Work

- Implemented minimal-scope Google OAuth service (`src/ingestion/gmailAuth.ts`, `GmailAuthService`) strictly enforcing `https://www.googleapis.com/auth/gmail.readonly` only, fail-closed `expo-secure-store` Keychain persistence (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), lazy native SDK loading (`@react-native-google-signin/google-signin`) for zero Node/non-OAuth side effects, one-shot `signInSilently()` refresh on `401`, and offline-safe `revokeAndSignOut()`.
- Implemented pure JS React Native Hermes + Node safe MIME utilities (`src/ingestion/gmailMime.ts`): RFC-4648 `decodeBase64UrlToUtf8()`, `stripHtmlToPlainText()`, case-insensitive `extractGmailHeader()`, recursive `text/plain` -> `text/html` `extractGmailBodyText()`, and `mapGmailMessageToRawMessage()`.
- Implemented `GmailSourceAdapter` (`src/ingestion/gmailSourceAdapter.ts`) with bounded 90-day scoped DBS alert queries (`buildDbsPaylahGmailQuery()`), verified alert sender checks (`isVerifiedDbsAlertSender()`), constructor + per-request `isAllowedNetworkHost()` allowlist enforcement, initial `/profile` + paginated `/messages` sync, incremental `/history?historyTypes=messageAdded` pagination with metadata-first (`format=metadata`) non-DBS skipping before `format=full`, `401` single-refresh retry, `404` -> `CHECKPOINT_EXPIRED`, `401`/`403` -> `AUTH_REQUIRED`, `429` -> `RATE_LIMITED`, and `AbortSignal` propagation.
- Exported all M4 public symbols from `src/ingestion/index.ts` and verified end-to-end mocked Gmail API `fetch` -> `GmailAuthService` -> `GmailSourceAdapter` -> `ProviderParserRegistry(DbsPaylahParser)` -> `SyncOrchestrator` -> `node:sqlite` + Drizzle flows in `src/ingestion/__tests__/gmailPipelineIntegration.test.ts`.

## Committed Files

- `src/ingestion/gmailAuth.ts`, `src/ingestion/__tests__/gmailAuth.test.ts`
- `src/ingestion/gmailMime.ts`, `src/ingestion/__tests__/gmailMime.test.ts`
- `src/ingestion/gmailSourceAdapter.ts`, `src/ingestion/__tests__/gmailSourceAdapter.test.ts`
- `src/ingestion/index.ts`, `src/ingestion/__tests__/index.test.ts`, `src/ingestion/__tests__/gmailPipelineIntegration.test.ts`

## Known Risks, Assumptions & Open Questions

- Real iOS Testing-mode Google OAuth interactive sign-in will be manually verified on an EAS development build alongside M6 Onboarding / Settings UI; M4 exercises the SDK contract via structural ports and Jest mocks.

## TDD & Verification Evidence

- **TDD Red Evidence:**
  - `M4-T01` (`gmailAuth.test.ts`): `Cannot find module '../gmailAuth' from 'src/ingestion/__tests__/gmailAuth.test.ts'`
  - `M4-T02` (`gmailMime.test.ts`): `Cannot find module '../gmailMime' from 'src/ingestion/__tests__/gmailMime.test.ts'`
  - `M4-T03` (`gmailSourceAdapter.test.ts`): `Cannot find module '../gmailSourceAdapter' from 'src/ingestion/__tests__/gmailSourceAdapter.test.ts'`
  - `M4-T04` (`index.test.ts`): `TypeError: _index.GmailAuthService is not a constructor` & `expect(GMAIL_READONLY_SCOPE).toBe(...) Received: undefined`
- **Checks Run:** `npm run typecheck` (0 errors), `npm run lint` (0 errors), `npm run test:coverage` (29/29 suites, 166/166 tests; `domain`: `100%`, `ingestion`: `100%` Stmts/Branch/Funcs/Lines; overall: `99.44%` lines), `npm run test:scripts` (10/10), `npm run privacy-lint` (156 files, 0 errors), `npm run validate:docs` (69 markdown, 410 links), `gitleaks detect --source . --verbose` (120 commits, 0 leaks).
- **Git Working Tree:** Clean after handoff commit

## Receiving Agent Next Steps

1. `m4-reviewer`: Execute two-axis Standards & Spec review on `git diff feat/m3-paylah-parser..HEAD` against `docs/PLAN.md` M4, `ADR-0002`, `ADR-0005`, `ADR-0007`, `dev-gmail-ingestion/SKILL.md`, and `AC-02`, `AC-03`, `AC-15`, `AC-16`, `AC-18`, `AC-19`.
2. `m4-privacy`: Execute full privacy audit of `gmailAuth.ts`, `gmailMime.ts`, `gmailSourceAdapter.ts`, `index.ts`, tests, and docs against `privacy-verification/SKILL.md` (`gmail.readonly` only, `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, outbound URL allowlist, metadata-first filter, zero sensitive logs, `privacy-lint`, `validate:docs`, `expo config`, and `gitleaks`).

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` (`m4-reviewer`) & `privacy-auditor` (`m4-privacy`)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-16 @ `5d4d416`
- **Findings Summary:** 0 Blockers, 0 Majors, 2 non-blocking Minors (both verifiers approved on board #77 and #78).
