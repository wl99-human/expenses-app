import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { CategoryRow, ReviewItemRow } from '../../persistence';
import { formatSgtDateTime } from '../formatters';
import { NeedsReviewScreen } from '../screens/NeedsReviewScreen';
import { TEST_IDS, reviewRowTestId } from '../testIds';

const CATEGORIES: readonly CategoryRow[] = [
  {
    id: 'cat_food_dining',
    name: 'Food & Dining',
    icon: 'utensils',
    color: '#D97706',
    isSystem: true,
    sortOrder: 1,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'cat_transport',
    name: 'Transport',
    icon: 'bus',
    color: '#2563EB',
    isSystem: true,
    sortOrder: 2,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
  {
    id: 'cat_uncategorized',
    name: 'Uncategorized',
    icon: 'tag',
    color: '#64748B',
    isSystem: true,
    sortOrder: 99,
    createdAt: '2026-12-01T00:00:00.000Z',
  },
];

function makeReviewItem(
  overrides: Partial<ReviewItemRow> & { readonly id: string },
): ReviewItemRow {
  return {
    sourceId: 'gmail',
    sourceMessageId: `msg-${overrides.id}`,
    providerId: 'dbs-paylah',
    receivedAt: '2026-12-15T06:30:00.000Z',
    subject: 'PayLah! Alert Notice',
    bodyText: 'You paid SGD 14.80 to Hawker Stall Example.',
    reason: 'UNRECOGNIZED_TEMPLATE',
    partialJson: JSON.stringify({
      kind: 'merchant_payment',
      amountMinor: 1480,
      currency: 'SGD',
      counterparty: 'Hawker Stall Example',
      occurredAt: '2026-12-15T06:29:00.000Z',
    }),
    status: 'pending',
    resolvedTransactionId: null,
    createdAt: '2026-12-15T06:30:00.000Z',
    updatedAt: '2026-12-15T06:30:00.000Z',
    ...overrides,
  };
}

describe('NeedsReviewScreen', () => {
  it('renders empty state when no pending review items exist and handles back navigation', async () => {
    const onBack = jest.fn();
    await render(
      <NeedsReviewScreen
        items={[]}
        categories={CATEGORIES}
        isSubmitting={false}
        errorMessage={null}
        onBack={onBack}
        onResolve={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.needsReview.screen)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.needsReview.emptyState)).toBeTruthy();
    expect(screen.getByText('All receipts reviewed')).toBeTruthy();
    expect(screen.queryByTestId(TEST_IDS.needsReview.list)).toBeNull();

    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.backButton));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders pending items, selects the first item by default, and switches draft when another item is tapped', async () => {
    const item1 = makeReviewItem({
      id: 'rev-1',
      subject: 'PayLah! Partial Receipt 1',
      reason: 'MISSING_COUNTERPARTY',
      receivedAt: '2026-12-15T06:30:00.000Z',
      bodyText: 'Raw body for item 1',
      partialJson: JSON.stringify({
        kind: 'merchant_payment',
        amountMinor: 1480,
        currency: 'SGD',
        counterparty: 'Hawker Stall Example',
        occurredAt: '2026-12-15T06:29:00.000Z',
      }),
    });
    const item2 = makeReviewItem({
      id: 'rev-2',
      subject: 'PayLah! Partial Receipt 2',
      reason: 'UNRECOGNIZED_TEMPLATE',
      receivedAt: '2026-12-14T12:00:00.000Z',
      bodyText: 'Raw body for item 2',
      partialJson: JSON.stringify({
        kind: 'bill_payment',
        amountMinor: 8400,
        currency: 'SGD',
        counterparty: 'SP Group Example',
        occurredAt: '2026-12-14T11:55:00.000Z',
      }),
    });

    await render(
      <NeedsReviewScreen
        items={[item1, item2]}
        categories={CATEGORIES}
        isSubmitting={false}
        errorMessage={null}
        onBack={jest.fn()}
        onResolve={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.needsReview.list)).toBeTruthy();
    expect(screen.getByTestId(reviewRowTestId('rev-1'))).toBeTruthy();
    expect(screen.getByTestId(reviewRowTestId('rev-2'))).toBeTruthy();
    expect(screen.getByText('PayLah! Partial Receipt 1')).toBeTruthy();
    expect(screen.getByText('MISSING_COUNTERPARTY')).toBeTruthy();
    expect(screen.getByText(formatSgtDateTime(item1.receivedAt))).toBeTruthy();
    expect(screen.getByText('PayLah! Partial Receipt 2')).toBeTruthy();
    expect(screen.getByText('UNRECOGNIZED_TEMPLATE')).toBeTruthy();
    expect(screen.getByText(formatSgtDateTime(item2.receivedAt))).toBeTruthy();

    expect(screen.getByTestId(TEST_IDS.needsReview.amountInput).props.value).toBe('14.80');
    expect(screen.getByTestId(TEST_IDS.needsReview.currencyInput).props.value).toBe('SGD');
    expect(screen.getByTestId(TEST_IDS.needsReview.counterpartyInput).props.value).toBe(
      'Hawker Stall Example',
    );
    expect(screen.getByTestId(TEST_IDS.needsReview.occurredAtInput).props.value).toBe(
      '2026-12-15T06:29:00.000Z',
    );

    await fireEvent.press(screen.getByTestId(reviewRowTestId('rev-2')));

    expect(screen.getByTestId(TEST_IDS.needsReview.amountInput).props.value).toBe('84.00');
    expect(screen.getByTestId(TEST_IDS.needsReview.counterpartyInput).props.value).toBe(
      'SP Group Example',
    );
    expect(screen.getByTestId(TEST_IDS.needsReview.occurredAtInput).props.value).toBe(
      '2026-12-14T11:55:00.000Z',
    );
    expect(
      screen.getByTestId(TEST_IDS.needsReview.kindOption('bill_payment')).props
        .accessibilityState?.selected,
    ).toBe(true);
  });

  it('toggles raw receipt body visibility and resyncs form when items prop drops the active item', async () => {
    const item1 = makeReviewItem({ id: 'rev-1', bodyText: 'Body One Content' });
    const item2 = makeReviewItem({
      id: 'rev-2',
      bodyText: 'Body Two Content',
      partialJson: JSON.stringify({
        kind: 'transfer_sent',
        amountMinor: 2500,
        currency: 'SGD',
        counterparty: 'Alex Lim',
        occurredAt: '2026-12-15T08:00:00.000Z',
      }),
    });

    const { rerender } = await render(
      <NeedsReviewScreen
        items={[item1, item2]}
        categories={CATEGORIES}
        isSubmitting={false}
        errorMessage={null}
        onBack={jest.fn()}
        onResolve={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.queryByTestId(TEST_IDS.needsReview.rawBodyText)).toBeNull();
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.expandRawButton));
    expect(screen.getByTestId(TEST_IDS.needsReview.rawBodyText)).toBeTruthy();
    expect(screen.getByText('Body One Content')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.expandRawButton));
    expect(screen.queryByTestId(TEST_IDS.needsReview.rawBodyText)).toBeNull();

    await rerender(
      <NeedsReviewScreen
        items={[item2]}
        categories={CATEGORIES}
        isSubmitting={false}
        errorMessage={null}
        onBack={jest.fn()}
        onResolve={jest.fn()}
        onDismiss={jest.fn()}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.needsReview.amountInput).props.value).toBe('25.00');
    expect(screen.getByTestId(TEST_IDS.needsReview.counterpartyInput).props.value).toBe(
      'Alex Lim',
    );
  });

  it('validates amount, currency, counterparty, and ISO timestamp before calling onResolve', async () => {
    const onResolve = jest.fn();
    const item = makeReviewItem({
      id: 'rev-val',
      partialJson: null,
    });

    await render(
      <NeedsReviewScreen
        items={[item]}
        categories={CATEGORIES}
        isSubmitting={false}
        errorMessage={null}
        onBack={jest.fn()}
        onResolve={onResolve}
        onDismiss={jest.fn()}
      />,
    );

    // Invalid amount (empty / zero)
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));
    expect(screen.getByTestId(TEST_IDS.needsReview.errorBanner)).toBeTruthy();
    expect(onResolve).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByTestId(TEST_IDS.needsReview.amountInput), '0.00');
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.needsReview.counterpartyInput), 'Cafe');
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));
    expect(screen.getByTestId(TEST_IDS.needsReview.errorBanner)).toBeTruthy();
    expect(onResolve).not.toHaveBeenCalled();

    // Invalid currency
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.needsReview.amountInput), '12.50');
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.needsReview.currencyInput), 'SG');
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));
    expect(screen.getByTestId(TEST_IDS.needsReview.errorBanner)).toBeTruthy();
    expect(onResolve).not.toHaveBeenCalled();

    // Empty counterparty
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.needsReview.currencyInput), 'sgd');
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.needsReview.counterpartyInput), '   ');
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));
    expect(screen.getByTestId(TEST_IDS.needsReview.errorBanner)).toBeTruthy();
    expect(onResolve).not.toHaveBeenCalled();

    // Invalid ISO timestamp
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.needsReview.counterpartyInput),
      'Kopitiam Example',
    );
    await fireEvent.changeText(screen.getByTestId(TEST_IDS.needsReview.occurredAtInput), 'invalid-date');
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));
    expect(screen.getByTestId(TEST_IDS.needsReview.errorBanner)).toBeTruthy();
    expect(onResolve).not.toHaveBeenCalled();

    // Fix fields, select kind & category, then confirm
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.needsReview.occurredAtInput),
      '2026-12-15T06:30:00.000Z',
    );
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.kindOption('refund')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.categoryOption('cat_food_dining')));
    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.confirmButton));

    expect(screen.queryByTestId(TEST_IDS.needsReview.errorBanner)).toBeNull();
    expect(onResolve).toHaveBeenCalledTimes(1);
    expect(onResolve).toHaveBeenCalledWith({
      reviewId: 'rev-val',
      kind: 'refund',
      amountInput: '12.50',
      currency: 'SGD',
      counterparty: 'Kopitiam Example',
      occurredAt: '2026-12-15T06:30:00.000Z',
      categoryId: 'cat_food_dining',
    });
  });

  it('calls onDismiss with selected item id, renders external errorMessage, and disables buttons while submitting', async () => {
    const onResolve = jest.fn();
    const onDismiss = jest.fn();
    const item = makeReviewItem({ id: 'rev-9' });

    const { rerender } = await render(
      <NeedsReviewScreen
        items={[item]}
        categories={CATEGORIES}
        isSubmitting={false}
        errorMessage="Failed to save transaction"
        onBack={jest.fn()}
        onResolve={onResolve}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.needsReview.errorBanner)).toBeTruthy();
    expect(screen.getByText('Failed to save transaction')).toBeTruthy();

    await fireEvent.press(screen.getByTestId(TEST_IDS.needsReview.dismissButton));
    expect(onDismiss).toHaveBeenCalledWith('rev-9');

    await rerender(
      <NeedsReviewScreen
        items={[item]}
        categories={CATEGORIES}
        isSubmitting={true}
        errorMessage={null}
        onBack={jest.fn()}
        onResolve={onResolve}
        onDismiss={onDismiss}
      />,
    );

    const confirmButton = screen.getByTestId(TEST_IDS.needsReview.confirmButton);
    const dismissButton = screen.getByTestId(TEST_IDS.needsReview.dismissButton);
    expect(confirmButton.props.accessibilityState?.disabled).toBe(true);
    expect(dismissButton.props.accessibilityState?.disabled).toBe(true);

    await fireEvent.press(confirmButton);
    await fireEvent.press(dismissButton);
    expect(onResolve).not.toHaveBeenCalled();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
