---
name: handoff
description: Prepares, verifies, and records stage-to-stage handoff documents in docs/handoffs/ with mandatory verifier sign-off and clean git state. Use whenever transitioning between Design, Plan, Implement, and Verify stages or handing off a milestone.
---

# Stage Handoff Protocol

Ensures zero context loss and zero unverified work crosses stage boundaries, following `mattpocock/skills` handoff discipline and [docs/handoffs/README.md](../../docs/handoffs/README.md).

## Handoff Rules

1. **Commit All Changes First:** **Every code or docs change must be committed immediately upon completion, regardless of big or small feature.** Verify `git status --porcelain` is completely clean before creating the handoff document.
2. **Use Canonical Naming:** Name the handoff file `docs/handoffs/<milestone>-<from-agent>-to-<to-agent>.md`.
3. **Complete All Template Sections:** Populate every section of the template in [docs/handoffs/README.md](../../docs/handoffs/README.md): Summary, Committed Files, Known Risks/Assumptions, TDD & Verification Evidence, Receiving Agent Next Steps, and Mandatory Verifier Sign-Off.
4. **Mandatory Verifier Sign-Off:**
   - Stage 1 (`Design`) -> `code-reviewer` / `privacy-auditor` sign-off on spec & privacy invariants.
   - Stage 2 (`Plan`) -> `orchestrator` / `code-reviewer` sign-off on task atomicity & `AC-*` coverage.
   - Stage 3 (`Implement`) -> `code-reviewer` + `privacy-auditor` sign-off on code, TDD red evidence, and privacy checks.
   - Stage 4 (`Verify`) -> `release-verifier` sign-off before requesting Human Product Owner approval to merge to `main`.
5. **Commit the Handoff Document Immediately:** Commit the new or signed handoff file right away with `docs(handoffs): record <milestone> <from>-to-<to> handoff`.

## Validation

- Confirm the handoff file follows `<milestone>-<from-agent>-to-<to-agent>.md` naming and includes `Sign-Off Status: APPROVED`.
- Confirm `git status --porcelain` is empty (both deliverables and the handoff file are committed).
- Run `node scripts/validate-agent-docs.mjs` to verify all links inside the handoff document resolve cleanly.
