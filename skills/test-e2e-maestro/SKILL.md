---
name: test-e2e-maestro
description: Defines Maestro iOS end-to-end test flows, deterministic fake Gmail SourceAdapter seeding, and GitHub Actions macOS CI scheduling; use when writing, running, or reviewing E2E tests.
---

# Maestro End-to-End Testing

Maestro E2E flows verify the full iOS Expo **dev build** (not Expo Go) against [acceptance-criteria.md](../../docs/acceptance-criteria.md) on an iOS Simulator. See [PLAN.md](../../docs/PLAN.md) and [ADR-0008](../../docs/adr/0008-strict-quality-gates.md) for milestone and release gating.

## Deterministic Seeding via Build Flag

E2E tests must be 100% deterministic and must never require live Google credentials or real Gmail data in CI:

- Use a dedicated build-time flag (e.g., `EXPO_PUBLIC_E2E_FAKE_GMAIL=1`) when building the E2E iOS dev-client binary.
- When enabled, the app injects a **fake Gmail `SourceAdapter`** backed by synthetic `RawMessage` fixtures (`@example.com` / `@example.invalid` only, zero PII per [privacy.md](../../docs/privacy.md)) and a stubbed OAuth connect step.
- Production and preview EAS profiles must **never** enable the fake adapter flag so real builds strictly talk only to `*.googleapis.com` and `accounts.google.com`.

## Required MVP E2E Flows

Maintain Maestro YAML flows covering all 5 MVP screens from [architecture.md](../../docs/architecture.md):

| Flow | Screen(s) | Key Assertions |
| --- | --- | --- |
| `01-onboarding` | Onboarding -> Expense List | Privacy explainer visible; connect Gmail action completes stubbed OAuth; initial synthetic expenses appear |
| `02-expense-list-totals` | Expense List | Transactions grouped by day; monthly spend total sums `merchant_payment`, `bill_payment`, `transfer_sent` only; `refund` and `inflow` are visible/stored without adding to spend total; pull-to-refresh ingests new synthetic batch |
| `03-expense-detail-edit` | Expense List -> Expense Detail | Open transaction; change category (with "remember my choice") and edit note; toggle exclude; return to Expense List and verify monthly spend total decreases accordingly |
| `04-needs-review` | Expense List -> Needs-Review Inbox | Navigate to Needs-Review Inbox; inspect flagged low-confidence/partial item; resolve category and confirm; verify item leaves inbox and appears in Expense List / updates totals |
| `05-settings-wipe` | Settings -> Onboarding | Inspect last sync status; trigger Disconnect & Wipe and confirm prompt; verify app returns to Onboarding and previously ingested expenses are gone |

## Maestro Authoring Rules

- Use stable `testID` props on interactive controls, totals, badges, and empty/error banners rather than fragile layout coordinates.
- Start every flow from a clean, deterministic state (`clearState: true` or explicit launch arguments) so flows run reliably in any order.
- Never use arbitrary fixed `sleep` delays to mask async timing; use Maestro `extendedWaitUntil` / built-in assertions on visible state transitions.
- Never place real email addresses, merchant receipts, or secrets in Maestro flow files or synthetic seed payloads.

## GitHub Actions macOS CI Schedule

Maestro E2E runs on a GitHub Actions **macOS runner** (`macos-latest` or pinned `macos-*` with Xcode + iOS Simulator) because iOS Simulator builds cannot run on Linux runners:

- **Nightly schedule:** Runs on a nightly `schedule` cron against `main` to catch regressions early.
- **Release PRs:** Runs automatically on release pull requests targeting `main` (required before `release-verifier` sign-off and human merge approval).
- **Standard feature PRs:** Run fast checks (lint, typecheck, Jest unit/integration + coverage, gitleaks, privacy lint) without blocking every commit on a macOS simulator build.
- Upload Maestro logs and failure screenshots as workflow artifacts (containing synthetic fixture data only).

## Validation

1. Verify all 5 MVP flows (`01-onboarding` through `05-settings-wipe`) exist and map to [acceptance-criteria.md](../../docs/acceptance-criteria.md).
2. Confirm the fake Gmail `SourceAdapter` build flag is isolated to E2E builds and uses synthetic `@example.com` / `@example.invalid` fixtures only.
3. Run the Maestro flows locally against the iOS dev build on an iOS Simulator (or inspect the macOS CI run on nightly / release PRs) and confirm all flows pass without flakiness.
4. Record the E2E run evidence in the [verification-loop](../verification-loop/SKILL.md) report before release sign-off, and commit completed E2E changes immediately.
