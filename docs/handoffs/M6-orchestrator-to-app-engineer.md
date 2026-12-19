# Handoff: M6 — orchestrator to app-engineer

- **Date:** 2026-12-17
- **Milestone / Task:** M6 (`M6-T01`–`M6-T05` — Stage 2 Plan)
- **Stage Transition:** Plan -> Implement
- **Branch & Head Commit:** `feat/m6-mvp-ui` @ `25d8b47`
- **Acceptance Criteria Covered:** AC-01, AC-02, AC-03, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-18, AC-19

## Summary of Completed Work

- Decomposed M6 into 5 atomic TDD tasks (`M6-T01`–`M6-T05`) across 3 waves in [2026-12-17-m6-mvp-ui-plan.md](../superpowers/plans/2026-12-17-m6-mvp-ui-plan.md):
  - Wave 1 (`m6-foundation`): `TransactionRepository` optional `timezoneOffsetMinutes = 0` + UI theme, `TEST_IDS`, types, SGT formatters, and synthetic `@example.com` / `@example.invalid` E2E fixtures (`M6-T01`).
  - Wave 2 (`m6-runtime`, `m6-screens-core`, `m6-screens-ops` in parallel): `src/ui/appRuntime.ts` (`M6-T02`), Onboarding/Expense List/Expense Detail (`M6-T03`), Needs-Review Inbox/Settings (`M6-T04`).
  - Wave 3 (`m6-app-shell`): `src/ui/App.tsx`, `src/ui/index.ts`, RNTL helper + 5-screen journey tests (`M6-T05`).

## Committed Files

- `docs/superpowers/plans/2026-12-17-m6-mvp-ui-plan.md`
- `docs/handoffs/M6-orchestrator-to-app-engineer.md`

## Known Risks, Assumptions & Open Questions

- Workers in `share` worktrees must prepend portable Node `v22.24.0` LTS in PowerShell and include a smoke `describe(...)` block inside any helper under `src/**/__tests__/helpers/` so Jest runs cleanly.
- `src/ui/**` must never import `expo-sqlite`, `drizzle-orm`, or `expo-secure-store` directly (lazy-load `../persistence` in `src/ui/appRuntime.ts`).
- Keep zero `console.*` in production `src/**`, zero non-example emails, and zero forbidden Keychain identifiers anywhere in `src/`.

## TDD & Verification Evidence

- **Checks Run:** `node scripts/validate-agent-docs.mjs` (0 errors) and `npm run privacy-lint` (0 errors); clean working tree.

## Receiving Agent Next Steps

1. Spawn Wave 1 `m6-foundation` (`M6-T01`), cherry-pick onto `feat/m6-mvp-ui`, spawn parallel Wave 2 (`m6-runtime`, `m6-screens-core`, `m6-screens-ops`), cherry-pick all 3, and spawn Wave 3 `m6-app-shell` (`M6-T05`).

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` (Stage 2 Plan Gate)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-17 @ `25d8b47`
- **Findings Summary:** 0 Blockers, 0 Majors; waves have strictly disjoint file ownership, clear TDD red/green assertions, and full AC traceability.
