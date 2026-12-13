import { describe, expect, it } from '@jest/globals';
import { render, screen } from '@testing-library/react-native';
import { App } from '../index';

describe('App bootstrap shell', () => {
  it('renders the Expenses heading and on-device privacy explainer', async () => {
    await render(<App />);

    expect(screen.getByTestId('app-bootstrap-root')).toBeTruthy();
    expect(screen.getByText('Expenses')).toBeTruthy();
    expect(screen.getByText(/On-device only/)).toBeTruthy();
  });
});
