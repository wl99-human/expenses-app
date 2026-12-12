# ADR-0006: Two-Axis Pluggable Source and Provider Architecture

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

MVP targets DBS PayLah! email receipts delivered via Gmail, but the product roadmap explicitly anticipates additional capture channels (Apple Shortcuts, Share Sheet, SMS filter) and additional banks or payment rails (DBS Digibank, OCBC, UOB, GrabPay). Coupling Gmail API parsing directly to DBS email regexes would force invasive rewrites for each new bank or input channel.

## Decision

Adopt a **two-axis pluggable pipeline** in `src/ingestion/`:
1. **Axis 1 — `SourceAdapter`:** Normalizes any transport into `RawMessage` (`sourceId`, `sourceMessageId`, `receivedAt`, `from`, `subject`, `bodyText`) via `fetchSince(cp: SyncCheckpoint | null, signal: AbortSignal)`. MVP implements `GmailSourceAdapter`.
2. **Axis 2 — `ProviderParser` Registry:** Pure, deterministic parsers implementing `matches(msg: RawMessage): boolean` and `parse(msg: RawMessage): ParseResult`. MVP implements `DbsPaylahParser`.
3. **Resilience Guarantees:**
   - Every `ParsedTransaction` carries `parserVersion` (e.g. `dbs-paylah@1.0.0`).
   - Ambiguous or partial matches return `{ status: 'review', reason, partial }` and route to `review_items` (**Needs-Review Queue**) rather than silently dropping receipts.
   - Deduplication runs across both `(provider_id, provider_ref)` and `(source_id, source_message_id)`.

## Consequences

- **Positive:**
  - Adding a new bank requires only implementing a new `ProviderParser` + synthetic golden fixtures without touching `GmailSourceAdapter` or `SyncOrchestrator`.
  - Adding a new capture source (e.g., Share Sheet or Shortcuts) requires only implementing `SourceAdapter` without rewriting `DbsPaylahParser`.
  - Parsers are pure functions (`RawMessage -> ParseResult`), enabling 100% deterministic line-coverage testing in Jest without native or network mocks.
- **Negative / Trade-offs:**
  - Introduces upfront abstraction (`RawMessage`, `SyncCheckpoint`, `ProviderParser` registry) instead of a single inline Gmail-to-SQLite script.

## Alternatives Rejected

1. **Monolithic Gmail+PayLah Service:** Tightly couples OAuth pagination, email MIME decoding, and DBS regexes; untestable without mocking Gmail HTTP payloads everywhere and impossible to reuse across channels or banks.
2. **LLM / Cloud Receipt Parsing:** Violates zero-server privacy ([ADR-0002](0002-on-device-gmail-ingestion.md)), introduces non-determinism, and costs per message.
3. **Silently Ignoring Unparsed Bank Emails:** Causes silent financial data loss whenever DBS tweaks email wording; rejected in favor of the **Needs-Review Queue**.
