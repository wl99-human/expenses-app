# Project Plan & Milestone Roadmap

This roadmap governs the delivery of `expenses-app` from repository bootstrap (`M0`) through MVP release (`M7`) and post-MVP enhancements. All milestones follow the 4-stage lifecycle in [AGENTS.md](../AGENTS.md) and trace to [docs/acceptance-criteria.md](./acceptance-criteria.md) (`AC-01`–`AC-20`).

---

## Milestone Overview

| Milestone | Focus | Primary Stage Owner(s) | Key ADRs & Criteria |
| --- | --- | --- | --- |
| **M0** | Foundation & Bootstrap | `orchestrator`, `architect`, `app-engineer`, `test-engineer` | [ADR 0003](./adr/0003-expo-typescript-eas.md), [ADR 0008](./adr/0008-strict-quality-gates.md), `AC-19` |
| **M1** | Domain & Encrypted Persistence | `architect`, `app-engineer`, `test-engineer` | [ADR 0004](./adr/0004-sqlcipher-drizzle-minor-units.md), [ADR 0005](./adr/0005-keychain-accessibility-and-backup.md), `AC-08`, `AC-09`, `AC-12`, `AC-13`, `AC-16`, `AC-17` |
| **M2** | Two-Axis Provider Framework | `architect`, `ingestion-engineer`, `test-engineer` | [ADR 0006](./adr/0006-two-axis-pluggable-provider-model.md), `AC-09`, `AC-10`, `AC-20` |
| **M3** | DBS PayLah! Parser & Fixtures | `ingestion-engineer`, `test-engineer`, `privacy-auditor` | [ADR 0001](./adr/0001-email-receipt-capture.md), [ADR 0006](./adr/0006-two-axis-pluggable-provider-model.md), `AC-05`–`AC-08`, `AC-10`, `AC-19` |
| **M4** | Gmail `SourceAdapter` & OAuth | `ingestion-engineer`, `privacy-auditor`, `test-engineer` | [ADR 0002](./adr/0002-on-device-gmail-ingestion.md), [ADR 0007](./adr/0007-testing-mode-oauth-distribution.md), `AC-02`, `AC-03`, `AC-15`, `AC-18` |
| **M5** | Sync Scheduling & `BGTaskScheduler` | `ingestion-engineer`, `app-engineer`, `privacy-auditor` | [ADR 0002](./adr/0002-on-device-gmail-ingestion.md), [ADR 0005](./adr/0005-keychain-accessibility-and-backup.md), `AC-03`, `AC-04`, `AC-15` |
| **M6** | MVP UI (5 Screens) & Categorization | `architect`, `app-engineer`, `test-engineer` | [ADR 0003](./adr/0003-expo-typescript-eas.md), `AC-01`, `AC-02`, `AC-05`–`AC-08`, `AC-10`–`AC-16` |
| **M7** | Hardening, Maestro E2E & Release | `test-engineer`, `code-reviewer`, `privacy-auditor`, `release-verifier` | [ADR 0007](./adr/0007-testing-mode-oauth-distribution.md), [ADR 0008](./adr/0008-strict-quality-gates.md), `AC-01`–`AC-20` |

---

## Milestone Details

### M0: Foundation & Bootstrap
- **Stage Focus:** Design -> Plan -> Implement -> Verify (scaffold Expo dev-build project, TypeScript strict config, EAS profiles, CI workflows, Jest + RNTL harness).
- **Owning Agents:** `orchestrator`, `architect`, `app-engineer`, `test-engineer`; verified by `code-reviewer` and `privacy-auditor`.
- **Entry Criteria:** Bootstrap docs (`AGENTS.md`, ADRs `0001`–`0008`, `GLOSSARY.md`, `architecture.md`, `privacy.md`, `acceptance-criteria.md`, `skills/`) pass `node scripts/validate-agent-docs.mjs`.
- **Key Deliverables:**
  - Expo + TypeScript strict project with `development`, `preview`, and `production` EAS profiles (no Expo Go dependency).
  - Folder structure (`src/domain/`, `src/ingestion/`, `src/persistence/`, `src/ui/`).
  - Jest coverage thresholds configured (`100%` lines on `src/domain/**` and `src/ingestion/**`, `>= 80%` overall) and GitHub Actions CI (`lint`, `typecheck`, `test`, `gitleaks`, `privacy-lint`).
- **Exit Criteria:** Clean EAS dev build configuration, CI green on `main` PR, handoff signed in `docs/handoffs/`.

### M1: Domain & Encrypted Persistence
- **Stage Focus:** Design -> Plan -> Implement -> Verify (`src/domain/` types/money helpers and `src/persistence/` SQLCipher + Drizzle).
- **Owning Agents:** `architect`, `app-engineer`, `test-engineer`; verified by `code-reviewer` and `privacy-auditor`.
- **Entry Criteria:** M0 signed off; [docs/architecture.md](./architecture.md) schema and [docs/GLOSSARY.md](./GLOSSARY.md) approved.
- **Key Deliverables:**
  - Domain money helpers (`amount_minor`, ISO `currency`, `counts_toward_spend` rules for all 5 `TxnKind` values) (`AC-08`, `AC-13`).
  - Keychain 32-byte key provisioning via `expo-secure-store` using `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (`AC-17`).
  - `expo-sqlite` (`useSQLCipher: true`) + Drizzle schema (`transactions`, `review_items`, `categories`, `category_rules`, `sync_state`) with versioned migrations, unique dedupe indexes `(provider_id, provider_ref)` and `(source_id, source_message_id)` (`AC-09`), and rule persistence (`AC-12`).
  - Disconnect & wipe service deleting DB file, Keychain key, and OAuth state (`AC-16`).
- **Exit Criteria:** 100% line coverage on `src/domain/**`, SQLCipher header & Keychain accessibility verified (`AC-17`), handoff signed.

### M2: Two-Axis Provider Framework
- **Stage Focus:** Design -> Plan -> Implement -> Verify (`src/ingestion/` interfaces, registry, dedupe, and routing).
- **Owning Agents:** `architect`, `ingestion-engineer`, `test-engineer`; verified by `code-reviewer`.
- **Entry Criteria:** M1 persistence repositories available; [ADR 0006](./adr/0006-two-axis-pluggable-provider-model.md) locked.
- **Key Deliverables:**
  - `SourceAdapter`, `RawMessage`, `SyncCheckpoint`, `ProviderParser`, `ParsedTransaction`, and `ParseResult` contracts (`AC-20`).
  - `ProviderParser` registry and ingestion pipeline orchestrator routing `status: 'ok'` to `transactions` (with dual dedupe, `AC-09`) and `status: 'review'` to `review_items` (`AC-10`).
  - Fake in-memory `SourceAdapter` for deterministic unit, integration, and E2E testing (`AC-20`).
- **Exit Criteria:** 100% line coverage on `src/ingestion/**`, duplicate suppression (`AC-09`) and Needs-Review routing (`AC-10`) verified, handoff signed.

### M3: DBS PayLah! Parser & Synthetic Fixtures
- **Stage Focus:** Implement -> Verify (real email capture locally -> redaction -> golden fixtures -> deterministic templates).
- **Owning Agents:** `ingestion-engineer`, `test-engineer`, `privacy-auditor`.
- **Entry Criteria:** M2 pipeline ready; [skills/dev-paylah-parser/SKILL.md](../skills/dev-paylah-parser/SKILL.md) redaction rules reviewed.
- **Key Deliverables:**
  - Synthetic/redacted golden fixtures under `fixtures/` covering `merchant_payment`, `bill_payment`, `transfer_sent`, `refund`, `inflow`, and malformed/ambiguous `review` cases (`@example.com` / `@example.invalid` only) (`AC-05`–`AC-08`, `AC-10`, `AC-19`).
  - `DbsPaylahParser` with versioned `parserVersion` (e.g., `dbs-paylah@1.0.0`) and deterministic template matching.
- **Exit Criteria:** 100% line coverage on parser, zero PII/real receipts verified by `privacy-auditor` (`AC-19`), handoff signed.

### M4: Gmail `SourceAdapter` & OAuth (Testing Mode)
- **Stage Focus:** Implement -> Verify (on-device Google Sign-In + incremental `gmail.readonly` sync).
- **Owning Agents:** `ingestion-engineer`, `privacy-auditor`, `test-engineer`.
- **Entry Criteria:** M2/M3 complete; Google OAuth Testing mode configured (`<= 100` test users, [ADR 0007](./adr/0007-testing-mode-oauth-distribution.md)).
- **Key Deliverables:**
  - Google Sign-In flow requesting `gmail.readonly` only (`AC-02`).
  - `GmailSourceAdapter` querying verified DBS PayLah! sender, incremental sync via `historyId` inside `SyncCheckpoint.cursor` (`AC-03`) with `404` full-resync fallback and `401`/`403` `auth_required` reconnect state (`AC-15`).
  - Strict network allowlist verification (`*.googleapis.com`, `accounts.google.com`) and zero sensitive logs (`AC-18`).
- **Exit Criteria:** 100% line coverage on `src/ingestion/**`, privacy audit passed (`AC-18`), handoff signed.

### M5: Sync Scheduling & Background Refresh
- **Stage Focus:** Implement -> Verify (foreground, pull-to-refresh, and iOS `BGTaskScheduler`).
- **Owning Agents:** `ingestion-engineer`, `app-engineer`, `privacy-auditor`.
- **Entry Criteria:** M4 Gmail adapter and M1 `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` Keychain config verified.
- **Key Deliverables:**
  - Sync triggers on app open, manual pull-to-refresh (`AC-03`), and `expo-background-task` (`>= 15`-minute iOS floor) with `AbortSignal` time budget (`AC-04`).
  - Persisted `sync_state` (`last_success_at`, `cursor`, `status`, recoverable error status for Settings screen `AC-15`).
- **Exit Criteria:** Background Keychain unlock + SQLCipher access verified on physical/simulator iOS dev build, handoff signed.

### M6: MVP UI (5 Screens) & Categorization
- **Stage Focus:** Design -> Plan -> Implement -> Verify (UI flows, auto-categorization, and component tests).
- **Owning Agents:** `architect`, `app-engineer`, `test-engineer`; verified by `code-reviewer`.
- **Entry Criteria:** M1–M5 backend services ready; [docs/architecture.md](./architecture.md) UX flows approved.
- **Key Deliverables:**
  - **Onboarding Screen:** Gmail connect + on-device privacy explainer (`AC-01`, `AC-02`).
  - **Expense List Screen:** Day-grouped list, monthly total respecting `counts_toward_spend` and `is_excluded`, pull-to-refresh (`AC-05`–`AC-08`, `AC-13`).
  - **Expense Detail Screen:** Edit category/note, toggle `is_excluded`, trigger keyword rule persistence ("remember my choice") (`AC-12`, `AC-14`).
  - **Needs-Review Inbox Screen:** Inspect ambiguous receipts and resolve or dismiss them (`AC-10`, `AC-11`).
  - **Settings Screen:** Sync status, manual sync/reconnect, and Disconnect & Wipe (`AC-15`, `AC-16`).
- **Exit Criteria:** RNTL tests passing, overall coverage `>= 80%`, UX parity verified, handoff signed.

### M7: Hardening, Maestro E2E & MVP Release
- **Stage Focus:** Verify (full verification loop, privacy audit, Maestro E2E, acceptance traceability).
- **Owning Agents:** `test-engineer`, `code-reviewer`, `privacy-auditor`, `release-verifier`, Human Product Owner.
- **Entry Criteria:** M6 complete and merged to release candidate branch.
- **Key Deliverables:**
  - Maestro E2E suite passing on macOS CI runner against deterministic fake `SourceAdapter` build flag (`AC-01`–`AC-20`).
  - Signed `VERIFICATION REPORT`, privacy checklist (`docs/privacy.md`), and complete traceability matrix (`docs/acceptance-criteria.md`).
  - EAS preview/production iOS build validated by test users under OAuth Testing mode.
- **Exit Criteria:** `release-verifier` sign-off + Human Product Owner merge approval to `main`.

---

## Future Backlog (Explicitly Out of MVP Scope)

- **Manual Expense Entry & Manual-Only Categorization:** Add/edit non-receipt cash or manual expenses directly in-app.
- **Additional `SourceAdapter`s:** iOS Shortcuts automation, Share-Sheet PDF/text import, and SMS capture (where supported).
- **Additional `ProviderParser`s:** Other Singapore/regional banks and card issuers (e.g., OCBC, UOB, GrabPay).
- **Encrypted Export / Import & Optional Cloud Backup:** User-passphrase-encrypted archive export/import while preserving zero-server plaintext storage.
- **OAuth Production Verification:** Google OAuth CASA Tier 2 audit if user base grows beyond the 100-user Testing mode cap.
