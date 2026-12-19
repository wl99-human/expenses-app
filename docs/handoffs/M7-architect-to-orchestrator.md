# Handoff: M7 — architect to orchestrator

- **Date:** 2026-12-18
- **Milestone / Task:** M7 (Hardening, Maestro E2E & MVP Release — Stage 1 Design)
- **Stage Transition:** Design -> Plan
- **Branch & Head Commit:** `feat/m7-hardening-release` @ `1add229`
- **Acceptance Criteria Covered:** AC-01, AC-02, AC-03, AC-04, AC-05, AC-06, AC-07, AC-08, AC-09, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19, AC-20

## Summary of Completed Work

- Locked all M7 `/grill-me` design decisions in [2026-12-18-m7-hardening-maestro-release-design.md](../superpowers/specs/2026-12-18-m7-hardening-maestro-release-design.md):
  - Hardening (`M7-T01`): active-SGT-month parameterized `e2eSyntheticFixtures.ts` + `appRuntime.ts`, `App.tsx` month ref revert on load error, and `ExpenseListScreen.tsx` initial-sync empty-state guard when `status` is `'error'` or `'auth_required'`.
  - Maestro 5-Screen E2E Suite & Static Integrity (`M7-T02`): 5 flows under `.maestro/` referencing exact `src/ui/testIds.ts` IDs + `scripts/validate-maestro-flows.mjs` + unit tests.
  - EAS Isolation, Privacy Guard & macOS CI (`M7-T03`): `e2e-simulator` profile in `eas.json` (`EXPO_PUBLIC_E2E_FAKE_GMAIL=1`), `privacy-lint.mjs` Check #7 banning fake-Gmail flags in `preview`/`production`, `.github/workflows/maestro-e2e.yml` on `macos-15`, and `validate:maestro` in `package.json` & `app-ci.yml`.
  - Release Package (`M7-T04`): `docs/release/AC-TRACEABILITY.md`, `docs/release/PRIVACY-AUDIT-M7.md`, and `docs/release/MVP-RELEASE-RUNBOOK.md`.

## Committed Files

- `docs/superpowers/specs/2026-12-18-m7-hardening-maestro-release-design.md`
- `docs/handoffs/M7-architect-to-orchestrator.md`

## Known Risks, Assumptions & Open Questions

- This workstation runs Windows 11 without Xcode/iOS Simulator; Maestro flow syntax/testID integrity is validated locally via `npm run validate:maestro` & `node --test`, while simulator binary execution runs via `.github/workflows/maestro-e2e.yml` on GitHub Actions `macos-15`, and live Google OAuth / `BGTaskScheduler` / SQLCipher device header checks remain explicitly scoped for Human PO manual device sign-off on preview build.

## TDD & Verification Evidence

- **Checks Run:** `node scripts/validate-agent-docs.mjs` (0 errors) and `npm run privacy-lint` (0 errors) after design spec commit.

## Receiving Agent Next Steps

1. `orchestrator`: Decompose M7 into 4 atomic TDD tasks (`M7-T01`–`M7-T04`) across two waves in `docs/superpowers/plans/2026-12-18-m7-hardening-maestro-release-plan.md`, then sign and hand off to `test-engineer`.

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` & `privacy-auditor` (Stage 1 Design Review)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-18 @ `1add229`
- **Findings Summary:** 0 Blockers, 0 Majors; design covers AC-01–AC-20 traceability, preview/production isolation, and macOS CI scheduling.
