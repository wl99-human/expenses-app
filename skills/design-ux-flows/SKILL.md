---
name: design-ux-flows
description: Guides designing and reviewing the five MVP iOS UX screens, state transitions, and privacy copy for expenses-app. Use when planning, modifying, or reviewing UI flows in Stage 1 (Design) or Stage 2 (UI implementation).
---

# Design UX Flows

Designs user journeys, screen states, and acceptance-aligned interactions for the **five MVP screens** without leaking scope into backlog features (such as manual entry or custom category creation).

## Canonical References
- [System Architecture](../../docs/architecture.md#6-mvp-ux-screen-flows-5-screens)
- [Acceptance Criteria](../../docs/acceptance-criteria.md)
- [Privacy & Threat Model](../../docs/privacy.md)
- [Plan & Scope Boundaries](../../docs/PLAN.md)
- [Screen States Checklist](references/screen-states.md)

## MVP Screen Scope (Strictly 5 Screens)

1. **Onboarding:** Explains on-device ingestion (`gmail.readonly`, zero servers, Testing mode) and triggers Google Sign-In.
2. **Expense List:** Displays the active month's spend total (`counts_toward_spend = true` and `is_excluded = false`), month selector, day-grouped transactions, Needs-Review badge, and pull-to-refresh.
3. **Expense Detail:** Shows formatted minor-unit amount, counterparty, `TxnKind` badge, timestamp, category picker with **"Remember my choice"** toggle (upserts `category_rules`), note editor, and **Exclude from totals** toggle (`is_excluded`).
4. **Needs-Review Inbox:** Lists `pending` `review_items` with parse failure `reason`, extracted `partial` fields, and actions to **Confirm & Save** (creating a `transactions` row and marking `resolved`) or **Dismiss**.
5. **Settings:** Displays last sync timestamp, sync health/error banner, **Sync Now**, **Re-authenticate** (`401`/`403` recovery), and **Disconnect & Wipe** with destructive confirmation.

## Design Rules

- **Non-spend clarity:** `refund` and `inflow` rows appear in the **Expense List** visually distinct from spend items and clearly labeled as excluded from totals (`counts_toward_spend = false`).
- **Every screen covers 4 states:** Loading, Populated, Empty, and Error/Auth-Expired (`401`/`403` -> deep-link to Settings re-auth). See [Screen States Checklist](references/screen-states.md).
- **No PII in UI error banners or logs:** Surface sanitized error codes and actionable user guidance (e.g., "Reconnect Gmail"), never raw OAuth tokens or email bodies.
- **No scope creep:** Defer manual expense creation, custom category creation, and encrypted export/import to the Future Backlog in [Plan](../../docs/PLAN.md).
- **Immediate atomic commit:** Commit approved design updates immediately using Conventional Commits.

## Validation

1. Verify every flow in the design covers only the 5 MVP screens and maps to `AC-01`..`AC-20` in [Acceptance Criteria](../../docs/acceptance-criteria.md).
2. Confirm every screen specifies Loading, Populated, Empty, and Error/Auth-Expired states in [Screen States Checklist](references/screen-states.md).
3. Confirm `refund`, `inflow`, and `is_excluded = true` items are visually distinguished and excluded from monthly/daily spend totals.
4. Confirm Disconnect & Wipe includes explicit confirmation and returns directly to **Onboarding**.
