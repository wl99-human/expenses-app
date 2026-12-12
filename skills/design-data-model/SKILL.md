---
name: design-data-model
description: Applies domain-modeling discipline (ubiquitous glossary, ADRs, minor-unit money, SQLCipher Drizzle schema, and dual dedupe constraints) when designing or evolving domain types and persistence models in expenses-app.
---

# Design Data Model

Enforces disciplined domain modeling (adapted from `mattpocock/skills` `domain-modeling` ADR + Glossary practice) so `src/domain/`, `src/persistence/`, and `docs/` never drift in terminology, monetary precision, or invariants.

## Canonical References
- [Domain Glossary](../../docs/GLOSSARY.md)
- [System Architecture](../../docs/architecture.md#3-core-typescript-interfaces-verbatim-contract)
- [ADR-0004: SQLCipher, Drizzle & Minor Units](../../docs/adr/0004-sqlcipher-drizzle-minor-units.md)
- [ADR-0005: Keychain Accessibility & Backup](../../docs/adr/0005-keychain-accessibility-and-backup.md)
- [Domain Modeling Checklist](references/domain-modeling-checklist.md)

## Workflow

1. **Lock Ubiquitous Language First:** Every new domain concept, table, column, or status enum MUST be defined in [Domain Glossary](../../docs/GLOSSARY.md) before writing code or migrations.
2. **Record Structural Trade-Offs as ADRs:** Any change to encryption, Keychain policy, money representation, or deduplication requires a new numbered ADR under `docs/adr/` with `Status`, `Date`, `Context`, `Decision`, `Consequences`, and `Alternatives Rejected`.
3. **Protect Core Domain Purity:** Types and helpers in `src/domain/` (`TxnKind`, `ParsedTransaction`, `countsTowardSpend`, minor-unit arithmetic, keyword categorization) MUST have zero dependencies on React Native, Expo, SQLite, or network APIs.
4. **Preserve Money & Dedupe Invariants:**
   - Store amounts exclusively as integer `amount_minor` + ISO-4217 `currency` (never floats).
   - Keep the five canonical Drizzle tables: `transactions`, `review_items`, `categories`, `category_rules`, `sync_state`.
   - Maintain both unique indexes on `transactions`: `(provider_id, provider_ref)` and `(source_id, source_message_id)`.
5. **Commit Atomically:** Commit any glossary, ADR, schema, or migration design change immediately upon completion with a Conventional Commit.

## Validation

1. Verify every proposed symbol matches [Domain Glossary](../../docs/GLOSSARY.md) and [System Architecture](../../docs/architecture.md) verbatim.
2. Confirm no floating-point money types exist in TypeScript interfaces or Drizzle columns.
3. Walk through every item in [Domain Modeling Checklist](references/domain-modeling-checklist.md) before handing off to implementation.
