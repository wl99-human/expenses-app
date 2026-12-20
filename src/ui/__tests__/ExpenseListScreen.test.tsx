import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { CategoryRow, TransactionRow } from '../../persistence';
import { ExpenseListScreen } from '../screens/ExpenseListScreen';
import { TEST_IDS, expenseRowTestId } from '../testIds';
import type { ExpenseListSnapshot } from '../types';

const SAMPLE_CATEGORIES: readonly CategoryRow[] = [
  {
    id: 'cat_food_dining',
    name: 'Food & Dining',
    icon: null,
    color: '#EA580C',
    isSystem: true,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'cat_transport',
    name: 'Transport',
    icon: null,
    color: '#0284C7',
    isSystem: true,
    sortOrder: 2,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'cat_uncategorized',
    name: 'Uncategorized',
    icon: null,
    color: '#64748B',
    isSystem: true,
    sortOrder: 99,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
];

function makeTxn(
  overrides: Partial<TransactionRow> & { readonly id: string; readonly occurredAt: string },
): TransactionRow {
  return {
    sourceId: 'gmail',
    sourceMessageId: `msg-${overrides.id}`,
    providerId: 'dbs-paylah',
    providerRef: `REF-${overrides.id}`,
    kind: 'merchant_payment',
    amountMinor: 1250,
    currency: 'SGD',
    counterparty: 'Kopitiam Example',
    parserVersion: 'dbs-paylah@1.0.0',
    countsTowardSpend: true,
    isExcluded: false,
    categoryId: 'cat_food_dining',
    note: null,
    createdAt: overrides.occurredAt,
    updatedAt: overrides.occurredAt,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<ExpenseListSnapshot> = {}): ExpenseListSnapshot {
  return {
    yearMonth: '2026-12',
    currency: 'SGD',
    monthlyTotalMinor: 3750,
    transactions: [
      makeTxn({
        id: 'txn-1',
        occurredAt: '2026-12-15T04:00:00.000Z', // 15 Dec 2026, 12:00 SGT
        amountMinor: 1250,
        counterparty: 'Kopitiam Example',
        categoryId: 'cat_food_dining',
      }),
      makeTxn({
        id: 'txn-2',
        occurredAt: '2026-12-14T16:30:00.000Z', // 15 Dec 2026, 00:30 SGT
        amountMinor: 2500,
        counterparty: 'Grab Example',
        categoryId: 'cat_transport',
        isExcluded: true,
      }),
      makeTxn({
        id: 'txn-3',
        occurredAt: '2026-12-14T02:15:00.000Z', // 14 Dec 2026, 10:15 SGT
        kind: 'refund',
        countsTowardSpend: false,
        amountMinor: 800,
        counterparty: 'Merchant Refund Example',
        categoryId: null,
      }),
    ],
    categories: SAMPLE_CATEGORIES,
    pendingReviewCount: 2,
    syncStatus: {
      sourceId: 'gmail',
      status: 'idle',
      lastSyncAt: '2026-12-15T05:00:00.000Z',
      lastSuccessAt: '2026-12-15T05:00:00.000Z',
      hasCheckpoint: true,
      needsReconnect: false,
      canRetry: true,
      sanitizedErrorCode: null,
      userMessage: 'Up to date.',
      backgroundAvailability: 'available',
    },
    ...overrides,
  };
}

function makeHandlers() {
  return {
    onPrevMonth: jest.fn(),
    onNextMonth: jest.fn(),
    onRefresh: jest.fn(),
    onSelectTransaction: jest.fn(),
    onOpenNeedsReview: jest.fn(),
    onOpenSettings: jest.fn(),
  };
}

describe('ExpenseListScreen', () => {
  it('renders monthly total, month switcher, header actions, day-grouped rows, and badges', async () => {
    const handlers = makeHandlers();
    const snapshot = makeSnapshot();

    await render(
      <ExpenseListScreen
        snapshot={snapshot}
        isSyncing={false}
        {...handlers}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.expenseList.monthLabel).props.children).toBe(
      'Dec 2026',
    );
    const totalEl = screen.getByTestId(TEST_IDS.expenseList.monthlyTotal);
    expect(totalEl.props.children).toBe('SGD 37.50');
    expect(totalEl.props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fontVariant: ['tabular-nums'] }),
      ]),
    );

    // Header actions
    const reviewBadge = screen.getByTestId(TEST_IDS.expenseList.needsReviewBadge);
    expect(screen.getByText('Review (2)')).toBeTruthy();
    await fireEvent.press(reviewBadge);
    expect(handlers.onOpenNeedsReview).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.settingsButton));
    expect(handlers.onOpenSettings).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.monthPrevButton));
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.monthNextButton));
    expect(handlers.onPrevMonth).toHaveBeenCalledTimes(1);
    expect(handlers.onNextMonth).toHaveBeenCalledTimes(1);

    // Auth & sync banners hidden when healthy & idle
    expect(screen.queryByTestId(TEST_IDS.expenseList.authBanner)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.expenseList.syncBanner)).toBeNull();

    // SectionList + SGT day headers + rows
    expect(screen.getByTestId(TEST_IDS.expenseList.sectionList)).toBeTruthy();
    expect(screen.getByText('15 Dec 2026')).toBeTruthy();
    expect(screen.getByText('14 Dec 2026')).toBeTruthy();

    expect(screen.getByText('Kopitiam Example')).toBeTruthy();
    expect(screen.getByText('Food & Dining')).toBeTruthy();
    expect(screen.getByText('15 Dec 2026, 12:00 SGT')).toBeTruthy();
    expect(screen.getByText('SGD 12.50')).toBeTruthy();

    // Excluded row shows Excluded badge and line-through style
    expect(screen.getByText('Excluded')).toBeTruthy();
    const excludedAmount = screen.getByText('SGD 25.00');
    expect(excludedAmount.props.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ textDecorationLine: 'line-through' }),
      ]),
    );

    // Non-spend row shows Refund kind label and Not counted in spend badge
    expect(screen.getByText('Refund · Not counted in spend')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(expenseRowTestId('txn-1')));
    expect(handlers.onSelectTransaction).toHaveBeenCalledWith('txn-1');
  });

  it('hides Needs Review badge when pendingReviewCount is 0 and shows auth/sync banners when active', async () => {
    const handlers = makeHandlers();
    const snapshot = makeSnapshot({
      pendingReviewCount: 0,
      syncStatus: {
        sourceId: 'gmail',
        status: 'auth_required',
        lastSyncAt: '2026-12-15T05:00:00.000Z',
        lastSuccessAt: '2026-12-15T05:00:00.000Z',
        hasCheckpoint: true,
        needsReconnect: true,
        canRetry: true,
        sanitizedErrorCode: 'AUTH_REQUIRED',
        userMessage: 'Reconnect Gmail in Settings to resume receipt sync.',
        backgroundAvailability: 'available',
      },
    });

    await render(
      <ExpenseListScreen
        snapshot={snapshot}
        isSyncing={true}
        {...handlers}
      />,
    );

    expect(screen.queryByTestId(TEST_IDS.expenseList.needsReviewBadge)).toBeNull();
    expect(screen.getByTestId(TEST_IDS.expenseList.authBanner)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.expenseList.syncBanner)).toBeTruthy();

    await fireEvent.press(
      screen.getByTestId(TEST_IDS.expenseList.authBannerSettingsButton),
    );
    expect(handlers.onOpenSettings).toHaveBeenCalledTimes(1);

    const sectionList = screen.getByTestId(TEST_IDS.expenseList.sectionList);
    const refreshControl = sectionList.props.refreshControl;
    expect(refreshControl.props.refreshing).toBe(true);
    refreshControl.props.onRefresh();
    expect(handlers.onRefresh).toHaveBeenCalledTimes(1);
  });

  it('renders distinct empty states for initial sync vs empty completed month', async () => {
    const handlers = makeHandlers();

    const initialSyncSnapshot = makeSnapshot({
      transactions: [],
      monthlyTotalMinor: 0,
      syncStatus: {
        sourceId: 'gmail',
        status: 'syncing',
        lastSyncAt: null,
        lastSuccessAt: null,
        hasCheckpoint: false,
        needsReconnect: false,
        canRetry: false,
        sanitizedErrorCode: null,
        userMessage: 'Syncing PayLah! receipts on device…',
        backgroundAvailability: 'unknown',
      },
    });

    const { rerender } = await render(
      <ExpenseListScreen
        snapshot={initialSyncSnapshot}
        isSyncing={true}
        {...handlers}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.expenseList.emptyState)).toBeTruthy();
    expect(
      screen.getByTestId(TEST_IDS.expenseList.emptyStateSubtext).props.children,
    ).toMatch(/Syncing initial receipts/);

    const completedEmptySnapshot = makeSnapshot({
      transactions: [],
      monthlyTotalMinor: 0,
    });

    await rerender(
      <ExpenseListScreen
        snapshot={completedEmptySnapshot}
        isSyncing={false}
        {...handlers}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.expenseList.emptyState)).toBeTruthy();
    expect(
      screen.getByTestId(TEST_IDS.expenseList.emptyStateSubtext).props.children,
    ).toMatch(/No PayLah! receipts found for Dec 2026/);
  });

  it('renders empty completed-month copy when lastSuccessAt is null and status is error or auth_required', async () => {
    const handlers = makeHandlers();

    const errorEmptySnapshot = makeSnapshot({
      transactions: [],
      monthlyTotalMinor: 0,
      syncStatus: {
        sourceId: 'gmail',
        status: 'error',
        lastSyncAt: '2026-12-15T05:00:00.000Z',
        lastSuccessAt: null,
        hasCheckpoint: false,
        needsReconnect: false,
        canRetry: true,
        sanitizedErrorCode: 'NETWORK_OFFLINE',
        userMessage: 'Sync failed. Pull down to retry.',
        backgroundAvailability: 'unknown',
      },
    });

    const { rerender } = await render(
      <ExpenseListScreen
        snapshot={errorEmptySnapshot}
        isSyncing={false}
        {...handlers}
      />,
    );

    expect(screen.getByText('No receipts')).toBeTruthy();
    expect(
      screen.getByTestId(TEST_IDS.expenseList.emptyStateSubtext).props.children,
    ).toMatch(/No PayLah! receipts found for Dec 2026/);

    const authRequiredEmptySnapshot = makeSnapshot({
      transactions: [],
      monthlyTotalMinor: 0,
      syncStatus: {
        sourceId: 'gmail',
        status: 'auth_required',
        lastSyncAt: '2026-12-15T05:00:00.000Z',
        lastSuccessAt: null,
        hasCheckpoint: false,
        needsReconnect: true,
        canRetry: true,
        sanitizedErrorCode: 'AUTH_REQUIRED',
        userMessage: 'Reconnect Gmail in Settings to resume receipt sync.',
        backgroundAvailability: 'unknown',
      },
    });

    await rerender(
      <ExpenseListScreen
        snapshot={authRequiredEmptySnapshot}
        isSyncing={false}
        {...handlers}
      />,
    );

    expect(screen.getByText('No receipts')).toBeTruthy();
    expect(
      screen.getByTestId(TEST_IDS.expenseList.emptyStateSubtext).props.children,
    ).toMatch(/No PayLah! receipts found for Dec 2026/);
    expect(screen.getByTestId(TEST_IDS.expenseList.authBanner)).toBeTruthy();
  });
});
