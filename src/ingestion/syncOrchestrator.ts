import { resolveCategoryId, type CategoryRule } from '../domain';
import {
  classifySourceError,
  SourceAdapterError,
  type SourceErrorCode,
} from './errors';
import type { RawMessage, SourceAdapter, SyncCheckpoint } from './index';
import type { IngestionStoragePorts, ParserLookup } from './ports';

const DEFAULT_MAX_PAGES = 50;

export type SyncReportStatus =
  | 'completed'
  | 'already_running'
  | 'auth_required'
  | 'error';

export interface SyncReport {
  readonly status: SyncReportStatus;
  readonly sourceId: string;
  readonly insertedCount: number;
  readonly duplicateCount: number;
  readonly reviewCount: number;
  readonly ignoredCount: number;
  readonly pagesFetched: number;
  readonly checkpointCursor: string | null;
  readonly errorCode: SourceErrorCode | null;
}

export interface SyncOrchestratorOptions {
  readonly parsers: ParserLookup;
  readonly storage: IngestionStoragePorts;
  readonly now?: (() => string) | undefined;
  readonly generateId?: (() => string) | undefined;
}

export interface SyncRunOptions {
  readonly signal?: AbortSignal | undefined;
  readonly maxPages?: number | undefined;
}

interface SyncCounters {
  insertedCount: number;
  duplicateCount: number;
  reviewCount: number;
  ignoredCount: number;
  pagesFetched: number;
}

function defaultNow(): string {
  return new Date().toISOString();
}

function defaultGenerateId(): string {
  return `id_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Coordinates incremental SourceAdapter pagination, ProviderParserRegistry routing,
 * domain categorization, duplicate-safe persistence, and post-batch checkpoint durability.
 */
export class SyncOrchestrator {
  private readonly parsers: ParserLookup;
  private readonly storage: IngestionStoragePorts;
  private readonly now: () => string;
  private readonly generateId: () => string;
  private readonly activeSources = new Set<string>();

  constructor(options: SyncOrchestratorOptions) {
    this.parsers = options.parsers;
    this.storage = options.storage;
    this.now = options.now ?? defaultNow;
    this.generateId = options.generateId ?? defaultGenerateId;
  }

  /**
   * Executes a single-flight sync for `adapter.id`, enforcing per-sourceId mutex,
   * at-most-once expired checkpoint recovery, and post-batch checkpoint commits.
   */
  async sync(
    adapter: SourceAdapter,
    options?: SyncRunOptions,
  ): Promise<SyncReport> {
    const maxPages = options?.maxPages ?? DEFAULT_MAX_PAGES;
    if (!Number.isInteger(maxPages) || maxPages < 1) {
      throw new RangeError('maxPages must be an integer >= 1');
    }

    if (this.activeSources.has(adapter.id)) {
      return {
        status: 'already_running',
        sourceId: adapter.id,
        insertedCount: 0,
        duplicateCount: 0,
        reviewCount: 0,
        ignoredCount: 0,
        pagesFetched: 0,
        checkpointCursor: null,
        errorCode: null,
      };
    }

    this.activeSources.add(adapter.id);
    try {
      const counters: SyncCounters = {
        insertedCount: 0,
        duplicateCount: 0,
        reviewCount: 0,
        ignoredCount: 0,
        pagesFetched: 0,
      };

      const effectiveSignal = options?.signal ?? new AbortController().signal;
      const initialState = this.storage.syncState.getBySourceId(adapter.id);
      let persistedCursor: string | null = initialState?.cursor ?? null;
      let fetchCursor: string | null = persistedCursor;
      let fetchUpdatedAt: string = initialState?.updatedAt ?? this.now();

      try {
        const startedAt = this.now();
        this.storage.syncState.upsertState({
          sourceId: adapter.id,
          status: 'syncing',
          lastSyncAt: startedAt,
          nowIso: startedAt,
        });

        let hasRetriedExpiredCheckpoint = false;

        while (counters.pagesFetched < maxPages) {
          if (effectiveSignal.aborted) {
            throw new SourceAdapterError('SYNC_ABORTED');
          }

          const cp: SyncCheckpoint | null =
            fetchCursor !== null
              ? {
                  sourceId: adapter.id,
                  cursor: fetchCursor,
                  updatedAt: fetchUpdatedAt,
                }
              : null;

          let page: { messages: RawMessage[]; next: SyncCheckpoint };
          try {
            page = await adapter.fetchSince(cp, effectiveSignal);
          } catch (err) {
            const code = classifySourceError(err, effectiveSignal);
            if (code === 'CHECKPOINT_EXPIRED' && !hasRetriedExpiredCheckpoint) {
              hasRetriedExpiredCheckpoint = true;
              fetchCursor = null;
              continue;
            }
            throw new SourceAdapterError(code);
          }

          counters.pagesFetched += 1;
          const previousFetchCursor = fetchCursor;

          if (page.messages.length > 0) {
            const rules = this.storage.categories.listRules();
            for (const msg of page.messages) {
              if (effectiveSignal.aborted) {
                throw new SourceAdapterError('SYNC_ABORTED');
              }
              this.processMessage(msg, rules, counters);
            }
          }

          const cursorAdvanced = page.next.cursor !== previousFetchCursor;
          if (page.messages.length > 0 || cursorAdvanced) {
            const checkpointSavedAt = this.now();
            persistedCursor = page.next.cursor;
            fetchCursor = page.next.cursor;
            fetchUpdatedAt = page.next.updatedAt;
            this.storage.syncState.upsertState({
              sourceId: adapter.id,
              cursor: persistedCursor,
              status: 'syncing',
              lastSyncAt: checkpointSavedAt,
              lastSuccessAt: checkpointSavedAt,
              lastErrorCode: null,
              nowIso: checkpointSavedAt,
            });
          }

          if (page.messages.length === 0 || !cursorAdvanced) {
            break;
          }
        }

        const finishedAt = this.now();
        this.storage.syncState.upsertState({
          sourceId: adapter.id,
          status: 'idle',
          lastSuccessAt: finishedAt,
          lastErrorCode: null,
          nowIso: finishedAt,
        });

        return {
          status: 'completed',
          sourceId: adapter.id,
          ...counters,
          checkpointCursor: persistedCursor,
          errorCode: null,
        };
      } catch (err) {
        const errorCode = classifySourceError(err, effectiveSignal);
        const nextStatus =
          errorCode === 'AUTH_REQUIRED' ? 'auth_required' : 'error';
        const failedAt = this.now();
        this.storage.syncState.upsertState({
          sourceId: adapter.id,
          status: nextStatus,
          lastErrorCode: errorCode,
          nowIso: failedAt,
        });

        return {
          status: nextStatus,
          sourceId: adapter.id,
          ...counters,
          checkpointCursor: persistedCursor,
          errorCode,
        };
      }
    } finally {
      this.activeSources.delete(adapter.id);
    }
  }

  private processMessage(
    msg: RawMessage,
    rules: readonly CategoryRule[],
    counters: SyncCounters,
  ): void {
    const outcome = this.parsers.parse(msg);
    if (!outcome.matched) {
      counters.ignoredCount += 1;
      return;
    }

    const nowIso = this.now();
    if (outcome.result.status === 'ok') {
      const txn = outcome.result.txn;
      const categoryId = resolveCategoryId(txn.counterparty, rules);
      const insertResult = this.storage.transactions.insertIfNew({
        id: this.generateId(),
        sourceId: msg.sourceId,
        sourceMessageId: msg.sourceMessageId,
        providerId: txn.providerId,
        providerRef: txn.providerRef,
        kind: txn.kind,
        amountMinor: txn.amountMinor,
        currency: txn.currency,
        counterparty: txn.counterparty,
        occurredAt: txn.occurredAt,
        parserVersion: txn.parserVersion,
        categoryId,
        nowIso,
      });
      if (insertResult.inserted) {
        counters.insertedCount += 1;
      } else {
        counters.duplicateCount += 1;
      }
      return;
    }

    const partialJson =
      outcome.result.partial !== undefined
        ? JSON.stringify(outcome.result.partial)
        : null;
    this.storage.reviews.upsertPending({
      id: this.generateId(),
      sourceId: msg.sourceId,
      sourceMessageId: msg.sourceMessageId,
      providerId: outcome.parserId,
      receivedAt: msg.receivedAt,
      subject: msg.subject,
      bodyText: msg.bodyText,
      reason: outcome.result.reason,
      partialJson,
      nowIso,
    });
    counters.reviewCount += 1;
  }
}
