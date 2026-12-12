---
name: writing-plans
description: Decomposes an approved design or milestone into atomic 2-5 minute TDD implementation tasks with explicit file ownership, verification commands, and acceptance criteria mapping. Use in Stage 2 (Plan) after Design sign-off and before Stage 3 implementation begins.
---

# Writing Plans

Follows the `obra/superpowers` planning discipline so Stage 3 engineers execute small, verifiable slices with zero ambiguity.

## Planning Rules

1. **Verify Design Input:** Confirm [docs/architecture.md](../../docs/architecture.md), [docs/GLOSSARY.md](../../docs/GLOSSARY.md), relevant ADRs, and [docs/acceptance-criteria.md](../../docs/acceptance-criteria.md) cover the milestone scope.
2. **2–5 Minute Atomic Tasks:** Split each milestone deliverable into tasks completable in 2–5 minutes each:
   - Step A: Write failing test (`red` command + expected failure reason).
   - Step B: Implement minimal production code (`green` command).
   - Step C: Refactor while green and run checks.
   - Step D: Commit immediately using Conventional Commits.
3. **Disjoint File Ownership:** Assign explicit file paths per task so parallel subagents never edit the same file simultaneously.
4. **Traceability:** Tag every task with its target `AC-01`–`AC-20` criteria and coverage boundary (`src/domain/**` and `src/ingestion/**` require `100%` line coverage; overall `>= 80%`).
5. **Privacy & Expo Dev Build Guards:** Explicitly note where synthetic fixtures (`@example.com` / `@example.invalid`), Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`, or Expo dev-build plugins apply.

## Task Template

```markdown
### Task M<x>-T<nn>: <Imperative Title>
- **Owner:** <app-engineer | ingestion-engineer | test-engineer>
- **Owned Files:** `<path1>`, `<path2>`
- **Acceptance Criteria:** AC-XX
- **Red Test:** `<test command>` -> expected failure: `<reason>`
- **Green Implementation:** <minimal change summary>
- **Commit:** `<type>(<scope>): <imperative summary>`
```

## Validation

- Every task in the plan has disjoint owned files, a concrete red/green test command, an `AC-*` tag, and an immediate commit target.
- Plan references only canonical interfaces (`SourceAdapter`, `RawMessage`, `ProviderParser`, `ParsedTransaction`, `ParseResult`, `TxnKind`) and Drizzle table names (`transactions`, `review_items`, `categories`, `category_rules`, `sync_state`).
- Hand off the approved plan to Stage 3 via [handoff](../handoff/SKILL.md).
