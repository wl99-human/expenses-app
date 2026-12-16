# Handoff: M5 — orchestrator to ingestion-engineer

- **Date:** 2026-12-16
- **Milestone / Task:** M5 (`M5-T01`–`M5-T04` — Stage 2 Plan)
- **Stage Transition:** Plan -> Implement
- **Branch & Head Commit:** `feat/m5-sync-scheduling` @ `2dca08b`
- **Acceptance Criteria Covered:** AC-03, AC-04, AC-15, AC-16, AC-18

## Summary of Completed Work

- Decomposed M5 into 4 atomic TDD tasks (`M5-T01`–`M5-T04`) across two disjoint waves in [2026-12-16-m5-sync-scheduling-plan.md](../superpowers/plans/2026-12-16-m5-sync-scheduling-plan.md):
  - Wave 1 (`m5-status`, `m5-coordinator`): `src/ingestion/syncStatus.ts` + tests (`M5-T01`), `src/ingestion/syncCoordinator.ts` + tests (`M5-T02`).
  - Wave 2 (`m5-bgtask`): `src/ingestion/backgroundSync.ts` + tests (`M5-T03`), followed by `src/ingestion/index.ts`, `src/ui/backgroundSyncRuntime.ts`, `src/ui/index.ts`, root `index.ts`, and integration tests (`M5-T04`).

## Committed Files

- `docs/superpowers/plans/2026-12-16-m5-sync-scheduling-plan.md`
- `docs/handoffs/M5-orchestrator-to-ingestion-engineer.md`

## Known Risks, Assumptions & Open Questions

- `src/ingestion/backgroundSync.ts` must lazy-load `expo-background-task` and `expo-task-manager` inside default factory functions so `src/ingestion/index.ts` remains Node-environment test safe.
- `src/ui/backgroundSyncRuntime.ts` must import ONLY from `../ingestion` and `../persistence` (never direct `expo-sqlite`, `drizzle-orm`, or `expo-secure-store`) per ESLint architecture boundaries.
- Keep zero non-example `@` email addresses, zero `console.*` in production files, and zero forbidden Keychain identifiers anywhere in `src/`.

## TDD & Verification Evidence

- **Checks Run:** `node scripts/validate-agent-docs.mjs` (0 errors) and `npm run privacy-lint` (0 errors); clean working tree.

## Receiving Agent Next Steps

1. Spawn Wave 1 swarm workers `m5-status` (`M5-T01`) and `m5-coordinator` (`M5-T02`) in `workspace:"share"`, enforce TDD RED->GREEN->atomic commit, cherry-pick both onto `feat/m5-sync-scheduling`, then spawn Wave 2 worker `m5-bgtask` (`M5-T03`, `M5-T04`).

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` (Stage 2 Plan Gate)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-16 @ `2dca08b`
- **Findings Summary:** 0 Blockers, 0 Majors; tasks have disjoint file ownership, clear TDD red/green assertions, and full AC traceability.
