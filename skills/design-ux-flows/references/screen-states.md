# MVP Screen States & Edge-Case Checklist

Use this checklist when designing or verifying UI components across the five MVP screens.

## 1. Onboarding Screen
- **Default:** Privacy explainer bullet points (on-device parsing, `gmail.readonly` only, zero server/analytics) + "Connect Gmail" CTA.
- **Loading:** OAuth handoff in progress; button disabled with spinner.
- **Error:** User cancelled OAuth, Testing-mode access denied, or network offline -> inline retryable banner without technical stack traces.
- **Transition:** On OAuth success + SQLCipher DB initialization -> navigate to **Expense List** and trigger initial sync.

## 2. Expense List Screen
- **Populated:** Sticky/header monthly total (`SGD` formatted from `amount_minor`), month switcher, day-grouped `SectionList`/`FlashList`, Needs-Review badge count (if `pending > 0`), and Settings button.
- **Spend vs. Non-Spend Badges:**
  - `merchant_payment` / `bill_payment` / `transfer_sent` (`is_excluded = false`): counted in daily & monthly totals.
  - `refund` / `inflow`: badge indicating "Not counted in spend" (`counts_toward_spend = false`).
  - Excluded spend item (`is_excluded = true`): muted/strikethrough styling with "Excluded" indicator.
- **Loading / Syncing:** Non-blocking top sync indicator or pull-to-refresh spinner.
- **Empty:** Clear message distinguishing "Syncing initial receipts..." vs "No PayLah! receipts found for this month" + pull-to-refresh hint.
- **Auth-Expired (`401`/`403`):** Persistent top banner linking to **Settings** -> **Re-authenticate**.

## 3. Expense Detail Screen
- **Populated:** Formatted amount, counterparty, `TxnKind`, local formatted `occurredAt`, `parserVersion` metadata, category selector, **"Remember my choice"** toggle (defaults off; when enabled on category change, creates/updates a `user` rule in `category_rules`), note input, and **Exclude from totals** switch (`is_excluded`).
- **Validation:** Save edits transactionally in SQLCipher; total on **Expense List** updates immediately on back navigation.

## 4. Needs-Review Inbox Screen
- **Populated:** Pending `review_items` ordered newest-first; shows email subject, `receivedAt`, parser `reason`, prefilled `partial` fields, and expandable sanitized receipt text.
- **Resolution Form:** Allows completing/correcting amount (converted to `amount_minor`), currency, `TxnKind`, counterparty, and timestamp -> **Confirm & Save** inserts into `transactions` and sets `review_items.status = 'resolved'`.
- **Dismiss:** Marks `review_items.status = 'dismissed'` so the same `source_message_id` is not re-queued on next sync.
- **Empty:** "All receipts reviewed" confirmation state.

## 5. Settings Screen
- **Populated:** Sync status (`idle` / `syncing` / `error` / `auth_required`), `last_success_at`, background sync explainer (`>= 15m` OS-scheduled), **Sync Now** button, **Re-authenticate** button (when needed), and **Disconnect & Wipe** button.
- **Disconnect & Wipe Confirmation:** Modal requiring explicit user confirmation explaining that local transactions, notes, and category overrides will be permanently deleted (Gmail emails remain untouched).
- **Wipe Execution:** Revoke OAuth grant -> clear Google session -> close & delete SQLCipher DB + WAL/SHM -> clear Keychain items -> reset navigation stack to **Onboarding**.
