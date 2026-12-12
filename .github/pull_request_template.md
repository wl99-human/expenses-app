## Summary

- **Stage:** <!-- Design | Plan | Implement | Verify -->
- **Milestone / Task:** <!-- e.g., M1-T02: Implement minor-unit money helpers -->
- **Handoff Doc:** <!-- Relative path in docs/handoffs/, e.g., docs/handoffs/M1-architect-to-app-engineer.md -->
- **Acceptance Criteria:** <!-- e.g., AC-04, AC-08 -->

## TDD Red Evidence

> Required for all implementation PRs (`skills/test-driven-development/SKILL.md`). Paste the failing test output captured **before** writing production code.

```text
# Paste failing test output (red phase) here, or explain why N/A for docs-only PRs.
```

## Verification Report

> Attach the `VERIFICATION REPORT` generated via `skills/verification-loop/SKILL.md`.

- [ ] Typecheck passes (`tsc --noEmit`)
- [ ] Lint passes
- [ ] Unit & integration tests pass with 100% line coverage on `src/domain/**` and `src/ingestion/**`, `>= 80%` overall
- [ ] Privacy lint & `gitleaks` pass
- [ ] Agent docs validator passes (`node scripts/validate-agent-docs.mjs`)
- [ ] Stage verifier sign-off recorded in the handoff document

## Privacy Checklist

- [ ] Zero real PayLah! emails, PII, account numbers, or credentials committed
- [ ] All fixture/example addresses use `@example.com` or `@example.invalid` only
- [ ] Outbound network calls remain restricted to `*.googleapis.com` and `accounts.google.com`
- [ ] Zero analytics SDKs and zero PII/amounts/merchants in application logs
- [ ] Keychain items (if touched) use `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (never `WHEN_UNLOCKED`)
