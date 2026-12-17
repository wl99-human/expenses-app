import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { CategoryRow, TransactionRow } from '../../persistence';
import { ExpenseDetailScreen } from '../screens/ExpenseDetailScreen';
import { TEST_IDS } from '../testIds';

const CATEGORIES: readonly CategoryRow[] = [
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

function makeTransaction(
  overrides: Partial<TransactionRow> = {},
): TransactionRow {
  return {
    id: 'txn-101',
    sourceId: 'gmail',
    sourceMessageId: 'msg-101',
    providerId: 'dbs-paylah',
    providerRef: 'REF-101',
    kind: 'merchant_payment',
    amountMinor: 1890,
    currency: 'SGD',
    counterparty: 'Hawker Stall Example',
    occurredAt: '2026-12-15T06:30:00.000Z',
    parserVersion: 'dbs-paylah@1.0.0',
    countsTowardSpend: true,
    isExcluded: false,
    categoryId: 'cat_food_dining',
    note: 'Lunch with team',
    createdAt: '2026-12-15T06:30:00.000Z',
    updatedAt: '2026-12-15T06:30:00.000Z',
    ...overrides,
  };
}

describe('ExpenseDetailScreen', () => {
  it('displays transaction metadata, category choices, and submits edited values on Save', async () => {
    const onBack = jest.fn();
    const onSave = jest.fn();
    const txn = makeTransaction();

    await render(
      <ExpenseDetailScreen
        transaction={txn}
        categories={CATEGORIES}
        isSaving={false}
        errorMessage={null}
        onBack={onBack}
        onSave={onSave}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.expenseDetail.screen)).toBeTruthy();
    expect(screen.getByTestId(TEST_IDS.expenseDetail.amountText).props.children).toBe(
      'SGD 18.90',
    );
    expect(
      screen.getByTestId(TEST_IDS.expenseDetail.counterpartyText).props.children,
    ).toBe('Hawker Stall Example');
    expect(screen.getByTestId(TEST_IDS.expenseDetail.kindBadge)).toBeTruthy();
    expect(screen.getByText('Merchant Payment')).toBeTruthy();
    expect(
      screen.getByTestId(TEST_IDS.expenseDetail.occurredAtText).props.children,
    ).toBe('15 Dec 2026, 14:30 SGT');
    expect(
      screen.getByTestId(TEST_IDS.expenseDetail.parserVersionText).props.children,
    ).toBe('dbs-paylah@1.0.0');

    expect(screen.getByTestId(TEST_IDS.expenseDetail.categoryList)).toBeTruthy();
    expect(
      screen.getByTestId(TEST_IDS.expenseDetail.rememberSwitch).props.value,
    ).toBe(false);
    expect(
      screen.getByTestId(TEST_IDS.expenseDetail.excludeSwitch).props.value,
    ).toBe(false);
    expect(
      screen.getByTestId(TEST_IDS.expenseDetail.noteInput).props.value,
    ).toBe('Lunch with team');
    expect(screen.queryByTestId(TEST_IDS.expenseDetail.errorBanner)).toBeNull();

    // Back navigation
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseDetail.backButton));
    expect(onBack).toHaveBeenCalledTimes(1);

    // Edit category, remember switch, note, exclude switch
    await fireEvent.press(
      screen.getByTestId(TEST_IDS.expenseDetail.categoryOption('cat_transport')),
    );
    await fireEvent(
      screen.getByTestId(TEST_IDS.expenseDetail.rememberSwitch),
      'valueChange',
      true,
    );
    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.expenseDetail.noteInput),
      'Airport cab',
    );
    await fireEvent(
      screen.getByTestId(TEST_IDS.expenseDetail.excludeSwitch),
      'valueChange',
      true,
    );

    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseDetail.saveButton));
    expect(onSave).toHaveBeenCalledWith({
      transactionId: 'txn-101',
      categoryId: 'cat_transport',
      note: 'Airport cab',
      isExcluded: true,
      rememberChoice: true,
    });
  });

  it('normalizes blank notes to null and reflects saving & error states', async () => {
    const onBack = jest.fn();
    const onSave = jest.fn();
    const txn = makeTransaction({ isExcluded: true, note: 'Initial' });

    const { rerender } = await render(
      <ExpenseDetailScreen
        transaction={txn}
        categories={CATEGORIES}
        isSaving={false}
        errorMessage="Failed to save changes."
        onBack={onBack}
        onSave={onSave}
      />,
    );

    expect(screen.getByTestId(TEST_IDS.expenseDetail.errorBanner)).toBeTruthy();
    expect(screen.getByText('Failed to save changes.')).toBeTruthy();

    await fireEvent.changeText(
      screen.getByTestId(TEST_IDS.expenseDetail.noteInput),
      '   ',
    );
    await fireEvent.press(screen.getByTestId(TEST_IDS.expenseDetail.saveButton));
    expect(onSave).toHaveBeenCalledWith({
      transactionId: 'txn-101',
      categoryId: 'cat_food_dining',
      note: null,
      isExcluded: true,
      rememberChoice: false,
    });

    await rerender(
      <ExpenseDetailScreen
        transaction={txn}
        categories={CATEGORIES}
        isSaving={true}
        errorMessage={null}
        onBack={onBack}
        onSave={onSave}
      />,
    );

    const saveBtn = screen.getByTestId(TEST_IDS.expenseDetail.saveButton);
    expect(saveBtn.props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(saveBtn);
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
