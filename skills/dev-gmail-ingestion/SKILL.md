---
name: dev-gmail-ingestion
description: Implements on-device Gmail API ingestion via SourceAdapter, minimal gmail.readonly OAuth consent, historyId incremental sync with 404 full-resync fallback, 401/403 reconnect handling, and iOS background task scheduling. Use when building or modifying Gmail authentication, message fetching, sync checkpoints, or background refresh.
---

# On-Device Gmail Ingestion (`SourceAdapter`)

## Architecture & Privacy Boundaries

All Gmail fetching happens **on-device only** directly against Google APIs (`https://gmail.googleapis.com` and `https://accounts.google.com`)—never through an intermediary backend ([ADR 0002](../../docs/adr/0002-on-device-gmail-ingestion.md), [privacy.md](../../docs/privacy.md)).

Implement the `SourceAdapter` contract from [architecture.md](../../docs/architecture.md):

```ts
export interface SourceAdapter {
  readonly id: string; // e.g. 'gmail'
  fetchSince(
    cp: SyncCheckpoint | null,
    signal: AbortSignal,
  ): Promise<{ messages: RawMessage[]; next: SyncCheckpoint }>;
}
```

## OAuth Scope & Token Handling

1. **Minimal Scope Only**: Request `https://www.googleapis.com/auth/gmail.readonly` exclusively (plus standard profile/email identity returned by Google Sign-In if needed for Settings display). Never request `gmail.modify`, `gmail.send`, or full mail access.
2. **Testing Mode Constraints**: App runs in Google OAuth **Testing** mode (<=100 test users) so no CASA audit is required ([ADR 0007](../../docs/adr/0007-testing-mode-oauth-distribution.md)). Handle `access_denied` or unapproved-tester errors gracefully in UI.
3. **Token Persistence**: Never store OAuth access/refresh tokens in `AsyncStorage`, `SQLite`, Zustand persisted stores, or logs. Rely on the native Google Sign-In SDK's Keychain storage (or `expo-secure-store` with `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` if storing an explicit token wrapper). See [ADR 0005](../../docs/adr/0005-keychain-accessibility-and-backup.md).

## Query Scoping & Message Extraction

- **Query Filter**: Scope initial and full-resync `messages.list` calls strictly to the verified DBS PayLah! sender address and receipt subject pattern using the Gmail `q` parameter (e.g., `from:<verified-dbs-sender>`), plus an initial lookback window (such as 90 days) on first sync so unrelated personal email is never downloaded or inspected.
- **Read-Only Fetch**: Fetch `messages.get` (`format=full` or `raw`) only for message IDs matching the query, decode MIME `text/plain` (falling back to stripped `text/html` if needed), and map into `RawMessage`:
  - `sourceId`: `'gmail'`
  - `sourceMessageId`: Gmail `message.id`
  - `receivedAt`: ISO-8601 UTC timestamp from `internalDate`
  - `from`: verified `From` header
  - `subject`: `Subject` header
  - `bodyText`: normalized plain text body
- **Strict Log Hygiene**: Never log `bodyText`, `subject`, `from`, merchant names, amounts, or OAuth tokens. Log only non-PII operational metadata (e.g., `sourceId`, message count, HTTP status code, latency ms).

## Incremental Sync (`historyId`) & Error Handling

Persist `SyncCheckpoint` in `sync_state` (see [dev-persistence](../dev-persistence/SKILL.md)) only **after** fetched messages are committed to SQLCipher (`transactions` / `review_items`):

1. **Initial Sync (`cp === null`)**:
   - Query `users/me/messages` with the scoped DBS sender query.
   - Fetch each matched message, parse, persist, and capture the highest `historyId` from the user profile / latest message into `next = { sourceId: 'gmail', cursor: historyId, updatedAt }`.
2. **Incremental Sync (`cp !== null`)**:
   - Call `users/me/history.list` with `startHistoryId = cp.cursor` and `historyTypes = ['messageAdded']`.
   - Collect newly added message IDs, fetch only those matching the verified DBS sender, and advance `next.cursor` to the response `historyId`.
3. **`404` Expired `historyId` Fallback**:
   - Gmail purges old `historyId` markers; `history.list` returns HTTP `404`.
   - Catch `404`, clear the stale checkpoint (`cp = null`), run a bounded full-resync query, deduplicate safely via `(source_id, source_message_id)` and `(provider_id, provider_ref)`, and store the fresh `historyId` in `next.cursor`.
4. **`401` / `403` Auth Errors -> `'auth_required'` State**:
   - Attempt silent token refresh once (`signInSilently` / `getTokens`).
   - If refresh fails or Gmail still returns `401` / `403`, transition `sync_state.status` to `'auth_required'` without wiping existing local transactions, and surface a reconnect prompt on Expense List / Settings.

## Background Sync & Time Budget (`expo-background-task`)

- Sync triggers: **app open**, **pull-to-refresh**, and **`expo-background-task`** (`BGTaskScheduler` on iOS). Gmail sync is not real-time ([ADR 0002](../../docs/adr/0002-on-device-gmail-ingestion.md)).
- Register the background task with `minimumInterval` >= 15 minutes (iOS enforces a >=15-minute floor and OS-managed opportunistic scheduling).
- Pass an `AbortController` signal enforcing a strict execution budget (e.g., 20–25 seconds) to `fetchSince(cp, signal)` and pass `signal` to every `fetch()` call so iOS never terminates the task for exceeding background wall-clock limits.
- Serialize foreground and background sync runs with an in-process mutex/lock so concurrent triggers never race on `sync_state`.

## TDD & Quality Gate

Write failing unit tests first using mocked `fetch` / fake `SourceAdapter` covering initial sync, incremental `historyId`, `404` fallback, `401`/`403` reconnect state, and `AbortSignal` cancellation ([test-driven-development](../test-driven-development/SKILL.md)). Line coverage on `src/ingestion/**` must be **100%**. Commit completed changes immediately using atomic Conventional Commits.

## Validation

- Unit tests cover initial sync, `historyId` incremental sync via `SyncCheckpoint.cursor`, `404` full-resync fallback, `401`/`403` -> `'auth_required'`, and `AbortSignal` abort behavior with `100%` line coverage on `src/ingestion/**`.
- Static check / grep confirms `gmail.readonly` is the sole Gmail OAuth scope requested and zero raw email bodies, headers, or tokens are passed to `console.*` / logger calls.
- Background task registration configures `minimumInterval >= 15` minutes and passes an `AbortSignal` budget.
- End-to-end ingestion test with a fake `SourceAdapter` passes per [test-unit-integration](../test-unit-integration/SKILL.md), and changes are committed cleanly.
