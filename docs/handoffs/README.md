# Stage Handoffs (`docs/handoffs/`)

Every stage transition in `expenses-app` requires a committed handoff file in `docs/handoffs/` with **mandatory verifier sign-off** before the receiving agent begins the next stage. See [AGENTS.md](../../AGENTS.md) and [skills/handoff/SKILL.md](../../skills/handoff/SKILL.md).

## Naming Convention

```text
<milestone>-<from-agent>-to-<to-agent>.md
```

Examples (create inside `docs/handoffs/` when a milestone stage completes):
- `M1-architect-to-app-engineer.md`
- `M2-orchestrator-to-ingestion-engineer.md`
- `M3-ingestion-engineer-to-privacy-auditor.md`
- `M7-release-verifier-to-human-po.md`

## Mandatory Verifier Sign-Off Rule

1. **No Unverified Handoff:** A handoff is **invalid** until the stage verifier (`code-reviewer`, `privacy-auditor`, or `release-verifier`, depending on stage) records `Status: APPROVED` with fresh command evidence.
2. **Clean Git State:** All files listed in the handoff must already be committed atomically on the active branch (`git status` clean) before posting the handoff.
3. **Rejection Loop:** If a verifier finds a `Blocker` or `Major` issue, status becomes `CHANGES_REQUESTED`, blocking the next stage until fixed and re-verified.

---

## Handoff Template

Copy the template below into `docs/handoffs/<milestone>-<from>-to-<to>.md`:

```markdown
# Handoff: <Milestone> — <From Agent> to <To Agent>

- **Date:** YYYY-MM-DD
- **Milestone / Task:** <e.g., M1-T03>
- **Stage Transition:** <Design -> Plan | Plan -> Implement | Implement -> Verify | Verify -> Merge>
- **Branch & Head Commit:** `<branch>` @ `<short-sha>`
- **Acceptance Criteria Covered:** <e.g., AC-04, AC-05, AC-08>

## Summary of Completed Work

- <Concise summary of deliverables and architectural/code decisions made>

## Committed Files

- `<path/to/file1>`
- `<path/to/file2>`

## Known Risks, Assumptions & Open Questions

- <Any edge cases, deferred items, or constraints for the receiving agent>

## TDD & Verification Evidence

> Required for Stage 3 -> Stage 4 handoffs. Summarize red-phase test failure and attach the fresh `VERIFICATION REPORT`.

- **TDD Red Evidence:** <Link or summary of failing test before implementation>
- **Checks Run:** `node scripts/validate-agent-docs.mjs`, `tsc --noEmit`, lint, Jest (`100%` on `src/domain/**` & `src/ingestion/**`, `>= 80%` overall), `gitleaks`
- **Git Working Tree:** Clean (`git status --porcelain` empty)

## Receiving Agent Next Steps

1. <First concrete action for receiving agent>
2. <Second concrete action>

## Mandatory Verifier Sign-Off

- **Verifier Agent:** <code-reviewer | privacy-auditor | release-verifier>
- **Sign-Off Status:** <PENDING | APPROVED | CHANGES_REQUESTED>
- **Date / Commit Reviewed:** <YYYY-MM-DD> @ `<short-sha>`
- **Findings Summary:** <0 Blockers, 0 Majors; list any Minors or required fixes>
```
