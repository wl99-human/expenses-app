# Handoff: M7 — orchestrator to test-engineer

- **Date:** 2026-12-18
- **Milestone / Task:** M7 (`M7-T01`–`M7-T04` — Stage 2 Plan)
- **Stage Transition:** Plan -> Implement
- **Branch & Head Commit:** `feat/m7-hardening-release` @ `54f3e7d`
- **Acceptance Criteria Covered:** AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-20

## Summary of Completed Work

- Decomposed M7 into 4 atomic TDD tasks (`M7-T01`–`M7-T04`) across two disjoint waves in [2026-12-18-m7-hardening-maestro-release-plan.md](../superpowers/plans/2026-12-18-m7-hardening-maestro-release-plan.md):
  - Wave 1 (`m7-hardening`, `m7-maestro`, `m7-ci-guard` in parallel): dynamic SGT E2E fixtures + M6 UI hardening (`M7-T01`), 5 `.maestro/*.yaml` flows + static `validate-maestro-flows.mjs` validator & tests (`M7-T02`), `eas.json` `e2e-simulator` + `privacy-lint.mjs` Check #7 + `.github/workflows/maestro-e2e.yml` + `package.json` / `app-ci.yml` wiring (`M7-T03`).
  - Wave 2 (`m7-release-docs`): `docs/release/AC-TRACEABILITY.md`, `docs/release/PRIVACY-AUDIT-M7.md`, and `docs/release/MVP-RELEASE-RUNBOOK.md` (`M7-T04`).

## Committed Files

- `docs/superpowers/plans/2026-12-18-m7-hardening-maestro-release-plan.md`
- `docs/handoffs/M7-orchestrator-to-test-engineer.md`

## Known Risks, Assumptions & Open Questions

- Ensure `package.json` / `.github/workflows/app-ci.yml` only invokes `npm run validate:maestro` cleanly alongside `test:scripts`, and wait for Wave 1 `m7-maestro` (`scripts/validate-maestro-flows.mjs`) before running `npm run validate:maestro` on the merged `feat/m7-hardening-release` branch.
- Prepend Node `v22.24.0` LTS in Windows PowerShell workers; enforce `@example.com` / `@example.invalid` only across all YAML, code, test, and doc files.

## TDD & Verification Evidence

- **Checks Run:** `node scripts/validate-agent-docs.mjs` (0 errors) and `npm run privacy-lint` (0 errors); clean working tree.

## Receiving Agent Next Steps

1. Spawn Wave 1 swarm workers `m7-hardening` (`M7-T01`), `m7-maestro` (`M7-T02`), and `m7-ci-guard` (`M7-T03`) in `workspace:"share"`, enforce TDD RED->GREEN->atomic commit, cherry-pick all 3 onto `feat/m7-hardening-release`, verify combined checks, then spawn Wave 2 worker `m7-release-docs` (`M7-T04`).

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` (Stage 2 Plan Gate)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-18 @ `54f3e7d`
- **Findings Summary:** 0 Blockers, 0 Majors; tasks have strictly disjoint file ownership, TDD red/green evidence gates, and full AC-01–AC-20 traceability.
