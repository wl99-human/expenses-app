import { describe, expect, it, jest } from '@jest/globals';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { App } from '../index';
import { TEST_IDS, expenseRowTestId, reviewRowTestId } from '../testIds';
import { createInMemoryAppRuntime } from './helpers/inMemoryAppRuntime';

jest.setTimeout(15_000);

describe('App 5-screen hub-and-spoke shell', () => {
  it('shows bootstrap loading state, handles bootstrap error with Retry, and routes unauthenticated users to Onboarding with zero Gmail syncs', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: false });
    runtime.setBootstrapError('Keychain locked');

    let resolveManualBoot: (() => void) | null = null;
    const originalBootstrap = runtime.bootstrap.bind(runtime);
    let callCount = 0;
    jest.spyOn(runtime, 'bootstrap').mockImplementation(async () => {
      callCount += 1;
      if (callCount === 1) {
        return originalBootstrap();
      }
      await new Promise<void>((resolve) => {
        resolveManualBoot = resolve;
      });
      return originalBootstrap();
    });

    await render(<App runtime={runtime} />);

    await waitFor(() => {
      expect(screen.getByTestId('app-bootstrap-retry-button')).toBeTruthy();
    });
    expect(runtime.syncCalls).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('app-bootstrap-retry-button'));
    expect(screen.getByTestId('app-bootstrap-loading')).toBeTruthy();
    expect(screen.getByText('Loading encrypted ledger…')).toBeTruthy();

    await act(async () => {
      resolveManualBoot?.();
    });

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.onboarding.screen)).toBeTruthy();
    });
    expect(screen.getByText(/gmail\.readonly/i)).toBeTruthy();
    expect(runtime.syncCalls).toHaveLength(0);
  });

  it('handles OAuth failure + retry on Onboarding and transitions to Expense List showing SGD 121.50, day groups, non-spend badges, and Review (1)', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: false });
    runtime.setNextConnectFailure({
      status: 'access_denied',
      message: 'Access denied. Confirm this account is an approved Gmail test user.',
    });

    await render(<App runtime={runtime} />);

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.onboarding.screen)).toBeTruthy();
    });
    expect(runtime.syncCalls).toHaveLength(0);

    await fireEvent.press(screen.getByTestId(TEST_IDS.onboarding.connectButton));

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.onboarding.errorBanner)).toBeTruthy();
    });
    expect(
      screen.getByText(
        'Access denied. Confirm this account is an approved Gmail test user.',
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.onboarding.retryButton));

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    });

    expect(screen.getByTestId(TEST_IDS.expenseList.monthLabel).props.children).toBe(
      'Dec 2026',
    );
    expect(screen.getByTestId(TEST_IDS.expenseList.monthlyTotal).props.children).toBe(
      'SGD 121.50',
    );
    expect(screen.getByText('15 Dec 2026')).toBeTruthy();
    expect(screen.getByText('14 Dec 2026')).toBeTruthy();
    expect(screen.getByText('Kopitiam Example')).toBeTruthy();
    expect(screen.getByText('Refund · Not counted in spend')).toBeTruthy();
    expect(screen.getByText('Inflow · Not counted in spend')).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.expenseList.needsReviewBadge)).toBeTruthy();
    expect(screen.getByText('Review (1)')).toBeTruthy();
  });

  it('supports month switcher (< / >), pull-to-refresh, and AppState background -> active app_open sync', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: true });
    let appStateListener: ((state: AppStateStatus) => void) | null = null;
    const removeSpy = jest.fn();
    const addListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        appStateListener = listener;
        return { remove: removeSpy };
      });

    try {
      const { unmount } = await render(<App runtime={runtime} />);

      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
      });

      await waitFor(() => {
        expect(runtime.syncCalls).toEqual([
          { trigger: 'app_open', yearMonth: '2026-12' },
        ]);
      });

      // Switch to previous month (Nov 2026) and back to Dec 2026
      await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.monthPrevButton));
      await waitFor(() => {
        expect(
          screen.getByTestId(TEST_IDS.expenseList.monthLabel).props.children,
        ).toBe('Nov 2026');
      });
      expect(
        screen.getByTestId(TEST_IDS.expenseList.monthlyTotal).props.children,
      ).toBe('SGD 32.00');
      expect(screen.getByText('FairPrice Example')).toBeTruthy();

      await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.monthNextButton));
      await waitFor(() => {
        expect(
          screen.getByTestId(TEST_IDS.expenseList.monthLabel).props.children,
        ).toBe('Dec 2026');
      });
      expect(
        screen.getByTestId(TEST_IDS.expenseList.monthlyTotal).props.children,
      ).toBe('SGD 121.50');

      // Pull-to-refresh adds Toast Box Example (SGD 6.80) -> SGD 128.30
      const sectionList = screen.getByTestId(TEST_IDS.expenseList.sectionList);
      await act(async () => {
        sectionList.props.refreshControl.props.onRefresh();
      });

      await waitFor(() => {
        expect(
          screen.getByTestId(TEST_IDS.expenseList.monthlyTotal).props.children,
        ).toBe('SGD 128.30');
      });
      expect(screen.getByText('Toast Box Example')).toBeTruthy();

      // AppState background -> active triggers app_open sync
      expect(appStateListener).not.toBeNull();
      await act(async () => {
        appStateListener?.('background');
        appStateListener?.('active');
      });

      await waitFor(() => {
        expect(runtime.syncCalls).toEqual([
          { trigger: 'app_open', yearMonth: '2026-12' },
          { trigger: 'pull_to_refresh', yearMonth: '2026-12' },
          { trigger: 'app_open', yearMonth: '2026-12' },
        ]);
      });

      await unmount();
      expect(removeSpy).toHaveBeenCalledTimes(1);
    } finally {
      addListenerSpy.mockRestore();
    }
  });

  it('edits category, remember-choice rule, note, and exclusion on Expense Detail and updates Expense List', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: true });
    runtime.setNextSaveError('Unable to save changes right now.');

    await render(<App runtime={runtime} />);

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId(expenseRowTestId('txn-e2e-3')));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseDetail.screen)).toBeTruthy();
    });

    await fireEvent.press(
      screen.getByTestId(TEST_IDS.expenseDetail.categoryOption('cat_transfers')),
    );
    await fireEvent(
      screen.getByTestId(TEST_IDS.expenseDetail.rememberSwitch),
      'valueChange',
      true,
    );
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.expenseDetail.noteInput),
      'Dinner split',
    );
    await fireEvent(
      screen.getByTestId(TEST_IDS.expenseDetail.excludeSwitch),
      'valueChange',
      true,
    );

    // First save surfaces error banner and stays on detail screen
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseDetail.saveButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseDetail.errorBanner)).toBeTruthy();
    });
    expect(screen.getByText('Unable to save changes right now.')).toBeTruthy();

    // Retry save succeeds -> returns to Expense List with reduced total (121.50 - 25.00 = 96.50)
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseDetail.saveButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    });
    expect(
      screen.getByTestId(TEST_IDS.expenseList.monthlyTotal).props.children,
    ).toBe('SGD 96.50');
    expect(screen.getByText('Excluded')).toBeTruthy();
    expect(runtime.userRules).toEqual([
      expect.objectContaining({
        pattern: 'alex lim',
        categoryId: 'cat_transfers',
        source: 'user',
      }),
    ]);
  });

  it('expands raw receipt body, resolves a review item to update Expense List total, and dismisses another to clear the badge', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: true });
    runtime.enqueuePendingReview({
      id: 'rev-e2e-2',
      sourceId: 'gmail',
      sourceMessageId: 'e2e-msg-008',
      providerId: 'dbs-paylah',
      receivedAt: '2026-12-15T11:00:00.000Z',
      subject: 'PayLah! Promotional Alert',
      bodyText: 'Ignore this non-receipt message',
      reason: 'MISSING_FIELDS',
      partialJson: null,
      status: 'pending',
      resolvedTransactionId: null,
      createdAt: '2026-12-15T11:00:00.000Z',
      updatedAt: '2026-12-15T11:00:00.000Z',
    });

    await render(<App runtime={runtime} />);

    await waitFor(() => {
      expect(screen.getByText('Review (2)')).toBeTruthy();
    });

    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.needsReviewBadge));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.needsReview.screen)).toBeTruthy();
    });

    // Expand raw receipt body
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.expandRawButton));
    expect(screen.getByTestId(TEST_IDS.needsReview.rawBodyText)).toBeTruthy();
    expect(screen.getByText(/PAYLAH-E2E-REV-006/)).toBeTruthy();

    // Fill amount & counterparty and Confirm & Save
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.needsReview.amountInput),
      '18.90',
    );
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.needsReview.counterpartyInput),
      'Cafe Example',
    );
    await fireEvent.press(
      screen.getByTestId(TEST_IDS.needsReview.categoryOption('cat_food_dining')),
    );
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));

    await waitFor(() => {
      expect(screen.getByText('Pending Items (1)')).toBeTruthy();
    });

    // Select & dismiss remaining review item
    await fireEvent.press(screen.getByTestId(reviewRowTestId('rev-e2e-2')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.dismissButton));

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.needsReview.emptyState)).toBeTruthy();
    });

    // Navigate back to Expense List -> badge is gone and total increased by SGD 18.90 (121.50 + 18.90 = 140.40)
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.backButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    });
    expect(
      screen.queryByTestId(TEST_IDS.expenseList.needsReviewBadge),
    ).toBeNull();
    expect(
      screen.getByTestId(TEST_IDS.expenseList.monthlyTotal).props.children,
    ).toBe('SGD 140.40');
    expect(screen.getByText('Cafe Example')).toBeTruthy();
  });

  it('handles Settings sync, auth_required banner -> Re-authenticate, and Disconnect & Wipe reset to Onboarding', async () => {
    const runtime = createInMemoryAppRuntime({
      initialAuthenticated: true,
      initialSyncState: {
        status: 'auth_required',
        lastErrorCode: 'AUTH_REQUIRED',
      },
    });
    runtime.setNextReauthFailure({
      status: 'cancelled',
      message: 'Gmail sign-in was cancelled.',
    });

    await render(<App runtime={runtime} />);

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.authBanner)).toBeTruthy();
    });

    await fireEvent.press(
      screen.getByTestId(TEST_IDS.expenseList.authBannerSettingsButton),
    );
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.settings.screen)).toBeTruthy();
    });

    expect(
      screen.getByTestId(TEST_IDS.settings.accountEmailText).props.children,
    ).toBe('alex.tan@example.com');
    expect(screen.getByText('Reconnect Required')).toBeTruthy();

    // Trigger Sync Now
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.syncNowButton));
    await waitFor(() => {
      expect(
        runtime.syncCalls.some((call) => call.trigger === 'manual_retry'),
      ).toBe(true);
    });

    // Re-authenticate fails first -> shows errorBanner, then succeeds
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.reauthButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.settings.errorBanner)).toBeTruthy();
    });
    expect(screen.getByText('Gmail sign-in was cancelled.')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.reauthButton));
    await waitFor(() => {
      expect(screen.queryByTestId(TEST_IDS.settings.errorBanner)).toBeNull();
    });
    expect(screen.getByText('Up to date')).toBeTruthy();

    // Disconnect & Wipe -> modal -> Confirm -> resets to Onboarding with wiped state
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.wipeButton));
    expect(screen.getByTestId(TEST_IDS.settings.wipeModal)).toBeTruthy();
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.wipeConfirmButton));

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.onboarding.screen)).toBeTruthy();
    });
    expect(runtime.wipedCount).toBe(1);
    const bootAfterWipe = await runtime.bootstrap();
    expect(bootAfterWipe.authenticated).toBe(false);
  });

  it('supports Back navigation from Expense Detail and Settings, handles Needs-Review error banner, and initializes cleanly without an explicit runtime prop', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: true });
    runtime.setNextResolveError('Unable to persist resolved receipt.');

    await render(<App runtime={runtime} />);

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    });

    // Navigate to Detail and Back without saving
    await fireEvent.press(screen.getByTestId(expenseRowTestId('txn-e2e-1')));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseDetail.screen)).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseDetail.backButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    });

    // Navigate to Settings and Back
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.settingsButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.settings.screen)).toBeTruthy();
    });
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.backButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
    });

    // Navigate to Needs-Review and observe runtime resolve error banner
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseList.needsReviewBadge));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.needsReview.screen)).toBeTruthy();
    });
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.needsReview.amountInput),
      '18.90',
    );
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.needsReview.counterpartyInput),
      'Cafe Example',
    );
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.needsReview.errorBanner)).toBeTruthy();
    });
    expect(screen.getByText('Unable to persist resolved receipt.')).toBeTruthy();

    // Default runtime prop omission routes cleanly to Onboarding when unauthenticated
    const { unmount } = await render(<App />);
    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.onboarding.screen)).toBeTruthy();
    });
    await unmount();
  });

  it('reverts activeYearMonthRef when loadMonthSnapshot fails so AppState app_open sync targets the original month', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: true });
    let appStateListener: ((state: AppStateStatus) => void) | null = null;
    const addListenerSpy = jest
      .spyOn(AppState, 'addEventListener')
      .mockImplementation((_type, listener) => {
        appStateListener = listener;
        return { remove: jest.fn() };
      });
    const loadMonthSpy = jest
      .spyOn(runtime, 'loadMonthSnapshot')
      .mockRejectedValueOnce(new Error('Ledger busy'));

    try {
      const { unmount } = await render(<App runtime={runtime} />);

      await waitFor(() => {
        expect(screen.getByTestId(TEST_IDS.expenseList.screen)).toBeTruthy();
      });
      await waitFor(() => {
        expect(runtime.syncCalls).toEqual([
          { trigger: 'app_open', yearMonth: '2026-12' },
        ]);
      });

      await fireEvent.press(
        screen.getByTestId(TEST_IDS.expenseList.monthPrevButton),
      );

      await waitFor(() => {
        expect(loadMonthSpy).toHaveBeenCalledWith('2026-11');
      });
      expect(
        screen.getByTestId(TEST_IDS.expenseList.monthLabel).props.children,
      ).toBe('Dec 2026');

      await act(async () => {
        appStateListener?.('background');
        appStateListener?.('active');
      });

      await waitFor(() => {
        expect(runtime.syncCalls).toEqual([
          { trigger: 'app_open', yearMonth: '2026-12' },
          { trigger: 'app_open', yearMonth: '2026-12' },
        ]);
      });

      await unmount();
    } finally {
      loadMonthSpy.mockRestore();
      addListenerSpy.mockRestore();
    }
  });

  it('wraps the root screen container in SafeAreaView to clear Dynamic Island and status bar insets', async () => {
    const runtime = createInMemoryAppRuntime({ initialAuthenticated: false });
    await render(<App runtime={runtime} />);

    await waitFor(() => {
      expect(screen.getByTestId(TEST_IDS.onboarding.screen)).toBeTruthy();
    });
    const rootJson = screen.toJSON();
    expect(
      Array.isArray(rootJson) ? rootJson[0]?.type : rootJson?.type,
    ).toBe('SafeAreaView');
  });
});
