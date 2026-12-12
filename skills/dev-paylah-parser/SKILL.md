---
name: dev-paylah-parser
description: Builds and evolves the deterministic DbsPaylahParser using locally captured private emails redacted into synthetic golden fixtures, explicit templates for all five TxnKind variants, versioned parserVersion identifiers, and Needs-Review routing. Use when implementing or updating DBS PayLah! email parsing rules or fixtures.
---

# DBS PayLah! Deterministic Parser (`ProviderParser`)

## Two-Axis Plugin Contract

`DbsPaylahParser` implements `ProviderParser` from [architecture.md](../../docs/architecture.md) and [ADR 0006](../../docs/adr/0006-two-axis-pluggable-provider-model.md):

```ts
export interface ProviderParser {
  readonly id: string; // 'dbs-paylah'
  matches(msg: RawMessage): boolean;
  parse(msg: RawMessage): ParseResult;
}
```

- `matches(msg)` checks verified DBS sender address and PayLah! subject/body markers cleanly without throwing.
- `parse(msg)` is **pure, synchronous, and deterministic**—zero network calls, zero `Date.now()`, zero randomness.
- Never silently drop a matched email: any ambiguous, unparseable, or low-confidence message must return `{ status: 'review', reason, partial }` so it lands in `review_items` ([GLOSSARY.md](../../docs/GLOSSARY.md)).

## Real-to-Synthetic Fixture Workflow (Strict Privacy)

Because this repository is public, **real DBS PayLah! emails must never be committed or pasted into issues/PRs** ([privacy.md](../../docs/privacy.md)).

1. **Local Private Capture**: Save real `.eml` samples exclusively under `fixtures/private/` (gitignored via `.gitignore`). Never stage or commit anything in `fixtures/private/` or `**/*.local.eml`.
2. **Inspect & Redact**: Follow [references/redaction-checklist.md](./references/redaction-checklist.md) line by line to replace all names, account/wallet suffixes, phone numbers, email addresses (`@example.com` / `@example.invalid` only), reference IDs, merchants, and timestamps with synthetic equivalents while preserving exact HTML/text whitespace and structural labels.
3. **Commit Golden Fixtures**: Save redacted `.eml`/JSON pairs under `fixtures/dbs-paylah/v1/` (e.g., `merchant-payment.eml` + `merchant-payment.expected.json`).
4. **TDD First**: Add the golden fixture and failing parser test *before* writing or modifying parser regexes/templates ([test-driven-development](../test-driven-development/SKILL.md)).

## Supported `TxnKind` Variants & `counts_toward_spend`

Implement deterministic template matching for all 5 canonical `TxnKind` values:

| `TxnKind` | Trigger / Semantics | `counts_toward_spend` |
| :--- | :--- | :--- |
| `'merchant_payment'` | PayLah! QR / online / in-store merchant payment | `true` |
| `'bill_payment'` | PayLah! bill payment to a billing organization | `true` |
| `'transfer_sent'` | Outgoing PayNow / PayLah! transfer to a recipient | `true` |
| `'refund'` | Merchant refund or payment reversal credited back | `false` |
| `'inflow'` | Incoming transfer / top-up / cashback credited to PayLah! | `false` |

- Parse amounts into integer minor units (`amountMinor`, e.g. `S$12.50` -> `1250`) and 3-letter ISO currency (`'SGD'`); never use floating-point arithmetic for money storage.
- Parse timestamps deterministically with explicit timezone handling (DBS PayLah! timestamps in `Asia/Singapore` `+08:00` converted to ISO-8601 UTC).
- Extract `providerRef` (e.g., DBS transaction reference) when present for cross-source deduplication `(provider_id, provider_ref)`.

## Confidence Rules & Needs-Review Routing

Route to `{ status: 'review', reason, partial }` whenever:
- `matches(msg)` is `true` (confirmed DBS PayLah! email) but no known template matches.
- Amount or currency is missing, zero/negative, or has ambiguous formatting.
- Timestamp cannot be parsed into a valid calendar date/time.
- Counterparty / recipient / biller name is empty after normalization.
- Multiple templates match with conflicting `TxnKind` classifications.

Attach `partial` fields (e.g., `providerId`, `amountMinor`, `currency`, `occurredAt`, `parserVersion`) whenever available so the Needs-Review Inbox pre-fills editable fields.

## Versioning & Backward-Compatible Evolution

- Set `parserVersion` as `<provider-id>@<semver>`, starting at `'dbs-paylah@1.0.0'`.
- Keep all existing v1 golden fixtures green when DBS tweaks email copy: add new template variants alongside existing ones and bump minor version (e.g. `'dbs-paylah@1.1.0'`) for additive templates or patch for non-breaking fixes.
- Record `parser_version` on every persisted transaction so historical rows remain auditable and re-parseable.
- Commit each fixture/parser change immediately using an atomic Conventional Commit.

## Validation

- All golden fixtures in `fixtures/dbs-paylah/` pass `DbsPaylahParser` unit tests across all 5 `TxnKind` variants plus malformed/low-confidence `review` cases.
- Every fixture and test file passes [references/redaction-checklist.md](./references/redaction-checklist.md) and `gitleaks` / privacy lint (only `@example.com` / `@example.invalid` domains, no real PII or `fixtures/private/` files tracked by git).
- Line coverage on `src/ingestion/**` (including `DbsPaylahParser`) is **100%**.
