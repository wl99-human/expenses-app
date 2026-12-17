import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { OnboardingScreen } from '../screens/OnboardingScreen';
import { TEST_IDS } from '../testIds';

describe('OnboardingScreen', () => {
  it('renders heading, privacy explainer disclosures, and Connect Gmail CTA', async () => {
    const onConnect = jest.fn();

    await render(
      <OnboardingScreen
        isConnecting={false}
        errorMessage={null}
        onConnect={onConnect}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.onboarding.screen)).toBeTruthy();
    expect(screen.getByText('PayLah! Expense Tracker')).toBeTruthy();

    const explainer = screen.getByTestId(TEST_IDS.onboarding.explainerCard);
    expect(explainer).toBeTruthy();
    expect(screen.getByText(/gmail\.readonly/i)).toBeTruthy();
    expect(screen.getByText(/SQLCipher/i)).toBeTruthy();
    expect(screen.getByText(/zero external servers or analytics/i)).toBeTruthy();
    expect(screen.getByText(/Google OAuth Testing mode.*<= 100 test users/i)).toBeTruthy();

    expect(screen.queryByTestId(TEST_IDS.onboarding.loadingIndicator)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.onboarding.errorBanner)).toBeNull();

    const connectBtn = screen.getByTestId(TEST_IDS.onboarding.connectButton);
    expect(connectBtn.props.accessibilityState?.disabled).not.toBe(true);
    await fireEvent.press(connectBtn);
    expect(onConnect).toHaveBeenCalledTimes(1);
  });

  it('disables Connect Gmail and shows loading indicator while connecting', async () => {
    const onConnect = jest.fn();

    await render(
      <OnboardingScreen
        isConnecting={true}
        errorMessage={null}
        onConnect={onConnect}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.onboarding.loadingIndicator)).toBeTruthy();
    const connectBtn = screen.getByTestId(TEST_IDS.onboarding.connectButton);
    expect(connectBtn.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(connectBtn);
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('renders inline error banner with retry button when errorMessage is present', async () => {
    const onConnect = jest.fn();

    await render(
      <OnboardingScreen
        isConnecting={false}
        errorMessage="Gmail permission was cancelled. Please try again."
        onConnect={onConnect}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.onboarding.errorBanner)).toBeTruthy();
    expect(
      screen.getByText('Gmail permission was cancelled. Please try again.'),
    ).toBeTruthy();

    const retryBtn = screen.getByTestId(TEST_IDS.onboarding.retryButton);
    await fireEvent.press(retryBtn);
    expect(onConnect).toHaveBeenCalledTimes(1);
  });
});
