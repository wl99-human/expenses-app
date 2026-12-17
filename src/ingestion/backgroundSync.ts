import type * as ExpoBackgroundTask from 'expo-background-task';
import type * as ExpoTaskManager from 'expo-task-manager';
import type { SyncCoordinatorOutcome } from './syncCoordinator';
import type { BackgroundAvailability } from './syncStatus';

export const GMAIL_BACKGROUND_SYNC_TASK =
  'com.wl99human.expensesapp.gmail-sync' as const;
export const MIN_BACKGROUND_INTERVAL_MINUTES = 15 as const;
export const DEFAULT_BACKGROUND_INTERVAL_MINUTES = 15 as const;
export const BACKGROUND_TASK_RESULT_SUCCESS = 1 as const;
export const BACKGROUND_TASK_RESULT_FAILED = 2 as const;

const BACKGROUND_TASK_STATUS_RESTRICTED = 1 as const;
const BACKGROUND_TASK_STATUS_AVAILABLE = 2 as const;

export type BackgroundTaskResultCode = 1 | 2;
export type BackgroundTaskStatusCode = 1 | 2;

export interface BackgroundTaskModulePort {
  getStatusAsync(): Promise<BackgroundTaskStatusCode>;
  registerTaskAsync(
    taskName: string,
    options?: ExpoBackgroundTask.BackgroundTaskOptions,
  ): Promise<void>;
  unregisterTaskAsync(taskName: string): Promise<void>;
  addExpirationListener(listener: () => void): { remove(): void };
}

export interface TaskManagerModulePort {
  defineTask(
    taskName: string,
    executor: () => Promise<BackgroundTaskResultCode>,
  ): void;
  isTaskDefined(taskName: string): boolean;
  isTaskRegisteredAsync(taskName: string): Promise<boolean>;
}

export type BackgroundSyncExecutor = (
  signal: AbortSignal,
) => Promise<SyncCoordinatorOutcome>;

export type BackgroundTaskRegistrationResult =
  | 'registered'
  | 'restricted'
  | 'task_not_defined';

export interface RegisterBackgroundSyncOptions {
  readonly minimumIntervalMinutes?: number | undefined;
}

export interface BackgroundSyncSchedulerOptions {
  readonly taskName?: string | undefined;
  readonly backgroundTask?: BackgroundTaskModulePort | undefined;
  readonly taskManager?: TaskManagerModulePort | undefined;
}

/**
 * Lazily wraps expo-background-task so importing backgroundSync.ts has zero native side effects.
 */
export function createExpoBackgroundTaskPort(): BackgroundTaskModulePort {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-background-task') as typeof ExpoBackgroundTask;
  return {
    getStatusAsync: () => mod.getStatusAsync(),
    registerTaskAsync: (taskName, options) =>
      mod.registerTaskAsync(taskName, options),
    unregisterTaskAsync: (taskName) => mod.unregisterTaskAsync(taskName),
    addExpirationListener: (listener) => mod.addExpirationListener(listener),
  };
}

/**
 * Lazily wraps expo-task-manager so importing backgroundSync.ts has zero native side effects.
 */
export function createExpoTaskManagerPort(): TaskManagerModulePort {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const mod = require('expo-task-manager') as typeof ExpoTaskManager;
  return {
    defineTask: (taskName, executor) => mod.defineTask(taskName, executor),
    isTaskDefined: (taskName) => mod.isTaskDefined(taskName),
    isTaskRegisteredAsync: (taskName) => mod.isTaskRegisteredAsync(taskName),
  };
}

/**
 * Maps a SyncCoordinatorOutcome into iOS BGTaskScheduler Success (1) or Failed (2).
 */
export function mapSyncOutcomeToBackgroundResult(
  outcome: SyncCoordinatorOutcome,
): BackgroundTaskResultCode {
  if (outcome.kind !== 'executed') {
    return BACKGROUND_TASK_RESULT_SUCCESS;
  }

  switch (outcome.report.status) {
    case 'completed':
    case 'already_running':
    case 'auth_required':
      return BACKGROUND_TASK_RESULT_SUCCESS;
    case 'error':
      return BACKGROUND_TASK_RESULT_FAILED;
  }
}

/**
 * Coordinates idempotent TaskManager definition, iOS BGTaskScheduler registration,
 * expiration-driven AbortSignal cancellation, and availability reporting.
 */
export class BackgroundSyncScheduler {
  private readonly taskName: string;
  private readonly backgroundTask: BackgroundTaskModulePort;
  private readonly taskManager: TaskManagerModulePort;

  constructor(options: BackgroundSyncSchedulerOptions = {}) {
    this.taskName = options.taskName ?? GMAIL_BACKGROUND_SYNC_TASK;
    this.backgroundTask =
      options.backgroundTask ?? createExpoBackgroundTaskPort();
    this.taskManager = options.taskManager ?? createExpoTaskManagerPort();
  }

  /**
   * Defines the background task executor once and wires OS expiration to AbortSignal.
   */
  defineTask(runSync: BackgroundSyncExecutor): boolean {
    if (this.taskManager.isTaskDefined(this.taskName)) {
      return false;
    }

    this.taskManager.defineTask(this.taskName, async () => {
      const controller = new AbortController();
      const subscription = this.backgroundTask.addExpirationListener(() => {
        controller.abort();
      });

      try {
        const outcome = await runSync(controller.signal);
        return mapSyncOutcomeToBackgroundResult(outcome);
      } catch {
        return BACKGROUND_TASK_RESULT_FAILED;
      } finally {
        subscription.remove();
      }
    });

    return true;
  }

  /**
   * Registers the background sync task when defined and permitted by iOS settings.
   */
  async register(
    options?: RegisterBackgroundSyncOptions,
  ): Promise<BackgroundTaskRegistrationResult> {
    const minimumInterval =
      options?.minimumIntervalMinutes ?? DEFAULT_BACKGROUND_INTERVAL_MINUTES;

    if (
      !Number.isInteger(minimumInterval) ||
      minimumInterval < MIN_BACKGROUND_INTERVAL_MINUTES
    ) {
      throw new RangeError(
        `minimumIntervalMinutes must be an integer >= ${MIN_BACKGROUND_INTERVAL_MINUTES}`,
      );
    }

    if (!this.taskManager.isTaskDefined(this.taskName)) {
      return 'task_not_defined';
    }

    const status = await this.backgroundTask.getStatusAsync();
    if (status !== BACKGROUND_TASK_STATUS_AVAILABLE) {
      return 'restricted';
    }

    await this.backgroundTask.registerTaskAsync(this.taskName, {
      minimumInterval,
    });
    return 'registered';
  }

  /**
   * Unregisters the background sync task if currently registered.
   */
  async unregister(): Promise<boolean> {
    const isRegistered = await this.taskManager.isTaskRegisteredAsync(
      this.taskName,
    );
    if (!isRegistered) {
      return false;
    }

    await this.backgroundTask.unregisterTaskAsync(this.taskName);
    return true;
  }

  /**
   * Reports OS background refresh capability without throwing on native lookup errors.
   */
  async getAvailability(): Promise<BackgroundAvailability> {
    try {
      const status = await this.backgroundTask.getStatusAsync();
      if (status === BACKGROUND_TASK_STATUS_AVAILABLE) {
        return 'available';
      }
      if (status === BACKGROUND_TASK_STATUS_RESTRICTED) {
        return 'restricted';
      }
      return 'unknown';
    } catch {
      return 'unknown';
    }
  }
}
