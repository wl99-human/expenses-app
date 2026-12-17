import { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  normalizeCurrency,
  parseMajorToMinor,
  type TxnKind,
} from '../../domain';
import type { CategoryRow, ReviewItemRow } from '../../persistence';
import {
  extractPartialDraftFromReviewItem,
  formatSgtDateTime,
  getTxnKindLabel,
} from '../formatters';
import { TEST_IDS, reviewRowTestId } from '../testIds';
import { badges, colors, radius, spacing, typography } from '../theme';
import type { ResolveReviewInput } from '../types';

export interface NeedsReviewScreenProps {
  readonly items: readonly ReviewItemRow[];
  readonly categories: readonly CategoryRow[];
  readonly isSubmitting: boolean;
  readonly errorMessage: string | null;
  readonly onBack: () => void;
  readonly onResolve: (input: ResolveReviewInput) => void;
  readonly onDismiss: (reviewId: string) => void;
}

const TXN_KIND_OPTIONS: readonly TxnKind[] = [
  'merchant_payment',
  'bill_payment',
  'transfer_sent',
  'refund',
  'inflow',
];

function getFallbackCategoryId(categories: readonly CategoryRow[]): string {
  const uncategorized = categories.find((cat) => cat.id === 'cat_uncategorized');
  if (uncategorized !== undefined) {
    return uncategorized.id;
  }
  return categories[0]?.id ?? 'cat_uncategorized';
}

interface NeedsReviewResolutionFormProps {
  readonly item: ReviewItemRow;
  readonly categories: readonly CategoryRow[];
  readonly isSubmitting: boolean;
  readonly errorMessage: string | null;
  readonly onResolve: (input: ResolveReviewInput) => void;
  readonly onDismiss: (reviewId: string) => void;
}

function NeedsReviewResolutionForm({
  item,
  categories,
  isSubmitting,
  errorMessage,
  onResolve,
  onDismiss,
}: NeedsReviewResolutionFormProps) {
  const initialDraft = extractPartialDraftFromReviewItem(
    item,
    getFallbackCategoryId(categories),
  );

  const [kind, setKind] = useState<TxnKind>(initialDraft.kind);
  const [amountInput, setAmountInput] = useState<string>(
    initialDraft.amountInput,
  );
  const [currencyInput, setCurrencyInput] = useState<string>(
    initialDraft.currency,
  );
  const [counterpartyInput, setCounterpartyInput] = useState<string>(
    initialDraft.counterparty,
  );
  const [occurredAtInput, setOccurredAtInput] = useState<string>(
    initialDraft.occurredAt,
  );
  const [categoryId, setCategoryId] = useState<string | null>(
    initialDraft.categoryId,
  );
  const [rawExpanded, setRawExpanded] = useState<boolean>(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const activeError = validationError ?? errorMessage;

  function handleConfirm(): void {
    if (isSubmitting) {
      return;
    }

    let normalizedCurrency: string;
    try {
      normalizedCurrency = normalizeCurrency(currencyInput);
    } catch {
      setValidationError('Enter a valid 3-letter ISO currency code (e.g. SGD).');
      return;
    }

    let amountMinor: number;
    try {
      amountMinor = parseMajorToMinor(amountInput, normalizedCurrency);
    } catch {
      setValidationError('Enter a valid positive amount.');
      return;
    }

    if (amountMinor <= 0) {
      setValidationError('Amount must be greater than zero.');
      return;
    }

    const trimmedCounterparty = counterpartyInput.trim();
    if (trimmedCounterparty.length === 0) {
      setValidationError('Enter a counterparty or merchant name.');
      return;
    }

    const trimmedOccurredAt = occurredAtInput.trim();
    if (
      trimmedOccurredAt.length === 0 ||
      !Number.isFinite(Date.parse(trimmedOccurredAt))
    ) {
      setValidationError(
        'Enter a valid ISO-8601 timestamp (e.g. 2026-12-15T06:30:00.000Z).',
      );
      return;
    }

    setValidationError(null);
    onResolve({
      reviewId: item.id,
      kind,
      amountInput: amountInput.trim(),
      currency: normalizedCurrency,
      counterparty: trimmedCounterparty,
      occurredAt: trimmedOccurredAt,
      categoryId,
    });
  }

  function handleDismiss(): void {
    if (isSubmitting) {
      return;
    }
    setValidationError(null);
    onDismiss(item.id);
  }

  return (
    <View style={styles.formCard}>
      <Text style={styles.formTitle}>Resolve Receipt</Text>

      <Pressable
        accessibilityRole="button"
        onPress={() => setRawExpanded((prev) => !prev)}
        style={styles.rawToggleButton}
        testID={TEST_IDS.needsReview.expandRawButton}
      >
        <Text style={styles.rawToggleText}>
          {rawExpanded ? 'Hide raw receipt text' : 'Show raw receipt text'}
        </Text>
      </Pressable>

      {rawExpanded ? (
        <View style={styles.rawBodyBox}>
          <Text
            style={styles.rawBodyText}
            testID={TEST_IDS.needsReview.rawBodyText}
          >
            {item.bodyText}
          </Text>
        </View>
      ) : null}

      {activeError !== null ? (
        <View
          style={styles.errorBanner}
          testID={TEST_IDS.needsReview.errorBanner}
        >
          <Text style={styles.errorBannerText}>{activeError}</Text>
        </View>
      ) : null}

      <Text style={styles.fieldLabel}>Transaction Kind</Text>
      <View style={styles.pillRow}>
        {TXN_KIND_OPTIONS.map((option) => {
          const isSelected = kind === option;
          return (
            <Pressable
              key={option}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              onPress={() => {
                setKind(option);
                setValidationError(null);
              }}
              style={[styles.pill, isSelected ? styles.pillSelected : null]}
              testID={TEST_IDS.needsReview.kindOption(option)}
            >
              <Text
                style={[
                  styles.pillText,
                  isSelected ? styles.pillTextSelected : null,
                ]}
              >
                {getTxnKindLabel(option)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.inlineFields}>
        <View style={styles.amountFieldWrap}>
          <Text style={styles.fieldLabel}>Amount</Text>
          <TextInput
            keyboardType="decimal-pad"
            onChangeText={(text) => {
              setAmountInput(text);
              setValidationError(null);
            }}
            placeholder="0.00"
            placeholderTextColor={colors.textMuted}
            style={[styles.input, typography.tabularNums]}
            testID={TEST_IDS.needsReview.amountInput}
            value={amountInput}
          />
        </View>
        <View style={styles.currencyFieldWrap}>
          <Text style={styles.fieldLabel}>Currency</Text>
          <TextInput
            autoCapitalize="characters"
            maxLength={3}
            onChangeText={(text) => {
              setCurrencyInput(text);
              setValidationError(null);
            }}
            placeholder="SGD"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            testID={TEST_IDS.needsReview.currencyInput}
            value={currencyInput}
          />
        </View>
      </View>

      <Text style={styles.fieldLabel}>Counterparty</Text>
      <TextInput
        onChangeText={(text) => {
          setCounterpartyInput(text);
          setValidationError(null);
        }}
        placeholder="Merchant or recipient"
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        testID={TEST_IDS.needsReview.counterpartyInput}
        value={counterpartyInput}
      />

      <Text style={styles.fieldLabel}>Occurred At (ISO-8601)</Text>
      <TextInput
        autoCapitalize="none"
        onChangeText={(text) => {
          setOccurredAtInput(text);
          setValidationError(null);
        }}
        placeholder="2026-12-15T06:30:00.000Z"
        placeholderTextColor={colors.textMuted}
        style={styles.input}
        testID={TEST_IDS.needsReview.occurredAtInput}
        value={occurredAtInput}
      />

      <Text style={styles.fieldLabel}>Category</Text>
      <View style={styles.pillRow}>
        {categories.map((cat) => {
          const isSelected = categoryId === cat.id;
          return (
            <Pressable
              key={cat.id}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              onPress={() => {
                setCategoryId(cat.id);
                setValidationError(null);
              }}
              style={[styles.pill, isSelected ? styles.pillSelected : null]}
              testID={TEST_IDS.needsReview.categoryOption(cat.id)}
            >
              <Text
                style={[
                  styles.pillText,
                  isSelected ? styles.pillTextSelected : null,
                ]}
              >
                {cat.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.actionRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isSubmitting }}
          disabled={isSubmitting}
          onPress={handleConfirm}
          style={[
            styles.confirmButton,
            isSubmitting ? styles.buttonDisabled : null,
          ]}
          testID={TEST_IDS.needsReview.confirmButton}
        >
          <Text style={styles.confirmButtonText}>
            {isSubmitting ? 'Saving…' : 'Confirm & Save'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isSubmitting }}
          disabled={isSubmitting}
          onPress={handleDismiss}
          style={[
            styles.dismissButton,
            isSubmitting ? styles.buttonDisabled : null,
          ]}
          testID={TEST_IDS.needsReview.dismissButton}
        >
          <Text style={styles.dismissButtonText}>Dismiss</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function NeedsReviewScreen({
  items,
  categories,
  isSubmitting,
  errorMessage,
  onBack,
  onResolve,
  onDismiss,
}: NeedsReviewScreenProps) {
  const [selectedId, setSelectedId] = useState<string | null>(
    () => items[0]?.id ?? null,
  );
  const selectedItem =
    items.find((item) => item.id === selectedId) ?? items[0] ?? null;

  return (
    <View style={styles.container} testID={TEST_IDS.needsReview.screen}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={styles.backButton}
          testID={TEST_IDS.needsReview.backButton}
        >
          <Text style={styles.backButtonText}>Back</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Needs Review</Text>
        <View style={styles.headerSpacer} />
      </View>

      {items.length === 0 ? (
        <View
          style={styles.emptyContainer}
          testID={TEST_IDS.needsReview.emptyState}
        >
          <Text style={styles.emptyTitle}>All receipts reviewed</Text>
          <Text style={styles.emptySubtext}>
            Any PayLah! receipts that fail deterministic parsing will appear here
            for one-tap confirmation.
          </Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.sectionLabel}>
            Pending Items ({items.length})
          </Text>

          <View style={styles.listContainer} testID={TEST_IDS.needsReview.list}>
            {items.map((item) => {
              const isSelected = selectedItem?.id === item.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => setSelectedId(item.id)}
                  style={[
                    styles.reviewRow,
                    isSelected ? styles.reviewRowSelected : null,
                  ]}
                  testID={reviewRowTestId(item.id)}
                >
                  <View style={styles.reviewRowHeader}>
                    <Text style={styles.reviewSubject}>{item.subject}</Text>
                    <View style={styles.reasonBadge}>
                      <Text style={styles.reasonBadgeText}>{item.reason}</Text>
                    </View>
                  </View>
                  <Text style={styles.reviewTimestamp}>
                    {formatSgtDateTime(item.receivedAt)}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {selectedItem !== null ? (
            <NeedsReviewResolutionForm
              key={selectedItem.id}
              categories={categories}
              errorMessage={errorMessage}
              isSubmitting={isSubmitting}
              item={selectedItem}
              onDismiss={onDismiss}
              onResolve={onResolve}
            />
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
  },
  backButton: {
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  backButtonText: {
    ...typography.bodyStrong,
    color: colors.accent,
  },
  headerTitle: {
    ...typography.heading,
  },
  headerSpacer: {
    width: 48,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
  },
  emptyTitle: {
    ...typography.heading,
    marginBottom: spacing.sm,
    textAlign: 'center',
  },
  emptySubtext: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  scrollContent: {
    padding: spacing.lg,
    gap: spacing.md,
  },
  sectionLabel: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  listContainer: {
    gap: spacing.sm,
  },
  reviewRow: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  reviewRowSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  reviewRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  reviewSubject: {
    ...typography.bodyStrong,
    flex: 1,
  },
  reasonBadge: {
    backgroundColor: badges.warning.backgroundColor,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
  },
  reasonBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: badges.warning.textColor,
  },
  reviewTimestamp: {
    ...typography.caption,
  },
  formCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.md,
  },
  formTitle: {
    ...typography.subheading,
  },
  rawToggleButton: {
    alignSelf: 'flex-start',
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
  },
  rawToggleText: {
    ...typography.caption,
    color: colors.accent,
    fontWeight: '600',
  },
  rawBodyBox: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rawBodyText: {
    ...typography.caption,
    color: colors.textPrimary,
  },
  errorBanner: {
    backgroundColor: badges.error.backgroundColor,
    borderRadius: radius.sm,
    padding: spacing.md,
  },
  errorBannerText: {
    ...typography.caption,
    color: badges.error.textColor,
    fontWeight: '600',
  },
  fieldLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  pill: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceMuted,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  pillSelected: {
    borderColor: colors.accent,
    backgroundColor: colors.accentSoft,
  },
  pillText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  pillTextSelected: {
    color: colors.accent,
    fontWeight: '700',
  },
  inlineFields: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  amountFieldWrap: {
    flex: 2,
    gap: spacing.xs,
  },
  currencyFieldWrap: {
    flex: 1,
    gap: spacing.xs,
  },
  input: {
    ...typography.body,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.surface,
    color: colors.textPrimary,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  confirmButton: {
    flex: 1,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  confirmButtonText: {
    ...typography.bodyStrong,
    color: colors.surface,
  },
  dismissButton: {
    backgroundColor: colors.surfaceMuted,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  dismissButtonText: {
    ...typography.bodyStrong,
    color: colors.textSecondary,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
