---
name: test-unit-integration
description: Defines unit and integration testing standards using Jest, jest-expo, React Native Testing Library, golden parser fixtures, fake SourceAdapter SQLite pipelines, and strict coverage thresholds; use when writing or configuring Jest tests.
---

# Unit & Integration Testing

Unit and integration tests verify domain logic, `DbsPaylahParser` golden fixtures, the end-to-end ingestion-to-SQLite pipeline, and MVP UI components using Jest, `jest-expo`, and React Native Testing Library. Follow [test-driven-development](../test-driven-development/SKILL.md) for every test added.

## Stack & Test Layers

| Layer | Target Path | Runner / Tools | What It Verifies |
| --- | --- | --- | --- |
| Domain unit tests | `src/domain/**` | Jest (`ts-jest` / `jest-expo`) | Integer minor-unit math, `TxnKind` spend-inclusion rules, keyword categorization, "remember my choice" rules |
| Parser golden suite | `src/ingestion/**` | Jest | `ProviderParser.matches()` and `parse()` across all 5 `TxnKind`s and `review` edge cases |
| Pipeline integration | `src/ingestion/**`, `src/persistence/**` | Jest + fake `SourceAdapter` + SQLite/Drizzle | `SourceAdapter -> RawMessage -> ProviderParser -> ParseResult -> Drizzle` persistence, dedupe, checkpoints, wipe |
| UI component tests | `src/ui/**` | `jest-expo` + React Native Testing Library | 5 MVP screens, spend totals display, detail edits/exclusions, review resolution, settings wipe |

See [architecture.md](../../docs/architecture.md) for canonical interfaces (`SourceAdapter`, `RawMessage`, `ProviderParser`, `ParsedTransaction`, `ParseResult`, `TxnKind`) and Drizzle tables (`transactions`, `review_items`, `categories`, `category_rules`, `sync_state`).

## Domain & Spend-Total Rules (`src/domain/**`)

- Amounts use integer minor units (`amountMinor`) and ISO currency codes (`currency`); never test or store floating-point currency math.
- Verify `TxnKind` spend semantics explicitly:
  - `'merchant_payment'`, `'bill_payment'`, and `'transfer_sent'` count toward spend (`counts_toward_spend = true`).
  - `'refund'` and `'inflow'` are parsed and stored but **excluded** from spend totals (`counts_toward_spend = false`).
  - User-toggled `excluded` transactions are also excluded from spend totals regardless of `TxnKind`.

## Golden-Fixture Parser Suite (`src/ingestion/**`)

Every `ProviderParser` (`DbsPaylahParser` in MVP) must be backed by a deterministic golden-fixture suite using **synthetic or fully redacted fixtures only** (`@example.com` / `@example.invalid` addresses only—never real PayLah! emails, PII, or account numbers, per [privacy.md](../../docs/privacy.md)).

Required golden fixture coverage:

1. **All 5 `TxnKind` variants (`status: 'ok'`)**:
   - `merchant_payment`
   - `bill_payment`
   - `transfer_sent`
   - `refund`
   - `inflow`
   Assert full `ParsedTransaction` fields: `providerId`, `providerRef`, `kind`, `amountMinor`, `currency`, `counterparty`, `occurredAt`, and `parserVersion`.
2. **Non-matching emails (`matches(msg) === false`)**: non-DBS senders, promotional newsletters, unrelated alerts.
3. **Malformed & low-confidence cases (`status: 'review'`)**:
   - Missing or unparseable amount/currency, missing counterparty, ambiguous template, or unexpected format change.
   - Must return `{ status: 'review', reason, partial? }` and **never** throw uncaught exceptions or silently drop a transaction.

## End-to-End Pipeline Integration Tests

Test the full ingestion and persistence flow with a **fake `SourceAdapter`** and a real test **SQLite + Drizzle ORM** database (running versioned migrations):

1. Seed the fake `SourceAdapter` with synthetic `RawMessage[]` across multiple `SyncCheckpoint` pages.
2. Run ingestion and assert:
   - Parsed `ok` items land in `transactions` with accurate `counts_toward_spend`.
   - `review` items land in `review_items` and can be resolved into `transactions`.
   - `sync_state` advances `SyncCheckpoint` only after durable persistence.
   - Re-ingesting duplicate `(provider_id, provider_ref)` or `(source_id, source_message_id)` messages is idempotent (no duplicate rows).
   - Disconnect & wipe deletes all `transactions`, `review_items`, `category_rules`, and `sync_state`.

## UI Component Tests (`src/ui/**`)

- Use `@testing-library/react-native` (`render`, `screen`, `fireEvent` / `userEvent`, `waitFor`).
- Cover all 5 MVP screens mapped to [acceptance-criteria.md](../../docs/acceptance-criteria.md): Onboarding, Expense List, Expense Detail, Needs-Review Inbox, Settings.
- Query by accessible roles/labels or stable `testID`s; verify user-visible totals, empty states, and error/reconnect banners without asserting internal hook/component state.

## Strict Coverage Thresholds (`jest.config`)

Coverage gates are enforced in CI per [ADR-0008](../../docs/adr/0008-strict-quality-gates.md):

| Scope | Required Line Coverage | Notes |
| --- | --- | --- |
| `./src/domain/**` | **100%** | Hard gate; zero uncovered lines allowed |
| `./src/ingestion/**` | **100%** | Hard gate; every parser branch and fallback must be tested |
| `global` (overall repo) | **>= 80%** | Hard gate across lines |

Configure `coverageThreshold` in `jest.config` to fail the test run if any scope drops below threshold:

```ts
coverageThreshold: {
  global: { lines: 80 },
  './src/domain/': { lines: 100 },
  './src/ingestion/': { lines: 100 },
}
```

Never add ignore pragmas or shrink `collectCoverageFrom` to bypass a threshold failure.

## Validation

1. Run the full Jest suite with coverage (`npx jest --coverage` or `npm test -- --coverage`).
2. Confirm in the printed coverage summary that `src/domain/**` is 100% lines, `src/ingestion/**` is 100% lines, and global line coverage is >= 80%.
3. Verify golden fixtures include all 5 `TxnKind` values, non-matching messages, and `review` cases, and contain only `@example.com` / `@example.invalid` synthetic data.
4. Record the full test and coverage output in the [verification-loop](../verification-loop/SKILL.md) report, and commit completed test/code changes immediately.
