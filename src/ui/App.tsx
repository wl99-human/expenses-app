import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { DEFAULT_CURRENCY } from '../domain';
import { GMAIL_SOURCE_ID, buildSyncStatusSummary } from '../ingestion';
import type { ReviewItemRow } from '../persistence';
import { createAppRuntime } from './appRuntime';
import { formatCurrentSgtYearMonth, shiftYearMonth } from './formatters';
import { ExpenseDetailScreen } from './screens/ExpenseDetailScreen';
import { ExpenseListScreen } from './screens/ExpenseListScreen';
import { NeedsReviewScreen } from './screens/NeedsReviewScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { colors, radius, spacing, typography } from './theme';
import type {
  AppRoute,
  AppRuntime,
  ExpenseEditInput,
  ExpenseListSnapshot,
  ResolveReviewInput,
} from './types';

export interface AppProps {
  readonly runtime?: AppRuntime | undefined;
  readonly [key: string]: unknown;
}

function createInitialEmptySnapshot(yearMonth: string): ExpenseListSnapshot {
  return {
    yearMonth,
    currency: DEFAULT_CURRENCY,
    monthlyTotalMinor: 0,
    transactions: [],
    categories: [],
    pendingReviewCount: 0,
    syncStatus: buildSyncStatusSummary(null, { sourceId: GMAIL_SOURCE_ID }),
  };
}

function toSanitizedUserMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

/** Root 5-screen hub-and-spoke shell wiring on-device runtime, sync lifecycle, and UI screens. */
export function App({ runtime }: AppProps = {}) {
  const [fallbackRuntime] = useState<AppRuntime>(
    () => runtime ?? createAppRuntime(),
  );
  const effectiveRuntime = runtime ?? fallbackRuntime;

  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(true);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);
  const [bootstrapAttempt, setBootstrapAttempt] = useState<number>(0);

  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [route, setRoute] = useState<AppRoute>({ name: 'onboarding' });
  const [snapshot, setSnapshot] = useState<ExpenseListSnapshot>(() =>
    createInitialEmptySnapshot(formatCurrentSgtYearMonth()),
  );
  const [pendingReviews, setPendingReviews] = useState<readonly ReviewItemRow[]>(
    [],
  );

  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isSavingDetail, setIsSavingDetail] = useState<boolean>(false);
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);
  const [isSettingsBusy, setIsSettingsBusy] = useState<boolean>(false);

  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  const mountedRef = useRef<boolean>(true);
  const authenticatedRef = useRef<boolean>(authenticated);
  const activeYearMonthRef = useRef<string>(snapshot.yearMonth);
  const appStateRef = useRef<string | null | undefined>(AppState.currentState);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    authenticatedRef.current = authenticated;
  }, [authenticated]);

  useEffect(() => {
    activeYearMonthRef.current = snapshot.yearMonth;
  }, [snapshot.yearMonth]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const boot = await effectiveRuntime.bootstrap();
        if (cancelled) {
          return;
        }
        setSnapshot(boot.snapshot);
        activeYearMonthRef.current = boot.snapshot.yearMonth;
        setAccountEmail(boot.accountEmail);
        setAuthenticated(boot.authenticated);
        authenticatedRef.current = boot.authenticated;
        setRoute(
          boot.authenticated
            ? { name: 'expense-list' }
            : { name: 'onboarding' },
        );
        setBootstrapError(null);
        setIsBootstrapping(false);

        if (boot.authenticated) {
          setIsSyncing(true);
          try {
            const syncResult = await effectiveRuntime.syncNow(
              'app_open',
              boot.snapshot.yearMonth,
            );
            if (
              !cancelled &&
              authenticatedRef.current &&
              activeYearMonthRef.current === boot.snapshot.yearMonth
            ) {
              setSnapshot(syncResult.snapshot);
            }
          } catch {
            // Sync errors surface via persisted syncStatus in Expense List and Settings.
          } finally {
            if (!cancelled) {
              setIsSyncing(false);
            }
          }
        }
      } catch {
        if (cancelled) {
          return;
        }
        setBootstrapError(
          'Unable to unlock the encrypted ledger. Please try again.',
        );
        setIsBootstrapping(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [effectiveRuntime, bootstrapAttempt]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      if (
        authenticatedRef.current &&
        nextState === 'active' &&
        (prevState === 'background' || prevState === 'inactive')
      ) {
        void (async () => {
          setIsSyncing(true);
          try {
            const targetMonth = activeYearMonthRef.current;
            const result = await effectiveRuntime.syncNow(
              'app_open',
              targetMonth,
            );
            if (
              mountedRef.current &&
              authenticatedRef.current &&
              activeYearMonthRef.current === targetMonth
            ) {
              setSnapshot(result.snapshot);
            }
          } catch {
            // Sync failures are reflected through syncStatus on next read.
          } finally {
            if (mountedRef.current) {
              setIsSyncing(false);
            }
          }
        })();
      }
    });

    return () => {
      subscription?.remove();
    };
  }, [effectiveRuntime]);

  const detailTransaction =
    route.name === 'expense-detail'
      ? snapshot.transactions.find((txn) => txn.id === route.transactionId)
      : undefined;

  const handleRetryBootstrap = useCallback(() => {
    setIsBootstrapping(true);
    setBootstrapError(null);
    setBootstrapAttempt((prev) => prev + 1);
  }, []);

  const handleConnectGmail = useCallback(async () => {
    if (isConnecting) {
      return;
    }
    setIsConnecting(true);
    setOnboardingError(null);
    try {
      const result = await effectiveRuntime.connectGmail();
      if (!mountedRef.current) {
        return;
      }
      if (result.status === 'authenticated') {
        setAuthenticated(true);
        authenticatedRef.current = true;
        setAccountEmail(result.accountEmail);
        setSnapshot(result.snapshot);
        activeYearMonthRef.current = result.snapshot.yearMonth;
        setRoute({ name: 'expense-list' });
      } else {
        setOnboardingError(result.message);
      }
    } catch {
      if (mountedRef.current) {
        setOnboardingError(
          'Unable to sign in to Gmail right now. Please try again.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsConnecting(false);
      }
    }
  }, [effectiveRuntime, isConnecting]);

  const handleShiftMonth = useCallback(
    async (deltaMonths: number) => {
      const previousMonth = activeYearMonthRef.current;
      const nextMonth = shiftYearMonth(snapshot.yearMonth, deltaMonths);
      activeYearMonthRef.current = nextMonth;
      try {
        const nextSnapshot = await effectiveRuntime.loadMonthSnapshot(nextMonth);
        if (mountedRef.current && activeYearMonthRef.current === nextMonth) {
          setSnapshot(nextSnapshot);
        }
      } catch {
        if (activeYearMonthRef.current === nextMonth) {
          activeYearMonthRef.current = previousMonth;
        }
        // Keep current month snapshot if load fails.
      }
    },
    [effectiveRuntime, snapshot.yearMonth],
  );

  const handleRefresh = useCallback(async () => {
    if (isSyncing) {
      return;
    }
    setIsSyncing(true);
    const targetMonth = snapshot.yearMonth;
    try {
      const result = await effectiveRuntime.syncNow(
        'pull_to_refresh',
        targetMonth,
      );
      if (
        mountedRef.current &&
        authenticatedRef.current &&
        activeYearMonthRef.current === targetMonth
      ) {
        setSnapshot(result.snapshot);
      }
    } catch {
      // Errors surface via syncStatus banner.
    } finally {
      if (mountedRef.current) {
        setIsSyncing(false);
      }
    }
  }, [effectiveRuntime, isSyncing, snapshot.yearMonth]);

  const handleSelectTransaction = useCallback((transactionId: string) => {
    setDetailError(null);
    setRoute({ name: 'expense-detail', transactionId });
  }, []);

  const handleOpenNeedsReview = useCallback(async () => {
    setReviewError(null);
    try {
      const items = await effectiveRuntime.listPendingReviews();
      if (mountedRef.current) {
        setPendingReviews(items);
        setRoute({ name: 'needs-review' });
      }
    } catch {
      // Stay on expense list if reading pending reviews fails.
    }
  }, [effectiveRuntime]);

  const handleOpenSettings = useCallback(() => {
    setSettingsError(null);
    setRoute({ name: 'settings' });
  }, []);

  const handleSaveExpenseEdit = useCallback(
    async (input: ExpenseEditInput) => {
      if (isSavingDetail) {
        return;
      }
      setIsSavingDetail(true);
      setDetailError(null);
      try {
        const nextSnapshot = await effectiveRuntime.saveExpenseEdit(
          input,
          snapshot.yearMonth,
        );
        if (mountedRef.current) {
          setSnapshot(nextSnapshot);
          setDetailError(null);
          setRoute({ name: 'expense-list' });
        }
      } catch (error) {
        if (mountedRef.current) {
          setDetailError(
            toSanitizedUserMessage(error, 'Unable to save expense changes.'),
          );
        }
      } finally {
        if (mountedRef.current) {
          setIsSavingDetail(false);
        }
      }
    },
    [effectiveRuntime, isSavingDetail, snapshot.yearMonth],
  );

  const handleResolveReview = useCallback(
    async (input: ResolveReviewInput) => {
      if (isSubmittingReview) {
        return;
      }
      setIsSubmittingReview(true);
      setReviewError(null);
      try {
        const result = await effectiveRuntime.resolveReviewItem(
          input,
          snapshot.yearMonth,
        );
        if (mountedRef.current) {
          setSnapshot(result.snapshot);
          setPendingReviews(result.pendingReviews);
          setReviewError(null);
        }
      } catch (error) {
        if (mountedRef.current) {
          setReviewError(
            toSanitizedUserMessage(error, 'Unable to save resolved receipt.'),
          );
        }
      } finally {
        if (mountedRef.current) {
          setIsSubmittingReview(false);
        }
      }
    },
    [effectiveRuntime, isSubmittingReview, snapshot.yearMonth],
  );

  const handleDismissReview = useCallback(
    async (reviewId: string) => {
      if (isSubmittingReview) {
        return;
      }
      setIsSubmittingReview(true);
      setReviewError(null);
      try {
        const result = await effectiveRuntime.dismissReviewItem(
          reviewId,
          snapshot.yearMonth,
        );
        if (mountedRef.current) {
          setSnapshot(result.snapshot);
          setPendingReviews(result.pendingReviews);
        }
      } catch (error) {
        if (mountedRef.current) {
          setReviewError(
            toSanitizedUserMessage(error, 'Unable to dismiss receipt.'),
          );
        }
      } finally {
        if (mountedRef.current) {
          setIsSubmittingReview(false);
        }
      }
    },
    [effectiveRuntime, isSubmittingReview, snapshot.yearMonth],
  );

  const handleSettingsSyncNow = useCallback(async () => {
    if (isSettingsBusy) {
      return;
    }
    setIsSettingsBusy(true);
    setSettingsError(null);
    try {
      const result = await effectiveRuntime.syncNow(
        'manual_retry',
        snapshot.yearMonth,
      );
      if (mountedRef.current) {
        setSnapshot(result.snapshot);
      }
    } catch {
      if (mountedRef.current) {
        setSettingsError('Unable to sync receipts right now. Please try again.');
      }
    } finally {
      if (mountedRef.current) {
        setIsSettingsBusy(false);
      }
    }
  }, [effectiveRuntime, isSettingsBusy, snapshot.yearMonth]);

  const handleReauthenticate = useCallback(async () => {
    if (isSettingsBusy) {
      return;
    }
    setIsSettingsBusy(true);
    setSettingsError(null);
    try {
      const result = await effectiveRuntime.reauthenticate(snapshot.yearMonth);
      if (!mountedRef.current) {
        return;
      }
      setSnapshot(result.snapshot);
      setAccountEmail(result.accountEmail);
      if (result.status === 'authenticated') {
        setSettingsError(null);
      } else {
        setSettingsError(
          result.message ?? 'Unable to re-authenticate Gmail. Please try again.',
        );
      }
    } catch {
      if (mountedRef.current) {
        setSettingsError(
          'Unable to re-authenticate Gmail right now. Please try again.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsSettingsBusy(false);
      }
    }
  }, [effectiveRuntime, isSettingsBusy, snapshot.yearMonth]);

  const handleDisconnectAndWipe = useCallback(async () => {
    if (isSettingsBusy) {
      return;
    }
    setIsSettingsBusy(true);
    setSettingsError(null);
    try {
      await effectiveRuntime.disconnectAndWipe();
      if (!mountedRef.current) {
        return;
      }
      const currentMonth = formatCurrentSgtYearMonth();
      setAuthenticated(false);
      authenticatedRef.current = false;
      setAccountEmail(null);
      setPendingReviews([]);
      setOnboardingError(null);
      setDetailError(null);
      setReviewError(null);
      setSettingsError(null);
      activeYearMonthRef.current = currentMonth;
      setSnapshot(createInitialEmptySnapshot(currentMonth));
      setRoute({ name: 'onboarding' });
    } catch {
      if (mountedRef.current) {
        setSettingsError(
          'Unable to wipe local data right now. Please try again.',
        );
      }
    } finally {
      if (mountedRef.current) {
        setIsSettingsBusy(false);
      }
    }
  }, [effectiveRuntime, isSettingsBusy]);

  function renderContent() {
    if (isBootstrapping) {
      return (
        <View style={styles.centerState} testID="app-bootstrap-loading">
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.loadingText}>Loading encrypted ledger…</Text>
        </View>
      );
    }

    if (bootstrapError !== null) {
      return (
        <View style={styles.centerState} testID="app-bootstrap-error">
          <Text style={styles.errorTitle}>Unable to Open Ledger</Text>
          <Text style={styles.errorMessage}>{bootstrapError}</Text>
          <Pressable
            style={styles.retryButton}
            testID="app-bootstrap-retry-button"
            onPress={handleRetryBootstrap}
            accessibilityRole="button"
          >
            <Text style={styles.retryButtonText}>Retry</Text>
          </Pressable>
        </View>
      );
    }

    switch (route.name) {
      case 'onboarding':
        return (
          <OnboardingScreen
            isConnecting={isConnecting}
            errorMessage={onboardingError}
            onConnect={() => {
              void handleConnectGmail();
            }}
          />
        );

      case 'expense-list':
        return (
          <ExpenseListScreen
            snapshot={snapshot}
            isSyncing={isSyncing}
            onPrevMonth={() => {
              void handleShiftMonth(-1);
            }}
            onNextMonth={() => {
              void handleShiftMonth(1);
            }}
            onRefresh={() => {
              void handleRefresh();
            }}
            onSelectTransaction={handleSelectTransaction}
            onOpenNeedsReview={() => {
              void handleOpenNeedsReview();
            }}
            onOpenSettings={handleOpenSettings}
          />
        );

      case 'expense-detail':
        if (detailTransaction === undefined) {
          return (
            <ExpenseListScreen
              snapshot={snapshot}
              isSyncing={isSyncing}
              onPrevMonth={() => {
                void handleShiftMonth(-1);
              }}
              onNextMonth={() => {
                void handleShiftMonth(1);
              }}
              onRefresh={() => {
                void handleRefresh();
              }}
              onSelectTransaction={handleSelectTransaction}
              onOpenNeedsReview={() => {
                void handleOpenNeedsReview();
              }}
              onOpenSettings={handleOpenSettings}
            />
          );
        }
        return (
          <ExpenseDetailScreen
            transaction={detailTransaction}
            categories={snapshot.categories}
            isSaving={isSavingDetail}
            errorMessage={detailError}
            onBack={() => {
              setDetailError(null);
              setRoute({ name: 'expense-list' });
            }}
            onSave={(input) => {
              void handleSaveExpenseEdit(input);
            }}
          />
        );

      case 'needs-review':
        return (
          <NeedsReviewScreen
            items={pendingReviews}
            categories={snapshot.categories}
            isSubmitting={isSubmittingReview}
            errorMessage={reviewError}
            onBack={() => {
              setReviewError(null);
              setRoute({ name: 'expense-list' });
            }}
            onResolve={(input) => {
              void handleResolveReview(input);
            }}
            onDismiss={(reviewId) => {
              void handleDismissReview(reviewId);
            }}
          />
        );

      case 'settings':
        return (
          <SettingsScreen
            accountEmail={accountEmail}
            syncStatus={snapshot.syncStatus}
            isBusy={isSettingsBusy}
            errorMessage={settingsError}
            onBack={() => {
              setSettingsError(null);
              setRoute({ name: 'expense-list' });
            }}
            onSyncNow={() => {
              void handleSettingsSyncNow();
            }}
            onReauthenticate={() => {
              void handleReauthenticate();
            }}
            onDisconnectAndWipe={() => {
              void handleDisconnectAndWipe();
            }}
          />
        );
    }
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <View style={styles.container}>{renderContent()}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  container: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl,
    gap: spacing.md,
    backgroundColor: colors.canvas,
  },
  loadingText: {
    ...typography.body,
    color: colors.textSecondary,
  },
  errorTitle: {
    ...typography.heading,
    textAlign: 'center',
  },
  errorMessage: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    backgroundColor: colors.accent,
    borderRadius: radius.md,
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.md,
  },
  retryButtonText: {
    ...typography.bodyStrong,
    color: colors.surface,
  },
});
