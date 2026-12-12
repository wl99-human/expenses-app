# Domain Modeling & Schema Design Checklist

Verify every item below during Stage 1 (Design) or before approving any schema/domain PR:

- [ ] **Glossary Alignment:** Every new noun/enum (`TxnKind`, `counts_toward_spend`, `is_excluded`, `parser_version`, `review_items`, etc.) appears verbatim in `docs/GLOSSARY.md`.
- [ ] **ADR Coverage:** Material data-model or security changes have an Accepted ADR in `docs/adr/` (`Context`, `Decision`, `Consequences`, `Alternatives Rejected`).
- [ ] **Pure `src/domain/`:** Zero imports from `expo-*`, `react-native`, `drizzle-orm`, or `src/ingestion/` / `src/persistence/` / `src/ui/`.
- [ ] **Minor-Unit Integrity:** All amounts use integer `amountMinor` / `amount_minor` + ISO currency code; totals use integer addition only.
- [ ] **Spend Total Rule:** `counts_toward_spend` is `true` only for `'merchant_payment' | 'bill_payment' | 'transfer_sent'`, and `false` for `'refund' | 'inflow'`; totals filter on `counts_toward_spend = 1 AND is_excluded = 0`.
- [ ] **Dual Dedupe Constraints:** `transactions` defines unique indexes on `(provider_id, provider_ref)` and `(source_id, source_message_id)`.
- [ ] **Needs-Review Idempotency:** `review_items` defines a unique index on `(source_id, source_message_id)` and stores `reason`, `partial_json`, and `status`.
- [ ] **Versioned Migrations:** Schema changes ship as forward-only Drizzle migrations without destructive drops of user edits (`category_id`, `note`, `is_excluded`).
- [ ] **Security & Keychain:** SQLCipher enabled (`useSQLCipher: true`); DB key uses `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` (never `WHEN_UNLOCKED`); no cloud backup.
- [ ] **Zero PII in `sync_state`:** `last_error_code` stores sanitized codes only, never email subjects, bodies, merchants, or OAuth tokens.
