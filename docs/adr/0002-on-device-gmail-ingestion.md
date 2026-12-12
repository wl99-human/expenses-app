# ADR-0002: On-Device Gmail Ingestion (Zero Backend)

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

Processing personal bank emails involves sensitive financial metadata (merchants, amounts, timestamps, and reference IDs). Hosting a backend server or webhook processor introduces operational cost, breach liability, third-party data custody, and Google OAuth security verification hurdles.

## Decision

Perform **100% of Gmail API fetching, PayLah! email parsing, auto-categorization, and transaction storage strictly on-device**:
- Authenticate directly from the iOS app to `https://accounts.google.com` using native Google Sign-In requesting only the `https://www.googleapis.com/auth/gmail.readonly` scope.
- Fetch messages directly from `https://www.googleapis.com` using incremental `historyId` sync (with bounded full-resync fallback on HTTP `404`).
- Sync on app open, user pull-to-refresh, and `expo-background-task` (`BGTaskScheduler`).
- Enforce an outbound network allowlist of `*.googleapis.com` and `accounts.google.com` only, with **zero analytics or crash-reporting SDKs**.

## Consequences

- **Positive:**
  - Eliminates server hosting, backend secrets, and server-side financial data breaches.
  - Minimizes privacy attack surface (see [Privacy & Threat Model](../privacy.md)).
  - Keeps user financial records exclusively under user device control with instant **Disconnect & Wipe**.
- **Negative / Trade-offs:**
  - Sync cannot run via server push webhooks; background freshness is governed by iOS `BGTaskScheduler` (`>= 15` minute minimum interval and OS heuristics).
  - Parser updates require an app update rather than a hot server-side regex deploy (mitigated by `parserVersion` and the **Needs-Review Queue**).

## Alternatives Rejected

1. **Backend Proxy / Cloud Sync Worker:** Storing OAuth refresh tokens or forwarding PayLah! emails through a custom server breaks the zero-custody privacy promise, requires server infrastructure, and triggers full CASA audit scope for production OAuth verification.
2. **Pub/Sub Push via Gmail `watch()`:** Requires a publicly reachable HTTPS endpoint and server-side token storage, which conflicts with the zero-backend design.
3. **Broader Gmail Scopes (`gmail.modify` or full mail access):** Violates least privilege; the app never modifies, labels, sends, or deletes emails.
