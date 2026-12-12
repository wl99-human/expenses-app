---
name: test-driven-development
description: Enforces the Superpowers TDD Iron Law (red-green-refactor) for all production code changes; use before writing or modifying any code in src/ or scripts/.
---

# Test-Driven Development (TDD Iron Law)

All production code in `expenses-app` follows the Superpowers TDD Iron Law defined in [AGENTS.md](../../AGENTS.md) and [ADR-0008](../../docs/adr/0008-strict-quality-gates.md).

> **Iron Law:** **NO PRODUCTION CODE WITHOUT A FAILING TEST FIRST.**

If you wrote production code before writing a failing test, delete that production code and restart from **RED**. Do not keep un-tested code "for reference" or retrofit tests afterward.

## When to Apply

- Every behavior change, parser template, persistence query, domain helper, or UI interaction in `src/`.
- Bug fixes: reproduce the bug with a failing test first, verify it fails for the right reason, then fix it.
- Applies to `app-engineer`, `ingestion-engineer`, and `test-engineer`; verified by `code-reviewer` and `release-verifier` via [verification-loop](../verification-loop/SKILL.md).

## Red-Green-Refactor Cycle

### 1. RED — Write One Failing Test First

1. Pick one small behavior or criterion from [acceptance-criteria.md](../../docs/acceptance-criteria.md).
2. Write the minimal test asserting the expected observable outcome (see [test-unit-integration](../test-unit-integration/SKILL.md)).
3. Run the test command and inspect the full output.
4. **Verify it fails for the right reason**: the failure must be an assertion or missing behavior error—not a typo, missing import, or broken test setup.
5. **Save the RED evidence** (exact command + failure output) to paste into the PR's `TDD Red Evidence` section.

### 2. GREEN — Write Minimal Production Code

1. Write the smallest amount of production code required to make the failing test pass.
2. Do not add speculative options, extra branches, or unrelated refactoring during GREEN.
3. Run the test suite and confirm the new test passes alongside all existing tests.

### 3. REFACTOR — Clean Up While Green

1. Improve structure, naming, and duplication across `src/domain/`, `src/ingestion/`, `src/persistence/`, or `src/ui/` without changing behavior.
2. Re-run tests after every refactor step so the suite stays green continuously.
3. Confirm coverage gates remain satisfied (100% lines on `src/domain/**` and `src/ingestion/**`, >= 80% overall).
4. **Commit immediately upon completion** (regardless of change size) using an atomic Conventional Commit; never leave completed edits uncommitted.

## Banned Anti-Patterns

| Anti-Pattern | Why It Fails | Required Fix |
| --- | --- | --- |
| Writing tests after implementation | Tests only confirm what the code happens to do, not the spec | Delete un-tested production code and start at RED |
| Mocking the unit under test | Hides real bugs and gives false confidence | Test the real unit; only fake external I/O boundaries (`SourceAdapter`, clock, native SDKs) |
| Asserting mock call counts over behavior | Couples tests to implementation details | Assert returned `ParseResult`, persisted DB rows, or rendered UI state |
| Weak assertions (`toBeTruthy()`, snapshots alone) | Lets wrong amounts, currencies, or `TxnKind` values pass | Assert exact minor units (`amountMinor`), ISO currency, `kind`, and `counts_toward_spend` |
| Leaving `.skip`, `.only`, or commented assertions | Silently disables regression protection | Remove all skips/focus modifiers before commit |
| Bypassing TDD for "trivial" parser or UI tweaks | Parser edge cases and exclusion logic cause silent spend errors | Every logic branch starts with a failing test |

## Validation

Before committing or handing off work:

1. Confirm every production code change has a corresponding test written **before** the implementation.
2. Verify **RED evidence** (command + failure reason) is saved and pasted into the PR description.
3. Run the full test suite and coverage check per [test-unit-integration](../test-unit-integration/SKILL.md) and confirm zero skipped or focused tests (`it.skip`, `it.only`).
4. Complete the ordered checks in [verification-loop](../verification-loop/SKILL.md) (including clean `git status` after committing immediately upon completion) before claiming task completion.
