# Verification Report Template

Copy and fill every field with **freshly observed** tool output after your final edit and commit. Do not omit failing gates or invent numbers.

```markdown
## VERIFICATION REPORT

- **Milestone / Task:** `<M#-task-id>`
- **Verifier Role:** `<code-reviewer | privacy-auditor | release-verifier | agent>`
- **Branch / Commit SHA:** `<branch> @ <short-sha>`
- **Git Working Tree (`git status --porcelain`):** `CLEAN` (all changes committed) | `DIRTY (FAIL)`
- **Timestamp (UTC):** `YYYY-MM-DDTHH:MM:SSZ`

### Gate Results

| # | Gate | Command | Status | Observed Evidence |
| --- | --- | --- | --- | --- |
| 1 | Install / Lockfile | `<cmd>` | `PASS \| FAIL \| N/A` | `<exit code / summary>` |
| 2 | Typecheck | `<cmd>` | `PASS \| FAIL \| N/A` | `<0 errors>` |
| 3 | Lint & Docs | `<cmd>` | `PASS \| FAIL` | `<0 warnings, docs validated>` |
| 4 | Unit & Integration | `<cmd>` | `PASS \| FAIL \| N/A` | `<passed/total suites & tests>` |
| 5 | Coverage | `<cmd>` | `PASS \| FAIL \| N/A` | `domain: __%, ingestion: __%, overall: __%` |
| 6 | Privacy Lint | `<cmd / checklist>` | `PASS \| FAIL` | `<allowlist, log hygiene, SQLCipher, Keychain>` |
| 7 | Secret Scan (`gitleaks`) | `<cmd>` | `PASS \| FAIL` | `<0 leaks found>` |
| 8 | Maestro E2E | `<cmd>` | `PASS \| FAIL \| SKIPPED` | `<flows passed or scope justification>` |
| 9 | Diff & Commit Check | `git status --porcelain && git log -1` | `PASS \| FAIL` | `<clean tree, Conventional Commit SHA>` |

### TDD Red Evidence (if code change)
- Failing test reference / commit or snippet showing red-before-green: `<observed>`

### Verdict
- **Overall Status:** `PASS — READY FOR HANDOFF / PR` | `FAIL — BLOCKED`
- **Blocking Issues (if any):**
  - None (or list exact file/line/command failures)
```
