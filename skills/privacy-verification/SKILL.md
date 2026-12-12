---
name: privacy-verification
description: Audits expenses-app code, dependencies, fixtures, storage, and network behavior against privacy and security invariants. Use during privacy-auditor reviews, PR gates, and release verification.
---

# Privacy Verification

This skill guides the `privacy-auditor` (and CI privacy checks) in verifying every privacy and storage-security invariant defined in [privacy.md](../../docs/privacy.md), [ADR-0002](../../docs/adr/0002-on-device-gmail-ingestion.md), [ADR-0004](../../docs/adr/0004-sqlcipher-drizzle-minor-units.md), [ADR-0005](../../docs/adr/0005-keychain-accessibility-and-backup.md), and [ADR-0007](../../docs/adr/0007-testing-mode-oauth-distribution.md).

## Audit Scope (8 Mandatory Pillars)

1. **Outbound Network Allowlist:** Confirm all `fetch`, HTTP clients, OAuth configs, and iOS ATS settings communicate exclusively with `accounts.google.com` and `*.googleapis.com`.
2. **Zero Analytics & Telemetry SDKs:** Inspect `package.json`, lockfiles, Expo plugins, and native iOS `Podfile` to confirm zero analytics, attribution, or remote crash-reporting packages.
3. **Log Hygiene:** Scan all logger calls (`console.*`, logger helpers, error handlers) to verify zero PII, email addresses, email subjects/bodies, counterparties, `providerRef`, `amountMinor`, or OAuth/DB secrets are logged.
4. **SQLCipher Encrypted File Header:** Verify DB open applies `PRAGMA key`, fails closed on error, and produces an encrypted file whose first 16 bytes do **not** match plaintext `SQLite format 3`.
5. **Keychain Accessibility:** Confirm `expo-secure-store` uses `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` for both the 32-byte DB key and OAuth tokens; reject any `WHEN_UNLOCKED` or iCloud-backed option.
6. **Minimal OAuth Scope:** Confirm OAuth configuration requests strictly `https://www.googleapis.com/auth/gmail.readonly` (Testing mode `<= 100` test users).
7. **Disconnect & Wipe Completeness:** Verify **Disconnect & Wipe** revokes/clears OAuth tokens, deletes the SQLCipher file (`-wal`/`-shm` included), deletes Keychain entries, resets memory, and relaunches to Onboarding with zero retained records.
8. **Public-Repo Synthetic Fixtures:** Run `gitleaks` and scan docs/tests/fixtures to confirm zero real receipts, account numbers, credentials, or non-example email addresses (`@example.com` / `@example.invalid` only).

## Execution Protocol

1. Work item-by-item through [privacy-checklist.md](./references/privacy-checklist.md).
2. Run automated checks (`gitleaks`, docs/privacy lint, unit/integration privacy tests, and Maestro wipe flow when applicable) and inspect actual outputs per [verification-loop/SKILL.md](../verification-loop/SKILL.md).
3. Record exact observed evidence (`PASS` / `FAIL`) for every item; any `FAIL` is an automatic **Blocker** in [code-review/SKILL.md](../code-review/SKILL.md).

## Validation

- Confirm all 8 privacy pillars in this skill map 1:1 to [privacy-checklist.md](./references/privacy-checklist.md) and `AC-16`–`AC-19` in [acceptance-criteria.md](../../docs/acceptance-criteria.md).
- Confirm forbidden Keychain constants, disallowed domains, and PII logging rules match [privacy.md](../../docs/privacy.md).
- Confirm all relative markdown links resolve cleanly.
