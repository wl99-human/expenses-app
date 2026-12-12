---
name: verification-loop
description: Executes the ordered quality, privacy, git-cleanliness, and diff verification gate before any stage handoff, PR, or completion claim. Use when verifying milestone work, preparing a handoff, or validating release readiness.
---

# Verification Loop

This skill combines the ordered `verification-loop` pipeline (`affaan-m/ecc`) with the `verification-before-completion` iron rule (`obra/superpowers`). No agent may claim work is complete, hand off a stage, or mark a PR ready without running a fresh verification loop and emitting a `VERIFICATION REPORT`.

See [AGENTS.md](../../AGENTS.md), [ADR-0008](../../docs/adr/0008-strict-quality-gates.md), and [handoffs/README.md](../../docs/handoffs/README.md).

## 5-Step Completion Rule (Iron Law)

Before stating **any** completion claim, handoff sign-off, or passing status:

1. **Identify** — List the exact commands and checks required for the current change scope.
2. **Run fresh** — Execute every check after the **final** edit (prior runs are void once any file changes).
3. **Read full output** — Inspect complete stdout/stderr, exit codes, and failure counts. Never extrapolate or skip failing lines.
4. **Verify evidence** — Confirm thresholds, privacy checks, and git cleanliness match the actual output.
5. **Then claim** — Emit the `VERIFICATION REPORT` using [report-template.md](./references/report-template.md) with observed outputs only.

## Ordered Verification Gate

Run stages strictly in order; stop and fix on the first failure before proceeding:

1. **Install & lockfile check** — Verify dependencies match the lockfile (`npm ci` / `pnpm install --frozen-lockfile` when app package manifest exists).
2. **Typecheck** — Run TypeScript compiler in no-emit strict mode (`tsc --noEmit`).
3. **Lint & Docs check** — Run ESLint/Prettier and `node scripts/validate-agent-docs.mjs` (zero warnings/errors).
4. **Unit & Integration Tests** — Run Jest suite (`jest --runInBand` or CI command) per [test-unit-integration/SKILL.md](../test-unit-integration/SKILL.md).
5. **Coverage Gate** — Verify **100% line coverage** on `src/domain/**` and `src/ingestion/**` and **>= 80% line coverage** overall.
6. **Privacy Lint** — Run project privacy verification per [privacy-verification/SKILL.md](../privacy-verification/SKILL.md).
7. **Secret Scan (`gitleaks`)** — Run `gitleaks detect` across git history and working tree; zero findings allowed.
8. **E2E (Maestro, when required)** — Required for UI changes, release PRs, and M6/M7 handoffs on macOS runner per [test-e2e-maestro/SKILL.md](../test-e2e-maestro/SKILL.md); record `SKIPPED (not required for docs/non-UI scope)` with justification otherwise.
9. **Diff Review & Commit Cleanliness** —
   - Inspect `git diff` against the milestone plan and [acceptance-criteria.md](../../docs/acceptance-criteria.md).
   - **Mandatory commit rule:** Every completed code or docs change MUST be committed immediately using atomic Conventional Commits. Check `git status --porcelain`: an uncommitted working tree **FAILS** the verification gate.

## Output Format

Every verification run must conclude with the exact `VERIFICATION REPORT` block from [report-template.md](./references/report-template.md), citing observed command outputs, exact coverage percentages, commit SHA, and explicit `PASS` / `FAIL` verdict.

## Validation

- Confirm all 9 ordered gate stages are listed with explicit pass/fail criteria.
- Confirm the 5-step completion rule (`Identify -> Run fresh -> Read full output -> Verify evidence -> Then claim`) is enforced.
- Confirm `git status --porcelain` cleanliness (committed changes required) and `gitleaks` / privacy lint / coverage thresholds match [ADR-0008](../../docs/adr/0008-strict-quality-gates.md).
- Confirm [report-template.md](./references/report-template.md) and all relative links resolve cleanly.
