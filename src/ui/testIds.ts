/** Builds a stable testID for an expense row in ExpenseListScreen. */
export function expenseRowTestId(id: string): string {
  return `expense-row-${id}`;
}

/** Builds a stable testID for a review item row in NeedsReviewScreen. */
export function reviewRowTestId(id: string): string {
  return `review-row-${id}`;
}

export const TEST_IDS = {
  onboarding: {
    screen: 'onboarding-screen',
    explainerCard: 'onboarding-explainer-card',
    connectButton: 'onboarding-connect-button',
    loadingIndicator: 'onboarding-loading-indicator',
    errorBanner: 'onboarding-error-banner',
    retryButton: 'onboarding-retry-button',
  },
  expenseList: {
    screen: 'expense-list-screen',
    monthPrevButton: 'expense-list-month-prev',
    monthLabel: 'expense-list-month-label',
    monthNextButton: 'expense-list-month-next',
    monthlyTotal: 'expense-list-monthly-total',
    settingsButton: 'expense-list-settings-button',
    needsReviewBadge: 'expense-list-needs-review-badge',
    authBanner: 'expense-list-auth-banner',
    authBannerSettingsButton: 'expense-list-auth-banner-settings-button',
    syncBanner: 'expense-list-sync-banner',
    sectionList: 'expense-list-section-list',
    emptyState: 'expense-list-empty-state',
    emptyStateSubtext: 'expense-list-empty-state-subtext',
  },
  expenseDetail: {
    screen: 'expense-detail-screen',
    backButton: 'expense-detail-back-button',
    amountText: 'expense-detail-amount',
    counterpartyText: 'expense-detail-counterparty',
    kindBadge: 'expense-detail-kind-badge',
    occurredAtText: 'expense-detail-occurred-at',
    parserVersionText: 'expense-detail-parser-version',
    categoryList: 'expense-detail-category-list',
    categoryOption: (id: string): string => `detail-category-${id}`,
    rememberSwitch: 'expense-detail-remember-switch',
    noteInput: 'expense-detail-note-input',
    excludeSwitch: 'expense-detail-exclude-switch',
    saveButton: 'expense-detail-save-button',
    errorBanner: 'expense-detail-error-banner',
  },
  needsReview: {
    screen: 'needs-review-screen',
    backButton: 'needs-review-back-button',
    list: 'needs-review-list',
    emptyState: 'needs-review-empty-state',
    expandRawButton: 'needs-review-expand-raw-button',
    rawBodyText: 'needs-review-raw-body',
    kindOption: (kind: string): string => `review-kind-${kind}`,
    amountInput: 'needs-review-amount-input',
    currencyInput: 'needs-review-currency-input',
    counterpartyInput: 'needs-review-counterparty-input',
    occurredAtInput: 'needs-review-occurred-at-input',
    categoryOption: (id: string): string => `review-category-${id}`,
    confirmButton: 'needs-review-confirm-button',
    dismissButton: 'needs-review-dismiss-button',
    errorBanner: 'needs-review-error-banner',
  },
  settings: {
    screen: 'settings-screen',
    backButton: 'settings-back-button',
    accountEmailText: 'settings-account-email',
    syncStatusBadge: 'settings-sync-status-badge',
    syncStatusMessage: 'settings-sync-status-message',
    lastSyncText: 'settings-last-sync',
    bgStatusText: 'settings-bg-status',
    syncNowButton: 'settings-sync-now-button',
    reauthButton: 'settings-reauth-button',
    wipeButton: 'settings-wipe-button',
    wipeModal: 'settings-wipe-modal',
    wipeConfirmButton: 'settings-wipe-confirm-button',
    wipeCancelButton: 'settings-wipe-cancel-button',
    errorBanner: 'settings-error-banner',
  },
} as const;
