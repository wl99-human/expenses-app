# ADR-0008: Strict Quality Gates, TDD Iron Law, and Atomic Commits

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Financial parsing, minor-unit arithmetic, SQLCipher encryption, and zero-PII guarantees leave little margin for regression. In a multi-agent workflow (`orchestrator`, `architect`, `app-engineer`, `ingestion-engineer`, `test-engineer`, `code-reviewer`, `privacy-auditor`, `release-verifier`), silent shortcuts—such as writing tests after code, leaking real emails into fixtures, or leaving uncommitted edits between handoffs—quickly compound defects.

## Decision

Enforce strict, non-negotiable engineering and verification gates across every milestone:
1. **TDD Iron Law:** No production code without a failing test first; verify red failure for the right reason, write minimal green code, refactor while green, and attach red evidence to PRs ([TDD Skill](../../skills/test-driven-development/SKILL.md)).
2. **Coverage Thresholds:** Jest **100% line coverage** on `src/domain/**` and `src/ingestion/**`, and **`>= 80%` overall**.
3. **Automated CI Gates:** Every PR runs ESLint, TypeScript (`tsc --noEmit`), Jest with coverage, `gitleaks` secret scanning, and privacy lint (banning analytics SDKs, disallowed endpoints, PII in logs, and non-synthetic fixture domains). Maestro E2E runs on macOS runners nightly and on release PRs.
4. **Stage Handoffs & Verifier Sign-Off:** Every stage transition requires a handoff record ([Handoffs](../../docs/handoffs/README.md)) and explicit sign-off from `code-reviewer`, `privacy-auditor`, or `release-verifier` as applicable.
5. **Immediate Atomic Commits:** Every completed code or documentation change must be committed immediately upon completion using Conventional Commits (never leave finished work uncommitted).
6. **Human Merge Gate:** Only the Human product owner approves merges to `main`.

## Consequences

- **Positive:**
  - Guarantees deterministic behavior across every `DbsPaylahParser` template and spend-calculation edge case.
  - Prevents accidental commit of real PayLah! receipts, PII, or credentials into a public repository.
  - Clean, atomic commit history makes bisecting and multi-agent handoffs auditable.
- **Negative / Trade-offs:**
  - Slower initial implementation velocity per PR due to mandatory red-green evidence, 100% domain/ingestion coverage, and verifier reviews.

## Alternatives Rejected

1. **Best-Effort Tests After Implementation:** Frequently misses edge cases in regex parsing, `review_items` fallback paths, and dedupe constraints.
2. **Relaxed Coverage (`70%`) on Parsers & Domain:** Leaves unexercised branches in monetary math and email templates where silent data loss occurs.
3. **Batched End-of-Milestone Commits:** Increases merge conflicts and makes stage handoffs and verification diffs opaque.
