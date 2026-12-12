---
name: subagent-driven-development
description: Executes Stage 2 plans by dispatching specialist subagents on disjoint 2-5 minute TDD tasks with mandatory immediate atomic commits and two-stage review gates. Use during Stage 3 (Implement) in expenses-app.
---

# Subagent-Driven Development

Orchestrates Stage 3 implementation using `obra/superpowers` task-by-task execution paired with strict TDD and immediate commits.

## Execution Protocol

1. **Dispatch One Task Slice at a Time (or Disjoint Parallel Slices):**
   - Provide each subagent (`app-engineer`, `ingestion-engineer`, or `test-engineer`) with its exact task spec from [writing-plans](../writing-plans/SKILL.md), owned file list, and required skills ([test-driven-development](../test-driven-development/SKILL.md) plus its domain skill).
   - Never allow two subagents to edit the same file concurrently.
2. **Enforce TDD Iron Law:**
   - Subagent must paste failing test output (`red`) before writing implementation code, then show passing output (`green`) after minimal edits.
3. **Mandatory Immediate Atomic Commit Rule:**
   - **Every code or docs change must be committed immediately upon completion, regardless of big or small feature.**
   - Do not accumulate uncommitted edits across tasks; each completed task ends with `git add <owned-files> && git commit -m "<type>(<scope>): <summary>"` and a clean `git status`.
4. **Integrate & Verify Between Tasks:**
   - After each subagent commits, verify `tsc --noEmit`, lint, and relevant Jest tests pass before unlocking dependent tasks.
5. **Escalate to Stage 4 Verification:**
   - Once all milestone tasks are committed, trigger [verification-loop](../verification-loop/SKILL.md), [code-review](../code-review/SKILL.md), and [privacy-verification](../privacy-verification/SKILL.md) before preparing the [handoff](../handoff/SKILL.md).

## Validation

- Confirm `git log` shows atomic Conventional Commits for every completed task and `git status --porcelain` is empty.
- Confirm every implementation commit has captured TDD red/green evidence for the PR template ([.github/pull_request_template.md](../../.github/pull_request_template.md)).
- Confirm coverage meets `100%` lines on `src/domain/**` and `src/ingestion/**`, and `>= 80%` overall.
