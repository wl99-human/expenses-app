# M3: DBS PayLah! Parser & Synthetic Fixtures — Design Specification

- **Date:** 2026-12-15
- **Milestone:** M3 (DBS PayLah! Parser & Synthetic Fixtures)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch:** `feat/m3-paylah-parser` (stacked on `feat/m2-provider-framework` @ `a9ed0c0`)
- **Governing Docs:** [AGENTS.md](../../../AGENTS.md) · [PLAN.md](../../PLAN.md) · [GLOSSARY.md](../../GLOSSARY.md) · [architecture.md](../../architecture.md) · [privacy.md](../../privacy.md) · [acceptance-criteria.md](../../acceptance-criteria.md) · [ADR-0001](../../adr/0001-email-receipt-capture.md) · [ADR-0006](../../adr/0006-two-axis-pluggable-provider-model.md) · [ADR-0008](../../adr/0008-strict-quality-gates.md)

---

## 1. Intent & Why

Implement `DbsPaylahParser` (`id: 'dbs-paylah'`, `parserVersion: 'dbs-paylah@1.0.0'`) and a synthetic golden `.eml` + `.expected.json` fixture suite under `fixtures/dbs-paylah/v1/` so DBS PayLah! receipts across all five canonical `TxnKind` values (`merchant_payment`, `bill_payment`, `transfer_sent`, `refund`, `inflow`) parse deterministically into minor-unit `ParsedTransaction`s while ambiguous or malformed receipts route safely to `review_items` (`Needs-Review Queue`).

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
- Author 13 synthetic golden `.eml` + `.expected.json` pairs under `fixtures/dbs-paylah/v1/` (`@example.com` / `@example.invalid` addresses only, zero real PII/tokens/URLs) covering all 5 `TxnKind`s, optional `providerRef: null`, 5 `review` failure modes, and 2 non-matching emails (`AC-05`–`AC-10`, `AC-19`).
- Implement pure deterministic `Asia/Singapore` (`+08:00`) -> UTC timestamp parser (`src/ingestion/dbsPaylahTime.ts`) validating Gregorian calendar dates and rejecting invalid dates/times without host-timezone drift.
- Implement pure, synchronous, deterministic `DbsPaylahParser` (`src/ingestion/dbsPaylahParser.ts`) conforming to `ProviderParser`, parsing monetary values exclusively via `parseMajorToMinor` + `normalizeCurrency` from `src/domain/`, verifying sender local-part (`paylah.alert` / `ibanking.alert`) and domain (`dbs.com` by default; `example.com` / `example.invalid` when `{ allowSyntheticSenders: true }` is explicitly enabled), and maintaining **100% line coverage** on `src/ingestion/**`.
- Verify the full `FakeSourceAdapter -> ProviderParserRegistry(DbsPaylahParser) -> SyncOrchestrator -> node:sqlite` pipeline end-to-end (`AC-05`–`AC-10`).

### Non-Goals (Deferred to Later Milestones)
- Live Google OAuth / `GmailSourceAdapter` HTTP client (`M4`).
- `BGTaskScheduler` background sync scheduling (`M5`).
- The 5 MVP screens (`M6`) and Maestro E2E flows (`M7`).

### Anti-Goals
- Never commit real PayLah! emails, personal email addresses, real merchant/account/reference IDs, or non-example domains in fixtures, docs, or tests.
- Never use `Date.now()`, host-locale date parsing, or floating-point math inside `DbsPaylahParser`.
- Never silently drop a matched PayLah! email on parsing failure; always emit `{ status: 'review', reason, partial }`.

---

## 3. Approaches Considered & Locked Decisions

Resolved via `/grill-me`:

| Branch | Considered Options | Locked Choice & Rationale |
| --- | --- | --- |
| **1. Branch Base** | Stacked off M2 PR `#3` vs wait for manual merge | **Branch `feat/m3-paylah-parser` off `feat/m2-provider-framework`** while M2 PR `#3` remains open for Human PO merge. |
| **2. Fixture Source** | Hand-crafted synthetic v1 golden fixtures now vs pause for private `.eml` captures | **Author hand-crafted synthetic v1 golden fixtures now** under `fixtures/dbs-paylah/v1/` (`@example.com` / `@example.invalid` only, `dbs-paylah@1.0.0`); additive real-email variants can bump to `1.1.0` later without breaking v1. |
| **3. Sender Verification** | Strict `dbs.com` default + `{ allowSyntheticSenders: true }` vs accepting synthetic domains by default | **Strict `dbs.com` alert senders (`paylah.alert` / `ibanking.alert`) by default**, parsed via `{ localPart, domain }` (zero literal non-example email strings in repo), with explicit `{ allowSyntheticSenders: true }` for golden tests and Maestro E2E. |
| **4. Fixture Format & Timestamps** | `.eml` + `.expected.json` pairs + strict SGT (`+08:00`) routing missing/invalid dates to Needs-Review vs JSON inputs vs `receivedAt` fallback | **`.eml` + `.expected.json` pairs** preserving RFC-5322 headers & CRLF/LF normalization; strict calendar + `+08:00` -> UTC conversion routing missing/invalid timestamps to `review` (`INVALID_TIMESTAMP`) with `partial`. |
| **5. Delivery Scope** | Complete all 4 M3 stages locally vs auto-push PR | **Complete all 4 M3 stages locally on `feat/m3-paylah-parser`** via `/swarm` + TDD + signed handoffs + fresh 9-gate `VERIFICATION REPORT`, stopping before push/PR for Human PO review. |

---

## 4. Technical Design & Specifications

### 4.1 `src/ingestion/dbsPaylahTime.ts`
- `parsePaylahTimestampToUtc(rawTimestamp: string): string | null`
- Normalizes whitespace and accepts three deterministic Singapore time (`SGT` / `UTC+8` / `+08:00`) formats:
  1. `DD Mon YYYY HH:mm` or `DD Mon YYYY HH:mm:ss` (`SGT` or `+08:00` suffix)
  2. `DD Mon YYYY, h:mm AM|PM` or `DD Mon YYYY, h:mm:ss AM|PM` (`SGT` or `+08:00` suffix)
  3. `YYYY-MM-DD HH:mm` or `YYYY-MM-DD HH:mm:ss` (`SGT` or `+08:00` suffix)
- Validates month names (`jan`..`dec`), hour/minute/second bounds (`0..23` or `1..12` for 12h), and round-trips Gregorian calendar fields via `Date.UTC` (`getUTCFullYear() === year`, `getUTCMonth() === monthIndex`, `getUTCDate() === day`) so invalid dates (`31 Feb 2026`, `29 Feb 2026`, `31 Apr 2026`) return `null`.
- Converts Singapore `+08:00` time to UTC by subtracting `8 * 60 * 60 * 1000` ms and returning `.toISOString()`.

### 4.2 `src/ingestion/dbsPaylahParser.ts`
- Exports `DBS_PAYLAH_PROVIDER_ID = 'dbs-paylah' as const`, `DBS_PAYLAH_PARSER_VERSION = 'dbs-paylah@1.0.0' as const`, and `DbsPaylahParserOptions { readonly allowSyntheticSenders?: boolean | undefined }`.
- **`matches(msg: RawMessage): boolean`:**
  - Extracts email address from `msg.from` (supports `Display Name <local@domain>` or bare `local@domain`), splits at `@` into lowercase `{ localPart, domain }`.
  - Requires `localPart` in `['paylah.alert', 'ibanking.alert']`.
  - Requires `domain === 'dbs.com'` (or `domain === 'example.com' || domain === 'example.invalid'` when `allowSyntheticSenders === true`).
  - Requires `/paylah!?/i` in `msg.subject` or `msg.bodyText`.
- **`parse(msg: RawMessage): ParseResult`:**
  - Normalizes `\r\n` -> `\n` across `subject` and `bodyText`.
  - Evaluates explicit template matchers across all 5 `TxnKind`s independently (`merchant_payment`, `bill_payment`, `transfer_sent`, `refund`, `inflow`):
    - If `matchedKinds.length > 1` -> `{ status: 'review', reason: 'CONFLICTING_TXN_KIND', partial }`.
    - If `matchedKinds.length === 0` -> `{ status: 'review', reason: 'UNRECOGNIZED_TEMPLATE', partial }`.
  - Extracts labeled fields (`Amount:`, `Date & Time:` / `Date:`, counterparty label by kind or generic labels, optional `Transaction Ref:` / `Reference No.:` / `Ref:`).
  - Parses amount (`S$12.50`, `SGD 12.50`, or `<ISO3> <MAJOR>`) via `normalizeCurrency` + `parseMajorToMinor` from `../domain`; requires `amountMinor > 0`, otherwise routes to `{ status: 'review', reason: 'INVALID_AMOUNT', partial }`.
  - Parses timestamp via `parsePaylahTimestampToUtc`; if missing or `null`, routes to `{ status: 'review', reason: 'INVALID_TIMESTAMP', partial }`.
  - Normalizes counterparty whitespace; if empty/missing, routes to `{ status: 'review', reason: 'MISSING_COUNTERPARTY', partial }`.
  - On success returns `{ status: 'ok', txn: { providerId: 'dbs-paylah', providerRef, kind, amountMinor, currency, counterparty, occurredAt, parserVersion: 'dbs-paylah@1.0.0' } }`.
  - Helper `buildPartialTransaction(...)` omits `undefined` keys cleanly to obey `exactOptionalPropertyTypes: true`.

### 4.3 Synthetic Golden Fixtures (`fixtures/dbs-paylah/v1/`)
13 pairs (`<case>.eml` + `<case>.expected.json`), all using `@example.com` / `@example.invalid` only:
1. `merchant-payment` (`ok`, `merchant_payment`, `SGD 12.50` -> `1250`, `providerRef` present)
2. `bill-payment` (`ok`, `bill_payment`, `SGD 84.00` -> `8400`)
3. `transfer-sent` (`ok`, `transfer_sent`, `SGD 25.00` -> `2500`)
4. `refund` (`ok`, `refund`, `SGD 10.00` -> `1000`)
5. `inflow` (`ok`, `inflow`, `SGD 50.00` -> `5000`)
6. `merchant-payment-no-ref` (`ok`, `merchant_payment`, `providerRef: null`)
7. `review-unrecognized-template` (`review`, `UNRECOGNIZED_TEMPLATE`)
8. `review-invalid-amount` (`review`, `INVALID_AMOUNT`)
9. `review-invalid-timestamp` (`review`, `INVALID_TIMESTAMP`)
10. `review-missing-counterparty` (`review`, `MISSING_COUNTERPARTY`)
11. `review-conflicting-kind` (`review`, `CONFLICTING_TXN_KIND`)
12. `non-match-promo` (`matches: false`)
13. `non-match-other-bank` (`matches: false`)
