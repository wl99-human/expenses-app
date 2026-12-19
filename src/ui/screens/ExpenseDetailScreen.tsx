import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { formatMinor } from '../../domain';
import type { CategoryRow, TransactionRow } from '../../persistence';
import { formatSgtDateTime, getTxnKindLabel } from '../formatters';
import { TEST_IDS } from '../testIds';
import { badges, colors, radius, spacing, typography } from '../theme';
import type { ExpenseEditInput } from '../types';

export interface ExpenseDetailScreenProps {
  readonly transaction: TransactionRow;
  readonly categories: readonly CategoryRow[];
  readonly isSaving: boolean;
  readonly errorMessage: string | null;
  readonly onBack: () => void;
  readonly onSave: (input: ExpenseEditInput) => void;
}

/** Detail and editing screen for category, remember-choice rule, note, and exclusion status. */
export function ExpenseDetailScreen(props: ExpenseDetailScreenProps) {
  return (
    <ExpenseDetailForm
      key={`${props.transaction.id}:${props.transaction.updatedAt}`}
      {...props}
    />
  );
}

function ExpenseDetailForm({
  transaction,
  categories,
  isSaving,
  errorMessage,
  onBack,
  onSave,
}: ExpenseDetailScreenProps) {
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    transaction.categoryId,
  );
  const [rememberChoice, setRememberChoice] = useState<boolean>(false);
  const [noteText, setNoteText] = useState<string>(transaction.note ?? '');
  const [isExcluded, setIsExcluded] = useState<boolean>(transaction.isExcluded);

  const handleSave = () => {
    const trimmed = noteText.trim();
    onSave({
      transactionId: transaction.id,
      categoryId: selectedCategoryId,
      note: trimmed.length > 0 ? trimmed : null,
      isExcluded,
      rememberChoice,
    });
  };

  return (
    <View style={styles.screen} testID={TEST_IDS.expenseDetail.screen}>
      <View style={styles.headerBar}>
        <Pressable
          style={styles.backButton}
          testID={TEST_IDS.expenseDetail.backButton}
          onPress={onBack}
          accessibilityRole="button"
        >
          <Text style={styles.backButtonText}>Back</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Expense Detail</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <Text
            style={[styles.amount, typography.tabularNums]}
            testID={TEST_IDS.expenseDetail.amountText}
          >
            {formatMinor(transaction.amountMinor, transaction.currency)}
          </Text>
          <Text
            style={styles.counterparty}
            testID={TEST_IDS.expenseDetail.counterpartyText}
          >
            {transaction.counterparty}
          </Text>

          <View
            style={[
              styles.kindBadge,
              transaction.countsTowardSpend
                ? styles.spendBadge
                : styles.nonSpendBadge,
            ]}
            testID={TEST_IDS.expenseDetail.kindBadge}
          >
            <Text
              style={[
                styles.kindBadgeText,
                transaction.countsTowardSpend
                  ? styles.spendBadgeText
                  : styles.nonSpendBadgeText,
              ]}
            >
              {getTxnKindLabel(transaction.kind)}
            </Text>
          </View>

          <View style={styles.metaGroup}>
            <Text
              style={styles.metaText}
              testID={TEST_IDS.expenseDetail.occurredAtText}
            >
              {formatSgtDateTime(transaction.occurredAt)}
            </Text>
            <Text
              style={styles.metaText}
              testID={TEST_IDS.expenseDetail.parserVersionText}
            >
              {transaction.parserVersion}
            </Text>
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>Category</Text>
          <View
            style={styles.categoryList}
            testID={TEST_IDS.expenseDetail.categoryList}
          >
            {categories.map((category) => {
              const isSelected = selectedCategoryId === category.id;
              return (
                <Pressable
                  key={category.id}
                  style={[
                    styles.categoryChip,
                    isSelected && styles.categoryChipSelected,
                  ]}
                  testID={TEST_IDS.expenseDetail.categoryOption(category.id)}
                  onPress={() => setSelectedCategoryId(category.id)}
                  disabled={isSaving}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text
                    style={[
                      styles.categoryChipText,
                      isSelected && styles.categoryChipTextSelected,
                    ]}
                  >
                    {category.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.switchRow}>
            <View style={styles.switchCopy}>
              <Text style={styles.switchLabel}>Remember my choice</Text>
              <Text style={styles.switchHint}>
                Auto-apply this category for future receipts from this counterparty.
              </Text>
            </View>
            <Switch
              testID={TEST_IDS.expenseDetail.rememberSwitch}
              value={rememberChoice}
              onValueChange={setRememberChoice}
              disabled={isSaving}
            />
          </View>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>Note</Text>
          <TextInput
            style={styles.noteInput}
            testID={TEST_IDS.expenseDetail.noteInput}
            value={noteText}
            onChangeText={setNoteText}
            editable={!isSaving}
            placeholder="Add an optional note…"
            placeholderTextColor={colors.textMuted}
            multiline
          />

          <View style={styles.switchRow}>
            <View style={styles.switchCopy}>
              <Text style={styles.switchLabel}>Exclude from totals</Text>
              <Text style={styles.switchHint}>
                Keep this receipt in history without counting it in monthly spend.
              </Text>
            </View>
            <Switch
              testID={TEST_IDS.expenseDetail.excludeSwitch}
              value={isExcluded}
              onValueChange={setIsExcluded}
              disabled={isSaving}
            />
          </View>
        </View>

        {errorMessage !== null ? (
          <View
            style={styles.errorBanner}
            testID={TEST_IDS.expenseDetail.errorBanner}
          >
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <Pressable
          style={[styles.saveButton, isSaving && styles.saveButtonDisabled]}
          testID={TEST_IDS.expenseDetail.saveButton}
          onPress={handleSave}
          disabled={isSaving}
          accessibilityRole="button"
        >
          <Text style={styles.saveButtonText}>
            {isSaving ? 'Saving…' : 'Save'}
          </Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  backButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backButtonText: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  headerTitle: {
    ...typography.subheading,
  },
  headerSpacer: {
    width: 64,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.md,
  },
  amount: {
    ...typography.amountHero,
  },
  counterparty: {
    ...typography.heading,
  },
  kindBadge: {
    alignSelf: 'flex-start',
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  spendBadge: {
    backgroundColor: badges.spend.backgroundColor,
  },
  nonSpendBadge: {
    backgroundColor: badges.nonSpend.backgroundColor,
  },
  kindBadgeText: {
    ...typography.caption,
    fontWeight: '700',
  },
  spendBadgeText: {
    color: badges.spend.textColor,
  },
  nonSpendBadgeText: {
    color: badges.nonSpend.textColor,
  },
  metaGroup: {
    gap: spacing.xs,
  },
  metaText: {
    ...typography.caption,
  },
  sectionLabel: {
    ...typography.subheading,
  },
  categoryList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  categoryChip: {
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  categoryChipSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  categoryChipText: {
    ...typography.caption,
    color: colors.textPrimary,
  },
  categoryChipTextSelected: {
    color: colors.accent,
    fontWeight: '700',
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  switchCopy: {
    flex: 1,
    gap: 2,
  },
  switchLabel: {
    ...typography.bodyStrong,
  },
  switchHint: {
    ...typography.caption,
  },
  noteInput: {
    minHeight: 84,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.canvas,
    padding: spacing.md,
    textAlignVertical: 'top',
    ...typography.body,
  },
  errorBanner: {
    backgroundColor: colors.dangerSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.danger,
    padding: spacing.md,
  },
  errorText: {
    ...typography.body,
    color: colors.danger,
  },
  saveButton: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    ...typography.subheading,
    color: colors.surface,
  },
});
