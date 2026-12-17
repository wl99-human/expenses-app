# Handoff: M4 — architect to orchestrator

- **Date:** 2026-12-16
- **Milestone / Task:** M4 (Gmail `SourceAdapter` & OAuth — Stage 1 Design)
- **Stage Transition:** Design -> Plan
- **Branch & Head Commit:** `feat/m4-gmail-ingestion` @ `e41fc7a`
- **Acceptance Criteria Covered:** AC-02, AC-03, AC-15, AC-16, AC-18, AC-19

## Summary of Completed Work

- Locked all M4 `/grill-me` design decisions in [2026-12-16-m4-gmail-source-adapter-design.md](../superpowers/specs/2026-12-16-m4-gmail-source-adapter-design.md):
  - `src/ingestion/gmailAuth.ts`: Injectable `GmailAuthService` wrapping `GoogleSignin` (strictly enforcing `gmail.readonly` only) and `expo-secure-store` Keychain session cache (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), one-shot silent refresh on `401`, and `revokeAndSignOut()` for **Disconnect & Wipe** (`AC-02`, `AC-15`, `AC-16`).
  - `src/ingestion/gmailMime.ts`: Pure JS RFC-4648 base64url + UTF-8 decoding, HTML stripping fallback, case-insensitive header extraction, recursive `text/plain` -> `text/html` MIME selection, and `RawMessage` mapping.
  - `src/ingestion/gmailSourceAdapter.ts`: `GmailSourceAdapter` with 90-day initial bounded DBS alert query, `historyId` incremental pagination, metadata-first privacy filter on `history.list` additions (`format=metadata` before `format=full`), `401` single-refresh retry, `404` -> `CHECKPOINT_EXPIRED`, `401`/`403` -> `AUTH_REQUIRED`, `429` -> `RATE_LIMITED`, `isAllowedNetworkHost` runtime guard, and `AbortSignal` propagation (`AC-02`, `AC-03`, `AC-15`, `AC-18`, `AC-19`).

## Committed Files

- `docs/superpowers/specs/2026-12-16-m4-gmail-source-adapter-design.md`
- `docs/handoffs/M4-architect-to-orchestrator.md`

## Known Risks, Assumptions & Open Questions

- Real-device Google OAuth Testing-mode flows (7-day refresh expiry and interactive consent screen) will be exercised manually on EAS iOS dev build in M6/M7; M4 uses injectable `GoogleSigninSdkPort`, `OAuthSecureStorePort`, and `fetch` mocks verified end-to-end with `SyncOrchestrator` and `node:sqlite`.
- `expo-background-task` (`BGTaskScheduler`) registration remains strictly in **M5** per [PLAN.md](../PLAN.md).

## TDD & Verification Evidence

- **Checks Run:** `node scripts/validate-agent-docs.mjs` (0 errors) and `npm run privacy-lint` (0 errors) after design spec commit; clean working tree before handoff.

## Receiving Agent Next Steps

1. `orchestrator`: Decompose M4 into atomic 2–5 minute TDD tasks (`M4-T01`–`M4-T04`) with disjoint file ownership and explicit red/green commands in `docs/superpowers/plans/2026-12-16-m4-gmail-source-adapter-plan.md`, then sign and hand off to `ingestion-engineer`.

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` & `privacy-auditor` (Stage 1 Design Review)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-16 @ `e41fc7a`
- **Findings Summary:** 0 Blockers, 0 Majors; design satisfies ADR-0002, ADR-0005, ADR-0006, ADR-0007, and AC-02/03/15/16/18/19 invariants.
