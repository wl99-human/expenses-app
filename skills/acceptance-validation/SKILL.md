---
name: acceptance-validation
description: Validates that every acceptance criterion AC-01 through AC-20 is mapped to passing unit/integration tests, Maestro E2E flows, or signed manual evidence. Use at milestone handoffs and release verification gates.
---

# Acceptance Validation

This skill enforces end-to-end requirement traceability between [acceptance-criteria.md](../../docs/acceptance-criteria.md) and executable verification evidence. It is owned by `release-verifier` (with `test-engineer` and `privacy-auditor` providing evidence) and integrates with [verification-loop/SKILL.md](../verification-loop/SKILL.md).

## Hard Gate Rule

- Every criterion **`AC-01` through `AC-20`** MUST map to at least one concrete verification artifact:
  - **Unit / Integration Test** ([test-unit-integration/SKILL.md](../test-unit-integration/SKILL.md)),
  - **Maestro E2E Flow** ([test-e2e-maestro/SKILL.md](../test-e2e-maestro/SKILL.md)), or
  - **Signed Manual / Device Evidence** (only where simulator/CI cannot exercise hardware/OS behavior, e.g., real iOS `BGTaskScheduler` wakeup or physical OAuth Testing-mode sign-in).
- **Any unmapped or failing `AC-*` in the active milestone/release scope FAILS the gate immediately.**

## Traceability Matrix (`AC-01` – `AC-20`)

| AC ID | Criterion Summary | Milestone | Primary Verification Layer | Required Evidence Artifact(s) |
| --- | --- | --- | --- | --- |
| `AC-01` | First-run Onboarding & privacy explainer | M6 | Maestro E2E + RNTL | Onboarding screen unit test + Maestro onboarding flow |
| `AC-02` | Minimal-scope `gmail.readonly` OAuth & initial sync | M4, M6 | Integration + Signed Manual | OAuth config unit test + signed device OAuth test log |
| `AC-03` | Incremental sync on app open & pull-to-refresh | M4, M5 | Integration + Maestro E2E | Fake `SourceAdapter` sync test + Maestro pull-to-refresh flow |
| `AC-04` | Background sync via `BGTaskScheduler` | M5 | Unit + Signed Manual | `expo-background-task` registration test + iOS dev-build run log |
| `AC-05` | Merchant payment recording (`merchant_payment`) | M3 | Unit + Integration | Golden fixture parser test + SQLite pipeline test |
| `AC-06` | Bill payment recording (`bill_payment`) | M3 | Unit + Integration | Golden fixture parser test + SQLite pipeline test |
| `AC-07` | Outgoing transfer recording (`transfer_sent`) | M3 | Unit + Integration | Golden fixture parser test + SQLite pipeline test |
| `AC-08` | Refund & inflow exclusion (`refund`, `inflow`) | M1, M3 | Unit + Integration | Domain spend-total test + golden fixture parser test |
| `AC-09` | Idempotent dedupe by `providerRef` & `sourceMessageId` | M1, M2 | Integration | SQLite unique-index dedupe & edit-preservation test |
| `AC-10` | Unparsed / low-confidence -> Needs-Review queue | M2, M3, M6 | Unit + Integration + E2E | Malformed fixture parser test + Inbox badge E2E flow |
| `AC-11` | Resolving a Needs-Review item | M6 | Integration + Maestro E2E | Review resolution persistence test + Maestro inbox flow |
| `AC-12` | Keyword auto-categorization & "Remember my choice" | M1, M6 | Unit + Integration | Categorizer rule-matching test + rule persistence test |
| `AC-13` | Expense List grouping by day & monthly total | M1, M6 | RNTL + Maestro E2E | Expense List component test + Maestro totals E2E flow |
| `AC-14` | Expense Detail edit & exclude toggle | M6 | RNTL + Maestro E2E | Detail edit/exclude unit test + Maestro detail E2E flow |
| `AC-15` | Settings sync status & error recovery (`401`/`429`/offline) | M4, M6 | Integration + RNTL | Sync error-state test + Settings screen test |
| `AC-16` | Disconnect & wipe complete data removal | M1, M6 | Integration + Maestro E2E | Wipe service test + Maestro disconnect & relaunch flow |
| `AC-17` | SQLCipher encryption & `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` | M1, M7 | Unit + Privacy Audit | Keychain constant test + SQLCipher header byte check |
| `AC-18` | Outbound network allowlist, zero analytics, log hygiene | M7 | Privacy Audit + Static Lint | [privacy-verification/SKILL.md](../privacy-verification/SKILL.md) checklist PASS |
| `AC-19` | Public-repo secret & synthetic-fixture hygiene | M0–M7 | CI (`gitleaks` + docs lint) | `gitleaks detect` 0 findings + `validate-agent-docs.mjs` PASS |
| `AC-20` | Pluggable `SourceAdapter` & `ProviderParser` extensibility | M2 | Unit + Integration | Registry test with mock secondary adapter/parser |

## Execution Protocol

1. Determine the active milestone (`M0`–`M7`) from [PLAN.md](../../docs/PLAN.md) and filter the matrix for all ACs due at or before that milestone (all 20 ACs for M7 release).
2. Populate concrete test file paths, Maestro flow names, CI run URLs, or signed manual evidence notes in the handoff document ([handoffs/README.md](../../docs/handoffs/README.md)).
3. Confirm every mapped test executed and passed in the current commit's [verification-loop/SKILL.md](../verification-loop/SKILL.md) report.
4. Reject sign-off if any required AC lacks concrete passing evidence.

## Validation

- Confirm all 20 criteria (`AC-01`..`AC-20`) appear in the traceability matrix with zero gaps.
- Confirm every criterion aligns in meaning and ID with [acceptance-criteria.md](../../docs/acceptance-criteria.md).
- Confirm unmapped or failing ACs are documented as hard gate failures.
- Confirm all relative markdown links resolve cleanly.
