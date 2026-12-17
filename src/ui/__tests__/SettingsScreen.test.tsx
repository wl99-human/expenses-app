import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { SyncStatusSummary } from '../../ingestion';
import { formatSgtDateTime } from '../formatters';
import { SettingsScreen } from '../screens/SettingsScreen';
import { TEST_IDS } from '../testIds';

function makeSyncStatus(
  overrides: Partial<SyncStatusSummary> = {},
): SyncStatusSummary {
  return {
    sourceId: 'gmail',
    status: 'idle',
    lastSyncAt: '2026-12-15T06:30:00.000Z',
    lastSuccessAt: '2026-12-15T06:30:00.000Z',
    hasCheckpoint: true,
    needsReconnect: false,
    canRetry: true,
    sanitizedErrorCode: null,
    userMessage: 'Up to date.',
    backgroundAvailability: 'available',
    ...overrides,
  };
}

describe('SettingsScreen', () => {
  it('displays account email, sync health card, SGT last sync time, and background >= 15 min explainer', async () => {
    const onBack = jest.fn();
    const syncStatus = makeSyncStatus();

    await render(
      <SettingsScreen
        accountEmail="alex.tan@example.com"
        syncStatus={syncStatus}
        isBusy={false}
        errorMessage={null}
        onBack={onBack}
        onSyncNow={jest.fn()}
        onReauthenticate={jest.fn()}
        onDisconnectAndWipe={jest.fn()}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.settings.screen)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.settings.accountEmailText)).toBeTruthy();
    expect(screen.getByText('alex.tan@example.com')).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.settings.syncStatusBadge)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.settings.syncStatusMessage)).toBeTruthy();
    expect(screen.getByText('Up to date.')).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.settings.lastSyncText)).toBeTruthy();
    expect(
      screen.getByText(
        `Last successful sync: ${formatSgtDateTime(syncStatus.lastSuccessAt)}`,
      ),
    ).toBeTruthy();
    const bgStatus = screen.getByTestId(TEST_IDS.settings.bgStatusText);
    expect(bgStatus).toBeTruthy();
    expect(screen.getByText(/15 min/)).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.settings.errorBanner)).toBeNull();

    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.backButton));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('displays fallback account copy, restricted background state, and inline error banner', async () => {
    await render(
      <SettingsScreen
        accountEmail={null}
        syncStatus={makeSyncStatus({
          status: 'error',
          lastSuccessAt: null,
          sanitizedErrorCode: 'RATE_LIMITED',
          userMessage: 'Gmail rate limit reached. Please retry shortly.',
          backgroundAvailability: 'restricted',
        })}
        isBusy={false}
        errorMessage="Unable to complete request right now."
        onBack={jest.fn()}
        onSyncNow={jest.fn()}
        onReauthenticate={jest.fn()}
        onDisconnectAndWipe={jest.fn()}
      />,
    );

    expect(screen.getByText('Not connected')).toBeTruthy();
    expect(screen.getByText('Last successful sync: Never')).toBeTruthy();
    expect(screen.getByText('Gmail rate limit reached. Please retry shortly.')).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.settings.errorBanner)).toBeTruthy();
    expect(screen.getByText('Unable to complete request right now.')).toBeTruthy();
    expect(screen.getByText(/Restricted/i)).toBeTruthy();
  });

  it('handles Sync Now and Re-authenticate actions and disables buttons appropriately', async () => {
    const onSyncNow = jest.fn();
    const onReauthenticate = jest.fn();

    const { rerender } = await render(
      <SettingsScreen
        accountEmail="alex.tan@example.com"
        syncStatus={makeSyncStatus({
          status: 'auth_required',
          needsReconnect: true,
          canRetry: true,
          sanitizedErrorCode: 'AUTH_REQUIRED',
          userMessage: 'Reconnect Gmail in Settings to resume receipt sync.',
        })}
        isBusy={false}
        errorMessage={null}
        onBack={jest.fn()}
        onSyncNow={onSyncNow}
        onReauthenticate={onReauthenticate}
        onDisconnectAndWipe={jest.fn()}
      />,
    );

    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.syncNowButton));
    expect(onSyncNow).toHaveBeenCalledTimes(1);

    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.reauthButton));
    expect(onReauthenticate).toHaveBeenCalledTimes(1);

    // Disable Sync Now when !canRetry
    await rerender(
      <SettingsScreen
        accountEmail="alex.tan@example.com"
        syncStatus={makeSyncStatus({
          status: 'syncing',
          canRetry: false,
          userMessage: 'Syncing PayLah! receipts on device…',
        })}
        isBusy={false}
        errorMessage={null}
        onBack={jest.fn()}
        onSyncNow={onSyncNow}
        onReauthenticate={onReauthenticate}
        onDisconnectAndWipe={jest.fn()}
      />,
    );

    const syncButtonWhileSyncing = screen.getByTestId(TEST_IDS.settings.syncNowButton);
    expect(syncButtonWhileSyncing.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(syncButtonWhileSyncing);
    expect(onSyncNow).toHaveBeenCalledTimes(1);

    // Disable actions when isBusy is true
    await rerender(
      <SettingsScreen
        accountEmail="alex.tan@example.com"
        syncStatus={makeSyncStatus()}
        isBusy={true}
        errorMessage={null}
        onBack={jest.fn()}
        onSyncNow={onSyncNow}
        onReauthenticate={onReauthenticate}
        onDisconnectAndWipe={jest.fn()}
      />,
    );

    expect(
      screen.getByTestId(TEST_IDS.settings.syncNowButton).props.accessibilityState?.disabled,
    ).toBe(true);
    expect(
      screen.getByTestId(TEST_IDS.settings.reauthButton).props.accessibilityState?.disabled,
    ).toBe(true);
    expect(
      screen.getByTestId(TEST_IDS.settings.wipeButton).props.accessibilityState?.disabled,
    ).toBe(true);
  });

  it('requires explicit modal confirmation before calling onDisconnectAndWipe and supports cancel', async () => {
    const onDisconnectAndWipe = jest.fn();

    await render(
      <SettingsScreen
        accountEmail="alex.tan@example.com"
        syncStatus={makeSyncStatus()}
        isBusy={false}
        errorMessage={null}
        onBack={jest.fn()}
        onSyncNow={jest.fn()}
        onReauthenticate={jest.fn()}
        onDisconnectAndWipe={onDisconnectAndWipe}
      />,
    );

    expect(screen.queryByTestId(TEST_IDS.settings.wipeModal)).toBeNull();

    // Open modal
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.wipeButton));
    expect(screen.getByTestId(TEST_IDS.settings.wipeModal).props.visible).toBe(true);
    expect(screen.getByText(/Gmail emails remain untouched/i)).toBeTruthy();

    // Cancel closes modal without wiping
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.wipeCancelButton));
    expect(screen.queryByTestId(TEST_IDS.settings.wipeModal)).toBeNull();
    expect(onDisconnectAndWipe).not.toHaveBeenCalled();

    // Re-open and confirm wipe
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.wipeButton));
    expect(screen.getByTestId(TEST_IDS.settings.wipeModal).props.visible).toBe(true);
    await fireEvent.press(screen.getByTestId(TEST_IDS.settings.wipeConfirmButton));

    expect(screen.queryByTestId(TEST_IDS.settings.wipeModal)).toBeNull();
    expect(onDisconnectAndWipe).toHaveBeenCalledTimes(1);
  });
});
