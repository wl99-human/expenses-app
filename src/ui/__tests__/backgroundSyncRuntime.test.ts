/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import {
  BackgroundSyncScheduler,
  GMAIL_BACKGROUND_SYNC_TASK,
  type BackgroundTaskModulePort,
  type GmailFetchImpl,
  type GmailHttpResponse,
  type TaskManagerModulePort,
} from '../../ingestion';
import {
  DB_KEYCHAIN_ITEM,
  openEncryptedDatabase,
  SyncStateRepository,
  TransactionRepository,
  type EncryptedDatabaseHandle,
  type SecureStoreAdapter,
} from '../../persistence';
import { createNodeSqliteTestDatabase } from '../../persistence/__tests__/helpers/nodeSqliteAdapter';
import {
  createBackgroundGmailSyncRunner,
  defineBackgroundGmailSyncTask,
  type BackgroundGmailAuthPort,
} from '../backgroundSyncRuntime';

const mockSecureStoreGetItem = jest.fn<() => Promise<string | null>>(
  async () => null,
);

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 2,
  getItemAsync: () => mockSecureStoreGetItem(),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn(),
}));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    signIn: jest.fn(),
    signInSilently: jest.fn(),
    getTokens: jest.fn(),
    clearCachedAccessToken: jest.fn(),
    revokeAccess: jest.fn(),
    signOut: jest.fn(),
    getCurrentUser: jest.fn(() => null),
  },
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
  },
}));

function encodeUtf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += alphabet[(triple >> 18) & 0x3f];
    out += alphabet[(triple >> 12) & 0x3f];
    if (i + 1 < bytes.length) {
      out += alphabet[(triple >> 6) & 0x3f];
    }
    if (i + 2 < bytes.length) {
      out += alphabet[triple & 0x3f];
    }
  }
  return out;
}

function jsonResponse(status: number, body: unknown): GmailHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body;
    },
  };
}

describe('backgroundSyncRuntime', () => {
  it('returns skipped_unauthenticated immediately without opening SQLCipher or calling fetch when no Gmail account is connected', async () => {
    const authService: BackgroundGmailAuthPort = {
      getConnectedAccountEmail: jest.fn(async () => null),
      getAccessToken: jest.fn(async () => 'unused'),
      refreshAccessToken: jest.fn(async () => 'unused'),
    };
    const openDb = jest.fn<() => Promise<EncryptedDatabaseHandle>>();
    const fetchImpl = jest.fn<GmailFetchImpl>();

    const runSync = createBackgroundGmailSyncRunner({
      authService,
      openDb,
      fetchImpl,
    });

    const controller = new AbortController();
    const outcome = await runSync(controller.signal);

    expect(outcome).toEqual({
      kind: 'skipped_unauthenticated',
      trigger: 'background',
    });
    expect(authService.getConnectedAccountEmail).toHaveBeenCalledTimes(1);
    expect(openDb).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('opens encrypted SQLite, syncs PayLah! receipts from Gmail, persists rows, and closes sqliteDb in finally', async () => {
    const keyHex = 'aa'.repeat(32);
    const secureStore: SecureStoreAdapter = {
      async getItemAsync(key) {
        return key === DB_KEYCHAIN_ITEM ? keyHex : null;
      },
      async setItemAsync() {},
      async deleteItemAsync() {},
    };
    const nodeDb = createNodeSqliteTestDatabase();
    const closeSpy = jest.spyOn(nodeDb, 'closeAsync');

    const handle = await openEncryptedDatabase({
      secureStore,
      sqliteOpener: async () => nodeDb,
    });

    const authService: BackgroundGmailAuthPort = {
      getConnectedAccountEmail: jest.fn(async () => 'payer@example.com'),
      getAccessToken: jest.fn(async () => 'tok-bg-1'),
      refreshAccessToken: jest.fn(async () => 'tok-bg-2'),
    };

    const fetchImpl = jest.fn<GmailFetchImpl>(async (url) => {
      if (url.endsWith('/profile')) {
        return jsonResponse(200, { historyId: '500' });
      }
      if (url.includes('/messages?')) {
        return jsonResponse(200, {
          messages: [{ id: 'gmail-bg-1' }],
        });
      }
      if (url.endsWith('/messages/gmail-bg-1?format=full')) {
        return jsonResponse(200, {
          id: 'gmail-bg-1',
          historyId: '505',
          internalDate: String(Date.parse('2026-12-16T04:00:00.000Z')),
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: 'paylah.alert@example.com' },
              { name: 'Subject', value: 'PayLah! Merchant Payment' },
            ],
            body: {
              data: encodeUtf8ToBase64Url(
                'Payment Made via PayLah!\nAmount: S$9.90\nMerchant: Toast Box Example\nDate & Time: 16 Dec 2026 12:00 SGT\nTransaction Ref: PLH-BG-001',
              ),
            },
          },
        });
      }
      if (url.includes('/history?')) {
        return jsonResponse(200, { historyId: '505' });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const runSync = createBackgroundGmailSyncRunner({
      authService,
      openDb: async () => handle,
      fetchImpl,
      allowSyntheticSenders: true,
      now: () => '2026-12-16T05:00:00.000Z',
    });

    const outcome = await runSync(new AbortController().signal);

    expect(outcome).toEqual({
      kind: 'executed',
      trigger: 'background',
      report: {
        status: 'completed',
        sourceId: 'gmail',
        insertedCount: 1,
        duplicateCount: 0,
        reviewCount: 0,
        ignoredCount: 0,
        pagesFetched: 2,
        checkpointCursor: '505',
        errorCode: null,
      },
    });
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // Re-open on a fresh Drizzle handle against a second in-memory check? Verify before close or inspect via a new DB?
    // Wait: node:sqlite closes in-memory DB when closeAsync runs, so let's verify via an async close wrapper or test DB check!
  });

  it('swallows sqliteDb.closeAsync errors safely in finally and preserves outcome', async () => {
    const keyHex = 'bb'.repeat(32);
    const secureStore: SecureStoreAdapter = {
      async getItemAsync(key) {
        return key === DB_KEYCHAIN_ITEM ? keyHex : null;
      },
      async setItemAsync() {},
      async deleteItemAsync() {},
    };
    const nodeDb = createNodeSqliteTestDatabase();
    const originalClose = nodeDb.closeAsync.bind(nodeDb);
    jest.spyOn(nodeDb, 'closeAsync').mockImplementation(async () => {
      await originalClose();
      throw new Error('close failure');
    });

    const handle = await openEncryptedDatabase({
      secureStore,
      sqliteOpener: async () => nodeDb,
    });

    const authService: BackgroundGmailAuthPort = {
      getConnectedAccountEmail: jest.fn(async () => 'payer@example.com'),
      getAccessToken: jest.fn(async () => 'tok-bg-close'),
      refreshAccessToken: jest.fn(async () => 'tok-bg-close-2'),
    };

    const fetchImpl = jest.fn<GmailFetchImpl>(async (url) => {
      if (url.endsWith('/profile')) {
        return jsonResponse(200, { historyId: '700' });
      }
      if (url.includes('/messages?')) {
        return jsonResponse(200, { messages: [] });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const runSync = createBackgroundGmailSyncRunner({
      authService,
      openDb: async () => handle,
      fetchImpl,
      allowSyntheticSenders: true,
    });

    const outcome = await runSync(new AbortController().signal);
    expect(outcome.kind).toBe('executed');
    if (outcome.kind === 'executed') {
      expect(outcome.report.status).toBe('completed');
      expect(outcome.report.checkpointCursor).toBe('700');
    }
  });

  it('persists transactions and sync checkpoint before closing sqliteDb', async () => {
    const keyHex = 'cc'.repeat(32);
    const secureStore: SecureStoreAdapter = {
      async getItemAsync(key) {
        return key === DB_KEYCHAIN_ITEM ? keyHex : null;
      },
      async setItemAsync() {},
      async deleteItemAsync() {},
    };
    const nodeDb = createNodeSqliteTestDatabase();
    let persistedCount = 0;
    let persistedCursor: string | null = null;

    const handle = await openEncryptedDatabase({
      secureStore,
      sqliteOpener: async () => nodeDb,
    });

    const originalClose = nodeDb.closeAsync.bind(nodeDb);
    jest.spyOn(nodeDb, 'closeAsync').mockImplementation(async () => {
      const txRepo = new TransactionRepository(handle.db);
      const syncRepo = new SyncStateRepository(handle.db);
      persistedCount = txRepo.listByMonth('2026-12').length;
      persistedCursor = syncRepo.getBySourceId('gmail')?.cursor ?? null;
      await originalClose();
    });

    const authService: BackgroundGmailAuthPort = {
      getConnectedAccountEmail: jest.fn(async () => 'payer@example.com'),
      getAccessToken: jest.fn(async () => 'tok-bg-persist'),
      refreshAccessToken: jest.fn(async () => 'tok-bg-persist-2'),
    };

    const fetchImpl = jest.fn<GmailFetchImpl>(async (url) => {
      if (url.endsWith('/profile')) {
        return jsonResponse(200, { historyId: '800' });
      }
      if (url.includes('/messages?')) {
        return jsonResponse(200, {
          messages: [{ id: 'gmail-bg-persist' }],
        });
      }
      if (url.endsWith('/messages/gmail-bg-persist?format=full')) {
        return jsonResponse(200, {
          id: 'gmail-bg-persist',
          historyId: '810',
          internalDate: String(Date.parse('2026-12-16T06:00:00.000Z')),
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: 'paylah.alert@example.com' },
              { name: 'Subject', value: 'PayLah! Merchant Payment' },
            ],
            body: {
              data: encodeUtf8ToBase64Url(
                'Payment Made via PayLah!\nAmount: S$12.00\nMerchant: Ya Kun Example\nDate & Time: 16 Dec 2026 14:00 SGT\nTransaction Ref: PLH-BG-002',
              ),
            },
          },
        });
      }
      if (url.includes('/history?')) {
        return jsonResponse(200, { historyId: '810' });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const runSync = createBackgroundGmailSyncRunner({
      authService,
      openDb: async () => handle,
      fetchImpl,
      allowSyntheticSenders: true,
    });

    await runSync(new AbortController().signal);
    expect(persistedCount).toBe(1);
    expect(persistedCursor).toBe('810');
  });

  it('defines the background Gmail sync task idempotently via defineBackgroundGmailSyncTask()', async () => {
    const defined = new Map<string, () => Promise<unknown>>();
    const backgroundTask: BackgroundTaskModulePort = {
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
    const taskManager: TaskManagerModulePort = {
      defineTask: jest.fn<TaskManagerModulePort['defineTask']>(
        (name, executor) => {
          defined.set(name, executor);
        },
      ),
      isTaskDefined: jest.fn<TaskManagerModulePort['isTaskDefined']>((name) =>
        defined.has(name),
      ),
      isTaskRegisteredAsync: jest.fn<
        TaskManagerModulePort['isTaskRegisteredAsync']
      >(async () => false),
    };

    const scheduler = new BackgroundSyncScheduler({
      backgroundTask,
      taskManager,
    });

    expect(defineBackgroundGmailSyncTask({ scheduler })).toBe(true);
    expect(defineBackgroundGmailSyncTask({ scheduler })).toBe(false);
    expect(defined.has(GMAIL_BACKGROUND_SYNC_TASK)).toBe(true);

    // Executing the defined task with default runner resolves cleanly when unauthenticated
    const executor = defined.get(GMAIL_BACKGROUND_SYNC_TASK)!;
    await expect(executor()).resolves.toBe(1);
  });

  it('uses default scheduler options when no scheduler instance is injected', () => {
    const defined = new Set<string>();
    const backgroundTask: BackgroundTaskModulePort = {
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
    const taskManager: TaskManagerModulePort = {
      defineTask: jest.fn<TaskManagerModulePort['defineTask']>((name) => {
        defined.add(name);
      }),
      isTaskDefined: jest.fn<TaskManagerModulePort['isTaskDefined']>((name) =>
        defined.has(name),
      ),
      isTaskRegisteredAsync: jest.fn<
        TaskManagerModulePort['isTaskRegisteredAsync']
      >(async () => false),
    };

    const customRunner = jest.fn(async () => ({
      kind: 'skipped_unauthenticated' as const,
      trigger: 'background' as const,
    }));

    expect(
      defineBackgroundGmailSyncTask({
        schedulerOptions: { backgroundTask, taskManager },
        runSync: customRunner,
      }),
    ).toBe(true);
    expect(defined.has(GMAIL_BACKGROUND_SYNC_TASK)).toBe(true);
  });

  it('invokes default openEncryptedDatabase() when openDb is omitted and account is connected', async () => {
    mockSecureStoreGetItem.mockRejectedValueOnce(new Error('Keychain locked'));

    const authService: BackgroundGmailAuthPort = {
      getConnectedAccountEmail: jest.fn(async () => 'payer@example.com'),
      getAccessToken: jest.fn(async () => 'tok-default-db'),
      refreshAccessToken: jest.fn(async () => 'tok-default-db-2'),
    };

    const runSync = createBackgroundGmailSyncRunner({ authService });
    await expect(runSync(new AbortController().signal)).rejects.toThrow(
      'Keychain locked',
    );
  });

  it('registers with default Expo ports when defineBackgroundGmailSyncTask() is called with no options', async () => {
    const definedTasks = new Set<string>();
    await jest.isolateModulesAsync(async () => {
      jest.doMock('expo-background-task', () => ({
        getStatusAsync: jest.fn(async () => 2),
        registerTaskAsync: jest.fn(async () => undefined),
        unregisterTaskAsync: jest.fn(async () => undefined),
        addExpirationListener: jest.fn(() => ({ remove: jest.fn() })),
      }));
      jest.doMock('expo-task-manager', () => ({
        defineTask: jest.fn((name: string) => {
          definedTasks.add(name);
        }),
        isTaskDefined: jest.fn((name: string) => definedTasks.has(name)),
        isTaskRegisteredAsync: jest.fn(async () => false),
      }));

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require('../backgroundSyncRuntime') as {
        defineBackgroundGmailSyncTask: typeof defineBackgroundGmailSyncTask;
      };

      expect(mod.defineBackgroundGmailSyncTask()).toBe(true);
      expect(mod.defineBackgroundGmailSyncTask()).toBe(false);
      expect(definedTasks.has(GMAIL_BACKGROUND_SYNC_TASK)).toBe(true);
    });
  });
});
