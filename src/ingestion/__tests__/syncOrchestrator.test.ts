import { describe, expect, it } from '@jest/globals';
import {
  DEFAULT_SEED_CATEGORY_RULES,
  type CategoryRule,
} from '../../domain';
import { SourceAdapterError } from '../errors';
import type {
  ParsedTransaction,
  RawMessage,
  SourceAdapter,
  SyncCheckpoint,
} from '../index';
import type {
  IngestionStoragePorts,
  InsertTransactionPortInput,
  InsertTransactionPortResult,
  ParserLookup,
  RegistryParseOutcome,
  SyncStateRecordPort,
  UpsertReviewPortInput,
  UpsertSyncStatePortInput,
} from '../ports';
import { SyncOrchestrator } from '../syncOrchestrator';

function makeRawMessage(
  id: string,
  overrides: Partial<RawMessage> = {},
): RawMessage {
  return {
    sourceId: 'gmail_default',
    sourceMessageId: id,
    receivedAt: '2026-12-13T10:00:00.000Z',
    from: 'paylah.alert@example.com',
    subject: `PayLah! receipt ${id}`,
    bodyText: `You paid SGD 12.50 to Kopitiam Example (${id})`,
    ...overrides,
  };
}

function makeParsedTxn(
  ref: string | null,
  overrides: Partial<ParsedTransaction> = {},
): ParsedTransaction {
  return {
    providerId: 'dbs-paylah',
    providerRef: ref,
    kind: 'merchant_payment',
    amountMinor: 1250,
    currency: 'SGD',
    counterparty: 'Kopitiam Example',
    occurredAt: '2026-12-13T10:00:00.000Z',
    parserVersion: 'dbs-paylah@1.0.0',
    ...overrides,
  };
}

interface FakeStorageContext {
  readonly ports: IngestionStoragePorts;
  readonly insertedTxns: InsertTransactionPortInput[];
  readonly upsertedReviews: UpsertReviewPortInput[];
  readonly syncStateCalls: UpsertSyncStatePortInput[];
  readonly eventLog: string[];
  setSyncState(record: SyncStateRecordPort | null): void;
  setRules(rules: readonly CategoryRule[]): void;
  failInsertOnMessageId(messageId: string, error: Error): void;
}

function createFakeStorage(
  initialState: SyncStateRecordPort | null = null,
): FakeStorageContext {
  const insertedTxns: InsertTransactionPortInput[] = [];
  const upsertedReviews: UpsertReviewPortInput[] = [];
  const syncStateCalls: UpsertSyncStatePortInput[] = [];
  const eventLog: string[] = [];

  const seenByRef = new Set<string>();
  const seenByMsg = new Set<string>();
  const reviewsByMsg = new Map<string, UpsertReviewPortInput>();
  const statesBySource = new Map<string, SyncStateRecordPort>();
  if (initialState) {
    statesBySource.set(initialState.sourceId, initialState);
  }

  let rules: readonly CategoryRule[] = DEFAULT_SEED_CATEGORY_RULES;
  let failMessageId: string | null = null;
  let failError: Error | null = null;

  const ports: IngestionStoragePorts = {
    transactions: {
      insertIfNew(
        input: InsertTransactionPortInput,
      ): InsertTransactionPortResult {
        eventLog.push(`txn:${input.sourceMessageId}`);
        if (failMessageId === input.sourceMessageId && failError) {
          throw failError;
        }
        if (input.providerRef !== null) {
          const refKey = `${input.providerId}::${input.providerRef}`;
          if (seenByRef.has(refKey)) {
            return { inserted: false };
          }
          seenByRef.add(refKey);
        }
        const msgKey = `${input.sourceId}::${input.sourceMessageId}`;
        if (seenByMsg.has(msgKey)) {
          return { inserted: false };
        }
        seenByMsg.add(msgKey);
        insertedTxns.push(input);
        return { inserted: true };
      },
    },
    reviews: {
      upsertPending(input: UpsertReviewPortInput): UpsertReviewPortInput {
        eventLog.push(`review:${input.sourceMessageId}`);
        reviewsByMsg.set(`${input.sourceId}::${input.sourceMessageId}`, input);
        upsertedReviews.push(input);
        return input;
      },
    },
    categories: {
      listRules(): readonly CategoryRule[] {
        return rules;
      },
    },
    syncState: {
      getBySourceId(sourceId: string): SyncStateRecordPort | null {
        return statesBySource.get(sourceId) ?? null;
      },
      upsertState(input: UpsertSyncStatePortInput): SyncStateRecordPort {
        eventLog.push(
          `syncState:${input.status}:${input.cursor === undefined ? 'keep' : String(input.cursor)}`,
        );
        syncStateCalls.push(input);
        const existing = statesBySource.get(input.sourceId);
        const now = input.nowIso ?? '2026-12-14T00:00:00.000Z';
        const nextRecord: SyncStateRecordPort = {
          sourceId: input.sourceId,
          cursor:
            input.cursor !== undefined
              ? input.cursor
              : (existing?.cursor ?? null),
          status: input.status,
          lastSyncAt:
            input.lastSyncAt !== undefined
              ? input.lastSyncAt
              : (existing?.lastSyncAt ?? null),
          lastSuccessAt:
            input.lastSuccessAt !== undefined
              ? input.lastSuccessAt
              : (existing?.lastSuccessAt ?? null),
          lastErrorCode:
            input.lastErrorCode !== undefined
              ? input.lastErrorCode
              : (existing?.lastErrorCode ?? null),
          updatedAt: now,
        };
        statesBySource.set(input.sourceId, nextRecord);
        return nextRecord;
      },
    },
  };

  return {
    ports,
    insertedTxns,
    upsertedReviews,
    syncStateCalls,
    eventLog,
    setSyncState(record) {
      if (record === null) {
        statesBySource.clear();
      } else {
        statesBySource.set(record.sourceId, record);
      }
    },
    setRules(nextRules) {
      rules = nextRules;
    },
    failInsertOnMessageId(messageId, error) {
      failMessageId = messageId;
      failError = error;
    },
  };
}

function createScriptedParserLookup(
  outcomes: Record<string, RegistryParseOutcome>,
): ParserLookup {
  return {
    parse(msg: RawMessage): RegistryParseOutcome {
      return outcomes[msg.sourceMessageId] ?? { matched: false };
    },
  };
}

describe('SyncOrchestrator', () => {
  it('validates maxPages >= 1 before running or locking mutex and supports default clock/id generators', async () => {
    const storage = createFakeStorage();
    let fetchCalls = 0;
    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince(cp) {
        fetchCalls += 1;
        if (cp === null) {
          return {
            messages: [makeRawMessage('msg_default_gen')],
            next: {
              sourceId: 'gmail_default',
              cursor: '1',
              updatedAt: '2026-12-14T00:00:00.000Z',
            },
          };
        }
        return {
          messages: [],
          next: {
            sourceId: 'gmail_default',
            cursor: '1',
            updatedAt: '2026-12-14T00:00:00.000Z',
          },
        };
      },
    };
    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({
        msg_default_gen: {
          matched: true,
          parserId: 'dbs-paylah',
          result: { status: 'ok', txn: makeParsedTxn('REF-DEFAULT-GEN') },
        },
      }),
      storage: storage.ports,
    });

    await expect(
      orchestrator.sync(adapter, { maxPages: 0 }),
    ).rejects.toThrow(/maxPages/);
    await expect(
      orchestrator.sync(adapter, { maxPages: -2 }),
    ).rejects.toThrow(/maxPages/);
    await expect(
      orchestrator.sync(adapter, { maxPages: 1.5 }),
    ).rejects.toThrow(/maxPages/);
    expect(fetchCalls).toBe(0);

    // Default clock/id generators and valid run still execute cleanly after rejected maxPages
    const okReport = await orchestrator.sync(adapter);
    expect(okReport.status).toBe('completed');
    expect(okReport.insertedCount).toBe(1);
    expect(storage.insertedTxns[0]?.id).toMatch(/^id_/);
    expect(fetchCalls).toBe(2);
  });

  it('ignores unmatched messages, categorizes and inserts ok transactions, counts duplicates, routes reviews, and saves checkpoint strictly after page persistence', async () => {
    const storage = createFakeStorage();
    let tick = 0;
    let idSeq = 0;

    const msgIgnored = makeRawMessage('msg_ignored', {
      from: 'newsletter@example.invalid',
    });
    const msgOk = makeRawMessage('msg_ok');
    const msgDuplicate = makeRawMessage('msg_dup');
    const msgReviewWithPartial = makeRawMessage('msg_rev_partial');
    const msgReviewNoPartial = makeRawMessage('msg_rev_empty');

    const parsers = createScriptedParserLookup({
      msg_ignored: { matched: false },
      msg_ok: {
        matched: true,
        parserId: 'dbs-paylah',
        result: {
          status: 'ok',
          txn: makeParsedTxn('REF-OK-1', {
            counterparty: 'Kopitiam Example',
          }),
        },
      },
      msg_dup: {
        matched: true,
        parserId: 'dbs-paylah',
        result: {
          status: 'ok',
          txn: makeParsedTxn('REF-OK-1', {
            counterparty: 'Kopitiam Example',
          }),
        },
      },
      msg_rev_partial: {
        matched: true,
        parserId: 'dbs-paylah',
        result: {
          status: 'review',
          reason: 'MISSING_AMOUNT',
          partial: { counterparty: 'Unknown Merchant' },
        },
      },
      msg_rev_empty: {
        matched: true,
        parserId: 'dbs-paylah',
        result: {
          status: 'review',
          reason: 'PARSER_EXCEPTION',
        },
      },
    });

    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince(cp) {
        if (cp === null) {
          return {
            messages: [
              msgIgnored,
              msgOk,
              msgDuplicate,
              msgReviewWithPartial,
              msgReviewNoPartial,
            ],
            next: {
              sourceId: 'gmail_default',
              cursor: 'cursor-1',
              updatedAt: '2026-12-14T00:01:00.000Z',
            },
          };
        }
        return {
          messages: [],
          next: {
            sourceId: 'gmail_default',
            cursor: cp.cursor,
            updatedAt: '2026-12-14T00:02:00.000Z',
          },
        };
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers,
      storage: storage.ports,
      now: () => `2026-12-14T00:00:0${++tick}.000Z`,
      generateId: () => `id_${++idSeq}`,
    });

    const report = await orchestrator.sync(adapter);

    expect(report).toEqual({
      status: 'completed',
      sourceId: 'gmail_default',
      insertedCount: 1,
      duplicateCount: 1,
      reviewCount: 2,
      ignoredCount: 1,
      pagesFetched: 2,
      checkpointCursor: 'cursor-1',
      errorCode: null,
    });

    expect(storage.insertedTxns).toHaveLength(1);
    expect(storage.insertedTxns[0]).toMatchObject({
      id: 'id_1',
      sourceId: 'gmail_default',
      sourceMessageId: 'msg_ok',
      providerId: 'dbs-paylah',
      providerRef: 'REF-OK-1',
      categoryId: 'cat_food_dining',
    });

    expect(storage.upsertedReviews).toHaveLength(2);
    expect(storage.upsertedReviews[0]).toMatchObject({
      id: 'id_3',
      sourceMessageId: 'msg_rev_partial',
      providerId: 'dbs-paylah',
      reason: 'MISSING_AMOUNT',
      partialJson: JSON.stringify({ counterparty: 'Unknown Merchant' }),
    });
    expect(storage.upsertedReviews[1]).toMatchObject({
      id: 'id_4',
      sourceMessageId: 'msg_rev_empty',
      providerId: 'dbs-paylah',
      reason: 'PARSER_EXCEPTION',
      partialJson: null,
    });

    // Checkpoint write must occur strictly AFTER all page messages persist
    expect(storage.eventLog).toEqual([
      'syncState:syncing:keep',
      'txn:msg_ok',
      'txn:msg_dup',
      'review:msg_rev_partial',
      'review:msg_rev_empty',
      'syncState:syncing:cursor-1',
      'syncState:idle:keep',
    ]);

    const finalState = storage.ports.syncState.getBySourceId('gmail_default');
    expect(finalState).toMatchObject({
      sourceId: 'gmail_default',
      cursor: 'cursor-1',
      status: 'idle',
      lastErrorCode: null,
    });
    expect(finalState?.lastSuccessAt).not.toBeNull();
  });

  it('resumes from persisted sync_state.cursor and skips checkpoint write when paging returns 0 messages and same cursor', async () => {
    const storage = createFakeStorage({
      sourceId: 'gmail_default',
      cursor: 'cursor-10',
      status: 'idle',
      lastSyncAt: '2026-12-13T10:00:00.000Z',
      lastSuccessAt: '2026-12-13T10:00:00.000Z',
      lastErrorCode: null,
      updatedAt: '2026-12-13T10:00:00.000Z',
    });

    const receivedCheckpoints: (SyncCheckpoint | null)[] = [];
    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince(cp) {
        receivedCheckpoints.push(cp);
        return {
          messages: [],
          next: {
            sourceId: 'gmail_default',
            cursor: 'cursor-10',
            updatedAt: '2026-12-14T00:05:00.000Z',
          },
        };
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({}),
      storage: storage.ports,
      now: () => '2026-12-14T00:05:00.000Z',
    });

    const report = await orchestrator.sync(adapter);
    expect(receivedCheckpoints).toEqual([
      {
        sourceId: 'gmail_default',
        cursor: 'cursor-10',
        updatedAt: '2026-12-13T10:00:00.000Z',
      },
    ]);
    expect(report).toEqual({
      status: 'completed',
      sourceId: 'gmail_default',
      insertedCount: 0,
      duplicateCount: 0,
      reviewCount: 0,
      ignoredCount: 0,
      pagesFetched: 1,
      checkpointCursor: 'cursor-10',
      errorCode: null,
    });

    // Must not rewrite cursor when 0 messages and same cursor
    expect(storage.syncStateCalls).toEqual([
      {
        sourceId: 'gmail_default',
        status: 'syncing',
        lastSyncAt: '2026-12-14T00:05:00.000Z',
        nowIso: '2026-12-14T00:05:00.000Z',
      },
      {
        sourceId: 'gmail_default',
        status: 'idle',
        lastSuccessAt: '2026-12-14T00:05:00.000Z',
        lastErrorCode: null,
        nowIso: '2026-12-14T00:05:00.000Z',
      },
    ]);
  });

  it('persists new cursor when empty page advances cursor and stops paging', async () => {
    const storage = createFakeStorage({
      sourceId: 'gmail_default',
      cursor: 'cursor-10',
      status: 'idle',
      lastSyncAt: '2026-12-13T10:00:00.000Z',
      lastSuccessAt: '2026-12-13T10:00:00.000Z',
      lastErrorCode: null,
      updatedAt: '2026-12-13T10:00:00.000Z',
    });

    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince() {
        return {
          messages: [],
          next: {
            sourceId: 'gmail_default',
            cursor: 'cursor-11',
            updatedAt: '2026-12-14T00:06:00.000Z',
          },
        };
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({}),
      storage: storage.ports,
      now: () => '2026-12-14T00:06:00.000Z',
    });

    const report = await orchestrator.sync(adapter);
    expect(report.checkpointCursor).toBe('cursor-11');
    expect(report.pagesFetched).toBe(1);
    expect(
      storage.ports.syncState.getBySourceId('gmail_default')?.cursor,
    ).toBe('cursor-11');
  });

  it('preserves existing cursor and lastSuccessAt on mid-batch persistence failure', async () => {
    const storage = createFakeStorage({
      sourceId: 'gmail_default',
      cursor: 'cursor-prev',
      status: 'idle',
      lastSyncAt: '2026-12-13T10:00:00.000Z',
      lastSuccessAt: '2026-12-13T09:55:00.000Z',
      lastErrorCode: null,
      updatedAt: '2026-12-13T10:00:00.000Z',
    });

    storage.failInsertOnMessageId('msg_2', new Error('SQLITE_FULL'));

    const parsers = createScriptedParserLookup({
      msg_1: {
        matched: true,
        parserId: 'dbs-paylah',
        result: { status: 'ok', txn: makeParsedTxn('REF-1') },
      },
      msg_2: {
        matched: true,
        parserId: 'dbs-paylah',
        result: { status: 'ok', txn: makeParsedTxn('REF-2') },
      },
    });

    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince() {
        return {
          messages: [makeRawMessage('msg_1'), makeRawMessage('msg_2')],
          next: {
            sourceId: 'gmail_default',
            cursor: 'cursor-next-should-not-commit',
            updatedAt: '2026-12-14T00:10:00.000Z',
          },
        };
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers,
      storage: storage.ports,
      now: () => '2026-12-14T00:10:00.000Z',
      generateId: () => 'id_fixed',
    });

    const report = await orchestrator.sync(adapter);
    expect(report).toEqual({
      status: 'error',
      sourceId: 'gmail_default',
      insertedCount: 1,
      duplicateCount: 0,
      reviewCount: 0,
      ignoredCount: 0,
      pagesFetched: 1,
      checkpointCursor: 'cursor-prev',
      errorCode: 'SYNC_FAILED',
    });

    const state = storage.ports.syncState.getBySourceId('gmail_default');
    expect(state).toMatchObject({
      cursor: 'cursor-prev',
      status: 'error',
      lastSuccessAt: '2026-12-13T09:55:00.000Z',
      lastErrorCode: 'SYNC_FAILED',
    });
  });

  it('retries once with cp = null on CHECKPOINT_EXPIRED and succeeds when retry succeeds', async () => {
    const storage = createFakeStorage({
      sourceId: 'gmail_default',
      cursor: 'expired-history-id',
      status: 'idle',
      lastSyncAt: '2026-12-13T10:00:00.000Z',
      lastSuccessAt: '2026-12-13T10:00:00.000Z',
      lastErrorCode: null,
      updatedAt: '2026-12-13T10:00:00.000Z',
    });

    const cpCalls: (string | null)[] = [];
    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince(cp) {
        cpCalls.push(cp?.cursor ?? null);
        if (cp?.cursor === 'expired-history-id') {
          throw new SourceAdapterError('CHECKPOINT_EXPIRED', 404);
        }
        if (cpCalls.length === 2) {
          return {
            messages: [makeRawMessage('msg_recovered')],
            next: {
              sourceId: 'gmail_default',
              cursor: 'fresh-cursor-1',
              updatedAt: '2026-12-14T00:15:00.000Z',
            },
          };
        }
        return {
          messages: [],
          next: {
            sourceId: 'gmail_default',
            cursor: 'fresh-cursor-1',
            updatedAt: '2026-12-14T00:15:00.000Z',
          },
        };
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({
        msg_recovered: {
          matched: true,
          parserId: 'dbs-paylah',
          result: { status: 'ok', txn: makeParsedTxn('REF-RECOVERED') },
        },
      }),
      storage: storage.ports,
      now: () => '2026-12-14T00:15:00.000Z',
      generateId: () => 'id_rec',
    });

    const report = await orchestrator.sync(adapter);
    expect(cpCalls).toEqual(['expired-history-id', null, 'fresh-cursor-1']);
    expect(report).toEqual({
      status: 'completed',
      sourceId: 'gmail_default',
      insertedCount: 1,
      duplicateCount: 0,
      reviewCount: 0,
      ignoredCount: 0,
      pagesFetched: 2,
      checkpointCursor: 'fresh-cursor-1',
      errorCode: null,
    });
    expect(storage.ports.syncState.getBySourceId('gmail_default')).toMatchObject({
      cursor: 'fresh-cursor-1',
      status: 'idle',
      lastErrorCode: null,
    });
  });

  it('returns error CHECKPOINT_EXPIRED when CHECKPOINT_EXPIRED occurs twice in the same run', async () => {
    const storage = createFakeStorage({
      sourceId: 'gmail_default',
      cursor: 'expired-history-id',
      status: 'idle',
      lastSyncAt: '2026-12-13T10:00:00.000Z',
      lastSuccessAt: '2026-12-13T10:00:00.000Z',
      lastErrorCode: null,
      updatedAt: '2026-12-13T10:00:00.000Z',
    });

    const cpCalls: (string | null)[] = [];
    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince(cp) {
        cpCalls.push(cp?.cursor ?? null);
        throw new SourceAdapterError('CHECKPOINT_EXPIRED', 404);
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({}),
      storage: storage.ports,
      now: () => '2026-12-14T00:20:00.000Z',
    });

    const report = await orchestrator.sync(adapter);
    expect(cpCalls).toEqual(['expired-history-id', null]);
    expect(report).toEqual({
      status: 'error',
      sourceId: 'gmail_default',
      insertedCount: 0,
      duplicateCount: 0,
      reviewCount: 0,
      ignoredCount: 0,
      pagesFetched: 0,
      checkpointCursor: 'expired-history-id',
      errorCode: 'CHECKPOINT_EXPIRED',
    });
    expect(storage.ports.syncState.getBySourceId('gmail_default')).toMatchObject({
      cursor: 'expired-history-id',
      status: 'error',
      lastSuccessAt: '2026-12-13T10:00:00.000Z',
      lastErrorCode: 'CHECKPOINT_EXPIRED',
    });
  });

  it('maps AUTH_REQUIRED to sync_state auth_required preserving cursor and lastSuccessAt', async () => {
    const storage = createFakeStorage({
      sourceId: 'gmail_default',
      cursor: 'cursor-auth',
      status: 'idle',
      lastSyncAt: '2026-12-13T10:00:00.000Z',
      lastSuccessAt: '2026-12-13T09:50:00.000Z',
      lastErrorCode: null,
      updatedAt: '2026-12-13T10:00:00.000Z',
    });

    const adapter: SourceAdapter = {
      id: 'gmail_default',
      async fetchSince() {
        throw new SourceAdapterError('AUTH_REQUIRED', 401);
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({}),
      storage: storage.ports,
      now: () => '2026-12-14T00:25:00.000Z',
    });

    const report = await orchestrator.sync(adapter);
    expect(report).toEqual({
      status: 'auth_required',
      sourceId: 'gmail_default',
      insertedCount: 0,
      duplicateCount: 0,
      reviewCount: 0,
      ignoredCount: 0,
      pagesFetched: 0,
      checkpointCursor: 'cursor-auth',
      errorCode: 'AUTH_REQUIRED',
    });
    expect(storage.ports.syncState.getBySourceId('gmail_default')).toMatchObject({
      cursor: 'cursor-auth',
      status: 'auth_required',
      lastSuccessAt: '2026-12-13T09:50:00.000Z',
      lastErrorCode: 'AUTH_REQUIRED',
    });
  });

  it('handles RATE_LIMITED, NETWORK_OFFLINE, and AbortSignal cancellation cleanly', async () => {
    const storage = createFakeStorage();
    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({
        msg_1: {
          matched: true,
          parserId: 'dbs-paylah',
          result: { status: 'ok', txn: makeParsedTxn('REF-1') },
        },
        msg_2: {
          matched: true,
          parserId: 'dbs-paylah',
          result: { status: 'ok', txn: makeParsedTxn('REF-2') },
        },
      }),
      storage: storage.ports,
      now: () => '2026-12-14T00:30:00.000Z',
      generateId: () => 'id_err',
    });

    const rateLimitedAdapter: SourceAdapter = {
      id: 'src_rate',
      async fetchSince() {
        throw new SourceAdapterError('RATE_LIMITED', 429);
      },
    };
    const rateReport = await orchestrator.sync(rateLimitedAdapter);
    expect(rateReport.status).toBe('error');
    expect(rateReport.errorCode).toBe('RATE_LIMITED');
    expect(storage.ports.syncState.getBySourceId('src_rate')).toMatchObject({
      status: 'error',
      lastErrorCode: 'RATE_LIMITED',
    });

    const offlineAdapter: SourceAdapter = {
      id: 'src_offline',
      async fetchSince() {
        throw new SourceAdapterError('NETWORK_OFFLINE');
      },
    };
    const offlineReport = await orchestrator.sync(offlineAdapter);
    expect(offlineReport.status).toBe('error');
    expect(offlineReport.errorCode).toBe('NETWORK_OFFLINE');
    expect(storage.ports.syncState.getBySourceId('src_offline')).toMatchObject({
      status: 'error',
      lastErrorCode: 'NETWORK_OFFLINE',
    });

    // Pre-aborted signal before fetchSince
    const preAborted = new AbortController();
    preAborted.abort();
    let calledWhenPreAborted = false;
    const preAbortAdapter: SourceAdapter = {
      id: 'src_pre_abort',
      async fetchSince() {
        calledWhenPreAborted = true;
        return {
          messages: [],
          next: {
            sourceId: 'src_pre_abort',
            cursor: '0',
            updatedAt: '2026-12-14T00:30:00.000Z',
          },
        };
      },
    };
    const preAbortReport = await orchestrator.sync(preAbortAdapter, {
      signal: preAborted.signal,
    });
    expect(calledWhenPreAborted).toBe(false);
    expect(preAbortReport.status).toBe('error');
    expect(preAbortReport.errorCode).toBe('SYNC_ABORTED');
    expect(storage.ports.syncState.getBySourceId('src_pre_abort')).toMatchObject(
      {
        status: 'error',
        lastErrorCode: 'SYNC_ABORTED',
      },
    );

    // Mid-page abort after message #1
    const midAbortController = new AbortController();
    const midAbortAdapter: SourceAdapter = {
      id: 'src_mid_abort',
      async fetchSince() {
        return {
          messages: [
            makeRawMessage('msg_1', { sourceId: 'src_mid_abort' }),
            makeRawMessage('msg_2', { sourceId: 'src_mid_abort' }),
          ],
          next: {
            sourceId: 'src_mid_abort',
            cursor: 'should-not-save',
            updatedAt: '2026-12-14T00:30:00.000Z',
          },
        };
      },
    };
    const origInsert = storage.ports.transactions.insertIfNew;
    const midAbortOrchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({
        msg_1: {
          matched: true,
          parserId: 'dbs-paylah',
          result: { status: 'ok', txn: makeParsedTxn('REF-MID-1') },
        },
        msg_2: {
          matched: true,
          parserId: 'dbs-paylah',
          result: { status: 'ok', txn: makeParsedTxn('REF-MID-2') },
        },
      }),
      storage: {
        ...storage.ports,
        transactions: {
          insertIfNew(input) {
            const res = origInsert(input);
            if (input.sourceMessageId === 'msg_1') {
              midAbortController.abort();
            }
            return res;
          },
        },
      },
      now: () => '2026-12-14T00:30:00.000Z',
      generateId: () => 'id_mid',
    });

    const midAbortReport = await midAbortOrchestrator.sync(midAbortAdapter, {
      signal: midAbortController.signal,
    });
    expect(midAbortReport.status).toBe('error');
    expect(midAbortReport.errorCode).toBe('SYNC_ABORTED');
    expect(midAbortReport.insertedCount).toBe(1);
    expect(midAbortReport.checkpointCursor).toBeNull();
    expect(
      storage.ports.syncState.getBySourceId('src_mid_abort')?.cursor,
    ).toBeNull();
  });

  it('enforces per-sourceId mutex while allowing distinct sourceIds concurrently and always releases on failure', async () => {
    const storage = createFakeStorage();
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let failSecondRun = false;
    let sourceAFetchCount = 0;

    const adapterA: SourceAdapter = {
      id: 'gmail_a',
      async fetchSince() {
        sourceAFetchCount += 1;
        if (sourceAFetchCount === 1) {
          await firstGate;
        }
        if (failSecondRun) {
          throw new SourceAdapterError('NETWORK_OFFLINE');
        }
        return {
          messages: [],
          next: {
            sourceId: 'gmail_a',
            cursor: 'a-1',
            updatedAt: '2026-12-14T00:40:00.000Z',
          },
        };
      },
    };

    const adapterB: SourceAdapter = {
      id: 'gmail_b',
      async fetchSince() {
        return {
          messages: [],
          next: {
            sourceId: 'gmail_b',
            cursor: 'b-1',
            updatedAt: '2026-12-14T00:40:00.000Z',
          },
        };
      },
    };

    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({}),
      storage: storage.ports,
      now: () => '2026-12-14T00:40:00.000Z',
    });

    const inflightA = orchestrator.sync(adapterA);
    // Allow microtask to enter fetchSince
    await Promise.resolve();

    const overlappingA = await orchestrator.sync(adapterA);
    expect(overlappingA).toEqual({
      status: 'already_running',
      sourceId: 'gmail_a',
      insertedCount: 0,
      duplicateCount: 0,
      reviewCount: 0,
      ignoredCount: 0,
      pagesFetched: 0,
      checkpointCursor: null,
      errorCode: null,
    });
    expect(sourceAFetchCount).toBe(1);

    // Different sourceId can run concurrently
    const reportB = await orchestrator.sync(adapterB);
    expect(reportB.status).toBe('completed');
    expect(reportB.sourceId).toBe('gmail_b');

    releaseFirst();
    const reportA1 = await inflightA;
    expect(reportA1.status).toBe('completed');

    // Mutex released after failure too
    failSecondRun = true;
    const failedA = await orchestrator.sync(adapterA);
    expect(failedA.status).toBe('error');
    expect(failedA.errorCode).toBe('NETWORK_OFFLINE');

    failSecondRun = false;
    const recoveredA = await orchestrator.sync(adapterA);
    expect(recoveredA.status).toBe('completed');
    expect(sourceAFetchCount).toBe(3);
  });

  it('stops runaway pagination at maxPages and stops when non-empty page does not advance cursor', async () => {
    const storage = createFakeStorage();
    let pageNum = 0;
    const runawayAdapter: SourceAdapter = {
      id: 'gmail_runaway',
      async fetchSince() {
        pageNum += 1;
        return {
          messages: [
            makeRawMessage(`msg_page_${pageNum}`, {
              sourceId: 'gmail_runaway',
            }),
          ],
          next: {
            sourceId: 'gmail_runaway',
            cursor: `cursor-${pageNum}`,
            updatedAt: '2026-12-14T00:50:00.000Z',
          },
        };
      },
    };

    const parsers: ParserLookup = {
      parse(msg) {
        return {
          matched: true,
          parserId: 'dbs-paylah',
          result: {
            status: 'ok',
            txn: makeParsedTxn(`REF-${msg.sourceMessageId}`),
          },
        };
      },
    };

    let idCounter = 0;
    const orchestrator = new SyncOrchestrator({
      parsers,
      storage: storage.ports,
      now: () => '2026-12-14T00:50:00.000Z',
      generateId: () => `id_mp_${++idCounter}`,
    });

    const cappedReport = await orchestrator.sync(runawayAdapter, {
      maxPages: 3,
    });
    expect(cappedReport).toEqual({
      status: 'completed',
      sourceId: 'gmail_runaway',
      insertedCount: 3,
      duplicateCount: 0,
      reviewCount: 0,
      ignoredCount: 0,
      pagesFetched: 3,
      checkpointCursor: 'cursor-3',
      errorCode: null,
    });

    // Non-empty page returning identical cursor must also break cleanly
    storage.setSyncState({
      sourceId: 'gmail_same_cursor',
      cursor: 'stuck-cursor',
      status: 'idle',
      lastSyncAt: '2026-12-14T00:49:00.000Z',
      lastSuccessAt: '2026-12-14T00:49:00.000Z',
      lastErrorCode: null,
      updatedAt: '2026-12-14T00:49:00.000Z',
    });
    let sameCursorFetches = 0;
    const sameCursorAdapter: SourceAdapter = {
      id: 'gmail_same_cursor',
      async fetchSince() {
        sameCursorFetches += 1;
        return {
          messages: [
            makeRawMessage('msg_stuck', { sourceId: 'gmail_same_cursor' }),
          ],
          next: {
            sourceId: 'gmail_same_cursor',
            cursor: 'stuck-cursor',
            updatedAt: '2026-12-14T00:51:00.000Z',
          },
        };
      },
    };

    const stuckReport = await orchestrator.sync(sameCursorAdapter);
    expect(sameCursorFetches).toBe(1);
    expect(stuckReport.status).toBe('completed');
    expect(stuckReport.insertedCount).toBe(1);
    expect(stuckReport.pagesFetched).toBe(1);
  });

  it('releases per-sourceId mutex when initial getBySourceId lookup throws', async () => {
    const storage = createFakeStorage();
    let shouldThrowLookup = true;
    const origGetBySourceId = storage.ports.syncState.getBySourceId;
    const orchestrator = new SyncOrchestrator({
      parsers: createScriptedParserLookup({}),
      storage: {
        ...storage.ports,
        syncState: {
          ...storage.ports.syncState,
          getBySourceId(sourceId) {
            if (shouldThrowLookup) {
              shouldThrowLookup = false;
              throw new Error('DB read failure');
            }
            return origGetBySourceId(sourceId);
          },
        },
      },
      now: () => '2026-12-14T00:55:00.000Z',
    });

    const adapter: SourceAdapter = {
      id: 'gmail_lookup_err',
      async fetchSince() {
        return {
          messages: [],
          next: {
            sourceId: 'gmail_lookup_err',
            cursor: 'cursor-1',
            updatedAt: '2026-12-14T00:55:00.000Z',
          },
        };
      },
    };

    await expect(orchestrator.sync(adapter)).rejects.toThrow('DB read failure');

    const secondReport = await orchestrator.sync(adapter);
    expect(secondReport.status).toBe('completed');
    expect(secondReport.checkpointCursor).toBe('cursor-1');
  });
});
