# AGENTS.md — Canonical Operating Manual for `expenses-app`

> **Single Source of Truth:** All agents and contributors must obey this document before planning, designing, writing code, running tests, or signing off handoffs. Keep this file under 24,000 bytes. Route every request through [lifecycle-router](./skills/lifecycle-router/SKILL.md).

---

## 1. Project Snapshot & Locked Architecture

`expenses-app` is an **iOS-first personal expense tracker** built with **React Native, Expo, and TypeScript** using **EAS cloud builds**. It ingests **DBS PayLah!** email receipts from Gmail **strictly on-device**, parses them deterministically, and persists them into an encrypted SQLCipher database.

### Architectural Commitments & ADRs

| Decision | Locked Choice | ADR |
| --- | --- | --- |
| Receipt Capture Channel | Email receipts (PayLah! in MVP); no SMS/push scraping | [ADR 0001](./docs/adr/0001-email-receipt-capture.md) |
| Ingestion Runtime | On-device Gmail API (`gmail.readonly`); sync on open, pull-to-refresh, `expo-background-task` (`BGTaskScheduler`) | [ADR 0002](./docs/adr/0002-on-device-gmail-ingestion.md) |
| App Stack & Build Mode | React Native + Expo + TypeScript; **Expo dev build** (never Expo Go) via EAS | [ADR 0003](./docs/adr/0003-expo-typescript-eas.md) |
| Storage & Money Types | `expo-sqlite` (`useSQLCipher: true`) + Drizzle ORM + integer `amount_minor` + ISO `currency` | [ADR 0004](./docs/adr/0004-sqlcipher-drizzle-minor-units.md) |
| Keychain & Backups | 32-byte random DB key in `expo-secure-store` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`); no cloud backup in MVP | [ADR 0005](./docs/adr/0005-keychain-accessibility-and-backup.md) |
| Pluggable Ingestion | Two-axis model: `SourceAdapter` -> `RawMessage` -> `ProviderParser` registry -> `ParseResult` / Needs-Review | [ADR 0006](./docs/adr/0006-two-axis-pluggable-provider-model.md) |
| OAuth & Distribution | Google OAuth **Testing** mode (`<= 100` test users, no CASA audit) | [ADR 0007](./docs/adr/0007-testing-mode-oauth-distribution.md) |
| Quality & Verification | TDD Iron Law, strict coverage floors, CI + Maestro E2E, verifier sign-off at every stage | [ADR 0008](./docs/adr/0008-strict-quality-gates.md) |

### Domain & MVP Scope Summary

- **Expense Classification (`TxnKind`):** `merchant_payment`, `bill_payment`, and `transfer_sent` count toward spend (`counts_toward_spend = true`). `refund` and `inflow` are parsed and stored for auditability, with `counts_toward_spend = false`.
- **Deduplication & Needs-Review:** Dedupe on both `(provider_id, provider_ref)` and `(source_id, source_message_id)`. Unparseable or low-confidence messages never fail silently—they enter `review_items` (Needs-Review Queue).
- **MVP UI (5 Screens):** Onboarding (Gmail connect + privacy explainer), Expense List (grouped by day + monthly total), Expense Detail (edit category/note, toggle `is_excluded`), Needs-Review Inbox, and Settings (sync status, disconnect & wipe).
- **Categorization:** Keyword auto-categorization plus "remember my choice" (`category_rules`). Manual expense entry and manual-only categorization are deferred to the Future Backlog in [docs/PLAN.md](./docs/PLAN.md).
- **Canonical References:** [docs/GLOSSARY.md](./docs/GLOSSARY.md), [docs/architecture.md](./docs/architecture.md), [docs/privacy.md](./docs/privacy.md), [docs/acceptance-criteria.md](./docs/acceptance-criteria.md) (`AC-01`–`AC-20`), [docs/PLAN.md](./docs/PLAN.md).

---

## 2. Hard Rules & Git Guardrails

### Non-Negotiable Security & Privacy Invariants

1. **Zero Real Data in Public Repo:** NEVER commit real PayLah! emails, real PII, account/card/reference numbers, OAuth client secrets, or Keychain/signing credentials. Use only synthetic or fully redacted fixtures (`@example.com` / `@example.invalid`). Private captures belong solely in gitignored `fixtures/private/` or `*.local.eml`.
2. **Strict Network Allowlist:** Outbound network calls are permitted **only** to `*.googleapis.com` and `accounts.google.com`. No backend proxy, no telemetry server, no third-party crash/analytics SDKs.
3. **Zero Sensitive Logging:** Never log email bodies, headers, merchants, amounts, notes, OAuth tokens, or DB keys.
4. **Keychain Accessibility:** Always store the 32-byte SQLCipher key and sensitive Keychain items with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (NEVER `WHEN_UNLOCKED`, which breaks background `BGTaskScheduler` sync).
5. **Expo Dev Build Only:** Never rely on Expo Go; native SQLCipher and Google Sign-In require Expo dev builds.
6. **Integer Minor Units Only:** Never use floating-point numbers for money storage or arithmetic (`amount_minor` integer + `currency`).

### Engineering & Git Guardrails

7. **TDD Iron Law:** No production code without a failing test first. Capture and paste red-phase evidence in the PR before implementing green code ([test-driven-development](./skills/test-driven-development/SKILL.md)).
8. **Immediate Atomic Commits:** **Every code or docs change must be committed immediately upon completion, regardless of big or small feature.** Never leave completed edits uncommitted between tasks or before handoff.
9. **Protected `main` & No History Rewrite:** Never force-push (`--force` / `--force-with-lease`) to `main`, never commit directly to `main`, and never run `git reset --hard` or discard work without explicit user permission.
10. **Clean Working Tree Before Handoff:** Every stage transition and `VERIFICATION REPORT` requires a clean `git status` with all deliverables committed on the task branch.
11. **5-Step Verification Before Completion:** Identify proof command -> run fresh -> read full output -> verify evidence -> only then claim completion ([verification-loop](./skills/verification-loop/SKILL.md)).

---

## 3. Agent Roster (8 Specialists + Human Product Owner)

| Agent | Role & Scope | Primary Skills |
| --- | --- | --- |
| `orchestrator` | Routes work by stage, decomposes milestones into 2–5 min tasks, enforces handoff gates and atomic commits | [lifecycle-router](./skills/lifecycle-router/SKILL.md), [writing-plans](./skills/writing-plans/SKILL.md), [subagent-driven-development](./skills/subagent-driven-development/SKILL.md), [handoff](./skills/handoff/SKILL.md) |
| `architect` | Owns domain glossary, ADRs, two-axis interfaces, Drizzle schema, UX flows, and technical design | [design-ux-flows](./skills/design-ux-flows/SKILL.md), [design-data-model](./skills/design-data-model/SKILL.md), [design-provider-architecture](./skills/design-provider-architecture/SKILL.md) |
| `app-engineer` | Implements Expo iOS config, EAS profiles, SQLCipher/Drizzle persistence, and the 5 MVP UI screens | [dev-expo-ios](./skills/dev-expo-ios/SKILL.md), [dev-persistence](./skills/dev-persistence/SKILL.md), [test-driven-development](./skills/test-driven-development/SKILL.md) |
| `ingestion-engineer` | Implements `SourceAdapter` (Gmail API + `BGTaskScheduler`) and `DbsPaylahParser` + redacted golden fixtures | [dev-gmail-ingestion](./skills/dev-gmail-ingestion/SKILL.md), [dev-paylah-parser](./skills/dev-paylah-parser/SKILL.md), [test-driven-development](./skills/test-driven-development/SKILL.md) |
| `test-engineer` | Owns Jest/RNTL test infrastructure, golden-fixture coverage enforcement, and Maestro E2E suites | [test-driven-development](./skills/test-driven-development/SKILL.md), [test-unit-integration](./skills/test-unit-integration/SKILL.md), [test-e2e-maestro](./skills/test-e2e-maestro/SKILL.md) |
| `code-reviewer` | Runs parallel two-axis review (Engineering Standards vs Spec Compliance) and tracks Blocker/Major/Minor fixes | [code-review](./skills/code-review/SKILL.md), [verification-loop](./skills/verification-loop/SKILL.md) |
| `privacy-auditor` | Audits network allowlist, Keychain flags, SQLCipher encryption, log hygiene, OAuth scope, and synthetic fixtures | [privacy-verification](./skills/privacy-verification/SKILL.md), [verification-loop](./skills/verification-loop/SKILL.md) |
| `release-verifier` | Runs end-to-end `VERIFICATION REPORT` and `AC-01`–`AC-20` traceability sign-off before merge/release | [verification-loop](./skills/verification-loop/SKILL.md), [acceptance-validation](./skills/acceptance-validation/SKILL.md) |
| Human Product Owner | Final approval authority for merging PRs into `main` and OAuth Testing-mode releases | — |

---

## 4. 4-Stage Lifecycle & Handoff Protocol

Every feature or milestone progresses through **four mandatory stages**. No stage begins without a signed handoff from the preceding stage (or explicit `orchestrator` kickoff at Stage 1).

```mermaid
flowchart LR
    S1["Stage 1: Design (architect)"] -->|"Handoff + verifier sign-off"| S2["Stage 2: Plan (orchestrator)"]
    S2 -->|"Handoff + verifier sign-off"| S3["Stage 3: Implement (app/ingestion/test-engineer)"]
    S3 -->|"Handoff + TDD red/green + clean git status"| S4["Stage 4: Verify (code-reviewer, privacy-auditor, release-verifier)"]
    S4 -->|"Pass + Human PO approval"| Merge["Merge to main"]
    S4 -->|"Blocker / Major findings"| S3
```

### Stage Responsibilities & Exit Gates

1. **Stage 1 — Design (`architect`):** Updates [docs/GLOSSARY.md](./docs/GLOSSARY.md), [docs/architecture.md](./docs/architecture.md), ADRs, and UX/data contracts. Exit requires `architect` handoff + `code-reviewer` / `privacy-auditor` spec & privacy check.
2. **Stage 2 — Plan (`orchestrator`):** Breaks milestone deliverables into atomic 2–5 minute TDD tasks mapped to `AC-01`–`AC-20` ([writing-plans](./skills/writing-plans/SKILL.md)). Exit requires unambiguous file ownership and red/green verification commands per task.
3. **Stage 3 — Implement (`app-engineer`, `ingestion-engineer`, `test-engineer`):** Executes tasks via [subagent-driven-development](./skills/subagent-driven-development/SKILL.md), following the TDD Iron Law and committing each completed change immediately. Exit requires passing local tests, red-phase evidence, and clean `git status`.
4. **Stage 4 — Verify (`code-reviewer`, `privacy-auditor`, `release-verifier`):** Runs parallel two-axis [code-review](./skills/code-review/SKILL.md), [privacy-verification](./skills/privacy-verification/SKILL.md), full [verification-loop](./skills/verification-loop/SKILL.md), and [acceptance-validation](./skills/acceptance-validation/SKILL.md). Only the **Human Product Owner** approves merge to `main`.

Every stage transition uses the canonical handoff naming and template in [docs/handoffs/README.md](./docs/handoffs/README.md) and [skills/handoff/SKILL.md](./skills/handoff/SKILL.md).

---

## 5. Quality Gates

| Gate | Scope | Threshold / Requirement | Enforcement |
| --- | --- | --- | --- |
| Docs & Link Integrity | `AGENTS.md`, `docs/`, `skills/` | `AGENTS.md` < 24 KB; valid skill frontmatter; zero broken links; zero real Gmail addresses | CI (`docs-ci.yml`) + `scripts/validate-agent-docs.mjs` |
| Secret Scanning | Full git history & working tree | Zero secrets, tokens, keys, or private fixtures | CI `gitleaks` + pre-merge check |
| Typecheck & Lint | All TypeScript & config files | 0 errors (`tsc --noEmit`, ESLint) | CI + `verification-loop` |
| TDD Red Evidence | All production code PRs | Failing test output pasted in PR before implementation | PR template + `code-reviewer` |
| Line Coverage (Critical) | `src/domain/**`, `src/ingestion/**` | **100% line coverage** | Jest coverage gate + CI |
| Line Coverage (Overall) | Entire codebase | **>= 80% line coverage** | Jest coverage gate + CI |
| Privacy Audit | Network, logs, Keychain, SQLCipher, OAuth | Allowlist-only endpoints; `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`; `gmail.readonly` only | `privacy-auditor` + privacy lint |
| E2E Acceptance | 5 MVP screens & `AC-01`–`AC-20` | Maestro flows green with deterministic fake `SourceAdapter` | macOS runner (nightly + release PRs) |

---

## 6. Definition of Done

A milestone or task is **Done** only when all of the following are true:

1. All mapped acceptance criteria (`AC-*`) and unit/integration/E2E tests pass after the final edit.
2. Line coverage is **100%** on `src/domain/**` and `src/ingestion/**`, and **>= 80%** overall.
3. `node scripts/validate-agent-docs.mjs` and `gitleaks` pass with zero errors or leaks.
4. Every completed code or docs change is **committed immediately** via atomic Conventional Commits (`git status` is clean).
5. A fresh `VERIFICATION REPORT` is attached, all required verifier sign-offs (`code-reviewer`, `privacy-auditor`, `release-verifier`) are recorded in the handoff document, and for `main`, the Human Product Owner approves the PR.

---

## 7. Commit & Pull Request Conventions

- **Commit Immediately:** Commit every completed unit of work right away—whether a single doc update, a red/green TDD slice, or a bug fix. Never batch unrelated changes or leave completed work uncommitted.
- **Conventional Commits:** `<type>(<scope>): <imperative summary>`
  - Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `build`.
  - Scopes: `domain`, `ingestion`, `parser`, `persistence`, `ui`, `sync`, `ci`, `docs`, `skills`.
- **Pull Requests:** Must fill out [.github/pull_request_template.md](./.github/pull_request_template.md), link the stage handoff file in `docs/handoffs/`, include TDD Red Evidence, and attach the `VERIFICATION REPORT`.
- **Skill Index:** See [skills/README.md](./skills/README.md) for the complete catalog of 18 skills.
