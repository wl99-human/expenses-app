# System Architecture

This document defines the canonical technical architecture, core TypeScript contracts, Drizzle SQLite schema, background sync lifecycle, UX screen flows, and `src/` module boundaries for `expenses-app`.

> Related docs: [Glossary](GLOSSARY.md) · [Plan](PLAN.md) · [Privacy & Threat Model](privacy.md) · [Acceptance Criteria](acceptance-criteria.md)

---

## 1. System Context & Boundaries

`expenses-app` is an **iOS-first React Native + Expo + TypeScript** application built via **EAS Build** (Expo development/production builds; **not** Expo Go due to native SQLCipher and Google Sign-In).

All receipt fetching, parsing, categorization, and financial storage happen **strictly on-device**:
- **Inbound data:** Read-only Gmail API (`https://www.googleapis.com`, OAuth via `https://accounts.google.com`) scoped to `gmail.readonly` in Google OAuth **Testing** mode (`<= 100` test users).
- **Zero backend / zero telemetry:** No custom server, no crash/analytics SDKs, and no iCloud/cloud database backup in MVP. Gmail remains the upstream source of truth.
- **Encrypted local store:** `expo-sqlite` with `useSQLCipher: true` and Drizzle ORM, keyed by a 32-byte random key stored in the iOS Keychain (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`).

```mermaid
flowchart LR
    User["iOS User"] --> UI["5-Screen React Native UI<br/>(src/ui/)"]
    Gmail["Gmail API<br/>(*.googleapis.com / accounts.google.com)<br/>scope: gmail.readonly"] -->|HTTPS + OAuth2| Source["SourceAdapter<br/>(GmailSourceAdapter)"]
    BG["iOS BGTaskScheduler /<br/>expo-background-task"] -->|wakes >=15m| Sync["Sync Orchestrator<br/>(src/ingestion/)"]
    UI -->|open / pull-to-refresh| Sync
    Sync --> Source
    Source -->|RawMessage[]| Registry["ProviderParser Registry<br/>(DbsPaylahParser)"]
    Registry -->|ParseResult: ok| Cat["Keyword Categorizer<br/>(src/domain/)"]
    Registry -->|ParseResult: review| ReviewRepo["review_items table"]
    Cat --> TxnRepo["transactions table"]
    TxnRepo --> DB[("SQLCipher DB<br/>expo-sqlite + Drizzle<br/>(src/persistence/)")]
    ReviewRepo --> DB
    Keychain["iOS Keychain<br/>AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY"] -->|32-byte DB Key| DB
```

---

## 2. Two-Axis Pluggable Ingestion Pipeline

The ingestion pipeline separates **where messages come from** (`SourceAdapter`) from **how bank/provider formats are parsed** (`ProviderParser`). See [ADR-0006](adr/0006-two-axis-pluggable-provider-model.md).

```mermaid
flowchart TD
    Start["Trigger: App Open / Pull-to-Refresh / BGTask"] --> Lock["Acquire in-process sync mutex"]
    Lock --> ReadCP["Load SyncCheckpoint from sync_state"]
    ReadCP --> Fetch["SourceAdapter.fetchSince(cp, signal)"]
    Fetch -->|404 historyId expired| FullResync["Reset cp = null, query bounded lookback"]
    FullResync --> Fetch
    Fetch -->|401 / 403 auth error| AuthErr["Set sync_state.status = 'auth_required'"]
    Fetch -->|RawMessage[] + next cp| Loop["For each RawMessage"]
    Loop --> Match{"Find matching<br/>ProviderParser.matches(msg)"}
    Match -->|No match| Ignore["Skip non-receipt message"]
    Match -->|Matched| Parse["parser.parse(msg) -> ParseResult"]
    Parse -->|status === 'ok'| Dedupe{"Exists by<br/>(provider_id, provider_ref) or<br/>(source_id, source_message_id)?"}
    Dedupe -->|Yes| SkipDup["Idempotent no-op"]
    Dedupe -->|No| Rules["Apply category_rules + compute counts_toward_spend"]
    Rules --> InsertTxn["Insert into transactions"]
    Parse -->|status === 'review'| InsertRev["Upsert into review_items<br/>by (source_id, source_message_id)"]
    InsertTxn --> SaveCP["Persist next SyncCheckpoint in sync_state"]
    SkipDup --> SaveCP
    InsertRev --> SaveCP
    Ignore --> SaveCP
    SaveCP --> Done["Set sync_state.status = 'idle' & release mutex"]
```

---

## 3. Core TypeScript Interfaces (Verbatim Contract)

All implementations in `src/domain/` and `src/ingestion/` must conform verbatim to these TypeScript contracts:

```ts
export interface RawMessage {
  sourceId: string;
  sourceMessageId: string;
  receivedAt: string; // ISO-8601 UTC timestamp
  from: string;
  subject: string;
  bodyText: string;
}

export interface SyncCheckpoint {
  sourceId: string;
  cursor: string;
  updatedAt: string; // ISO-8601 UTC timestamp
}

export interface SourceAdapter {
  readonly id: string;
  fetchSince(
    cp: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }>;
}

export type TxnKind =
  | 'merchant_payment'
  | 'bill_payment'
  | 'transfer_sent'
  | 'refund'
  | 'inflow';

export interface ParsedTransaction {
  providerId: string;
  providerRef: string | null;
  kind: TxnKind;
  amountMinor: number;
  currency: string;
  counterparty: string;
  occurredAt: string; // ISO-8601 UTC timestamp
  parserVersion: string;
}

export type ParseResult =
  | { status: 'ok'; txn: ParsedTransaction }
  | { status: 'review'; reason: string; partial?: Partial<ParsedTransaction> };

export interface ProviderParser {
  readonly id: string;
  matches(msg: RawMessage): boolean;
  parse(msg: RawMessage): ParseResult;
}
```

### Spend Semantics Rule
`countsTowardSpend(kind: TxnKind): boolean` returns:
- `true` for `'merchant_payment'`, `'bill_payment'`, `'transfer_sent'`
- `false` for `'refund'`, `'inflow'`

Monthly and daily totals sum `amount_minor` **only** where `counts_toward_spend = 1` AND `is_excluded = 0`.

---

## 4. Drizzle SQLCipher Schema (`src/persistence/schema.ts`)

The database uses the five canonical tables below, managed with Drizzle versioned migrations. All monetary values are stored as integer minor units (`amount_minor`). See [ADR-0004](adr/0004-sqlcipher-drizzle-minor-units.md).

| Table | Purpose | Key Constraints & Indexes |
| --- | --- | --- |
| `transactions` | Canonical parsed receipts & financial records | PK `id`; `UNIQUE (provider_id, provider_ref)`; `UNIQUE (source_id, source_message_id)`; `INDEX (occurred_at)` |
| `review_items` | Unparsed/ambiguous messages awaiting user resolution | PK `id`; `UNIQUE (source_id, source_message_id)`; `INDEX (status, received_at)` |
| `categories` | Seeded and user-recognized expense categories | PK `id`; `UNIQUE (name)` |
| `category_rules` | Deterministic keyword rules for auto-categorization | PK `id`; FK `category_id -> categories.id`; `INDEX (priority)` |
| `sync_state` | Per-`SourceAdapter` checkpoint and sanitized sync status | PK `source_id` |

### Column Definitions

```ts
// Canonical Drizzle schema blueprint (SQLite / SQLCipher)

// 1. categories
// - id: text PK
// - name: text NOT NULL UNIQUE
// - icon: text NULL
// - color: text NULL
// - is_system: integer (boolean) NOT NULL DEFAULT 0
// - sort_order: integer NOT NULL DEFAULT 0
// - created_at: text NOT NULL

// 2. transactions
// - id: text PK
// - source_id: text NOT NULL
// - source_message_id: text NOT NULL
// - provider_id: text NOT NULL
// - provider_ref: text NULL
// - kind: text NOT NULL ('merchant_payment' | 'bill_payment' | 'transfer_sent' | 'refund' | 'inflow')
// - amount_minor: integer NOT NULL
// - currency: text NOT NULL (ISO-4217, e.g. 'SGD')
// - counterparty: text NOT NULL
// - occurred_at: text NOT NULL (ISO-8601 UTC)
// - parser_version: text NOT NULL
// - counts_toward_spend: integer (boolean) NOT NULL
// - is_excluded: integer (boolean) NOT NULL DEFAULT 0
// - category_id: text NULL REFERENCES categories(id) ON DELETE SET NULL
// - note: text NULL
// - created_at: text NOT NULL
// - updated_at: text NOT NULL
// Indexes:
//   UNIQUE INDEX transactions_provider_ref_uidx ON transactions(provider_id, provider_ref)
//   UNIQUE INDEX transactions_source_msg_uidx ON transactions(source_id, source_message_id)
//   INDEX transactions_occurred_at_idx ON transactions(occurred_at)

// 3. review_items
// - id: text PK
// - source_id: text NOT NULL
// - source_message_id: text NOT NULL
// - provider_id: text NULL
// - received_at: text NOT NULL
// - subject: text NOT NULL
// - body_text: text NOT NULL (encrypted at rest by SQLCipher; never logged)
// - reason: text NOT NULL
// - partial_json: text NULL
// - status: text NOT NULL ('pending' | 'resolved' | 'dismissed')
// - resolved_transaction_id: text NULL REFERENCES transactions(id) ON DELETE SET NULL
// - created_at: text NOT NULL
// - updated_at: text NOT NULL
// Indexes:
//   UNIQUE INDEX review_items_source_msg_uidx ON review_items(source_id, source_message_id)
//   INDEX review_items_status_idx ON review_items(status, received_at)

// 4. category_rules
// - id: text PK
// - pattern: text NOT NULL
// - match_type: text NOT NULL DEFAULT 'contains' ('exact' | 'contains')
// - category_id: text NOT NULL REFERENCES categories(id) ON DELETE CASCADE
// - priority: integer NOT NULL DEFAULT 100
// - source: text NOT NULL ('seed' | 'user')
// - created_at: text NOT NULL
// - updated_at: text NOT NULL
// Indexes:
//   UNIQUE INDEX category_rules_pattern_type_uidx ON category_rules(pattern, match_type)

// 5. sync_state
// - source_id: text PK
// - cursor: text NULL
// - status: text NOT NULL ('idle' | 'syncing' | 'error' | 'auth_required')
// - last_sync_at: text NULL
// - last_success_at: text NULL
// - last_error_code: text NULL
// - updated_at: text NOT NULL
```

> **SQLite `NULL` Uniqueness Note:** SQLite treats multiple `NULL` values in `provider_ref` as distinct in `UNIQUE (provider_id, provider_ref)`. Transactions lacking a bank reference still deduplicate reliably via `UNIQUE (source_id, source_message_id)`.

---

## 5. Sync & Background Execution Flow (`BGTaskScheduler`)

1. **Foreground Sync:** Triggered on app launch (once DB & Keychain initialize) and on user pull-to-refresh on the Expense List.
2. **Background Sync:** Registered via `expo-background-task` (backed by iOS `BGTaskScheduler`), subject to iOS minimum interval constraints (`>= 15` minutes) and OS battery/usage heuristics. It is **not real-time**.
3. **Keychain Compatibility:** Because `BGTaskScheduler` may wake the app while the screen is locked, the SQLCipher key and OAuth refresh state MUST use `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` ([ADR-0005](adr/0005-keychain-accessibility-and-backup.md)).
4. **Time Budget & Cancellation:** Every background run passes an `AbortSignal` tied to a strict timeout (`<= 25s`) so iOS does not penalize the app for background expiration, persisting checkpoints incrementally after batches.

---

## 6. MVP UX Screen Flows (5 Screens)

The MVP contains **5 screens** (manual expense creation and custom category creation are explicitly deferred to the Future Backlog in [PLAN.md](PLAN.md)):
1. **Onboarding** — Privacy explainer (on-device only, `gmail.readonly`, zero server) + Google Sign-In CTA.
2. **Expense List** — Monthly spend total header, month switcher, day-grouped transaction list, Needs-Review badge, pull-to-refresh, and empty/error states.
3. **Expense Detail** — Amount, counterparty, `TxnKind` badge, timestamp, category picker with **"Remember my choice"** toggle, free-text note, and **Exclude from totals** toggle.
4. **Needs-Review Inbox** — List of `pending` `review_items` showing failure reason, extracted partial fields, sanitized message preview, and actions to **Confirm & Save** (supplying missing fields) or **Dismiss**.
5. **Settings** — Last sync timestamp, sync health/error banner, manual **Sync Now**, **Re-authenticate** (if `401`/`403`), and **Disconnect & Wipe**.

```mermaid
flowchart TD
    Boot["App Launch"] --> HasAuth{"Google OAuth session<br/>& DB key present?"}
    HasAuth -->|No| Onboard["1. Onboarding Screen<br/>(Privacy Explainer + Connect Gmail)"]
    Onboard -->|OAuth Success| InitialSync["Trigger Initial Sync"]
    Onboard -->|OAuth Cancelled / Denied| OnboardErr["Inline Error + Retry CTA"]
    InitialSync --> List

    HasAuth -->|Yes| List["2. Expense List Screen<br/>(Monthly Total + Day Groups)"]
    List -->|Empty & Never Synced| EmptySync["Empty State: Syncing / No PayLah! receipts found"]
    List -->|Auth Expired 401/403| ReauthBanner["Banner: Reconnect Gmail -> Settings"]
    List -->|Tap Transaction| Detail["3. Expense Detail Screen<br/>(Category + Remember Choice + Note + Exclude)"]
    Detail -->|Save| List
    List -->|Tap Review Badge| Review["4. Needs-Review Inbox<br/>(Resolve or Dismiss)"]
    Review -->|Confirm & Save / Dismiss| List
    List -->|Tap Settings Icon| Settings["5. Settings Screen<br/>(Sync Status + Sync Now + Disconnect & Wipe)"]
    Settings -->|Disconnect & Wipe Confirmed| Wipe["Revoke OAuth + Delete SQLCipher DB + Clear Keychain"]
    Wipe --> Onboard
```

---

## 7. Target `src/` Folder Layout & Dependency Boundaries

Strict one-way dependency rules keep domain logic 100% pure and testable without native mocks:

```text
src/
├── domain/          # Pure TypeScript types, money helpers, spend totals, keyword categorizer
│                    # Dependencies: NONE (no React Native, no Expo, no SQLite, no network)
│                    # Coverage gate: 100% lines
├── ingestion/       # SourceAdapter, ProviderParser registry, DbsPaylahParser, GmailSourceAdapter, SyncOrchestrator
│                    # Dependencies: src/domain/ + injectable interfaces (never imports src/ui/)
│                    # Coverage gate: 100% lines
├── persistence/     # SQLCipher init, Keychain key management, Drizzle schema, migrations, repositories
│                    # Dependencies: src/domain/, expo-sqlite, expo-secure-store, drizzle-orm
└── ui/              # 5 MVP screens, navigation, hooks, view-models, theme tokens
                     # Dependencies: src/domain/, src/persistence/, src/ingestion/ (orchestrator only)
```

### Boundary Invariants
1. `src/domain/**` MUST NOT import from `src/ingestion/`, `src/persistence/`, `src/ui/`, `expo-*`, or `react-native`.
2. `src/ingestion/**` MUST NOT import from `src/ui/`.
3. `src/ui/**` MUST NOT issue raw SQL queries or call Gmail APIs directly; it interacts only through repositories and the sync orchestrator.
