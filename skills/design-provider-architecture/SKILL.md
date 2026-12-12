---
name: design-provider-architecture
description: Guides designing two-axis pluggable SourceAdapter and ProviderParser extensions, checkpoint semantics, and Needs-Review routing in expenses-app. Use when designing new capture sources, bank parsers, or parser version upgrades.
---

# Design Provider Architecture

Defines the contract and extension rules for the two-axis pluggable ingestion pipeline (`SourceAdapter` x `ProviderParser`) so new capture channels and banks slot in without modifying core orchestration or domain math.

## Canonical References
- [System Architecture](../../docs/architecture.md#2-two-axis-pluggable-ingestion-pipeline)
- [Domain Glossary](../../docs/GLOSSARY.md)
- [ADR-0001: Email Receipt Capture](../../docs/adr/0001-email-receipt-capture.md)
- [ADR-0006: Two-Axis Pluggable Provider Model](../../docs/adr/0006-two-axis-pluggable-provider-model.md)
- [Privacy & Threat Model](../../docs/privacy.md)

## Two-Axis Separation Rules

1. **Axis 1 — `SourceAdapter` (Transport Only):**
   - Implements `readonly id: string` and `fetchSince(cp: SyncCheckpoint | null, signal: AbortSignal): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }>`.
   - Must respect `AbortSignal` so background `BGTaskScheduler` runs exit cleanly within budget.
   - Must handle checkpoint expiry cleanly (e.g., Gmail `404 historyId` -> bounded full-resync) and surface `401`/`403` as sanitized auth-required state.
   - Must NEVER parse bank-specific amounts, counterparties, or `TxnKind`.

2. **Axis 2 — `ProviderParser` (Format Only):**
   - Implements `readonly id: string`, `matches(msg: RawMessage): boolean`, and `parse(msg: RawMessage): ParseResult`.
   - Must be **100% pure and deterministic** (no I/O, no clock calls unless derived from `msg.receivedAt`, no network, no randomness).
   - Must stamp `parserVersion` (semver, e.g. `dbs-paylah@1.0.0`) on every `ParsedTransaction`.
   - Must classify every recognized receipt into one of the five `TxnKind` values (`merchant_payment`, `bill_payment`, `transfer_sent`, `refund`, `inflow`).

3. **Zero Silent Drops (`ParseResult`):**
   - Whenever `matches(msg)` is `true` but required fields (amount, currency, counterparty, timestamp, or kind) are ambiguous or missing, `parse(msg)` MUST return `{ status: 'review', reason, partial }` so the orchestrator routes the message to `review_items`.

4. **Synthetic Golden Fixtures Only:**
   - Every parser design must define synthetic/redacted golden fixtures (`@example.com` / `@example.invalid` only) covering all supported `TxnKind`s and malformed/review cases. Real PII or bank references are strictly forbidden.

5. **Commit Atomically:** Commit provider design specs and fixture contracts immediately upon completion with Conventional Commits.

## Validation

1. Verify all interface signatures in the design match `RawMessage`, `SyncCheckpoint`, `SourceAdapter`, `TxnKind`, `ParsedTransaction`, `ParseResult`, and `ProviderParser` in [System Architecture](../../docs/architecture.md#3-core-typescript-interfaces-verbatim-contract) verbatim.
2. Confirm zero coupling between `SourceAdapter` implementations and `ProviderParser` implementations.
3. Confirm every parser error/ambiguity path returns `{ status: 'review', ... }` rather than throwing or returning `null`.
4. Confirm zero real emails, account numbers, or PII appear in any fixture specification.
