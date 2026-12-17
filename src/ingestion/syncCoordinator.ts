import type { SourceAdapter } from './index';
import type { SyncStateRecordPort, SyncStateStoragePort } from './ports';
import type { SyncReport, SyncRunOptions } from './syncOrchestrator';
import {
  buildSyncStatusSummary,
  type BackgroundAvailability,
  type SyncStatusSummary,
} from './syncStatus';

export const DEFAULT_APP_OPEN_COOLDOWN_MS = 60_000 as const;
export const DEFAULT_FOREGROUND_TIMEOUT_MS = 60_000 as const;
export const DEFAULT_BACKGROUND_TIMEOUT_MS = 20_000 as const;

export type SyncTriggerReason =
  | 'app_open'
  | 'pull_to_refresh'
  | 'manual_retry'
  | 'background';

export interface SyncExecutor {
  sync(adapter: SourceAdapter, options?: SyncRunOptions): Promise<SyncReport>;
}

export interface SyncCoordinatorTriggerOptions {
  readonly signal?: AbortSignal | undefined;
  readonly maxPages?: number | undefined;
}

export interface SyncCoordinatorOptions {
  readonly adapter: SourceAdapter;
  readonly orchestrator: SyncExecutor;
  readonly syncState: Pick<SyncStateStoragePort, 'getBySourceId'>;
  readonly isAuthenticated: () => Promise<boolean> | boolean;
  readonly appOpenCooldownMs?: number | undefined;
  readonly foregroundTimeoutMs?: number | undefined;
  readonly backgroundTimeoutMs?: number | undefined;
  readonly maxPages?: number | undefined;
  readonly nowMs?: (() => number) | undefined;
}

export type SyncCoordinatorOutcome =
  | {
      readonly kind: 'executed';
      readonly trigger: SyncTriggerReason;
      readonly report: SyncReport;
    }
  | {
      readonly kind: 'skipped_cooldown';
      readonly trigger: 'app_open';
      readonly nextEligibleAt: string;
    }
  | {
      readonly kind: 'skipped_unauthenticated';
      readonly trigger: SyncTriggerReason;
    };

function defaultNowMs(): number {
  return Date.now();
}

function assertNonNegativeFinite(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative finite number`);
  }
  return value;
}

function linkExternalAbortSignal(
  controller: AbortController,
  externalSignal: AbortSignal | undefined,
): (() => void) | null {
  if (externalSignal === undefined) {
    return null;
  }
  if (externalSignal.aborted) {
    controller.abort();
    return null;
  }
  const onAbort = (): void => {
    controller.abort();
  };
  externalSignal.addEventListener('abort', onAbort, { once: true });
  return () => {
    externalSignal.removeEventListener('abort', onAbort);
  };
}

/**
 * Coordinates foreground and background sync triggers around SyncOrchestrator,
 * enforcing app-open cooldowns, AbortSignal timeout budgets, and active sync cancellation.
 */
export class SyncCoordinator {
  private readonly adapter: SourceAdapter;
  private readonly orchestrator: SyncExecutor;
  private readonly syncState: Pick<SyncStateStoragePort, 'getBySourceId'>;
  private readonly isAuthenticated: () => Promise<boolean> | boolean;
  private readonly appOpenCooldownMs: number;
  private readonly foregroundTimeoutMs: number;
  private readonly backgroundTimeoutMs: number;
  private readonly defaultMaxPages: number | undefined;
  private readonly nowMs: () => number;
  private readonly activeControllers = new Set<AbortController>();

  constructor(options: SyncCoordinatorOptions) {
    this.adapter = options.adapter;
    this.orchestrator = options.orchestrator;
    this.syncState = options.syncState;
    this.isAuthenticated = options.isAuthenticated;
    this.appOpenCooldownMs = assertNonNegativeFinite(
      options.appOpenCooldownMs ?? DEFAULT_APP_OPEN_COOLDOWN_MS,
      'appOpenCooldownMs',
    );
    this.foregroundTimeoutMs = assertNonNegativeFinite(
      options.foregroundTimeoutMs ?? DEFAULT_FOREGROUND_TIMEOUT_MS,
      'foregroundTimeoutMs',
    );
    this.backgroundTimeoutMs = assertNonNegativeFinite(
      options.backgroundTimeoutMs ?? DEFAULT_BACKGROUND_TIMEOUT_MS,
      'backgroundTimeoutMs',
    );
    this.defaultMaxPages = options.maxPages;
    this.nowMs = options.nowMs ?? defaultNowMs;
  }

  /**
   * Dispatches a sync trigger after checking authentication, app-open cooldown,
   * and timeout/cancellation budgets.
   */
  async triggerSync(
    trigger: SyncTriggerReason,
    options?: SyncCoordinatorTriggerOptions,
  ): Promise<SyncCoordinatorOutcome> {
    if (!(await this.isAuthenticated())) {
      return { kind: 'skipped_unauthenticated', trigger };
    }

    if (trigger === 'app_open' && this.appOpenCooldownMs > 0) {
      const cooldownOutcome = this.evaluateAppOpenCooldown();
      if (cooldownOutcome !== null) {
        return cooldownOutcome;
      }
    }

    const controller = new AbortController();
    const removeAbortListener = linkExternalAbortSignal(
      controller,
      options?.signal,
    );
    const timeoutMs =
      trigger === 'background'
        ? this.backgroundTimeoutMs
        : this.foregroundTimeoutMs;
    const timeoutHandle =
      timeoutMs > 0 && !controller.signal.aborted
        ? setTimeout(() => {
            controller.abort();
          }, timeoutMs)
        : null;

    this.activeControllers.add(controller);
    try {
      const report = await this.orchestrator.sync(this.adapter, {
        signal: controller.signal,
        maxPages: options?.maxPages ?? this.defaultMaxPages,
      });
      return {
        kind: 'executed',
        trigger,
        report,
      };
    } finally {
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
      }
      if (removeAbortListener !== null) {
        removeAbortListener();
      }
      this.activeControllers.delete(controller);
    }
  }

  onAppOpen(
    options?: SyncCoordinatorTriggerOptions,
  ): Promise<SyncCoordinatorOutcome> {
    return this.triggerSync('app_open', options);
  }

  onPullToRefresh(
    options?: SyncCoordinatorTriggerOptions,
  ): Promise<SyncCoordinatorOutcome> {
    return this.triggerSync('pull_to_refresh', options);
  }

  onManualRetry(
    options?: SyncCoordinatorTriggerOptions,
  ): Promise<SyncCoordinatorOutcome> {
    return this.triggerSync('manual_retry', options);
  }

  onBackgroundTask(
    options?: SyncCoordinatorTriggerOptions,
  ): Promise<SyncCoordinatorOutcome> {
    return this.triggerSync('background', options);
  }

  /**
   * Aborts all in-flight syncs tracked by this coordinator (e.g., on disconnect & wipe)
   * and returns the number of controllers aborted.
   */
  abortActiveSync(): number {
    let abortedCount = 0;
    for (const controller of this.activeControllers) {
      if (!controller.signal.aborted) {
        controller.abort();
        abortedCount += 1;
      }
    }
    return abortedCount;
  }

  /** Returns the persisted sync state record for the bound source adapter, or null. */
  getSyncState(): SyncStateRecordPort | null {
    return this.syncState.getBySourceId(this.adapter.id);
  }

  /**
   * Returns a sanitized Settings SyncStatusSummary for the bound source adapter.
   */
  getStatusSummary(
    backgroundAvailability?: BackgroundAvailability,
  ): SyncStatusSummary {
    return buildSyncStatusSummary(this.getSyncState(), {
      sourceId: this.adapter.id,
      backgroundAvailability,
    });
  }

  private evaluateAppOpenCooldown(): SyncCoordinatorOutcome | null {
    const state = this.syncState.getBySourceId(this.adapter.id);
    if (
      state === null ||
      state.status !== 'idle' ||
      state.lastSuccessAt === null
    ) {
      return null;
    }

    const lastSuccessMs = Date.parse(state.lastSuccessAt);
    if (!Number.isFinite(lastSuccessMs)) {
      return null;
    }

    const elapsedMs = this.nowMs() - lastSuccessMs;
    if (elapsedMs < 0 || elapsedMs >= this.appOpenCooldownMs) {
      return null;
    }

    return {
      kind: 'skipped_cooldown',
      trigger: 'app_open',
      nextEligibleAt: new Date(
        lastSuccessMs + this.appOpenCooldownMs,
      ).toISOString(),
    };
  }
}
