# ADR-0001: Email Receipt Capture for MVP

- **Status:** Accepted
- **Date:** 2026-12-12

## Context

`expenses-app` needs an automated, low-friction way to capture DBS PayLah! transactions on iOS without requiring manual entry for every purchase or partnering with banks via open-banking aggregators. On iOS, third-party apps operate inside strict platform sandboxes that restrict cross-app notification reading, raw SMS access, and background automation triggers.

## Decision

Capture DBS PayLah! transaction alerts via **email receipts delivered to the user's Gmail inbox**, ingested via the Gmail API (`gmail.readonly`) using a pluggable `SourceAdapter` abstraction ([ADR-0006](0006-two-axis-pluggable-provider-model.md)). Future ingestion channels (iOS SMS filtering, Apple Shortcuts, or Share Sheet imports) will implement the same `SourceAdapter` contract after MVP.

## Consequences

- **Positive:**
  - Works reliably on stock iOS without jailbreaking, private entitlements, or fragile screen scraping.
  - Preserves an authoritative upstream history in Gmail so users can recover or resync without cloud backup in MVP ([ADR-0005](0005-keychain-accessibility-and-backup.md)).
  - Covers all five PayLah! `TxnKind` categories (`merchant_payment`, `bill_payment`, `transfer_sent`, `refund`, `inflow`) with rich metadata (reference ID, counterparty, timestamp, currency).
- **Negative / Trade-offs:**
  - Capture latency is **not real-time**; it depends on DBS email delivery plus foreground or `BGTaskScheduler` sync intervals (`>= 15` minutes).
  - Users must enable DBS PayLah! email alerts and use a Gmail account for MVP.

## Alternatives Rejected

1. **Reading iOS Push Notifications:** iOS provides no public API for one app to read another app's push notifications (unlike Android `NotificationListenerService`). Technically impossible on stock iOS.
2. **SMS Ingestion in MVP:** iOS restricts SMS access for third-party apps; `ILMessageFilterExtension` cannot read arbitrary historical SMS threads or store/forward unrestricted messages for personal expense tracking. Deferred as a potential future `SourceAdapter`.
3. **Apple Shortcuts / Manual Share Sheet Only:** Requires per-transaction user intervention or brittle user-configured Shortcuts automations, failing the automatic-capture requirement for MVP. Deferred as an optional supplementary `SourceAdapter`.
4. **Open-Banking / Screen-Scraping Aggregators:** Introduces third-party servers, credential-sharing risk, and recurring API costs, violating the zero-server privacy model ([ADR-0002](0002-on-device-gmail-ingestion.md)).
