---
name: lifecycle-router
description: Routes incoming tasks and milestone work to the correct stage, owning agent, and required skills in expenses-app. Use at the start of any request, milestone kickoff, or stage transition before executing work.
---

# Lifecycle Router

Classifies every request into one of the four lifecycle stages defined in [AGENTS.md](../../AGENTS.md) and dispatches the owning agent with the exact prerequisite handoffs and skills.

## Routing Table

| Signal / Request Type | Target Stage | Owning Agent | Required Skills | Prerequisite Gate |
| --- | --- | --- | --- | --- |
| New feature, schema/ADR change, UX flow, or domain boundary change | Stage 1: Design | `architect` | [design-data-model](../design-data-model/SKILL.md), [design-provider-architecture](../design-provider-architecture/SKILL.md), [design-ux-flows](../design-ux-flows/SKILL.md) | Alignment with [docs/PLAN.md](../../docs/PLAN.md) |
| Milestone decomposition into 2–5 min tasks | Stage 2: Plan | `orchestrator` | [writing-plans](../writing-plans/SKILL.md) | Signed Stage 1 handoff in [docs/handoffs/](../../docs/handoffs/README.md) |
| Building Expo/UI, persistence, Gmail sync, parser, or tests | Stage 3: Implement | `app-engineer` / `ingestion-engineer` / `test-engineer` | [subagent-driven-development](../subagent-driven-development/SKILL.md), [test-driven-development](../test-driven-development/SKILL.md) + domain dev skill | Signed Stage 2 handoff & clear file ownership |
| PR review, privacy audit, coverage check, E2E, or release | Stage 4: Verify | `code-reviewer`, `privacy-auditor`, `release-verifier` | [verification-loop](../verification-loop/SKILL.md), [code-review](../code-review/SKILL.md), [privacy-verification](../privacy-verification/SKILL.md), [acceptance-validation](../acceptance-validation/SKILL.md) | Clean `git status` + TDD red evidence |

## Routing Procedure

1. Read [AGENTS.md](../../AGENTS.md) and locate the active milestone in [docs/PLAN.md](../../docs/PLAN.md).
2. Identify the current stage (`Design`, `Plan`, `Implement`, or `Verify`). Never skip Stage 1 or Stage 2 for non-trivial changes.
3. Verify the prerequisite handoff in [docs/handoffs/README.md](../../docs/handoffs/README.md) has `Sign-Off Status: APPROVED` before starting the next stage.
4. Load the stage-specific skills from [skills/README.md](../README.md) and delegate to the owning specialist.
5. Enforce immediate atomic commits upon completion of every task before triggering [handoff](../handoff/SKILL.md).

## Validation

- Confirm the selected stage matches the request scope and the prerequisite handoff exists (except Stage 1 kickoff).
- Confirm the assigned agent owns all target files and has loaded the listed skills.
- Run `node scripts/validate-agent-docs.mjs` if routing references or docs were updated.
