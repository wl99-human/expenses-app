# Handoff: M5 — architect to orchestrator

- **Date:** 2026-12-16
- **Milestone / Task:** M5 (Sync Scheduling & Background Refresh — Stage 1 Design)
- **Stage Transition:** Design -> Plan
- **Branch & Head Commit:** `feat/m5-sync-scheduling` @ `7169ce7`
- **Acceptance Criteria Covered:** AC-03, AC-04, AC-15, AC-16, AC-18

## Summary of Completed Work

- Locked all M5 `/grill-me` decisions in [2026-12-16-m5-sync-scheduling-design.md](../superpowers/specs/2026-12-16-m5-sync-scheduling-design.md):
  - `src/ingestion/syncStatus.ts` (`M5-T01`): Pure sanitized `buildSyncStatusSummary()` presenter mapping `SyncStateRecordPort | null` + `BackgroundAvailability` into user-safe Settings sync status with zero raw PII/tokens/stack traces (`AC-15`).
  - `src/ingestion/syncCoordinator.ts` (`M5-T02`): Trigger coordinator unifying `app_open` (configurable `60s` cooldown when `idle`), `pull_to_refresh`, `manual_retry`, and `background` triggers, with `20s` background / `60s` foreground `AbortController` budgets and `abortActiveSync()` (`AC-03`, `AC-04`, `AC-16`).
  - `src/ingestion/backgroundSync.ts` (`M5-T03`): Lazy native `expo-background-task` & `expo-task-manager` scheduler enforcing `minimumInterval >= 15` minutes, iOS `addExpirationListener` abort hook, `unregister()` cleanup, and deterministic `Success` (`1`) / `Failed` (`2`) result mapping (`AC-04`, `AC-16`).
  - `src/ui/backgroundSyncRuntime.ts` + root [index.ts](../../index.ts) (`M5-T04`): Module-scope `com.wl99human.expensesapp.gmail-sync` registration with unauthenticated cold-boot no-op, lazy encrypted SQLCipher open (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), incremental Gmail sync, and clean DB close in `finally` (`AC-04`, `AC-18`).

## Committed Files

- `docs/superpowers/specs/2026-12-16-m5-sync-scheduling-design.md`
- `docs/handoffs/M5-architect-to-orchestrator.md`

## Known Risks, Assumptions & Open Questions

- iOS real-device background execution timing depends on OS `BGTaskScheduler` heuristics (`>= 15` minute minimum interval floor) and requires post-reboot unlock once so `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` Keychain reads succeed; unit and SQLite integration tests verify expiration listener aborting, Keychain dependency, and unauthenticated cold-boot no-op deterministically.

## TDD & Verification Evidence

- **Checks Run:** `node scripts/validate-agent-docs.mjs` (0 errors) and `npm run privacy-lint` (0 errors) after design spec commit.

## Receiving Agent Next Steps

1. `orchestrator`: Decompose M5 into atomic 2–5 minute TDD tasks (`M5-T01`–`M5-T04`) across two disjoint waves in `docs/superpowers/plans/2026-12-16-m5-sync-scheduling-plan.md`, then sign and hand off to `ingestion-engineer`.

## Mandatory Verifier Sign-Off

- **Verifier Agent:** `code-reviewer` & `privacy-auditor` (Stage 1 Design Review)
- **Sign-Off Status:** APPROVED
- **Date / Commit Reviewed:** 2026-12-16 @ `7169ce7`
- **Findings Summary:** 0 Blockers, 0 Majors; design satisfies ADR-0002, ADR-0005, ADR-0006, and layer boundary constraints.
