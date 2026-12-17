import type { TxnKind } from '../domain';
import type {
  SyncCoordinatorOutcome,
  SyncStatusSummary,
  SyncTriggerReason,
} from '../ingestion';
import type {
  CategoryRow,
  ReviewItemRow,
  TransactionRow,
} from '../persistence';

export type AppRoute =
  | { readonly name: 'onboarding' }
  | { readonly name: 'expense-list' }
  | { readonly name: 'expense-detail'; readonly transactionId: string }
  | { readonly name: 'needs-review' }
  | { readonly name: 'settings' };

export interface ExpenseListSnapshot {
  readonly yearMonth: string;
  readonly currency: string;
  readonly monthlyTotalMinor: number;
  readonly transactions: readonly TransactionRow[];
  readonly categories: readonly CategoryRow[];
  readonly pendingReviewCount: number;
  readonly syncStatus: SyncStatusSummary;
}

export interface BootstrapSnapshot {
  readonly authenticated: boolean;
  readonly accountEmail: string | null;
  readonly snapshot: ExpenseListSnapshot;
}

export type OnboardingSignInResult =
  | {
      readonly status: 'authenticated';
      readonly accountEmail: string;
      readonly snapshot: ExpenseListSnapshot;
    }
  | {
      readonly status: 'cancelled' | 'access_denied' | 'scope_missing' | 'error';
      readonly message: string;
    };

export interface ExpenseEditInput {
  readonly transactionId: string;
  readonly categoryId: string | null;
  readonly note: string | null;
  readonly isExcluded: boolean;
  readonly rememberChoice: boolean;
}

export interface ReviewResolutionDraft {
  readonly kind: TxnKind;
  readonly amountInput: string;
  readonly currency: string;
  readonly counterparty: string;
  readonly occurredAt: string;
  readonly categoryId: string | null;
}

export interface ResolveReviewInput extends ReviewResolutionDraft {
  readonly reviewId: string;
}

export interface AppRuntime {
  readonly isE2EFakeMode: boolean;
  bootstrap(): Promise<BootstrapSnapshot>;
  connectGmail(): Promise<OnboardingSignInResult>;
  loadMonthSnapshot(yearMonth: string): Promise<ExpenseListSnapshot>;
  syncNow(
    trigger: SyncTriggerReason,
    yearMonth: string,
  ): Promise<{
    readonly outcome: SyncCoordinatorOutcome;
    readonly snapshot: ExpenseListSnapshot;
  }>;
  reauthenticate(yearMonth: string): Promise<{
    readonly status:
      | 'authenticated'
      | 'cancelled'
      | 'access_denied'
      | 'scope_missing'
      | 'error';
    readonly message?: string | undefined;
    readonly snapshot: ExpenseListSnapshot;
    readonly accountEmail: string | null;
  }>;
  getAccountEmail(): Promise<string | null>;
  saveExpenseEdit(
    input: ExpenseEditInput,
    yearMonth: string,
  ): Promise<ExpenseListSnapshot>;
  listPendingReviews(): Promise<readonly ReviewItemRow[]>;
  resolveReviewItem(
    input: ResolveReviewInput,
    yearMonth: string,
  ): Promise<{
    readonly snapshot: ExpenseListSnapshot;
    readonly pendingReviews: readonly ReviewItemRow[];
  }>;
  dismissReviewItem(
    reviewId: string,
    yearMonth: string,
  ): Promise<{
    readonly snapshot: ExpenseListSnapshot;
    readonly pendingReviews: readonly ReviewItemRow[];
  }>;
  disconnectAndWipe(): Promise<void>;
}
