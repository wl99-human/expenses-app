/** @jest-environment node */

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import { resolveCategoryId } from '../../domain';
import {
  BackgroundSyncScheduler,
  GMAIL_OAUTH_KEYCHAIN_ITEM,
  GMAIL_READONLY_SCOPE,
  GmailAuthService,
  type BackgroundTaskModulePort,
  type GmailFetchImpl,
  type GmailHttpResponse,
  type GoogleSigninSdkPort,
  type OAuthSecureStorePort,
  type TaskManagerModulePort,
} from '../../ingestion';
import {
  CategoryRepository,
  DB_KEYCHAIN_ITEM,
  openEncryptedDatabase,
  ReviewRepository,
  type EncryptedDatabaseHandle,
  type SecureStoreAdapter,
} from '../../persistence';
import { createNodeSqliteTestDatabase } from '../../persistence/__tests__/helpers/nodeSqliteAdapter';
import { createAppRuntime } from '../appRuntime';
import { toSgtDateKey } from '../formatters';

const mockDeleteDatabaseAsync = jest.fn(async () => undefined);

jest.mock('expo-sqlite', () => ({
  deleteDatabaseAsync: (...args: unknown[]) =>
    mockDeleteDatabaseAsync(...(args as [])),
}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 2,
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn(() => new Uint8Array(32).fill(0xab)),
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

function makeMemorySecureStore(
  initial: Record<string, string> = {},
): OAuthSecureStorePort & { readonly data: Map<string, string> } {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    data,
    async getItemAsync(key: string) {
      return data.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      data.set(key, value);
    },
    async deleteItemAsync(key: string) {
      data.delete(key);
    },
  };
}

function makeSchedulerStub(options?: {
  readonly availabilityCode?: 1 | 2;
  readonly isTaskDefined?: boolean;
  readonly isTaskRegistered?: boolean;
}): {
  readonly scheduler: BackgroundSyncScheduler;
  readonly registerTaskAsync: jest.Mock;
  readonly unregisterTaskAsync: jest.Mock;
} {
  let defined = options?.isTaskDefined ?? true;
  let registered = options?.isTaskRegistered ?? false;
  const registerTaskAsync = jest.fn(async () => {
    registered = true;
  });
  const unregisterTaskAsync = jest.fn(async () => {
    registered = false;
  });

  const backgroundTask: BackgroundTaskModulePort = {
    getStatusAsync: jest.fn(async () => options?.availabilityCode ?? 2),
    registerTaskAsync:
      registerTaskAsync as BackgroundTaskModulePort['registerTaskAsync'],
    unregisterTaskAsync:
      unregisterTaskAsync as BackgroundTaskModulePort['unregisterTaskAsync'],
    addExpirationListener: jest.fn(() => ({ remove: jest.fn() })),
  };
  const taskManager: TaskManagerModulePort = {
    defineTask: jest.fn(() => {
      defined = true;
    }),
    isTaskDefined: jest.fn(() => defined),
    isTaskRegisteredAsync: jest.fn(async () => registered),
  };

  return {
    scheduler: new BackgroundSyncScheduler({ backgroundTask, taskManager }),
    registerTaskAsync,
    unregisterTaskAsync,
  };
}

function makeDeterministicClock(startIso = '2026-12-16T02:00:00.000Z'): {
  readonly now: () => string;
  readonly nowMs: () => number;
  readonly generateId: () => string;
  advanceMs: (deltaMs: number) => void;
} {
  let currentMs = Date.parse(startIso);
  let seq = 0;
  return {
    now: () => {
      currentMs += 1000;
      return new Date(currentMs).toISOString();
    },
    nowMs: () => currentMs,
    generateId: () => {
      seq += 1;
      return `id_${String(seq).padStart(4, '0')}`;
    },
    advanceMs: (deltaMs: number) => {
      currentMs += deltaMs;
    },
  };
}

function makeSdkStub(
  overrides: Partial<GoogleSigninSdkPort> = {},
): GoogleSigninSdkPort {
  return {
    configure: jest.fn(),
    signIn: jest.fn(async () => ({
      type: 'success' as const,
      data: {
        user: {
          id: 'u1',
          name: 'Alex Tan',
          email: 'alex.tan@example.com',
          photo: null,
          familyName: 'Tan',
          givenName: 'Alex',
        },
        scopes: [GMAIL_READONLY_SCOPE],
        idToken: null,
        serverAuthCode: null,
      },
    })),
    signInSilently: jest.fn(async () => ({
      type: 'noSavedCredentialFound' as const,
      data: null,
    })),
    getTokens: jest.fn(async () => ({
      accessToken: 'access-token-1',
      idToken: 'id-token-1',
    })),
    clearCachedAccessToken: jest.fn(async () => null),
    revokeAccess: jest.fn(async () => null),
    signOut: jest.fn(async () => null),
    getCurrentUser: jest.fn(() => null),
    ...overrides,
  };
}

describe('AppRuntime', () => {
  const originalFakeEnv = process.env.EXPO_PUBLIC_E2E_FAKE_GMAIL;

  beforeEach(() => {
    mockDeleteDatabaseAsync.mockClear();
  });

  afterEach(() => {
    if (originalFakeEnv === undefined) {
      delete process.env.EXPO_PUBLIC_E2E_FAKE_GMAIL;
    } else {
      process.env.EXPO_PUBLIC_E2E_FAKE_GMAIL = originalFakeEnv;
    }
  });

  it('returns unauthenticated empty snapshot on bootstrap() with zero DB open and zero Gmail calls (AC-01)', async () => {
    const secureStore = makeMemorySecureStore();
    const openDb = jest.fn<() => Promise<EncryptedDatabaseHandle>>();
    const fetchImpl = jest.fn<GmailFetchImpl>();
    const sdk = makeSdkStub();

    const runtime = createAppRuntime({
      e2eFakeGmail: false,
      openDb,
      secureStore,
      sdk,
      fetchImpl,
      nowMs: () => Date.parse('2026-12-16T04:00:00.000Z'),
    });

    const boot = await runtime.bootstrap();

    expect(boot.authenticated).toBe(false);
    expect(boot.accountEmail).toBeNull();
    expect(boot.snapshot.yearMonth).toBe('2026-12');
    expect(boot.snapshot.currency).toBe('SGD');
    expect(boot.snapshot.monthlyTotalMinor).toBe(0);
    expect(boot.snapshot.transactions).toEqual([]);
    expect(boot.snapshot.categories).toEqual([]);
    expect(boot.snapshot.pendingReviewCount).toBe(0);
    expect(boot.snapshot.syncStatus.status).toBe('idle');
    expect(openDb).not.toHaveBeenCalled();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await runtime.getAccountEmail()).toBeNull();
  });

  it('runs full E2E fake Gmail lifecycle: initial 5 TxnKinds, pull-to-refresh, edit/exclude/remember, review validation & resolution, reauth, and wipe', async () => {
    process.env.EXPO_PUBLIC_E2E_FAKE_GMAIL = '1';
    const secureStore = makeMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: 'aa'.repeat(32),
    });
    const clock = makeDeterministicClock('2026-12-16T02:00:00.000Z');
    const createdHandles: ReturnType<typeof createNodeSqliteTestDatabase>[] = [];
    const deleteDatabase = jest.fn(async () => undefined);

    const openDb = jest.fn(async () => {
      const nodeDb = createNodeSqliteTestDatabase();
      createdHandles.push(nodeDb);
      return openEncryptedDatabase({
        secureStore: secureStore as unknown as SecureStoreAdapter,
        sqliteOpener: async () => nodeDb,
      });
    });

    const { scheduler } = makeSchedulerStub();
    const runtime = createAppRuntime({
      openDb,
      secureStore,
      scheduler,
      deleteDatabase,
      now: clock.now,
      nowMs: clock.nowMs,
      generateId: clock.generateId,
    });

    expect(runtime.isE2EFakeMode).toBe(true);

    // Initially unauthenticated even in E2E fake mode until connectGmail()
    const initialBoot = await runtime.bootstrap();
    expect(initialBoot.authenticated).toBe(false);
    expect(openDb).not.toHaveBeenCalled();

    // connectGmail() ingests 5 TxnKinds (12150 minor SGD) + 1 review item
    const connectResult = await runtime.connectGmail();
    expect(connectResult.status).toBe('authenticated');
    if (connectResult.status !== 'authenticated') {
      throw new Error('Expected authenticated');
    }
    expect(connectResult.accountEmail).toBe('alex.tan@example.com');
    expect(connectResult.snapshot.monthlyTotalMinor).toBe(12150);
    expect(connectResult.snapshot.transactions).toHaveLength(5);
    expect(connectResult.snapshot.pendingReviewCount).toBe(1);
    expect(connectResult.snapshot.categories.length).toBeGreaterThanOrEqual(7);

    // Subsequent bootstrap() sees authenticated E2E session
    const secondBoot = await runtime.bootstrap();
    expect(secondBoot.authenticated).toBe(true);
    expect(secondBoot.accountEmail).toBe('alex.tan@example.com');
    expect(secondBoot.snapshot.monthlyTotalMinor).toBe(12150);

    // pull_to_refresh adds Toast Box Example (S$6.80 -> 12830 minor) once
    const refreshed = await runtime.syncNow('pull_to_refresh', '2026-12');
    expect(refreshed.outcome.kind).toBe('executed');
    expect(refreshed.snapshot.monthlyTotalMinor).toBe(12830);
    expect(refreshed.snapshot.transactions).toHaveLength(6);

    const secondRefresh = await runtime.syncNow('pull_to_refresh', '2026-12');
    expect(secondRefresh.snapshot.monthlyTotalMinor).toBe(12830);
    expect(secondRefresh.snapshot.transactions).toHaveLength(6);

    // saveExpenseEdit: exclude Kopitiam Example (1250 -> 11580) & remember category choice
    const kopitiamTxn = refreshed.snapshot.transactions.find(
      (txn) => txn.counterparty === 'Kopitiam Example',
    );
    expect(kopitiamTxn).toBeDefined();

    const afterEdit = await runtime.saveExpenseEdit(
      {
        transactionId: kopitiamTxn!.id,
        categoryId: 'cat_shopping',
        note: 'Team snack',
        isExcluded: true,
        rememberChoice: true,
      },
      '2026-12',
    );
    expect(afterEdit.monthlyTotalMinor).toBe(11580);
    const editedKopitiam = afterEdit.transactions.find(
      (txn) => txn.id === kopitiamTxn!.id,
    );
    expect(editedKopitiam?.categoryId).toBe('cat_shopping');
    expect(editedKopitiam?.note).toBe('Team snack');
    expect(editedKopitiam?.isExcluded).toBe(true);

    await expect(
      runtime.saveExpenseEdit(
        {
          transactionId: 'missing-txn-id',
          categoryId: 'cat_shopping',
          note: null,
          isExcluded: false,
          rememberChoice: false,
        },
        '2026-12',
      ),
    ).rejects.toThrow('Transaction not found');

    // Needs-Review validation + resolution (AC-11)
    const pendingReviews = await runtime.listPendingReviews();
    expect(pendingReviews).toHaveLength(1);
    const reviewItem = pendingReviews[0]!;

    await expect(
      runtime.resolveReviewItem(
        {
          reviewId: reviewItem.id,
          kind: 'merchant_payment',
          amountInput: '18.90',
          currency: 'XX',
          counterparty: 'Cafe Example',
          occurredAt: '2026-12-15T10:00:00.000Z',
          categoryId: 'cat_food_dining',
        },
        '2026-12',
      ),
    ).rejects.toThrow(/currency/i);

    await expect(
      runtime.resolveReviewItem(
        {
          reviewId: reviewItem.id,
          kind: 'merchant_payment',
          amountInput: '0',
          currency: 'SGD',
          counterparty: 'Cafe Example',
          occurredAt: '2026-12-15T10:00:00.000Z',
          categoryId: 'cat_food_dining',
        },
        '2026-12',
      ),
    ).rejects.toThrow('Enter a valid positive amount.');

    await expect(
      runtime.resolveReviewItem(
        {
          reviewId: reviewItem.id,
          kind: 'merchant_payment',
          amountInput: 'bad',
          currency: 'SGD',
          counterparty: 'Cafe Example',
          occurredAt: '2026-12-15T10:00:00.000Z',
          categoryId: 'cat_food_dining',
        },
        '2026-12',
      ),
    ).rejects.toThrow('Enter a valid positive amount.');

    await expect(
      runtime.resolveReviewItem(
        {
          reviewId: reviewItem.id,
          kind: 'merchant_payment',
          amountInput: '18.90',
          currency: 'SGD',
          counterparty: '   ',
          occurredAt: '2026-12-15T10:00:00.000Z',
          categoryId: 'cat_food_dining',
        },
        '2026-12',
      ),
    ).rejects.toThrow(/counterparty/i);

    await expect(
      runtime.resolveReviewItem(
        {
          reviewId: reviewItem.id,
          kind: 'merchant_payment',
          amountInput: '18.90',
          currency: 'SGD',
          counterparty: 'Cafe Example',
          occurredAt: 'not-a-date',
          categoryId: 'cat_food_dining',
        },
        '2026-12',
      ),
    ).rejects.toThrow(/date/i);

    await expect(
      runtime.resolveReviewItem(
        {
          reviewId: 'non-existent-review',
          kind: 'merchant_payment',
          amountInput: '18.90',
          currency: 'SGD',
          counterparty: 'Cafe Example',
          occurredAt: '2026-12-15T10:00:00.000Z',
          categoryId: 'cat_food_dining',
        },
        '2026-12',
      ),
    ).rejects.toThrow(/Review item not found/i);

    const resolved = await runtime.resolveReviewItem(
      {
        reviewId: reviewItem.id,
        kind: 'merchant_payment',
        amountInput: '18.90',
        currency: 'sgd',
        counterparty: '  Cafe Example  ',
        occurredAt: '2026-12-15T10:00:00.000Z',
        categoryId: 'cat_food_dining',
      },
      '2026-12',
    );
    expect(resolved.pendingReviews).toHaveLength(0);
    expect(resolved.snapshot.pendingReviewCount).toBe(0);
    expect(resolved.snapshot.monthlyTotalMinor).toBe(13470);
    expect(
      resolved.snapshot.transactions.some(
        (txn) =>
          txn.counterparty === 'Cafe Example' &&
          txn.amountMinor === 1890 &&
          txn.parserVersion === 'manual-review@1.0.0',
      ),
    ).toBe(true);

    // Seed another review item directly and test dismissReviewItem
    const dbForDismiss = createdHandles[0]!;
    const handleForDismiss = await openEncryptedDatabase({
      secureStore: secureStore as unknown as SecureStoreAdapter,
      sqliteOpener: async () => dbForDismiss,
    });
    const revRepo = new ReviewRepository(handleForDismiss.db);
    revRepo.upsertPending({
      id: 'rev_dismiss_1',
      sourceId: 'gmail',
      sourceMessageId: 'e2e-dismiss-001',
      providerId: 'dbs-paylah',
      receivedAt: '2026-12-16T03:00:00.000Z',
      subject: 'PayLah! Alert',
      bodyText: 'Ambiguous body',
      reason: 'UNRECOGNIZED_TEMPLATE',
    });

    const dismissed = await runtime.dismissReviewItem('rev_dismiss_1', '2026-12');
    expect(dismissed.pendingReviews).toHaveLength(0);
    expect(dismissed.snapshot.pendingReviewCount).toBe(0);

    // reauthenticate in E2E mode
    const reauth = await runtime.reauthenticate('2026-12');
    expect(reauth.status).toBe('authenticated');
    expect(reauth.accountEmail).toBe('alex.tan@example.com');

    // disconnectAndWipe closes DB, wipes keys, and resets runtime
    await runtime.disconnectAndWipe();
    expect(deleteDatabase).toHaveBeenCalled();
    expect(secureStore.data.size).toBe(0);
    expect(await runtime.getAccountEmail()).toBeNull();

    const afterWipeBoot = await runtime.bootstrap();
    expect(afterWipeBoot.authenticated).toBe(false);
    expect(afterWipeBoot.accountEmail).toBeNull();
  });

  it('auto-categorizes newly synced transactions via rememberChoice user rule and handles real Gmail sync + reauth + wipe (AC-12, AC-14, AC-16)', async () => {
    const secureStore = makeMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: 'bb'.repeat(32),
    });
    const clock = makeDeterministicClock('2026-12-16T04:00:00.000Z');
    const nodeDb = createNodeSqliteTestDatabase();
    const closeSpy = jest.spyOn(nodeDb, 'closeAsync');
    const openDb = jest.fn(async () =>
      openEncryptedDatabase({
        secureStore: secureStore as unknown as SecureStoreAdapter,
        sqliteOpener: async () => nodeDb,
      }),
    );

    const sdk = makeSdkStub();
    const authService = new GmailAuthService({ sdk, secureStore });
    const { scheduler, registerTaskAsync, unregisterTaskAsync } =
      makeSchedulerStub({ availabilityCode: 2 });

    const officialSender = ['paylah.alert', ['dbs', 'com'].join('.')].join('@');
    let syncRound = 0;
    const fetchImpl = jest.fn<GmailFetchImpl>(async (url) => {
      if (url.endsWith('/profile')) {
        return jsonResponse(200, { historyId: '100' });
      }
      if (url.includes('/messages?')) {
        return jsonResponse(200, { messages: [{ id: 'gmail-msg-1' }] });
      }
      if (url.endsWith('/messages/gmail-msg-1?format=full')) {
        return jsonResponse(200, {
          id: 'gmail-msg-1',
          historyId: '101',
          internalDate: String(Date.parse('2026-12-15T04:31:00.000Z')),
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: officialSender },
              { name: 'Subject', value: 'PayLah! Transaction Alert' },
            ],
            body: {
              data: encodeUtf8ToBase64Url(
                'Payment Made via PayLah!\nMerchant: Kopitiam Example\nAmount: S$12.50\nDate & Time: 15 Dec 2026, 12:30 SGT\nTransaction Ref: PAYLAH-REAL-001',
              ),
            },
          },
        });
      }
      if (url.includes('/history?')) {
        syncRound += 1;
        if (syncRound === 2) {
          return jsonResponse(200, {
            historyId: '102',
            history: [
              {
                messagesAdded: [{ message: { id: 'gmail-msg-2' } }],
              },
            ],
          });
        }
        return jsonResponse(200, { historyId: syncRound >= 2 ? '102' : '101' });
      }
      if (
        url.endsWith(
          '/messages/gmail-msg-2?format=metadata&metadataHeaders=From&metadataHeaders=Subject',
        )
      ) {
        return jsonResponse(200, {
          id: 'gmail-msg-2',
          historyId: '102',
          payload: {
            headers: [
              { name: 'From', value: officialSender },
              { name: 'Subject', value: 'PayLah! Transaction Alert' },
            ],
          },
        });
      }
      if (url.endsWith('/messages/gmail-msg-2?format=full')) {
        return jsonResponse(200, {
          id: 'gmail-msg-2',
          historyId: '102',
          internalDate: String(Date.parse('2026-12-16T05:00:00.000Z')),
          payload: {
            mimeType: 'text/plain',
            headers: [
              { name: 'From', value: officialSender },
              { name: 'Subject', value: 'PayLah! Transaction Alert' },
            ],
            body: {
              data: encodeUtf8ToBase64Url(
                'Payment Made via PayLah!\nMerchant: Kopitiam Example\nAmount: S$5.50\nDate & Time: 16 Dec 2026, 13:00 SGT\nTransaction Ref: PAYLAH-REAL-002',
              ),
            },
          },
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    });

    const runtime = createAppRuntime({
      e2eFakeGmail: false,
      openDb,
      secureStore,
      authService,
      fetchImpl,
      scheduler,
      now: clock.now,
      nowMs: clock.nowMs,
      generateId: clock.generateId,
    });

    const connected = await runtime.connectGmail();
    expect(connected.status).toBe('authenticated');
    if (connected.status !== 'authenticated') {
      throw new Error('Expected authenticated');
    }
    expect(sdk.configure).toHaveBeenCalledTimes(1);
    expect(registerTaskAsync).toHaveBeenCalledWith(expect.any(String), {
      minimumInterval: 15,
    });

    const firstKopitiam = connected.snapshot.transactions.find(
      (txn) => txn.providerRef === 'PAYLAH-REAL-001',
    );
    expect(firstKopitiam?.categoryId).toBe('cat_food_dining');

    // Remember user category choice for Kopitiam Example -> cat_shopping
    await runtime.saveExpenseEdit(
      {
        transactionId: firstKopitiam!.id,
        categoryId: 'cat_shopping',
        note: null,
        isExcluded: false,
        rememberChoice: true,
      },
      '2026-12',
    );

    // Pull-to-refresh fetches gmail-msg-2 and auto-categorizes it via the remembered rule
    const refreshed = await runtime.syncNow('pull_to_refresh', '2026-12');
    expect(refreshed.outcome.kind).toBe('executed');
    const secondKopitiam = refreshed.snapshot.transactions.find(
      (txn) => txn.providerRef === 'PAYLAH-REAL-002',
    );
    expect(secondKopitiam?.categoryId).toBe('cat_shopping');
    expect(refreshed.snapshot.monthlyTotalMinor).toBe(1800);

    // Check authenticated bootstrap()
    const booted = await runtime.bootstrap();
    expect(booted.authenticated).toBe(true);
    expect(booted.accountEmail).toBe('alex.tan@example.com');
    expect(booted.snapshot.syncStatus.backgroundAvailability).toBe('available');

    // Reauth cancelled preserves state and returns sanitized message
    (sdk.signIn as jest.Mock).mockResolvedValueOnce({
      type: 'cancelled',
      data: null,
    } as never);
    const cancelledReauth = await runtime.reauthenticate('2026-12');
    expect(cancelledReauth.status).toBe('cancelled');
    expect(cancelledReauth.message).toBeDefined();
    expect(cancelledReauth.accountEmail).toBe('alex.tan@example.com');

    // Reauth authenticated triggers manual_retry sync
    const okReauth = await runtime.reauthenticate('2026-12');
    expect(okReauth.status).toBe('authenticated');

    // Disconnect and wipe
    await runtime.disconnectAndWipe();
    expect(unregisterTaskAsync).toHaveBeenCalledTimes(1);
    expect(sdk.revokeAccess).toHaveBeenCalledTimes(1);
    expect(sdk.signOut).toHaveBeenCalledTimes(1);
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(mockDeleteDatabaseAsync).toHaveBeenCalled();
    expect(secureStore.data.has(DB_KEYCHAIN_ITEM)).toBe(false);
    expect(secureStore.data.has(GMAIL_OAUTH_KEYCHAIN_ITEM)).toBe(false);
  });

  it('auto-categorizes newly synced transaction when rememberChoice user rule was saved', async () => {
    const secureStore = makeMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: 'cc'.repeat(32),
    });
    const clock = makeDeterministicClock('2026-12-16T04:00:00.000Z');
    const nodeDb = createNodeSqliteTestDatabase();
    const openDb = jest.fn(async () =>
      openEncryptedDatabase({
        secureStore: secureStore as unknown as SecureStoreAdapter,
        sqliteOpener: async () => nodeDb,
      }),
    );

    const runtime = createAppRuntime({
      e2eFakeGmail: true,
      openDb,
      secureStore,
      now: clock.now,
      nowMs: clock.nowMs,
      generateId: clock.generateId,
    });

    try {
      const connected = await runtime.connectGmail();
      if (connected.status !== 'authenticated') {
        throw new Error('Expected authenticated');
      }
      const kopitiamTxn = connected.snapshot.transactions.find(
        (txn) => txn.counterparty === 'Kopitiam Example',
      );
      expect(kopitiamTxn?.categoryId).toBe('cat_food_dining');

      await runtime.saveExpenseEdit(
        {
          transactionId: kopitiamTxn!.id,
          categoryId: 'cat_shopping',
          note: null,
          isExcluded: false,
          rememberChoice: true,
        },
        '2026-12',
      );

      // Verify category rule persisted in DB and matches Kopitiam Example
      const handle = await openDb();
      const rules = new CategoryRepository(handle.db).listRules();
      expect(resolveCategoryId('Kopitiam Example', rules)).toBe('cat_shopping');
    } finally {
      nodeDb.closeSync();
    }
  });

  it('handles concurrent initialization, init failure DB close, default options, unauthenticated syncNow/reauth, and scheduler errors safely', async () => {
    // 1. Default runtime with no overrides: unauthenticated syncNow and reauthenticate fail cleanly
    const defaultRuntime = createAppRuntime();
    const skippedSync = await defaultRuntime.syncNow('app_open', '2026-12');
    expect(skippedSync.outcome).toEqual({
      kind: 'skipped_unauthenticated',
      trigger: 'app_open',
    });

    const failReauth = await defaultRuntime.reauthenticate('2026-12');
    expect(failReauth.status).toBe('error');
    expect(failReauth.accountEmail).toBeNull();
    expect(failReauth.snapshot.transactions).toEqual([]);

    // Default openDb path fails closed when Keychain read rejects
    const failingSecureStore: OAuthSecureStorePort = {
      async getItemAsync() {
        throw new Error('Keychain locked');
      },
      async setItemAsync() {},
      async deleteItemAsync() {},
    };
    const defaultOpenRuntime = createAppRuntime({
      e2eFakeGmail: true,
      secureStore: failingSecureStore,
    });
    expect(await defaultOpenRuntime.getAccountEmail()).toBeNull();
    await expect(defaultOpenRuntime.loadMonthSnapshot('2026-12')).rejects.toThrow(
      'Keychain locked',
    );

    // 2. Concurrent ensureInitialized shares one DB open & handles scheduler errors gracefully
    const secureStore = makeMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: 'dd'.repeat(32),
    });
    const nodeDb = createNodeSqliteTestDatabase();
    const closeSpy = jest.spyOn(nodeDb, 'closeAsync');
    const openDb = jest.fn(async () =>
      openEncryptedDatabase({
        secureStore: secureStore as unknown as SecureStoreAdapter,
        sqliteOpener: async () => nodeDb,
      }),
    );

    const throwingScheduler = new BackgroundSyncScheduler({
      backgroundTask: {
        getStatusAsync: jest.fn(async () => {
          throw new Error('BGTask unavailable');
        }),
        registerTaskAsync: jest.fn(async () => {
          throw new Error('Register failed');
        }),
        unregisterTaskAsync: jest.fn(async () => {
          throw new Error('Unregister failed');
        }),
        addExpirationListener: jest.fn(() => ({ remove: jest.fn() })),
      },
      taskManager: {
        defineTask: jest.fn(),
        isTaskDefined: jest.fn(() => true),
        isTaskRegisteredAsync: jest.fn(async () => true),
      },
    });

    const throwingAuth = {
      configure: jest.fn(),
      signIn: jest.fn(async () => ({
        status: 'authenticated' as const,
        accountEmail: 'alex.tan@example.com',
      })),
      getAccessToken: jest.fn(async () => 'tok'),
      refreshAccessToken: jest.fn(async () => 'tok'),
      getConnectedAccountEmail: jest.fn(async () => {
        throw new Error('Auth store error');
      }),
      revokeAndSignOut: jest.fn(async () => undefined),
    };

    const concurrentRuntime = createAppRuntime({
      e2eFakeGmail: true,
      openDb,
      secureStore,
      scheduler: throwingScheduler,
    });

    const [snap, pending] = await Promise.all([
      concurrentRuntime.loadMonthSnapshot('2026-12'),
      concurrentRuntime.listPendingReviews(),
    ]);
    expect(openDb).toHaveBeenCalledTimes(1);
    expect(snap.syncStatus.backgroundAvailability).toBe('unknown');
    expect(pending).toEqual([]);
    await concurrentRuntime.disconnectAndWipe();
    expect(closeSpy).toHaveBeenCalledTimes(1);

    // 3. Real-mode connectGmail swallows scheduler.register errors and safeGetConnectedAccountEmail catches errors
    const realNodeDb = createNodeSqliteTestDatabase();
    const realRuntime = createAppRuntime({
      e2eFakeGmail: false,
      openDb: async () =>
        openEncryptedDatabase({
          secureStore: secureStore as unknown as SecureStoreAdapter,
          sqliteOpener: async () => realNodeDb,
        }),
      authService: throwingAuth,
      scheduler: throwingScheduler,
      fetchImpl: async (url) => {
        if (url.endsWith('/profile')) {
          return jsonResponse(200, { historyId: '1' });
        }
        return jsonResponse(200, { messages: [] });
      },
    });
    expect(await realRuntime.getAccountEmail()).toBeNull();
    const realConnect = await realRuntime.connectGmail();
    expect(realConnect.status).toBe('authenticated');
    realNodeDb.closeSync();

    // 4. Init failure inside ensureInitialized closes sqliteDb best-effort
    const brokenNodeDb = createNodeSqliteTestDatabase();
    const brokenCloseSpy = jest.spyOn(brokenNodeDb, 'closeAsync');
    const brokenHandle = await openEncryptedDatabase({
      secureStore: makeMemorySecureStore({
        [DB_KEYCHAIN_ITEM]: 'ee'.repeat(32),
      }) as unknown as SecureStoreAdapter,
      sqliteOpener: async () => brokenNodeDb,
    });
    // Force seedDefaults failure by dropping categories table
    brokenNodeDb.execSync('DROP TABLE categories;');
    const brokenRuntime = createAppRuntime({
      e2eFakeGmail: true,
      openDb: async () => brokenHandle,
    });
    await expect(brokenRuntime.loadMonthSnapshot('2026-12')).rejects.toThrow();
    expect(brokenCloseSpy).toHaveBeenCalled();

    // 5. Real runtime without scheduler/generateId uses defaultGenerateId and handles unavailable scheduler cleanly
    const noSchedNodeDb = createNodeSqliteTestDatabase();
    const noSchedRuntime = createAppRuntime({
      e2eFakeGmail: true,
      openDb: async () =>
        openEncryptedDatabase({
          secureStore: makeMemorySecureStore({
            [DB_KEYCHAIN_ITEM]: 'ff'.repeat(32),
          }) as unknown as SecureStoreAdapter,
          sqliteOpener: async () => noSchedNodeDb,
        }),
    });
    const noSchedConnect = await noSchedRuntime.connectGmail();
    expect(noSchedConnect.status).toBe('authenticated');
    await noSchedRuntime.disconnectAndWipe();
  });

  it('maps Gmail signIn outcomes (cancelled, access_denied, scope_missing, error) cleanly without leaking raw stack traces', async () => {
    const secureStore = makeMemorySecureStore();
    const openDb = jest.fn<() => Promise<EncryptedDatabaseHandle>>();

    const sdk = makeSdkStub();
    const runtime = createAppRuntime({
      e2eFakeGmail: false,
      openDb,
      secureStore,
      sdk,
    });

    (sdk.signIn as jest.Mock).mockResolvedValueOnce({
      type: 'cancelled',
      data: null,
    } as never);
    const cancelled = await runtime.connectGmail();
    expect(cancelled).toEqual({
      status: 'cancelled',
      message: expect.any(String),
    });

    (sdk.signIn as jest.Mock).mockRejectedValueOnce({
      code: 'ACCESS_DENIED',
      message: 'Access denied for user@example.invalid',
    } as never);
    const denied = await runtime.connectGmail();
    expect(denied.status).toBe('access_denied');
    if (denied.status !== 'authenticated') {
      expect(denied.message).not.toContain('user@example.invalid');
    }

    (sdk.signIn as jest.Mock).mockResolvedValueOnce({
      type: 'success',
      data: {
        user: {
          id: 'u1',
          name: 'Alex',
          email: 'alex.tan@example.com',
          photo: null,
          familyName: null,
          givenName: null,
        },
        scopes: [],
        idToken: null,
        serverAuthCode: null,
      },
    } as never);
    const scopeMissing = await runtime.connectGmail();
    expect(scopeMissing.status).toBe('scope_missing');

    (sdk.signIn as jest.Mock<GoogleSigninSdkPort['signIn']>).mockRejectedValueOnce(
      new Error('Sensitive internal token xyz'),
    );
    const errored = await runtime.connectGmail();
    expect(errored.status).toBe('error');
    if (errored.status !== 'authenticated') {
      expect(errored.message).not.toContain('Sensitive internal token xyz');
    }

    expect(openDb).not.toHaveBeenCalled();
  });

  it('seeds dynamic E2E synthetic fixtures in the active SGT month when nowMs is in 2026-07', async () => {
    process.env.EXPO_PUBLIC_E2E_FAKE_GMAIL = '1';
    const secureStore = makeMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: 'ab'.repeat(32),
    });
    const clock = makeDeterministicClock('2026-07-20T02:00:00.000Z');
    const nodeDb = createNodeSqliteTestDatabase();
    const openDb = jest.fn(async () =>
      openEncryptedDatabase({
        secureStore: secureStore as unknown as SecureStoreAdapter,
        sqliteOpener: async () => nodeDb,
      }),
    );

    const { scheduler } = makeSchedulerStub();
    const runtime = createAppRuntime({
      openDb,
      secureStore,
      scheduler,
      now: clock.now,
      nowMs: clock.nowMs,
      generateId: clock.generateId,
    });

    try {
      const connected = await runtime.connectGmail();
      expect(connected.status).toBe('authenticated');
      if (connected.status !== 'authenticated') {
        throw new Error('Expected authenticated');
      }

      expect(connected.snapshot.yearMonth).toBe('2026-07');
      expect(connected.snapshot.monthlyTotalMinor).toBe(12150);
      expect(connected.snapshot.transactions).toHaveLength(5);
      expect(connected.snapshot.pendingReviewCount).toBe(1);
      for (const txn of connected.snapshot.transactions) {
        expect(toSgtDateKey(txn.occurredAt).startsWith('2026-07-')).toBe(true);
      }

      const refreshed = await runtime.syncNow('pull_to_refresh', '2026-07');
      expect(refreshed.snapshot.monthlyTotalMinor).toBe(12830);
      expect(refreshed.snapshot.transactions).toHaveLength(6);
      const toastBox = refreshed.snapshot.transactions.find(
        (txn) => txn.counterparty === 'Toast Box Example',
      );
      expect(toastBox).toBeDefined();
      expect(toSgtDateKey(toastBox!.occurredAt)).toBe('2026-07-16');
    } finally {
      nodeDb.closeSync();
    }
  });
});
