import type { CategoryRule, TxnKind } from '../domain';
import type { ParseResult, RawMessage } from './index';

export interface InsertTransactionPortInput {
  readonly id: string;
  readonly sourceId: string;
  readonly sourceMessageId: string;
  readonly providerId: string;
  readonly providerRef: string | null;
  readonly kind: TxnKind;
  readonly amountMinor: number;
  readonly currency: string;
  readonly counterparty: string;
  readonly occurredAt: string;
  readonly parserVersion: string;
  readonly isExcluded?: boolean | undefined;
  readonly categoryId?: string | null | undefined;
  readonly note?: string | null | undefined;
  readonly nowIso?: string | undefined;
}

export interface InsertTransactionPortResult {
  readonly inserted: boolean;
}

export interface TransactionStoragePort {
  insertIfNew(input: InsertTransactionPortInput): InsertTransactionPortResult;
}

export interface UpsertReviewPortInput {
  readonly id: string;
  readonly sourceId: string;
  readonly sourceMessageId: string;
  readonly providerId?: string | null | undefined;
  readonly receivedAt: string;
  readonly subject: string;
  readonly bodyText: string;
  readonly reason: string;
  readonly partialJson?: string | null | undefined;
  readonly nowIso?: string | undefined;
}

export interface ReviewStoragePort {
  upsertPending(input: UpsertReviewPortInput): unknown;
}

export interface CategoryRuleStoragePort {
  listRules(): readonly CategoryRule[];
}

export type SyncStateStatusPort =
  | 'idle'
  | 'syncing'
  | 'error'
  | 'auth_required';

export interface SyncStateRecordPort {
  readonly sourceId: string;
  readonly cursor: string | null;
  readonly status: SyncStateStatusPort;
  readonly lastSyncAt: string | null;
  readonly lastSuccessAt: string | null;
  readonly lastErrorCode: string | null;
  readonly updatedAt: string;
}

export interface UpsertSyncStatePortInput {
  readonly sourceId: string;
  readonly cursor?: string | null | undefined;
  readonly status: SyncStateStatusPort;
  readonly lastSyncAt?: string | null | undefined;
  readonly lastSuccessAt?: string | null | undefined;
  readonly lastErrorCode?: string | null | undefined;
  readonly nowIso?: string | undefined;
}

export interface SyncStateStoragePort {
  getBySourceId(sourceId: string): SyncStateRecordPort | null;
  upsertState(input: UpsertSyncStatePortInput): SyncStateRecordPort;
}

export interface IngestionStoragePorts {
  readonly transactions: TransactionStoragePort;
  readonly reviews: ReviewStoragePort;
  readonly categories: CategoryRuleStoragePort;
  readonly syncState: SyncStateStoragePort;
}

export type RegistryParseOutcome =
  | { readonly matched: false }
  | {
      readonly matched: true;
      readonly parserId: string;
      readonly result: ParseResult;
    };

export interface ParserLookup {
  parse(msg: RawMessage): RegistryParseOutcome;
}
