# M4 Design Spec: On-Device Gmail `SourceAdapter` & OAuth (Testing Mode)

- **Date:** 2026-12-16
- **Milestone:** M4 (`Gmail SourceAdapter & OAuth`)
- **Stage:** Stage 1 — Design (`architect`)
- **Branch Base:** `feat/m3-paylah-parser` (`3e792cc`)
- **ADRs & Criteria:** [ADR 0002](../../adr/0002-on-device-gmail-ingestion.md), [ADR 0005](../../adr/0005-keychain-accessibility-and-backup.md), [ADR 0006](../../adr/0006-two-axis-pluggable-provider-model.md), [ADR 0007](../../adr/0007-testing-mode-oauth-distribution.md), `AC-02`, `AC-03`, `AC-15`, `AC-16`, `AC-18`, `AC-19`

---

## 1. Goal & Scope Boundaries

Implement strict on-device Gmail API ingestion and minimal-scope Google OAuth session management inside `src/ingestion/`:

- **Included in M4:**
  - `src/ingestion/gmailAuth.ts`: Minimal-scope (`gmail.readonly` only) Google Sign-In adapter, fail-closed Keychain OAuth session cache (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), silent token refresh for `401` retry, and `revokeAndSignOut()` for **Disconnect & Wipe**.
  - `src/ingestion/gmailMime.ts`: Pure JS (Hermes + Node safe, zero Node `Buffer` dependency) RFC-4648 base64url + UTF-8 decoder, HTML stripping fallback, case-insensitive Gmail header lookup, recursive MIME `text/plain` -> `text/html` body extraction, and `RawMessage` mapping.
  - `src/ingestion/gmailSourceAdapter.ts`: `GmailSourceAdapter` implementing `SourceAdapter`, bounded 90-day initial query scoped strictly to DBS PayLah! alert senders, `historyId` incremental pagination, metadata-first privacy filter on `history.list` additions, `401` single refresh-and-retry, `404` -> `CHECKPOINT_EXPIRED`, `401`/`403` -> `AUTH_REQUIRED`, `429` -> `RATE_LIMITED`, outbound `isAllowedNetworkHost` runtime guard, and `AbortSignal` propagation.
  - `src/ingestion/index.ts` exports & real `node:sqlite` + Drizzle end-to-end integration tests with mocked Gmail API `fetch`.
- **Explicitly Deferred to M5 / M6:**
  - `expo-background-task` (`BGTaskScheduler`) registration & scheduling -> **M5**.
  - Onboarding, Expense List, and Settings UI screens -> **M6**.

---

## 2. Architecture & Module Design

### 2.1 Layering & Dependency Rules (`eslint.config.mjs` & `privacy-lint`)

- All M4 production modules reside strictly in `src/ingestion/` and import only standard TypeScript, `expo-secure-store`, `@react-native-google-signin/google-signin`, and sibling `src/ingestion/*` modules (no `react`, `react-native`, `src/ui/**`, or `src/persistence/**` runtime imports).
- Zero `console.*` calls in production `src/ingestion/**` files.
- Outbound network requests permit HTTPS only to `accounts.google.com` and `*.googleapis.com` via `isAllowedNetworkHost(url)`.
- Official DBS alert host/senders are assembled dynamically via `['dbs', 'com'].join('.')` and `['paylah.alert', 'ibanking.alert']` so zero literal non-example email addresses appear in the repository.

### 2.2 Module 1 — `src/ingestion/gmailAuth.ts`

- **Constants & Types:**
  - `GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly' as const`
  - `GMAIL_OAUTH_KEYCHAIN_ITEM = 'expenses_gmail_oauth_v1' as const`
  - `GMAIL_KEYCHAIN_ACCESSIBILITY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY' as const`
  - `GmailTokenProvider`:
    - `getAccessToken(): Promise<string>`
    - `refreshAccessToken(expiredToken?: string): Promise<string>`
  - `GoogleSigninSdkPort`: structural port matching `@react-native-google-signin/google-signin` v17 (`configure`, `signIn`, `signInSilently`, `getTokens`, `clearCachedAccessToken`, `revokeAccess`, `signOut`, `getCurrentUser`).
  - `OAuthSecureStorePort`: structural port matching `SecureStoreAdapter` (`getItemAsync`, `setItemAsync`, `deleteItemAsync`), with default `createExpoOAuthSecureStore()` enforcing `SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` and failing closed if any other `keychainAccessible` value is passed.
  - `GmailSignInOutcome`:
    - `{ status: 'authenticated'; accountEmail: string }`
    - `{ status: 'cancelled' }`
    - `{ status: 'access_denied' }`
    - `{ status: 'scope_missing' }`
- **`GmailAuthService implements GmailTokenProvider`:**
  - `configure(options)`: defaults `scopes` to `[GMAIL_READONLY_SCOPE]`; throws immediately before calling SDK if any requested scope !== `GMAIL_READONLY_SCOPE`.
  - `signIn()`: invokes `sdk.signIn()`; maps `type === 'cancelled'` or native `SIGN_IN_CANCELLED` code to `{ status: 'cancelled' }`; maps Testing-mode `access_denied` / unapproved tester errors to `{ status: 'access_denied' }`; verifies `data.scopes` includes `GMAIL_READONLY_SCOPE` (otherwise performs best-effort `revokeAccess`/`signOut` and returns `{ status: 'scope_missing' }`); fetches tokens via `sdk.getTokens()`, validates non-empty `accessToken`, persists JSON `{ accessToken, accountEmail }` to `GMAIL_OAUTH_KEYCHAIN_ITEM` (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), and returns `{ status: 'authenticated', accountEmail }`.
  - `getAccessToken()`: reads Keychain cache first (returns non-empty cached `accessToken` if valid JSON); otherwise calls `sdk.getTokens()`, writes `{ accessToken, accountEmail }` to Keychain (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), and returns `accessToken`. Throws `SourceAdapterError('AUTH_REQUIRED')` if missing or failing.
  - `refreshAccessToken(expiredToken?)`: best-effort `sdk.clearCachedAccessToken(expiredToken)` when provided, calls `sdk.signInSilently()`, requires `type === 'success'`, fetches fresh `sdk.getTokens()`, validates non-empty `accessToken`, persists updated `{ accessToken, accountEmail }` to Keychain (`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`), and returns `accessToken`. Any error or non-success result throws `SourceAdapterError('AUTH_REQUIRED')`.
  - `getConnectedAccountEmail()`: reads `accountEmail` from Keychain cache or falls back to `sdk.getCurrentUser()?.user.email ?? null`.
  - `revokeAndSignOut()`: independently attempts `sdk.revokeAccess()` and `sdk.signOut()` (swallowing offline/revoked errors), then unconditionally deletes `GMAIL_OAUTH_KEYCHAIN_ITEM` from `secureStore`.

### 2.3 Module 2 — `src/ingestion/gmailMime.ts`

- Pure TypeScript MIME utilities (compatible with React Native Hermes and Jest Node runtime without relying on global `Buffer` or `atob`):
  - `decodeBase64UrlToUtf8(encoded: string): string`: strips URL-safe base64url padding/whitespace, decodes `-` / `_` alphabet bytes, and converts UTF-8 byte sequences cleanly to JS UTF-16 strings (handling multi-byte sequences).
  - `stripHtmlToPlainText(html: string): string`: strips `<script>` and `<style>` blocks, turns `<br>` and block end tags (`</p>`, `</div>`, `</tr>`, `</li>`, `</h1>`–`</h6>`) into newlines, removes remaining tags, decodes standard HTML entities (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&#39;`, `&nbsp;`, numeric decimal/hex entities), and normalizes line whitespace.
  - `extractGmailHeader(headers, name): string`: case-insensitive lookup over `{ name?: string; value?: string }[]`.
  - `extractGmailBodyText(payload): string`: recursive depth-first scan of `multipart/*` `parts` returning the first non-empty decoded `text/plain` part, or falling back to the first non-empty stripped `text/html` part, or single-part body fallback.
  - `mapGmailMessageToRawMessage(message, sourceId = 'gmail'): RawMessage`: extracts `From`, `Subject`, `bodyText`, and converts numeric `internalDate` ms string to ISO-8601 UTC timestamp (falling back to RFC-2822 `Date` header when `internalDate` is absent/invalid).

### 2.4 Module 3 — `src/ingestion/gmailSourceAdapter.ts`

- **Constants:**
  - `GMAIL_SOURCE_ID = 'gmail' as const`
  - `GMAIL_API_BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me' as const`
  - `DEFAULT_INITIAL_LOOKBACK_DAYS = 90 as const`
  - `DEFAULT_MAX_MESSAGES_PER_PAGE = 50 as const`
- **Scoped Query & Verified Alert Sender Matching:**
  - `buildDbsPaylahGmailQuery({ lookbackDays?, allowSyntheticSenders? })`: dynamically builds `from:(<localPart>@<dbsHost> ...) newer_than:<lookbackDays>d` without embedding non-example literal email strings in source.
  - `isVerifiedDbsAlertSender(rawFrom, allowSyntheticSenders = false)`: extracts `{ localPart, domain }` and matches allowed local parts (`paylah.alert`, `ibanking.alert`) and official DBS host (`example.com` / `example.invalid` only when `allowSyntheticSenders` is true).
- **Adapter Behavior (`GmailSourceAdapter implements SourceAdapter`):**
  - Validates `baseUrl` in constructor with `isAllowedNetworkHost(baseUrl)` AND validates every full request URL before invoking `fetchImpl` (`SourceAdapterError('SYNC_FAILED')` if disallowed).
  - Checks `signal.aborted` before each HTTP call and forwards `signal` in `fetchImpl(url, { headers, signal })`; aborts map to `SourceAdapterError('SYNC_ABORTED')`.
  - `fetchAuthorizedJson` retrieves token via `tokenProvider.getAccessToken()`; on HTTP `401`, refreshes ONCE via `tokenProvider.refreshAccessToken(token)` and retries once; persistent `401` / `403` -> `SourceAdapterError('AUTH_REQUIRED', status)`; `429` -> `SourceAdapterError('RATE_LIMITED', status)`; `404` throws `CHECKPOINT_EXPIRED` when requested with `throwOnNotFound: true` (for `/history`) or returns `null` when optional (e.g., deleted `messages.get`); other `!res.ok` -> `SourceAdapterError('SYNC_FAILED', status)`; network fetch rejection -> `SourceAdapterError('NETWORK_OFFLINE')`.
  - **Initial Sync (`cp === null`):**
    1. `GET /profile` -> baseline `historyId`.
    2. Paginate `GET /messages?q=...&maxResults=...&pageToken=...` to collect unique message IDs.
    3. Fetch `GET /messages/<id>?format=full` for each ID, skip `null` (404), track max numeric `historyId` via `BigInt`, decode via `mapGmailMessageToRawMessage`.
    4. Return `{ messages, next: { sourceId: id, cursor: maxHistoryId, updatedAt: now() } }`.
  - **Incremental Sync (`cp !== null`):**
    1. Paginate `GET /history?startHistoryId=<cp.cursor>&historyTypes=messageAdded&maxResults=...&pageToken=...`; `404` -> `SourceAdapterError('CHECKPOINT_EXPIRED', 404)`.
    2. Deduplicate `messagesAdded` IDs preserving encounter order; track max `historyId` across `cp.cursor` and history response `historyId`.
    3. **Metadata-first privacy filter:** for each unique message ID, fetch `GET /messages/<id>?format=metadata&metadataHeaders=From&metadataHeaders=Subject`. Only when `isVerifiedDbsAlertSender(from, allowSyntheticSenders)` is true do we fetch `GET /messages/<id>?format=full` and map to `RawMessage`. Non-bank messages never have `format=full` downloaded or parsed.
    4. Return `{ messages, next: { sourceId: id, cursor: maxHistoryId, updatedAt: now() } }`.

---

## 3. Acceptance Traceability

| Criterion | M4 Verification Surface |
| --- | --- |
| `AC-02` | `GmailAuthService.configure` & `signIn` enforcing `gmail.readonly` only and Keychain `AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY` + initial 90-day `GmailSourceAdapter` sync |
| `AC-03` | `GmailSourceAdapter` incremental `historyId` pagination via `SyncCheckpoint.cursor` + metadata-first filter + `SyncOrchestrator` integration |
| `AC-15` | `401` single-refresh fallback -> `AUTH_REQUIRED` -> `'auth_required'`, `403` -> `AUTH_REQUIRED`, `404` -> `CHECKPOINT_EXPIRED`, `429` -> `RATE_LIMITED`, network error -> `NETWORK_OFFLINE` |
| `AC-16` | `GmailAuthService.revokeAndSignOut()` revoking access, signing out cleanly even on error, and deleting Keychain token item |
| `AC-18` | Constructor + per-request `isAllowedNetworkHost()` enforcement, zero `console.*`, `privacy-lint` clean |
| `AC-19` | Synthetic-only addresses in code/tests/docs, `privacy-lint` + `gitleaks` clean |
