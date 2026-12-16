import { afterEach, describe, expect, it, jest } from '@jest/globals';
import type { SourceAdapter } from '../index';
import type { SyncStateRecordPort } from '../ports';
import type { SyncReport, SyncRunOptions } from '../syncOrchestrator';
import {
  DEFAULT_APP_OPEN_COOLDOWN_MS,
  DEFAULT_BACKGROUND_TIMEOUT_MS,
  DEFAULT_FOREGROUND_TIMEOUT_MS,
  SyncCoordinator,
  type SyncExecutor,
} from '../syncCoordinator';

function makeAdapter(id = 'gmail'): SourceAdapter {
  return {
    id,
    fetchSince: async () => ({
      messages: [],
      next: {
        sourceId: id,
        cursor: '100',
        updatedAt: '2026-12-16T00:00:00.000Z',
      },
    }),
  };
}

function makeSyncReport(
  overrides: Partial<SyncReport> = {},
): SyncReport {
  return {
    status: 'completed',
    sourceId: 'gmail',
    insertedCount: 1,
    duplicateCount: 0,
    reviewCount: 0,
    ignoredCount: 0,
    pagesFetched: 1,
    checkpointCursor: '100',
    errorCode: null,
    ...overrides,
  };
}

function makeSyncState(
  overrides: Partial<SyncStateRecordPort> = {},
): SyncStateRecordPort {
  return {
    sourceId: 'gmail',
    cursor: '100',
    status: 'idle',
    lastSyncAt: '2026-12-16T10:00:00.000Z',
    lastSuccessAt: '2026-12-16T10:00:00.000Z',
    lastErrorCode: null,
    updatedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  };
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  resolve(value: T): void;
  reject(reason?: unknown): void;
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('SyncCoordinator', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('exports locked default timing constants', () => {
    expect(DEFAULT_APP_OPEN_COOLDOWN_MS).toBe(60_000);
    expect(DEFAULT_FOREGROUND_TIMEOUT_MS).toBe(60_000);
    expect(DEFAULT_BACKGROUND_TIMEOUT_MS).toBe(20_000);
  });

  it('rejects negative or non-finite cooldown and timeout budgets', () => {
    const base = {
      adapter: makeAdapter(),
      orchestrator: { sync: async () => makeSyncReport() },
      syncState: { getBySourceId: () => null },
      isAuthenticated: () => true,
    };

    expect(
      () => new SyncCoordinator({ ...base, appOpenCooldownMs: -1 }),
    ).toThrow(RangeError);
    expect(
      () => new SyncCoordinator({ ...base, appOpenCooldownMs: Number.NaN }),
    ).toThrow(RangeError);
    expect(
      () =>
        new SyncCoordinator({
          ...base,
          foregroundTimeoutMs: Number.POSITIVE_INFINITY,
        }),
    ).toThrow(RangeError);
    expect(
      () => new SyncCoordinator({ ...base, backgroundTimeoutMs: -5 }),
    ).toThrow(RangeError);
  });

  it('skips without reading syncState or calling orchestrator when unauthenticated', async () => {
    const getBySourceId = jest.fn(() => makeSyncState());
    const sync = jest.fn(async () => makeSyncReport());

    const syncCoordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: { sync },
      syncState: { getBySourceId },
      isAuthenticated: async () => false,
    });

    await expect(syncCoordinator.onAppOpen()).resolves.toEqual({
      kind: 'skipped_unauthenticated',
      trigger: 'app_open',
    });
    await expect(syncCoordinator.onBackgroundTask()).resolves.toEqual({
      kind: 'skipped_unauthenticated',
      trigger: 'background',
    });

    expect(getBySourceId).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it('skips app_open within 60s cooldown when status is idle and returns nextEligibleAt', async () => {
    const lastSuccessMs = Date.parse('2026-12-16T10:00:00.000Z');
    const sync = jest.fn(async () => makeSyncReport());

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: { sync },
      syncState: {
        getBySourceId: () =>
          makeSyncState({
            status: 'idle',
            lastSuccessAt: '2026-12-16T10:00:00.000Z',
          }),
      },
      isAuthenticated: () => true,
      nowMs: () => lastSuccessMs + 59_999,
    });

    const outcome = await coordinator.onAppOpen();
    expect(outcome).toEqual({
      kind: 'skipped_cooldown',
      trigger: 'app_open',
      nextEligibleAt: '2026-12-16T10:01:00.000Z',
    });
    expect(sync).not.toHaveBeenCalled();
  });

  it('executes app_open once elapsed reaches cooldown, when cooldown is 0, or when clock moves backwards', async () => {
    const lastSuccessMs = Date.parse('2026-12-16T10:00:00.000Z');
    let currentMs = lastSuccessMs + DEFAULT_APP_OPEN_COOLDOWN_MS;
    const sync = jest.fn(async () => makeSyncReport());

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: { sync },
      syncState: {
        getBySourceId: () =>
          makeSyncState({
            status: 'idle',
            lastSuccessAt: '2026-12-16T10:00:00.000Z',
          }),
      },
      isAuthenticated: () => true,
      nowMs: () => currentMs,
    });

    const atBoundary = await coordinator.onAppOpen();
    expect(atBoundary.kind).toBe('executed');

    currentMs = lastSuccessMs - 5_000;
    const clockSkewed = await coordinator.onAppOpen();
    expect(clockSkewed.kind).toBe('executed');

    const zeroCooldown = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: { sync },
      syncState: {
        getBySourceId: () =>
          makeSyncState({
            status: 'idle',
            lastSuccessAt: '2026-12-16T10:00:00.000Z',
          }),
      },
      isAuthenticated: () => true,
      appOpenCooldownMs: 0,
      nowMs: () => lastSuccessMs + 100,
    });

    const noCooldownOutcome = await zeroCooldown.onAppOpen();
    expect(noCooldownOutcome.kind).toBe('executed');
    expect(sync).toHaveBeenCalledTimes(3);
  });

  it('executes app_open when syncState is missing, has null/invalid lastSuccessAt, or non-idle status', async () => {
    const lastSuccessMs = Date.parse('2026-12-16T10:00:00.000Z');
    let currentState: SyncStateRecordPort | null = null;
    const sync = jest.fn(async () => makeSyncReport());

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: { sync },
      syncState: { getBySourceId: () => currentState },
      isAuthenticated: () => true,
      nowMs: () => lastSuccessMs + 1_000,
    });

    await coordinator.onAppOpen();

    currentState = makeSyncState({ status: 'idle', lastSuccessAt: null });
    await coordinator.onAppOpen();

    currentState = makeSyncState({
      status: 'idle',
      lastSuccessAt: 'not-a-timestamp',
    });
    await coordinator.onAppOpen();

    currentState = makeSyncState({ status: 'error' });
    await coordinator.onAppOpen();

    currentState = makeSyncState({ status: 'auth_required' });
    await coordinator.onAppOpen();

    expect(sync).toHaveBeenCalledTimes(5);
  });

  it('bypasses cooldown for pull_to_refresh, manual_retry, and background triggers', async () => {
    const lastSuccessMs = Date.parse('2026-12-16T10:00:00.000Z');
    const sync = jest.fn(async () => makeSyncReport());

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: { sync },
      syncState: {
        getBySourceId: () =>
          makeSyncState({
            status: 'idle',
            lastSuccessAt: '2026-12-16T10:00:00.000Z',
          }),
      },
      isAuthenticated: () => true,
      nowMs: () => lastSuccessMs + 500,
    });

    const pullOutcome = await coordinator.onPullToRefresh();
    const retryOutcome = await coordinator.onManualRetry();
    const bgOutcome = await coordinator.onBackgroundTask();

    expect(pullOutcome).toEqual({
      kind: 'executed',
      trigger: 'pull_to_refresh',
      report: makeSyncReport(),
    });
    expect(retryOutcome).toEqual({
      kind: 'executed',
      trigger: 'manual_retry',
      report: makeSyncReport(),
    });
    expect(bgOutcome).toEqual({
      kind: 'executed',
      trigger: 'background',
      report: makeSyncReport(),
    });
    expect(sync).toHaveBeenCalledTimes(3);
  });

  it('enforces foreground (60s) and background (20s) AbortSignal timeout budgets', async () => {
    jest.useFakeTimers();

    const capturedSignals: AbortSignal[] = [];
    let pending = createDeferred<SyncReport>();
    const orchestrator: SyncExecutor = {
      sync: async (_adapter, opts?: SyncRunOptions) => {
        if (opts?.signal) {
          capturedSignals.push(opts.signal);
        }
        return pending.promise;
      },
    };

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator,
      syncState: { getBySourceId: () => null },
      isAuthenticated: () => true,
    });

    const fgPromise = coordinator.onPullToRefresh();
    await Promise.resolve();
    expect(capturedSignals).toHaveLength(1);
    expect(capturedSignals[0]?.aborted).toBe(false);

    jest.advanceTimersByTime(DEFAULT_FOREGROUND_TIMEOUT_MS - 1);
    expect(capturedSignals[0]?.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect(capturedSignals[0]?.aborted).toBe(true);

    pending.resolve(makeSyncReport({ status: 'error', errorCode: 'SYNC_ABORTED' }));
    await fgPromise;

    pending = createDeferred<SyncReport>();
    const bgPromise = coordinator.onBackgroundTask();
    await Promise.resolve();
    expect(capturedSignals).toHaveLength(2);
    expect(capturedSignals[1]?.aborted).toBe(false);

    jest.advanceTimersByTime(DEFAULT_BACKGROUND_TIMEOUT_MS - 1);
    expect(capturedSignals[1]?.aborted).toBe(false);
    jest.advanceTimersByTime(1);
    expect(capturedSignals[1]?.aborted).toBe(true);

    pending.resolve(makeSyncReport({ status: 'error', errorCode: 'SYNC_ABORTED' }));
    await bgPromise;
  });

  it('supports timeoutMs = 0 without scheduling abort timers', async () => {
    jest.useFakeTimers();
    let capturedSignal: AbortSignal | undefined;
    const pending = createDeferred<SyncReport>();

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: {
        sync: async (_adapter, opts) => {
          capturedSignal = opts?.signal;
          return pending.promise;
        },
      },
      syncState: { getBySourceId: () => null },
      isAuthenticated: () => true,
      foregroundTimeoutMs: 0,
    });

    const promise = coordinator.onManualRetry();
    await Promise.resolve();
    jest.advanceTimersByTime(120_000);
    expect(capturedSignal?.aborted).toBe(false);

    pending.resolve(makeSyncReport());
    await expect(promise).resolves.toMatchObject({ kind: 'executed' });
  });

  it('links external AbortSignal (pre-aborted and mid-sync) and detaches listener on settle', async () => {
    const signals: AbortSignal[] = [];
    let pending = createDeferred<SyncReport>();

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: {
        sync: async (_adapter, opts) => {
          if (opts?.signal) {
            signals.push(opts.signal);
          }
          return pending.promise;
        },
      },
      syncState: { getBySourceId: () => null },
      isAuthenticated: () => true,
    });

    const preAborted = new AbortController();
    preAborted.abort();
    pending.resolve(makeSyncReport({ status: 'error', errorCode: 'SYNC_ABORTED' }));
    await coordinator.onPullToRefresh({ signal: preAborted.signal });
    expect(signals[0]?.aborted).toBe(true);

    pending = createDeferred<SyncReport>();
    const midAbort = new AbortController();
    const midPromise = coordinator.onPullToRefresh({ signal: midAbort.signal });
    await Promise.resolve();
    expect(signals[1]?.aborted).toBe(false);
    midAbort.abort();
    expect(signals[1]?.aborted).toBe(true);
    pending.resolve(makeSyncReport({ status: 'error', errorCode: 'SYNC_ABORTED' }));
    await midPromise;

    pending = createDeferred<SyncReport>();
    const postSettle = new AbortController();
    const removeSpy = jest.spyOn(postSettle.signal, 'removeEventListener');
    const cleanPromise = coordinator.onPullToRefresh({ signal: postSettle.signal });
    pending.resolve(makeSyncReport());
    await cleanPromise;
    expect(removeSpy).toHaveBeenCalledTimes(1);
    postSettle.abort();
    expect(signals[2]?.aborted).toBe(false);
  });

  it('forwards per-trigger maxPages over constructor maxPages', async () => {
    const observedMaxPages: (number | undefined)[] = [];
    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: {
        sync: async (_adapter, opts) => {
          observedMaxPages.push(opts?.maxPages);
          return makeSyncReport();
        },
      },
      syncState: { getBySourceId: () => null },
      isAuthenticated: () => true,
      maxPages: 5,
    });

    await coordinator.onAppOpen();
    await coordinator.onPullToRefresh({ maxPages: 2 });

    expect(observedMaxPages).toEqual([5, 2]);
  });

  it('aborts active in-flight syncs via abortActiveSync() and cleans up on throw', async () => {
    const pending = createDeferred<SyncReport>();
    const observedSignals: AbortSignal[] = [];

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: {
        sync: async (_adapter, opts) => {
          if (opts?.signal) {
            observedSignals.push(opts.signal);
          }
          return pending.promise;
        },
      },
      syncState: { getBySourceId: () => null },
      isAuthenticated: () => true,
    });

    expect(coordinator.abortActiveSync()).toBe(0);

    const activePromise = coordinator.onAppOpen();
    await Promise.resolve();
    expect(observedSignals[0]?.aborted).toBe(false);

    expect(coordinator.abortActiveSync()).toBe(1);
    expect(observedSignals[0]?.aborted).toBe(true);
    expect(coordinator.abortActiveSync()).toBe(0);

    pending.reject(new Error('unexpected failure'));
    await expect(activePromise).rejects.toThrow('unexpected failure');
    expect(coordinator.abortActiveSync()).toBe(0);
  });

  it('returns persisted SyncStateRecordPort or null from getSyncState()', () => {
    const state = makeSyncState({ cursor: '999' });
    let current: SyncStateRecordPort | null = state;

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter('gmail_primary'),
      orchestrator: { sync: async () => makeSyncReport() },
      syncState: {
        getBySourceId: (sourceId) => {
          expect(sourceId).toBe('gmail_primary');
          return current;
        },
      },
      isAuthenticated: () => true,
    });

    expect(coordinator.getSyncState()).toEqual(state);
    current = null;
    expect(coordinator.getSyncState()).toBeNull();
  });

  it('uses Date.now by default when nowMs is omitted', async () => {
    const sync = jest.fn(async () => makeSyncReport());
    const recentIso = new Date(Date.now() - 1_000).toISOString();

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter(),
      orchestrator: { sync },
      syncState: {
        getBySourceId: () =>
          makeSyncState({ status: 'idle', lastSuccessAt: recentIso }),
      },
      isAuthenticated: () => true,
    });

    const outcome = await coordinator.onAppOpen();
    expect(outcome.kind).toBe('skipped_cooldown');
    expect(sync).not.toHaveBeenCalled();
  });

  it('builds a sanitized SyncStatusSummary via getStatusSummary()', () => {
    let current: SyncStateRecordPort | null = null;

    const coordinator = new SyncCoordinator({
      adapter: makeAdapter('gmail_custom'),
      orchestrator: { sync: async () => makeSyncReport() },
      syncState: {
        getBySourceId: (sourceId) => {
          expect(sourceId).toBe('gmail_custom');
          return current;
        },
      },
      isAuthenticated: () => true,
    });

    expect(coordinator.getStatusSummary()).toEqual({
      sourceId: 'gmail_custom',
      status: 'idle',
      lastSyncAt: null,
      lastSuccessAt: null,
      hasCheckpoint: false,
      needsReconnect: false,
      canRetry: true,
      sanitizedErrorCode: null,
      userMessage: 'Ready to sync.',
      backgroundAvailability: 'unknown',
    });

    current = makeSyncState({
      sourceId: 'gmail_custom',
      cursor: '456',
      status: 'idle',
      lastSyncAt: '2026-12-16T10:00:00.000Z',
      lastSuccessAt: '2026-12-16T10:00:00.000Z',
    });

    expect(coordinator.getStatusSummary('available')).toEqual({
      sourceId: 'gmail_custom',
      status: 'idle',
      lastSyncAt: '2026-12-16T10:00:00.000Z',
      lastSuccessAt: '2026-12-16T10:00:00.000Z',
      hasCheckpoint: true,
      needsReconnect: false,
      canRetry: true,
      sanitizedErrorCode: null,
      userMessage: 'Up to date.',
      backgroundAvailability: 'available',
    });
  });
});
