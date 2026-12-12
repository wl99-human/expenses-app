# Expenses App (iOS-First, On-Device)

An iOS-first personal expense tracker built with **React Native, Expo, and TypeScript**. In MVP, it automatically captures **DBS PayLah!** email receipts from Gmail **on-device only**, stores encrypted transactions locally in SQLCipher, and keeps raw receipts and financial data off external servers.

> **Public-Repository Privacy Notice:** This repository is public. **Never** commit real PayLah! email receipts, real personal email addresses, account/reference numbers, OAuth client secrets, keystores, or PII. All test fixtures and documentation examples must use synthetic or redacted data (`@example.com` / `@example.invalid` only) and `fixtures/private/**` / `**/*.local.eml` are gitignored. See [docs/privacy.md](./docs/privacy.md).

## Locked Architecture Summary

- **Platform & Build:** React Native + Expo + TypeScript with EAS cloud builds. Requires an **Expo dev build** (not Expo Go) due to native SQLCipher and Google Sign-In modules ([ADR 0003](./docs/adr/0003-expo-typescript-eas.md)).
- **On-Device Gmail Ingestion:** Google OAuth in **Testing** mode (`<= 100` test users, avoiding CASA audit) using `gmail.readonly` scope only; syncs on app open, pull-to-refresh, and `expo-background-task` / iOS `BGTaskScheduler` ([ADR 0001](./docs/adr/0001-email-receipt-capture.md), [ADR 0002](./docs/adr/0002-on-device-gmail-ingestion.md), [ADR 0007](./docs/adr/0007-testing-mode-oauth-distribution.md)).
- **Two-Axis Pluggable Model:** `SourceAdapter` (Gmail in MVP; SMS/Shortcuts/Share-Sheet later) produces `RawMessage` -> `ProviderParser` registry (`DbsPaylahParser` in MVP; additional banks later). Ambiguous parses route to the **Needs-Review Queue** rather than being silently dropped ([ADR 0006](./docs/adr/0006-two-axis-pluggable-provider-model.md)).
- **Encrypted Local Persistence:** `expo-sqlite` with SQLCipher (`useSQLCipher: true`), Drizzle ORM with versioned migrations, integer minor units (`amount_minor`) + ISO currency (`currency`), and a 32-byte random DB key stored in iOS Keychain via `expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` ([ADR 0004](./docs/adr/0004-sqlcipher-drizzle-minor-units.md), [ADR 0005](./docs/adr/0005-keychain-accessibility-and-backup.md)).
- **Expense Classification:** `merchant_payment`, `bill_payment`, and `transfer_sent` count toward spend (`counts_toward_spend = true`); `refund` and `inflow` are stored for completeness but excluded from spend totals (`counts_toward_spend = false`).
- **MVP Screens (5):** Onboarding, Expense List, Expense Detail, Needs-Review Inbox, and Settings (sync status, disconnect & wipe).
- **Strict Quality & Privacy Gates:** TDD Iron Law, 100% line coverage on `src/domain/**` and `src/ingestion/**`, `>= 80%` overall coverage, outbound network allowlist (`*.googleapis.com` and `accounts.google.com` only), zero analytics SDKs, immediate atomic commits on completion, and verifier sign-off at every stage handoff ([ADR 0008](./docs/adr/0008-strict-quality-gates.md)).

## Repository Map

| Path | Purpose |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | Canonical engineering rules, agent roster, lifecycle protocol, and quality gates |
| [CLAUDE.md](./CLAUDE.md) | Agent entrypoint pointing to `AGENTS.md` and `skills/` |
| [docs/PLAN.md](./docs/PLAN.md) | Milestone roadmap (`M0`–`M7`) and Future Backlog |
| [docs/architecture.md](./docs/architecture.md) | System context, TypeScript interfaces, Drizzle schema, UX flows, and `src/` layout |
| [docs/GLOSSARY.md](./docs/GLOSSARY.md) | Canonical domain terminology |
| [docs/privacy.md](./docs/privacy.md) | Privacy threat model, data-flow invariants, and redaction policy |
| [docs/acceptance-criteria.md](./docs/acceptance-criteria.md) | End-to-end acceptance criteria (`AC-01`–`AC-20`) |
| [docs/adr/0001-email-receipt-capture.md](./docs/adr/0001-email-receipt-capture.md) | Architecture Decision Records (`0001`–`0008`) |
| [docs/handoffs/README.md](./docs/handoffs/README.md) | Stage handoff naming rules and mandatory verifier sign-off template |
| [skills/README.md](./skills/README.md) | Index of all 18 engineering, testing, and verification skills |
| [scripts/validate-agent-docs.mjs](./scripts/validate-agent-docs.mjs) | Zero-dependency validator for `AGENTS.md`, skills, links, and privacy hygiene |

> Note: Source directories (`src/domain/`, `src/ingestion/`, `src/persistence/`, `src/ui/`) and synthetic fixtures (`fixtures/`) are implemented starting in Milestone `M0`–`M1` per [docs/PLAN.md](./docs/PLAN.md).

## Getting Started (Agent & Contributor Docs Validation)

```sh
node scripts/validate-agent-docs.mjs
```

Read [AGENTS.md](./AGENTS.md) and [docs/PLAN.md](./docs/PLAN.md) before starting any milestone task.

## License

Released under the **MIT License**. See [LICENSE](./LICENSE).
