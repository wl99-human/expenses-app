---
name: code-review
description: Runs a parallel two-axis code review comparing Standards compliance against Spec and acceptance criteria compliance. Use before any stage handoff, PR approval, or merge to main.
---

# Two-Axis Parallel Code Review

This skill implements the `mattpocock/skills` parallel two-axis review pattern for `expenses-app`. The `code-reviewer` (or delegated review subagents) evaluates every change along two independent axes simultaneously so neither code quality nor functional completeness is overlooked.

See [AGENTS.md](../../AGENTS.md), [architecture.md](../../docs/architecture.md), and [acceptance-criteria.md](../../docs/acceptance-criteria.md).

## Axis 1: Standards Subagent

Reviews **how** the code is written against engineering, security, and testing rules:

- **TDD & Coverage:** Confirms red-before-green evidence per [test-driven-development/SKILL.md](../test-driven-development/SKILL.md), zero post-hoc or unit-under-test mocking anti-patterns, `100%` line coverage on `src/domain/**` and `src/ingestion/**`, and `>= 80%` overall.
- **TypeScript & Domain Purity:** Strict TypeScript (`noImplicitAny`, no unsafe `as any` escapes), integer minor units (`amountMinor` / `amount_minor`, never floats), canonical interfaces (`SourceAdapter`, `RawMessage`, `ProviderParser`, `ParsedTransaction`, `ParseResult`).
- **Privacy & Security Invariants:** Enforces [privacy.md](../../docs/privacy.md) — Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, SQLCipher fail-closed open, zero PII/amounts/tokens in logs, outbound hosts limited to `accounts.google.com` and `*.googleapis.com`.
- **Maintainability & Git Hygiene:** Small single-purpose functions, no duplicated logic, atomic Conventional Commits already committed (`git status --porcelain` clean).

## Axis 2: Spec Subagent

Reviews **what** the code does against product and architectural specifications:

- **Plan & ADR Alignment:** Matches milestone deliverables in [PLAN.md](../../docs/PLAN.md) and decisions in [ADR-0001](../../docs/adr/0001-email-receipt-capture.md) through [ADR-0008](../../docs/adr/0008-strict-quality-gates.md).
- **Acceptance Criteria Coverage:** Verifies every targeted `AC-01`..`AC-20` in [acceptance-criteria.md](../../docs/acceptance-criteria.md) has corresponding test assertions (e.g., `refund`/`inflow` excluded from spend totals, Needs-Review fallback never silently drops, idempotent deduplication).
- **Boundary & Edge Cases:** Checks offline/401/429 error recovery, empty states, malformed PayLah! emails, and pluggable `SourceAdapter` / `ProviderParser` boundaries.
- **Scope Discipline:** Flags out-of-scope edits, speculative features (such as manual entry deferred to backlog), or missing documentation/handoff updates.

## Severity Classification

Classify every finding strictly as one of:

| Severity | Definition | Gate Impact |
| --- | --- | --- |
| **Blocker** | Correctness bug, privacy/security violation, missing TDD/coverage gate, broken AC, unrequested scope leak, or uncommitted work | **Blocks handoff & merge**; must be fixed and re-verified |
| **Major** | Significant maintainability flaw, missing edge-case test, unclear error handling, or doc/interface drift | **Blocks handoff & merge** unless explicitly waived by Human product owner |
| **Minor** | Naming polish, small refactor suggestion, or non-normative comment improvement | Non-blocking; author fixes before merge or tracks cleanly |

## Author-Fixes / Reviewer-Rechecks Loop

1. Dispatch **Standards** and **Spec** review subagents in parallel on the committed diff (`git diff <base>..HEAD`).
2. Merge findings into a single prioritized list (`Blocker` -> `Major` -> `Minor`) with exact file paths, line ranges, and required fix.
3. If any **Blocker** or **Major** exists, return to the owning author (`app-engineer`, `ingestion-engineer`, or `test-engineer`).
4. The author fixes every Blocker/Major, runs [verification-loop/SKILL.md](../verification-loop/SKILL.md) fresh, and commits the fix immediately.
5. The reviewer re-checks only after seeing the new commit SHA and fresh `VERIFICATION REPORT`, repeating until **0 Blockers and 0 unresolved Majors** remain.
6. Human product-owner approval is still required before merging any PR into `main`.

## Validation

- Confirm both parallel axes (**Standards** and **Spec**) are executed independently on the diff.
- Confirm all findings use `Blocker` / `Major` / `Minor` severity with explicit gate impact.
- Confirm the author-fixes / reviewer-rechecks loop requires a fresh commit and fresh [verification-loop/SKILL.md](../verification-loop/SKILL.md) pass before sign-off.
- Confirm all relative markdown links resolve cleanly.
