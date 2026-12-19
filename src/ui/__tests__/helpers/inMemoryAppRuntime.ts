import { describe, expect, it } from '@jest/globals';
import {
  DEFAULT_CURRENCY,
  DEFAULT_SEED_CATEGORY_RULES,
  SYSTEM_CATEGORIES,
  buildUserCategoryRuleDraft,
  calculateSpendTotal,
  countsTowardSpend,
  normalizeCurrency,
  parseMajorToMinor,
  resolveCategoryId,
  type CategoryRule,
  type TxnKind,
} from '../../../domain';
import {
  GMAIL_SOURCE_ID,
  buildSyncStatusSummary,
  type BackgroundAvailability,
  type SyncCoordinatorOutcome,
  type SyncStateRecordPort,
  type SyncTriggerReason,
} from '../../../ingestion';
import type {
  CategoryRow,
  ReviewItemRow,
  TransactionRow,
} from '../../../persistence';
import { formatCurrentSgtYearMonth, toSgtDateKey } from '../../formatters';
import type {
  AppRuntime,
  BootstrapSnapshot,
  ExpenseEditInput,
  ExpenseListSnapshot,
  OnboardingSignInResult,
  ResolveReviewInput,
} from '../../types';

const DEFAULT_ACCOUNT_EMAIL = 'alex.tan@example.com' as const;
const DEFAULT_NOW_ISO = '2026-12-15T12:00:00.000Z' as const;
const DEFAULT_NOW_MS = Date.parse(DEFAULT_NOW_ISO);

type ConnectFailureOutcome = Extract<
  OnboardingSignInResult,
  { readonly status: 'cancelled' | 'access_denied' | 'scope_missing' | 'error' }
>;

export interface ReauthFailureOutcome {
  readonly status: 'cancelled' | 'access_denied' | 'scope_missing' | 'error';
  readonly message: string;
}

export interface InMemoryAppRuntimeOptions {
  readonly initialAuthenticated?: boolean | undefined;
  readonly accountEmail?: string | undefined;
  readonly initialSyncState?: Partial<SyncStateRecordPort> | undefined;
  readonly backgroundAvailability?: BackgroundAvailability | undefined;
  readonly nowMs?: (() => number) | undefined;
}

export interface InMemorySyncCall {
  readonly trigger: SyncTriggerReason;
  readonly yearMonth: string;
}

export interface InMemoryAppRuntime extends AppRuntime {
  readonly syncCalls: readonly InMemorySyncCall[];
  readonly userRules: readonly CategoryRule[];
  readonly wipedCount: number;
  setBootstrapError(message: string | null): void;
  setNextConnectFailure(failure: ConnectFailureOutcome | null): void;
  setNextReauthFailure(failure: ReauthFailureOutcome | null): void;
  setNextSaveError(message: string | null): void;
  setNextResolveError(message: string | null): void;
  setSyncState(patch: Partial<SyncStateRecordPort>): void;
  enqueuePendingReview(item: ReviewItemRow): void;
}

function buildSystemCategories(createdAt: string): CategoryRow[] {
  return SYSTEM_CATEGORIES.map((seed) => ({
    id: seed.id,
    name: seed.name,
    icon: seed.icon,
    color: seed.color,
    isSystem: seed.isSystem,
    sortOrder: seed.sortOrder,
    createdAt,
  }));
}

function makeSeedTransaction(input: {
  readonly id: string;
  readonly sourceMessageId: string;
  readonly providerRef: string;
  readonly kind: TxnKind;
  readonly amountMinor: number;
  readonly counterparty: string;
  readonly occurredAt: string;
  readonly rules: readonly CategoryRule[];
}): TransactionRow {
  return {
    id: input.id,
    sourceId: GMAIL_SOURCE_ID,
    sourceMessageId: input.sourceMessageId,
    providerId: 'dbs-paylah',
    providerRef: input.providerRef,
    kind: input.kind,
    amountMinor: input.amountMinor,
    currency: DEFAULT_CURRENCY,
    counterparty: input.counterparty,
    occurredAt: input.occurredAt,
    parserVersion: 'dbs-paylah@1.0.0',
    countsTowardSpend: countsTowardSpend(input.kind),
    isExcluded: false,
    categoryId: resolveCategoryId(input.counterparty, input.rules),
    note: null,
    createdAt: input.occurredAt,
    updatedAt: input.occurredAt,
  };
}

function buildInitialTransactions(
  rules: readonly CategoryRule[],
): TransactionRow[] {
  return [
    makeSeedTransaction({
      id: 'txn-e2e-1',
      sourceMessageId: 'e2e-msg-001',
      providerRef: 'PAYLAH-E2E-001',
      kind: 'merchant_payment',
      amountMinor: 1250,
      counterparty: 'Kopitiam Example',
      occurredAt: '2026-12-15T04:30:00.000Z',
      rules,
    }),
    makeSeedTransaction({
      id: 'txn-e2e-2',
      sourceMessageId: 'e2e-msg-002',
      providerRef: 'PAYLAH-E2E-002',
      kind: 'bill_payment',
      amountMinor: 8400,
      counterparty: 'SP Group Example',
      occurredAt: '2026-12-14T01:15:00.000Z',
      rules,
    }),
    makeSeedTransaction({
      id: 'txn-e2e-3',
      sourceMessageId: 'e2e-msg-003',
      providerRef: 'PAYLAH-E2E-003',
      kind: 'transfer_sent',
      amountMinor: 2500,
      counterparty: 'Alex Lim',
      occurredAt: '2026-12-14T00:45:00.000Z',
      rules,
    }),
    makeSeedTransaction({
      id: 'txn-e2e-4',
      sourceMessageId: 'e2e-msg-004',
      providerRef: 'PAYLAH-E2E-004',
      kind: 'refund',
      amountMinor: 1000,
      counterparty: 'Merchant Refund Example',
      occurredAt: '2026-12-15T03:00:00.000Z',
      rules,
    }),
    makeSeedTransaction({
      id: 'txn-e2e-5',
      sourceMessageId: 'e2e-msg-005',
      providerRef: 'PAYLAH-E2E-005',
      kind: 'inflow',
      amountMinor: 5000,
      counterparty: 'Wallet Top-Up Example',
      occurredAt: '2026-12-15T02:00:00.000Z',
      rules,
    }),
    makeSeedTransaction({
      id: 'txn-e2e-nov-1',
      sourceMessageId: 'e2e-msg-nov-001',
      providerRef: 'PAYLAH-E2E-NOV-001',
      kind: 'merchant_payment',
      amountMinor: 3200,
      counterparty: 'FairPrice Example',
      occurredAt: '2026-11-20T05:00:00.000Z',
      rules,
    }),
  ];
}

function buildInitialReviews(): ReviewItemRow[] {
  return [
    {
      id: 'rev-e2e-1',
      sourceId: GMAIL_SOURCE_ID,
      sourceMessageId: 'e2e-msg-006',
      providerId: 'dbs-paylah',
      receivedAt: '2026-12-15T10:01:00.000Z',
      subject: 'PayLah! Transaction Alert',
      bodyText: [
        'PayLah! Alert Notice',
        'Merchant: Cafe Example',
        'Amount: S$18.90',
        'Date & Time: 15 Dec 2026, 18:00 SGT',
        'Transaction Ref: PAYLAH-E2E-REV-006',
      ].join('\n'),
      reason: 'UNRECOGNIZED_TEMPLATE',
      partialJson: JSON.stringify({
        kind: 'merchant_payment',
        currency: 'SGD',
        occurredAt: '2026-12-15T10:00:00.000Z',
      }),
      status: 'pending',
      resolvedTransactionId: null,
      createdAt: '2026-12-15T10:01:00.000Z',
      updatedAt: '2026-12-15T10:01:00.000Z',
    },
  ];
}

/**
 * Deterministic in-memory `AppRuntime` for UI integration tests using only synthetic `@example.com` fixtures.
 */
export function createInMemoryAppRuntime(
  options: InMemoryAppRuntimeOptions = {},
): InMemoryAppRuntime {
  const nowMs = options.nowMs ?? (() => DEFAULT_NOW_MS);
  const configuredEmail = options.accountEmail ?? DEFAULT_ACCOUNT_EMAIL;
  const bgAvailability: BackgroundAvailability =
    options.backgroundAvailability ?? 'available';

  let authenticated = options.initialAuthenticated ?? false;
  let accountEmail: string | null = authenticated ? configuredEmail : null;
  let categoriesList: CategoryRow[] = buildSystemCategories(DEFAULT_NOW_ISO);
  let rules: CategoryRule[] = [...DEFAULT_SEED_CATEGORY_RULES];
  let transactionsList: TransactionRow[] = authenticated
    ? buildInitialTransactions(rules)
    : [];
  let reviewList: ReviewItemRow[] = authenticated ? buildInitialReviews() : [];
  let syncState: SyncStateRecordPort | null = authenticated
    ? {
        sourceId: GMAIL_SOURCE_ID,
        cursor: 'hist-100',
        status: 'idle',
        lastSyncAt: DEFAULT_NOW_ISO,
        lastSuccessAt: DEFAULT_NOW_ISO,
        lastErrorCode: null,
        updatedAt: DEFAULT_NOW_ISO,
        ...options.initialSyncState,
      }
    : null;
  let refreshBatchApplied = false;
  let idCounter = 1;
  let wipedCounter = 0;

  let bootstrapError: string | null = null;
  let nextConnectFailure: ConnectFailureOutcome | null = null;
  let nextReauthFailure: ReauthFailureOutcome | null = null;
  let nextSaveError: string | null = null;
  let nextResolveError: string | null = null;

  const syncCallsLog: InMemorySyncCall[] = [];
  const addedUserRules: CategoryRule[] = [];

  function nextNowIso(): string {
    return new Date(nowMs()).toISOString();
  }

  function nextId(prefix: string): string {
    const id = `${prefix}-${idCounter}`;
    idCounter += 1;
    return id;
  }

  function seedInitialLedger(): void {
    const timestamp = nextNowIso();
    categoriesList = buildSystemCategories(timestamp);
    rules = [...DEFAULT_SEED_CATEGORY_RULES, ...addedUserRules];
    transactionsList = buildInitialTransactions(rules);
    reviewList = buildInitialReviews();
    refreshBatchApplied = false;
    syncState = {
      sourceId: GMAIL_SOURCE_ID,
      cursor: 'hist-100',
      status: 'idle',
      lastSyncAt: timestamp,
      lastSuccessAt: timestamp,
      lastErrorCode: null,
      updatedAt: timestamp,
    };
  }

  function buildSnapshot(yearMonth: string): ExpenseListSnapshot {
    const monthTransactions = transactionsList
      .filter((txn) => toSgtDateKey(txn.occurredAt).startsWith(`${yearMonth}-`))
      .sort((a, b) => (b.occurredAt > a.occurredAt ? 1 : -1));

    const monthlyTotalMinor = calculateSpendTotal(
      monthTransactions,
      DEFAULT_CURRENCY,
    );
    const pendingReviewCount = reviewList.filter(
      (item) => item.status === 'pending',
    ).length;

    return {
      yearMonth,
      currency: DEFAULT_CURRENCY,
      monthlyTotalMinor,
      transactions: monthTransactions,
      categories: categoriesList,
      pendingReviewCount,
      syncStatus: buildSyncStatusSummary(syncState, {
        sourceId: GMAIL_SOURCE_ID,
        backgroundAvailability: bgAvailability,
      }),
    };
  }

  function buildEmptySnapshot(yearMonth: string): ExpenseListSnapshot {
    return {
      yearMonth,
      currency: DEFAULT_CURRENCY,
      monthlyTotalMinor: 0,
      transactions: [],
      categories: [],
      pendingReviewCount: 0,
      syncStatus: buildSyncStatusSummary(null, {
        sourceId: GMAIL_SOURCE_ID,
        backgroundAvailability: bgAvailability,
      }),
    };
  }

  return {
    isE2EFakeMode: true,

    get syncCalls(): readonly InMemorySyncCall[] {
      return syncCallsLog;
    },

    get userRules(): readonly CategoryRule[] {
      return addedUserRules;
    },

    get wipedCount(): number {
      return wipedCounter;
    },

    setBootstrapError(message: string | null): void {
      bootstrapError = message;
    },

    setNextConnectFailure(failure: ConnectFailureOutcome | null): void {
      nextConnectFailure = failure;
    },

    setNextReauthFailure(failure: ReauthFailureOutcome | null): void {
      nextReauthFailure = failure;
    },

    setNextSaveError(message: string | null): void {
      nextSaveError = message;
    },

    setNextResolveError(message: string | null): void {
      nextResolveError = message;
    },

    setSyncState(patch: Partial<SyncStateRecordPort>): void {
      const timestamp = nextNowIso();
      syncState = {
        sourceId: GMAIL_SOURCE_ID,
        cursor: syncState?.cursor ?? 'hist-100',
        status: syncState?.status ?? 'idle',
        lastSyncAt: syncState?.lastSyncAt ?? timestamp,
        lastSuccessAt: syncState?.lastSuccessAt ?? timestamp,
        lastErrorCode: syncState?.lastErrorCode ?? null,
        updatedAt: timestamp,
        ...patch,
      };
    },

    enqueuePendingReview(item: ReviewItemRow): void {
      reviewList = [...reviewList, item];
    },

    async bootstrap(): Promise<BootstrapSnapshot> {
      if (bootstrapError !== null) {
        const message = bootstrapError;
        bootstrapError = null;
        throw new Error(message);
      }

      const currentMonth = formatCurrentSgtYearMonth(nowMs());
      if (!authenticated || accountEmail === null) {
        return {
          authenticated: false,
          accountEmail: null,
          snapshot: buildEmptySnapshot(currentMonth),
        };
      }

      return {
        authenticated: true,
        accountEmail,
        snapshot: buildSnapshot(currentMonth),
      };
    },

    async connectGmail(): Promise<OnboardingSignInResult> {
      if (nextConnectFailure !== null) {
        const failure = nextConnectFailure;
        nextConnectFailure = null;
        return failure;
      }

      authenticated = true;
      accountEmail = configuredEmail;
      seedInitialLedger();

      const currentMonth = formatCurrentSgtYearMonth(nowMs());
      return {
        status: 'authenticated',
        accountEmail,
        snapshot: buildSnapshot(currentMonth),
      };
    },

    async loadMonthSnapshot(yearMonth: string): Promise<ExpenseListSnapshot> {
      if (!authenticated) {
        return buildEmptySnapshot(yearMonth);
      }
      return buildSnapshot(yearMonth);
    },

    async syncNow(
      trigger: SyncTriggerReason,
      yearMonth: string,
    ): Promise<{
      readonly outcome: SyncCoordinatorOutcome;
      readonly snapshot: ExpenseListSnapshot;
    }> {
      syncCallsLog.push({ trigger, yearMonth });

      if (!authenticated) {
        return {
          outcome: { kind: 'skipped_unauthenticated', trigger },
          snapshot: buildEmptySnapshot(yearMonth),
        };
      }

      if (syncState?.status === 'auth_required') {
        return {
          outcome: {
            kind: 'executed',
            trigger,
            report: {
              status: 'auth_required',
              sourceId: GMAIL_SOURCE_ID,
              insertedCount: 0,
              duplicateCount: 0,
              reviewCount: 0,
              ignoredCount: 0,
              pagesFetched: 0,
              checkpointCursor: syncState.cursor,
              errorCode: 'AUTH_REQUIRED',
            },
          },
          snapshot: buildSnapshot(yearMonth),
        };
      }

      let insertedCount = 0;
      if (trigger === 'pull_to_refresh' && !refreshBatchApplied) {
        refreshBatchApplied = true;
        insertedCount = 1;
        transactionsList = [
          makeSeedTransaction({
            id: 'txn-e2e-refresh-1',
            sourceMessageId: 'e2e-msg-007',
            providerRef: 'PAYLAH-E2E-007',
            kind: 'merchant_payment',
            amountMinor: 680,
            counterparty: 'Toast Box Example',
            occurredAt: '2026-12-16T00:45:00.000Z',
            rules,
          }),
          ...transactionsList,
        ];
      }

      const timestamp = nextNowIso();
      syncState = {
        sourceId: GMAIL_SOURCE_ID,
        cursor: refreshBatchApplied ? 'hist-101' : (syncState?.cursor ?? 'hist-100'),
        status: 'idle',
        lastSyncAt: timestamp,
        lastSuccessAt: timestamp,
        lastErrorCode: null,
        updatedAt: timestamp,
      };

      return {
        outcome: {
          kind: 'executed',
          trigger,
          report: {
            status: 'completed',
            sourceId: GMAIL_SOURCE_ID,
            insertedCount,
            duplicateCount: 0,
            reviewCount: 0,
            ignoredCount: 0,
            pagesFetched: 1,
            checkpointCursor: syncState.cursor,
            errorCode: null,
          },
        },
        snapshot: buildSnapshot(yearMonth),
      };
    },

    async reauthenticate(yearMonth: string) {
      if (nextReauthFailure !== null) {
        const failure = nextReauthFailure;
        nextReauthFailure = null;
        return {
          status: failure.status,
          message: failure.message,
          snapshot: buildSnapshot(yearMonth),
          accountEmail,
        };
      }

      authenticated = true;
      accountEmail = configuredEmail;
      const timestamp = nextNowIso();
      syncState = {
        sourceId: GMAIL_SOURCE_ID,
        cursor: syncState?.cursor ?? 'hist-100',
        status: 'idle',
        lastSyncAt: timestamp,
        lastSuccessAt: timestamp,
        lastErrorCode: null,
        updatedAt: timestamp,
      };

      return {
        status: 'authenticated' as const,
        accountEmail,
        snapshot: buildSnapshot(yearMonth),
      };
    },

    async getAccountEmail(): Promise<string | null> {
      return accountEmail;
    },

    async saveExpenseEdit(
      input: ExpenseEditInput,
      yearMonth: string,
    ): Promise<ExpenseListSnapshot> {
      if (nextSaveError !== null) {
        const message = nextSaveError;
        nextSaveError = null;
        throw new Error(message);
      }

      const timestamp = nextNowIso();
      const target = transactionsList.find(
        (txn) => txn.id === input.transactionId,
      );
      if (target === undefined) {
        throw new Error('Transaction not found');
      }

      const updated: TransactionRow = {
        ...target,
        categoryId: input.categoryId,
        note: input.note,
        isExcluded: input.isExcluded,
        updatedAt: timestamp,
      };

      transactionsList = transactionsList.map((txn) =>
        txn.id === input.transactionId ? updated : txn,
      );

      if (
        input.rememberChoice &&
        input.categoryId !== null &&
        input.categoryId.trim().length > 0
      ) {
        const draft = buildUserCategoryRuleDraft(
          updated.counterparty,
          input.categoryId,
        );
        const newRule: CategoryRule = {
          id: nextId('rule'),
          ...draft,
        };
        addedUserRules.push(newRule);
        rules = [...DEFAULT_SEED_CATEGORY_RULES, ...addedUserRules];
      }

      return buildSnapshot(yearMonth);
    },

    async listPendingReviews(): Promise<readonly ReviewItemRow[]> {
      return reviewList.filter((item) => item.status === 'pending');
    },

    async resolveReviewItem(input: ResolveReviewInput, yearMonth: string) {
      if (nextResolveError !== null) {
        const message = nextResolveError;
        nextResolveError = null;
        throw new Error(message);
      }

      const review = reviewList.find((item) => item.id === input.reviewId);
      if (review === undefined) {
        throw new Error('Review item not found.');
      }

      const normalizedCurrency = normalizeCurrency(input.currency);
      const amountMinor = parseMajorToMinor(
        input.amountInput,
        normalizedCurrency,
      );
      if (amountMinor <= 0) {
        throw new Error('Enter a valid positive amount.');
      }

      const counterparty = input.counterparty.trim();
      if (counterparty.length === 0) {
        throw new Error('Enter a merchant or counterparty name.');
      }

      const parsedMs = Date.parse(input.occurredAt);
      if (!Number.isFinite(parsedMs)) {
        throw new Error('Enter a valid date and time.');
      }

      const timestamp = nextNowIso();
      const newTxnId = nextId('txn-resolved');
      const resolvedTxn: TransactionRow = {
        id: newTxnId,
        sourceId: review.sourceId,
        sourceMessageId: review.sourceMessageId,
        providerId: review.providerId ?? 'manual-review',
        providerRef: null,
        kind: input.kind,
        amountMinor,
        currency: normalizedCurrency,
        counterparty,
        occurredAt: new Date(parsedMs).toISOString(),
        parserVersion: 'manual-review@1.0.0',
        countsTowardSpend: countsTowardSpend(input.kind),
        isExcluded: false,
        categoryId: input.categoryId,
        note: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      };

      transactionsList = [resolvedTxn, ...transactionsList];
      reviewList = reviewList.map((item) =>
        item.id === input.reviewId
          ? {
              ...item,
              status: 'resolved',
              resolvedTransactionId: newTxnId,
              updatedAt: timestamp,
            }
          : item,
      );

      return {
        snapshot: buildSnapshot(yearMonth),
        pendingReviews: reviewList.filter((item) => item.status === 'pending'),
      };
    },

    async dismissReviewItem(reviewId: string, yearMonth: string) {
      const timestamp = nextNowIso();
      reviewList = reviewList.map((item) =>
        item.id === reviewId
          ? {
              ...item,
              status: 'dismissed',
              updatedAt: timestamp,
            }
          : item,
      );

      return {
        snapshot: buildSnapshot(yearMonth),
        pendingReviews: reviewList.filter((item) => item.status === 'pending'),
      };
    },

    async disconnectAndWipe(): Promise<void> {
      authenticated = false;
      accountEmail = null;
      transactionsList = [];
      reviewList = [];
      syncState = null;
      refreshBatchApplied = false;
      addedUserRules.length = 0;
      rules = [...DEFAULT_SEED_CATEGORY_RULES];
      wipedCounter += 1;
    },
  };
}

if (
  typeof expect === 'function' &&
  typeof expect.getState === 'function' &&
  expect.getState().testPath?.endsWith('inMemoryAppRuntime.ts')
) {
  describe('inMemoryAppRuntime helper', () => {
    it('supports synthetic onboarding, spend calculation, and disconnect wipe', async () => {
      const runtime = createInMemoryAppRuntime();
      const boot = await runtime.bootstrap();
      expect(boot.authenticated).toBe(false);

      const signIn = await runtime.connectGmail();
      expect(signIn.status).toBe('authenticated');
      if (signIn.status === 'authenticated') {
        expect(signIn.accountEmail).toBe('alex.tan@example.com');
        expect(signIn.snapshot.monthlyTotalMinor).toBe(12150);
      }

      await runtime.disconnectAndWipe();
      expect(runtime.wipedCount).toBe(1);
      const afterWipe = await runtime.bootstrap();
      expect(afterWipe.authenticated).toBe(false);
    });
  });
}
