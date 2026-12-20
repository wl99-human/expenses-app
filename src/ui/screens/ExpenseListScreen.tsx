import { useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { formatMinor } from '../../domain';
import type { CategoryRow, TransactionRow } from '../../persistence';
import {
  formatSgtDateTime,
  formatYearMonthLabel,
  getTxnKindLabel,
  groupTransactionsBySgtDay,
} from '../formatters';
import { TEST_IDS, expenseRowTestId } from '../testIds';
import { badges, colors, radius, spacing, typography } from '../theme';
import type { ExpenseListSnapshot } from '../types';

export interface ExpenseListScreenProps {
  readonly snapshot: ExpenseListSnapshot;
  readonly isSyncing: boolean;
  readonly onPrevMonth: () => void;
  readonly onNextMonth: () => void;
  readonly onRefresh: () => void;
  readonly onSelectTransaction: (transactionId: string) => void;
  readonly onOpenNeedsReview: () => void;
  readonly onOpenSettings: () => void;
}

interface DaySection {
  readonly title: string;
  readonly dateKey: string;
  readonly data: TransactionRow[];
}

/** Primary monthly spend overview and SGT day-grouped transaction list. */
export function ExpenseListScreen({
  snapshot,
  isSyncing,
  onPrevMonth,
  onNextMonth,
  onRefresh,
  onSelectTransaction,
  onOpenNeedsReview,
  onOpenSettings,
}: ExpenseListScreenProps) {
  const monthLabel = formatYearMonthLabel(snapshot.yearMonth);
  const isInitialSync =
    isSyncing ||
    (snapshot.syncStatus.lastSuccessAt === null &&
      snapshot.syncStatus.status !== 'error' &&
      snapshot.syncStatus.status !== 'auth_required');

  const categoryById = useMemo(() => {
    const map = new Map<string, CategoryRow>();
    for (const category of snapshot.categories) {
      map.set(category.id, category);
    }
    return map;
  }, [snapshot.categories]);

  const sections = useMemo<DaySection[]>(
    () =>
      groupTransactionsBySgtDay(snapshot.transactions).map((group) => ({
        title: group.title,
        dateKey: group.dateKey,
        data: [...group.items],
      })),
    [snapshot.transactions],
  );

  return (
    <View style={styles.screen} testID={TEST_IDS.expenseList.screen}>
      <View style={styles.headerBar}>
        <Text style={styles.screenTitle}>Expenses</Text>
        <View style={styles.headerActions}>
          {snapshot.pendingReviewCount > 0 ? (
            <Pressable
              style={styles.reviewBadgeButton}
              testID={TEST_IDS.expenseList.needsReviewBadge}
              onPress={onOpenNeedsReview}
              accessibilityRole="button"
            >
              <Text style={styles.reviewBadgeText}>
                Review ({snapshot.pendingReviewCount})
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            style={styles.settingsButton}
            testID={TEST_IDS.expenseList.settingsButton}
            onPress={onOpenSettings}
            accessibilityRole="button"
          >
            <Text style={styles.settingsButtonText}>Settings</Text>
          </Pressable>
        </View>
      </View>

      {snapshot.syncStatus.needsReconnect ? (
        <View style={styles.authBanner} testID={TEST_IDS.expenseList.authBanner}>
          <View style={styles.authBannerCopy}>
            <Text style={styles.authBannerTitle}>Reconnect Gmail</Text>
            <Text style={styles.authBannerMessage}>
              {snapshot.syncStatus.userMessage}
            </Text>
          </View>
          <Pressable
            style={styles.authBannerButton}
            testID={TEST_IDS.expenseList.authBannerSettingsButton}
            onPress={onOpenSettings}
            accessibilityRole="button"
          >
            <Text style={styles.authBannerButtonText}>Open Settings</Text>
          </Pressable>
        </View>
      ) : null}

      <View style={styles.summaryCard}>
        <View style={styles.monthSwitcher}>
          <Pressable
            style={styles.monthNavButton}
            testID={TEST_IDS.expenseList.monthPrevButton}
            onPress={onPrevMonth}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
          >
            <Text style={styles.monthNavText}>{'<'}</Text>
          </Pressable>
          <Text
            style={styles.monthLabel}
            testID={TEST_IDS.expenseList.monthLabel}
          >
            {monthLabel}
          </Text>
          <Pressable
            style={styles.monthNavButton}
            testID={TEST_IDS.expenseList.monthNextButton}
            onPress={onNextMonth}
            accessibilityRole="button"
            accessibilityLabel="Next month"
          >
            <Text style={styles.monthNavText}>{'>'}</Text>
          </Pressable>
        </View>

        <Text style={styles.totalLabel}>Monthly Spend</Text>
        <Text
          style={[styles.totalAmount, typography.tabularNums]}
          testID={TEST_IDS.expenseList.monthlyTotal}
        >
          {formatMinor(snapshot.monthlyTotalMinor, snapshot.currency)}
        </Text>
      </View>

      {isSyncing ? (
        <View style={styles.syncBanner} testID={TEST_IDS.expenseList.syncBanner}>
          <ActivityIndicator size="small" color={colors.accent} />
          <Text style={styles.syncBannerText}>
            Syncing PayLah! receipts on device…
          </Text>
        </View>
      ) : null}

      <SectionList
        style={styles.list}
        contentContainerStyle={
          sections.length === 0 ? styles.emptyListContent : styles.listContent
        }
        testID={TEST_IDS.expenseList.sectionList}
        sections={sections}
        keyExtractor={(item) => item.id}
        stickySectionHeadersEnabled={false}
        refreshControl={
          <RefreshControl refreshing={isSyncing} onRefresh={onRefresh} />
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.dayHeader}>
            <Text style={styles.dayHeaderText}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item }) => {
          const categoryName =
            item.categoryId !== null
              ? (categoryById.get(item.categoryId)?.name ?? 'Uncategorized')
              : 'Uncategorized';
          const isNonSpend = item.countsTowardSpend === false;

          return (
            <Pressable
              style={[styles.rowCard, item.isExcluded && styles.rowCardExcluded]}
              testID={expenseRowTestId(item.id)}
              onPress={() => onSelectTransaction(item.id)}
              accessibilityRole="button"
            >
              <View style={styles.rowTop}>
                <Text style={styles.rowCounterparty} numberOfLines={1}>
                  {item.counterparty}
                </Text>
                <Text
                  style={[
                    styles.rowAmount,
                    item.isExcluded && styles.rowAmountExcluded,
                  ]}
                >
                  {formatMinor(item.amountMinor, item.currency)}
                </Text>
              </View>

              <View style={styles.rowMeta}>
                <Text style={styles.rowMetaText}>{categoryName}</Text>
                <Text style={styles.rowMetaText}> • </Text>
                <Text style={styles.rowMetaText}>
                  {formatSgtDateTime(item.occurredAt)}
                </Text>
              </View>

              {isNonSpend || item.isExcluded ? (
                <View style={styles.badgeRow}>
                  {isNonSpend ? (
                    <View style={[styles.badge, styles.nonSpendBadge]}>
                      <Text style={[styles.badgeText, styles.nonSpendBadgeText]}>
                        {getTxnKindLabel(item.kind)} · Not counted in spend
                      </Text>
                    </View>
                  ) : null}
                  {item.isExcluded ? (
                    <View style={[styles.badge, styles.excludedBadge]}>
                      <Text style={[styles.badgeText, styles.excludedBadgeText]}>
                        Excluded
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <View
            style={styles.emptyState}
            testID={TEST_IDS.expenseList.emptyState}
          >
            <Text style={styles.emptyTitle}>
              {isInitialSync ? 'Syncing receipts' : 'No receipts'}
            </Text>
            <Text
              style={styles.emptySubtext}
              testID={TEST_IDS.expenseList.emptyStateSubtext}
            >
              {isInitialSync
                ? 'Syncing initial receipts…'
                : `No PayLah! receipts found for ${monthLabel}. Pull down to refresh.`}
            </Text>
          </View>
        }
      />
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
  screenTitle: {
    ...typography.heading,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  reviewBadgeButton: {
    backgroundColor: badges.warning.backgroundColor,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  reviewBadgeText: {
    ...typography.caption,
    color: badges.warning.textColor,
    fontWeight: '700',
  },
  settingsButton: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  settingsButtonText: {
    ...typography.caption,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  authBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    padding: spacing.md,
    backgroundColor: colors.warningSoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.warning,
  },
  authBannerCopy: {
    flex: 1,
    gap: spacing.xs,
  },
  authBannerTitle: {
    ...typography.bodyStrong,
    color: colors.warning,
  },
  authBannerMessage: {
    ...typography.caption,
    color: colors.textPrimary,
  },
  authBannerButton: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.warning,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  authBannerButtonText: {
    ...typography.caption,
    color: colors.warning,
    fontWeight: '700',
  },
  summaryCard: {
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    padding: spacing.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  monthSwitcher: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  monthNavButton: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceMuted,
  },
  monthNavText: {
    ...typography.subheading,
    color: colors.textPrimary,
  },
  monthLabel: {
    ...typography.subheading,
  },
  totalLabel: {
    ...typography.caption,
  },
  totalAmount: {
    ...typography.amountHero,
  },
  syncBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
  },
  syncBannerText: {
    ...typography.caption,
    color: colors.accent,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
  },
  emptyListContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  dayHeader: {
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  dayHeaderText: {
    ...typography.caption,
    color: colors.textMuted,
    fontWeight: '700',
  },
  rowCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  rowCardExcluded: {
    opacity: 0.75,
  },
  rowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowCounterparty: {
    ...typography.bodyStrong,
    flex: 1,
  },
  rowAmount: {
    ...typography.amountRow,
  },
  rowAmountExcluded: {
    color: colors.textMuted,
    textDecorationLine: 'line-through',
  },
  rowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowMetaText: {
    ...typography.caption,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  badge: {
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
  },
  nonSpendBadge: {
    backgroundColor: badges.nonSpend.backgroundColor,
  },
  nonSpendBadgeText: {
    color: badges.nonSpend.textColor,
  },
  excludedBadge: {
    backgroundColor: badges.excluded.backgroundColor,
  },
  excludedBadgeText: {
    color: badges.excluded.textColor,
  },
  badgeText: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  emptyTitle: {
    ...typography.subheading,
  },
  emptySubtext: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
  },
});
