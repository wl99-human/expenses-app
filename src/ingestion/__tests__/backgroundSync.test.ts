/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import type { SyncReport } from '../syncOrchestrator';
import type { SyncCoordinatorOutcome } from '../syncCoordinator';
import {
  BACKGROUND_TASK_RESULT_FAILED,
  BACKGROUND_TASK_RESULT_SUCCESS,
  BackgroundSyncScheduler,
  createExpoBackgroundTaskPort,
  createExpoTaskManagerPort,
  DEFAULT_BACKGROUND_INTERVAL_MINUTES,
  GMAIL_BACKGROUND_SYNC_TASK,
  mapSyncOutcomeToBackgroundResult,
  MIN_BACKGROUND_INTERVAL_MINUTES,
  type BackgroundTaskModulePort,
  type BackgroundTaskStatusCode,
  type TaskManagerModulePort,
} from '../backgroundSync';

function makeSyncReport(
  status: SyncReport['status'],
): SyncReport {
  return {
    status,
    sourceId: 'gmail',
    insertedCount: status === 'completed' ? 2 : 0,
    duplicateCount: 0,
    reviewCount: 0,
    ignoredCount: 0,
    pagesFetched: status === 'completed' ? 1 : 0,
    checkpointCursor: status === 'completed' ? '200' : null,
    errorCode: status === 'error' ? 'NETWORK_OFFLINE' : null,
  };
}

function createFakePorts(initialStatus: BackgroundTaskStatusCode = 2): {
  backgroundTask: BackgroundTaskModulePort;
  taskManager: TaskManagerModulePort;
  definedExecutors: Map<string, () => Promise<unknown>>;
  registeredTasks: Set<string>;
  expirationListeners: Set<() => void>;
  removeCalls: { count: number };
  setStatus(status: BackgroundTaskStatusCode): void;
  triggerExpiration(): void;
} {
  let currentStatus: BackgroundTaskStatusCode = initialStatus;
  const definedExecutors = new Map<string, () => Promise<unknown>>();
  const registeredTasks = new Set<string>();
  const expirationListeners = new Set<() => void>();
  const removeCalls = { count: 0 };

  const backgroundTask: BackgroundTaskModulePort = {
    getStatusAsync: jest.fn<BackgroundTaskModulePort['getStatusAsync']>(
      async () => currentStatus,
    ),
    registerTaskAsync: jest.fn<BackgroundTaskModulePort['registerTaskAsync']>(
      async (taskName) => {
        registeredTasks.add(taskName);
      },
    ),
    unregisterTaskAsync: jest.fn<
      BackgroundTaskModulePort['unregisterTaskAsync']
    >(async (taskName) => {
      registeredTasks.delete(taskName);
    }),
    addExpirationListener: jest.fn<
      BackgroundTaskModulePort['addExpirationListener']
    >((listener) => {
      expirationListeners.add(listener);
      return {
        remove: () => {
          removeCalls.count += 1;
          expirationListeners.delete(listener);
        },
      };
    }),
  };

  const taskManager: TaskManagerModulePort = {
    defineTask: jest.fn<TaskManagerModulePort['defineTask']>(
      (taskName, executor) => {
        definedExecutors.set(taskName, executor);
      },
    ),
    isTaskDefined: jest.fn<TaskManagerModulePort['isTaskDefined']>(
      (taskName) => definedExecutors.has(taskName),
    ),
    isTaskRegisteredAsync: jest.fn<
      TaskManagerModulePort['isTaskRegisteredAsync']
    >(async (taskName) => registeredTasks.has(taskName)),
  };

  return {
    backgroundTask,
    taskManager,
    definedExecutors,
    registeredTasks,
    expirationListeners,
    removeCalls,
    setStatus(status) {
      currentStatus = status;
    },
    triggerExpiration() {
      for (const listener of [...expirationListeners]) {
        listener();
      }
    },
  };
}

describe('backgroundSync', () => {
  it('exports locked task name, interval, and result code constants', () => {
    expect(GMAIL_BACKGROUND_SYNC_TASK).toBe(
      'com.wl99human.expensesapp.gmail-sync',
    );
    expect(MIN_BACKGROUND_INTERVAL_MINUTES).toBe(15);
    expect(DEFAULT_BACKGROUND_INTERVAL_MINUTES).toBe(15);
    expect(BACKGROUND_TASK_RESULT_SUCCESS).toBe(1);
    expect(BACKGROUND_TASK_RESULT_FAILED).toBe(2);
  });

  it('maps SyncCoordinatorOutcome values to BackgroundTaskResult codes', () => {
    const successOutcomes: SyncCoordinatorOutcome[] = [
      { kind: 'skipped_unauthenticated', trigger: 'background' },
      {
        kind: 'skipped_cooldown',
        trigger: 'app_open',
        nextEligibleAt: '2026-12-16T00:01:00.000Z',
      },
      {
        kind: 'executed',
        trigger: 'background',
        report: makeSyncReport('completed'),
      },
      {
        kind: 'executed',
        trigger: 'background',
        report: makeSyncReport('already_running'),
      },
      {
        kind: 'executed',
        trigger: 'background',
        report: makeSyncReport('auth_required'),
      },
    ];

    for (const outcome of successOutcomes) {
      expect(mapSyncOutcomeToBackgroundResult(outcome)).toBe(
        BACKGROUND_TASK_RESULT_SUCCESS,
      );
    }

    expect(
      mapSyncOutcomeToBackgroundResult({
        kind: 'executed',
        trigger: 'background',
        report: makeSyncReport('error'),
      }),
    ).toBe(BACKGROUND_TASK_RESULT_FAILED);
  });

  it('lazily loads expo-background-task and expo-task-manager only when default ports are constructed', () => {
    const removeFn = jest.fn();
    const mockBgTask = {
      getStatusAsync: jest.fn<BackgroundTaskModulePort['getStatusAsync']>(
        async () => 2,
      ),
      registerTaskAsync: jest.fn<
        BackgroundTaskModulePort['registerTaskAsync']
      >(async () => undefined),
      unregisterTaskAsync: jest.fn<
        BackgroundTaskModulePort['unregisterTaskAsync']
      >(async () => undefined),
      addExpirationListener: jest.fn<
        BackgroundTaskModulePort['addExpirationListener']
      >(() => ({ remove: removeFn })),
    };
    const mockTaskMgr = {
      defineTask: jest.fn<TaskManagerModulePort['defineTask']>(),
      isTaskDefined: jest.fn<TaskManagerModulePort['isTaskDefined']>(
        () => false,
      ),
      isTaskRegisteredAsync: jest.fn<
        TaskManagerModulePort['isTaskRegisteredAsync']
      >(async () => true),
    };

    jest.isolateModules(() => {
      jest.doMock('expo-background-task', () => mockBgTask);
      jest.doMock('expo-task-manager', () => mockTaskMgr);

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../backgroundSync') as {
        createExpoBackgroundTaskPort: typeof createExpoBackgroundTaskPort;
        createExpoTaskManagerPort: typeof createExpoTaskManagerPort;
        BackgroundSyncScheduler: typeof BackgroundSyncScheduler;
      };

      const bgPort = mod.createExpoBackgroundTaskPort();
      const tmPort = mod.createExpoTaskManagerPort();

      const listener = jest.fn();
      const sub = bgPort.addExpirationListener(listener);
      sub.remove();
      expect(mockBgTask.addExpirationListener).toHaveBeenCalledWith(listener);
      expect(removeFn).toHaveBeenCalledTimes(1);

      const executor = jest.fn(async () => BACKGROUND_TASK_RESULT_SUCCESS);
      tmPort.defineTask('task-a', executor);
      expect(mockTaskMgr.defineTask).toHaveBeenCalledWith('task-a', executor);
      expect(tmPort.isTaskDefined('task-a')).toBe(false);

      // Default constructor path resolves both lazy factories cleanly
      const defaultScheduler = new mod.BackgroundSyncScheduler();
      expect(defaultScheduler).toBeDefined();
    });
  });

  it('forwards async port methods on lazy default ports', async () => {
    const mockBgTask = {
      getStatusAsync: jest.fn<BackgroundTaskModulePort['getStatusAsync']>(
        async () => 2,
      ),
      registerTaskAsync: jest.fn<
        BackgroundTaskModulePort['registerTaskAsync']
      >(async () => undefined),
      unregisterTaskAsync: jest.fn<
        BackgroundTaskModulePort['unregisterTaskAsync']
      >(async () => undefined),
      addExpirationListener: jest.fn<
        BackgroundTaskModulePort['addExpirationListener']
      >(() => ({ remove: jest.fn() })),
    };
    const mockTaskMgr = {
      defineTask: jest.fn<TaskManagerModulePort['defineTask']>(),
      isTaskDefined: jest.fn<TaskManagerModulePort['isTaskDefined']>(
        () => true,
      ),
      isTaskRegisteredAsync: jest.fn<
        TaskManagerModulePort['isTaskRegisteredAsync']
      >(async () => true),
    };

    await jest.isolateModulesAsync(async () => {
      jest.doMock('expo-background-task', () => mockBgTask);
      jest.doMock('expo-task-manager', () => mockTaskMgr);

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../backgroundSync') as {
        createExpoBackgroundTaskPort: typeof createExpoBackgroundTaskPort;
        createExpoTaskManagerPort: typeof createExpoTaskManagerPort;
      };

      const bgPort = mod.createExpoBackgroundTaskPort();
      const tmPort = mod.createExpoTaskManagerPort();

      await expect(bgPort.getStatusAsync()).resolves.toBe(2);
      await bgPort.registerTaskAsync('task-b', { minimumInterval: 20 });
      expect(mockBgTask.registerTaskAsync).toHaveBeenCalledWith('task-b', {
        minimumInterval: 20,
      });
      await bgPort.unregisterTaskAsync('task-b');
      expect(mockBgTask.unregisterTaskAsync).toHaveBeenCalledWith('task-b');
      await expect(tmPort.isTaskRegisteredAsync('task-b')).resolves.toBe(true);
    });
  });

  it('defines task idempotently, wires expiration AbortSignal, and cleans up listener', async () => {
    const ports = createFakePorts(2);
    const scheduler = new BackgroundSyncScheduler({
      backgroundTask: ports.backgroundTask,
      taskManager: ports.taskManager,
    });

    let capturedSignal: AbortSignal | undefined;
    const runSync = jest.fn(async (signal: AbortSignal) => {
      capturedSignal = signal;
      expect(signal.aborted).toBe(false);
      ports.triggerExpiration();
      expect(signal.aborted).toBe(true);
      return {
        kind: 'executed',
        trigger: 'background',
        report: makeSyncReport('completed'),
      } satisfies SyncCoordinatorOutcome;
    });

    expect(scheduler.defineTask(runSync)).toBe(true);
    expect(scheduler.defineTask(runSync)).toBe(false);
    expect(ports.taskManager.defineTask).toHaveBeenCalledTimes(1);

    const executor = ports.definedExecutors.get(GMAIL_BACKGROUND_SYNC_TASK);
    expect(executor).toBeDefined();

    const result = await executor!();
    expect(result).toBe(BACKGROUND_TASK_RESULT_SUCCESS);
    expect(capturedSignal?.aborted).toBe(true);
    expect(ports.expirationListeners.size).toBe(0);
    expect(ports.removeCalls.count).toBe(1);
  });

  it('catches uncaught errors in defined task executor, returns Failed, and removes listener', async () => {
    const ports = createFakePorts(2);
    const scheduler = new BackgroundSyncScheduler({
      taskName: 'custom.sync.task',
      backgroundTask: ports.backgroundTask,
      taskManager: ports.taskManager,
    });

    scheduler.defineTask(async () => {
      throw new Error('unexpected crash');
    });

    const executor = ports.definedExecutors.get('custom.sync.task');
    await expect(executor!()).resolves.toBe(BACKGROUND_TASK_RESULT_FAILED);
    expect(ports.expirationListeners.size).toBe(0);
    expect(ports.removeCalls.count).toBe(1);
  });

  it('validates minimumIntervalMinutes and checks task definition and OS availability before registering', async () => {
    const ports = createFakePorts(2);
    const scheduler = new BackgroundSyncScheduler({
      backgroundTask: ports.backgroundTask,
      taskManager: ports.taskManager,
    });

    await expect(
      scheduler.register({ minimumIntervalMinutes: 14 }),
    ).rejects.toThrow(RangeError);
    await expect(
      scheduler.register({ minimumIntervalMinutes: 15.5 }),
    ).rejects.toThrow(RangeError);
    await expect(
      scheduler.register({ minimumIntervalMinutes: Number.NaN }),
    ).rejects.toThrow(RangeError);

    await expect(scheduler.register()).resolves.toBe('task_not_defined');
    expect(ports.backgroundTask.registerTaskAsync).not.toHaveBeenCalled();

    scheduler.defineTask(async () => ({
      kind: 'skipped_unauthenticated',
      trigger: 'background',
    }));

    ports.setStatus(1);
    await expect(scheduler.register()).resolves.toBe('restricted');
    expect(ports.backgroundTask.registerTaskAsync).not.toHaveBeenCalled();

    ports.setStatus(2);
    await expect(scheduler.register()).resolves.toBe('registered');
    expect(ports.backgroundTask.registerTaskAsync).toHaveBeenCalledWith(
      GMAIL_BACKGROUND_SYNC_TASK,
      { minimumInterval: 15 },
    );

    await expect(
      scheduler.register({ minimumIntervalMinutes: 30 }),
    ).resolves.toBe('registered');
    expect(ports.backgroundTask.registerTaskAsync).toHaveBeenLastCalledWith(
      GMAIL_BACKGROUND_SYNC_TASK,
      { minimumInterval: 30 },
    );
  });

  it('unregisters only when registered and maps getAvailability outcomes', async () => {
    const ports = createFakePorts(2);
    const scheduler = new BackgroundSyncScheduler({
      backgroundTask: ports.backgroundTask,
      taskManager: ports.taskManager,
    });

    await expect(scheduler.unregister()).resolves.toBe(false);
    expect(ports.backgroundTask.unregisterTaskAsync).not.toHaveBeenCalled();

    scheduler.defineTask(async () => ({
      kind: 'skipped_unauthenticated',
      trigger: 'background',
    }));
    await scheduler.register();
    await expect(scheduler.unregister()).resolves.toBe(true);
    expect(ports.backgroundTask.unregisterTaskAsync).toHaveBeenCalledWith(
      GMAIL_BACKGROUND_SYNC_TASK,
    );
    await expect(scheduler.unregister()).resolves.toBe(false);

    await expect(scheduler.getAvailability()).resolves.toBe('available');
    ports.setStatus(1);
    await expect(scheduler.getAvailability()).resolves.toBe('restricted');
    ports.setStatus(0 as BackgroundTaskStatusCode);
    await expect(scheduler.getAvailability()).resolves.toBe('unknown');

    jest
      .spyOn(ports.backgroundTask, 'getStatusAsync')
      .mockRejectedValueOnce(new Error('native unavailable'));
    await expect(scheduler.getAvailability()).resolves.toBe('unknown');
  });
});
