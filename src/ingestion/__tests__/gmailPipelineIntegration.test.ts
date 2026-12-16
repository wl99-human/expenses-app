/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import type {
  GetTokensResponse,
  SignInResponse,
  SignInSilentlyResponse,
  User,
} from '@react-native-google-signin/google-signin';
import { openEncryptedDatabase } from '../../persistence';
import {
  DB_KEYCHAIN_ITEM,
  type SecureStoreAdapter,
} from '../../persistence/keychain';
import { CategoryRepository } from '../../persistence/repositories/categoryRepository';
import { ReviewRepository } from '../../persistence/repositories/reviewRepository';
import { SyncStateRepository } from '../../persistence/repositories/syncStateRepository';
import { TransactionRepository } from '../../persistence/repositories/transactionRepository';
import { createNodeSqliteTestDatabase } from '../../persistence/__tests__/helpers/nodeSqliteAdapter';
import {
  DbsPaylahParser,
  GMAIL_KEYCHAIN_ACCESSIBILITY,
  GMAIL_OAUTH_KEYCHAIN_ITEM,
  GMAIL_READONLY_SCOPE,
  GmailAuthService,
  GmailSourceAdapter,
  ProviderParserRegistry,
  SourceAdapterError,
  SyncOrchestrator,
  type GmailApiMessage,
  type GmailFetchImpl,
  type GmailHttpResponse,
  type GoogleSigninSdkPort,
  type OAuthSecureStorePort,
  type OAuthSecureStoreSetOptions,
} from '../index';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 2,
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn(),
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

function makeGmailMessage(params: {
  id: string;
  historyId: string;
  internalDate: string;
  from: string;
  subject: string;
  plainText?: string;
  htmlText?: string;
}): GmailApiMessage {
  const headers = [
    { name: 'From', value: params.from },
    { name: 'Subject', value: params.subject },
  ];
  if (params.plainText !== undefined && params.htmlText !== undefined) {
    return {
      id: params.id,
      historyId: params.historyId,
      internalDate: params.internalDate,
      payload: {
        mimeType: 'multipart/alternative',
        headers,
        parts: [
          {
            mimeType: 'text/html',
            body: { data: encodeUtf8ToBase64Url(params.htmlText) },
          },
          {
            mimeType: 'text/plain',
            body: { data: encodeUtf8ToBase64Url(params.plainText) },
          },
        ],
      },
    };
  }
  if (params.htmlText !== undefined) {
    return {
      id: params.id,
      historyId: params.historyId,
      internalDate: params.internalDate,
      payload: {
        mimeType: 'text/html',
        headers,
        body: { data: encodeUtf8ToBase64Url(params.htmlText) },
      },
    };
  }
  return {
    id: params.id,
    historyId: params.historyId,
    internalDate: params.internalDate,
    payload: {
      mimeType: 'text/plain',
      headers,
      body: { data: encodeUtf8ToBase64Url(params.plainText ?? '') },
    },
  };
}

async function createSqlitePipelineContext() {
  const dbStore = new Map<string, string>([
    [DB_KEYCHAIN_ITEM, '44'.repeat(32)],
  ]);
  const dbSecureStore: SecureStoreAdapter = {
    async getItemAsync(key: string) {
      return dbStore.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      dbStore.set(key, value);
    },
    async deleteItemAsync(key: string) {
      dbStore.delete(key);
    },
  };

  const nodeDb = createNodeSqliteTestDatabase();
  const handle = await openEncryptedDatabase({
    secureStore: dbSecureStore,
    sqliteOpener: async () => nodeDb,
  });

  const transactions = new TransactionRepository(handle.db);
  const reviews = new ReviewRepository(handle.db);
  const categories = new CategoryRepository(handle.db);
  const syncState = new SyncStateRepository(handle.db);

  categories.seedDefaults('2026-12-01T00:00:00.000Z');

  return {
    nodeDb,
    transactions,
    reviews,
    categories,
    syncState,
    storage: {
      transactions,
      reviews,
      categories,
      syncState,
    },
  };
}

describe('M4 Gmail end-to-end SQLite ingestion pipeline', () => {
  it('authenticates, runs initial + incremental metadata-filtered sync, recovers from 404 checkpoint expiry without duplicates, handles 401 refresh vs persistent 401, and wipes session on revokeAndSignOut', async () => {
    const ctx = await createSqlitePipelineContext();
    try {
      // Shared OAuth Keychain mock tracking accessibility flag
      const oauthKeychain = new Map<string, string>();
      const oauthSetCalls: {
        key: string;
        options: OAuthSecureStoreSetOptions | undefined;
      }[] = [];
      const oauthSecureStore: OAuthSecureStorePort = {
        async getItemAsync(key) {
          return oauthKeychain.get(key) ?? null;
        },
        async setItemAsync(key, value, options) {
          oauthSetCalls.push({ key, options });
          oauthKeychain.set(key, value);
        },
        async deleteItemAsync(key) {
          oauthKeychain.delete(key);
        },
      };

      let activeToken = 'tok-initial';
      let allowSilentRefresh = true;
      const userProfile: User = {
        user: {
          id: 'u-1',
          name: 'Payer',
          email: 'payer@example.com',
          photo: null,
          familyName: 'One',
          givenName: 'Payer',
        },
        scopes: [GMAIL_READONLY_SCOPE],
        idToken: null,
        serverAuthCode: null,
      };

      const sdk: jest.Mocked<GoogleSigninSdkPort> = {
        configure: jest.fn(),
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockResolvedValue({ type: 'success', data: userProfile }),
        signInSilently: jest
          .fn<() => Promise<SignInSilentlyResponse>>()
          .mockImplementation(async () => {
            if (!allowSilentRefresh) {
              return { type: 'noSavedCredentialFound' };
            }
            activeToken = 'tok-refreshed';
            return { type: 'success', data: userProfile };
          }),
        getTokens: jest
          .fn<() => Promise<GetTokensResponse>>()
          .mockImplementation(async () => ({
            accessToken: activeToken,
            idToken: 'id-1',
          })),
        clearCachedAccessToken: jest.fn<() => Promise<void>>().mockResolvedValue(),
        revokeAccess: jest.fn<() => Promise<void>>().mockResolvedValue(),
        signOut: jest.fn<() => Promise<void>>().mockResolvedValue(),
        getCurrentUser: jest.fn<() => User | null>().mockReturnValue(userProfile),
      };

      const authService = new GmailAuthService({
        sdk,
        secureStore: oauthSecureStore,
      });
      authService.configure({ iosClientId: 'test-ios-client.apps.googleusercontent.com' });
      const signInOutcome = await authService.signIn();
      expect(signInOutcome).toEqual({
        status: 'authenticated',
        accountEmail: 'payer@example.com',
      });
      expect(oauthSetCalls[0]).toEqual({
        key: GMAIL_OAUTH_KEYCHAIN_ITEM,
        options: { keychainAccessible: GMAIL_KEYCHAIN_ACCESSIBILITY },
      });

      // Stateful mocked Gmail mailbox
      const m1Kopitiam = makeGmailMessage({
        id: 'm1-kopitiam',
        historyId: '101',
        internalDate: String(Date.parse('2026-12-10T04:00:00.000Z')),
        from: 'DBS PayLah! <paylah.alert@example.com>',
        subject: 'PayLah! Merchant Payment',
        htmlText:
          '<p>Payment Made via PayLah!</p><p>Amount: S$14.80</p><p>Merchant: Kopitiam Example</p><p>Date &amp; Time: 10 Dec 2026 12:00 SGT</p><p>Transaction Ref: PLH-M4-001</p>',
      });
      const m2Review = makeGmailMessage({
        id: 'm2-review',
        historyId: '102',
        internalDate: String(Date.parse('2026-12-10T05:00:00.000Z')),
        from: 'paylah.alert@example.com',
        subject: 'PayLah! Incomplete Alert',
        plainText:
          'Payment Made via PayLah!\nMerchant: Mystery Stall\nDate & Time: 10 Dec 2026 13:00 SGT\nTransaction Ref: PLH-M4-002',
      });
      const m3NonBank = makeGmailMessage({
        id: 'm3-promo',
        historyId: '109',
        internalDate: String(Date.parse('2026-12-11T01:00:00.000Z')),
        from: 'newsletter@example.invalid',
        subject: 'Weekend Deals',
        plainText: 'Big sale!',
      });
      const m4Bill = makeGmailMessage({
        id: 'm4-bill',
        historyId: '110',
        internalDate: String(Date.parse('2026-12-11T02:00:00.000Z')),
        from: 'ibanking.alert@example.invalid',
        subject: 'PayLah! Bill Payment',
        plainText:
          'Bill Payment via PayLah!\nAmount: SGD 85.00\nBiller: SP Services Example\nDate & Time: 11 Dec 2026 10:00 SGT\nTransaction Ref: PLH-M4-004',
      });
      const m5Transfer = makeGmailMessage({
        id: 'm5-transfer',
        historyId: '200',
        internalDate: String(Date.parse('2026-12-12T03:00:00.000Z')),
        from: 'paylah.alert@example.com',
        subject: 'PayLah! Transfer',
        plainText:
          'Transfer Sent via PayLah!\nAmount: S$20.00\nRecipient: Alex Example\nDate & Time: 12 Dec 2026 11:00 SGT\nTransaction Ref: PLH-M4-005',
      });
      const m6Refund = makeGmailMessage({
        id: 'm6-refund',
        historyId: '210',
        internalDate: String(Date.parse('2026-12-13T04:00:00.000Z')),
        from: 'paylah.alert@example.com',
        subject: 'PayLah! Refund',
        plainText:
          'Refund Credited to PayLah!\nAmount: S$5.00\nMerchant: Grab Example\nDate & Time: 13 Dec 2026 12:00 SGT\nTransaction Ref: PLH-M4-006',
      });

      const mailbox = new Map<string, GmailApiMessage>([
        [m1Kopitiam.id, m1Kopitiam],
        [m2Review.id, m2Review],
        [m3NonBank.id, m3NonBank],
        [m4Bill.id, m4Bill],
        [m5Transfer.id, m5Transfer],
        [m6Refund.id, m6Refund],
      ]);

      let profileHistoryId = '100';
      let searchResultIds = [m1Kopitiam.id, m2Review.id];
      let historyResponses = new Map<
        string,
        { status: number; body: unknown }
      >([['102', { status: 200, body: { historyId: '102', history: [] } }]]);
      let requiredToken = 'tok-initial';
      const fetchedUrls: string[] = [];

      const fetchImpl: GmailFetchImpl = async (url, init) => {
        fetchedUrls.push(url);
        if (init.headers.Authorization !== `Bearer ${requiredToken}`) {
          return jsonResponse(401, { error: { code: 401 } });
        }

        const parsed = new URL(url);
        if (parsed.pathname.endsWith('/profile')) {
          return jsonResponse(200, { historyId: profileHistoryId });
        }
        if (parsed.pathname.endsWith('/messages')) {
          return jsonResponse(200, {
            messages: searchResultIds.map((id) => ({ id })),
          });
        }
        if (parsed.pathname.endsWith('/history')) {
          const startId = parsed.searchParams.get('startHistoryId') ?? '';
          const entry = historyResponses.get(startId);
          if (entry === undefined) {
            return jsonResponse(200, { historyId: startId, history: [] });
          }
          return jsonResponse(entry.status, entry.body);
        }

        const msgMatch = /\/messages\/([^/]+)$/.exec(parsed.pathname);
        if (msgMatch !== null) {
          const msgId = decodeURIComponent(String(msgMatch[1]));
          const fullMsg = mailbox.get(msgId);
          if (fullMsg === undefined) {
            return jsonResponse(404, {});
          }
          if (parsed.searchParams.get('format') === 'metadata') {
            return jsonResponse(200, {
              id: fullMsg.id,
              historyId: fullMsg.historyId,
              payload: {
                headers: fullMsg.payload?.headers,
              },
            });
          }
          return jsonResponse(200, fullMsg);
        }

        return jsonResponse(404, {});
      };

      const adapter = new GmailSourceAdapter({
        tokenProvider: authService,
        fetchImpl,
        allowSyntheticSenders: true,
        now: () => '2026-12-16T00:00:00.000Z',
      });

      const registry = new ProviderParserRegistry([
        new DbsPaylahParser({ allowSyntheticSenders: true }),
      ]);
      let tick = 0;
      let idSeq = 0;
      const orchestrator = new SyncOrchestrator({
        parsers: registry,
        storage: ctx.storage,
        now: () => `2026-12-16T01:00:${String(++tick).padStart(2, '0')}.000Z`,
        generateId: () => `e2e_id_${++idSeq}`,
      });

      // 1. Initial sync (cp === null -> cursor '102', followed by empty incremental check)
      const initialReport = await orchestrator.sync(adapter);
      expect(initialReport).toEqual({
        status: 'completed',
        sourceId: 'gmail',
        insertedCount: 1,
        duplicateCount: 0,
        reviewCount: 1,
        ignoredCount: 0,
        pagesFetched: 2,
        checkpointCursor: '102',
        errorCode: null,
      });
      expect(ctx.transactions.listByMonth('2026-12')).toHaveLength(1);
      expect(ctx.transactions.listByMonth('2026-12')[0]).toMatchObject({
        categoryId: 'cat_food_dining',
        amountMinor: 1480,
        countsTowardSpend: true,
      });
      expect(ctx.reviews.countPending()).toBe(1);

      // 2. Incremental historyId sync filtering out non-bank email via metadata-first without format=full
      historyResponses = new Map([
        [
          '102',
          {
            status: 200,
            body: {
              historyId: '110',
              history: [
                {
                  messagesAdded: [
                    { message: { id: m3NonBank.id } },
                    { message: { id: m4Bill.id } },
                  ],
                },
              ],
            },
          },
        ],
      ]);

      const incReport = await orchestrator.sync(adapter);
      expect(incReport).toEqual({
        status: 'completed',
        sourceId: 'gmail',
        insertedCount: 1,
        duplicateCount: 0,
        reviewCount: 0,
        ignoredCount: 0,
        pagesFetched: 2,
        checkpointCursor: '110',
        errorCode: null,
      });
      expect(
        fetchedUrls.some(
          (u) => u.includes('/messages/m3-promo') && u.includes('format=metadata'),
        ),
      ).toBe(true);
      expect(
        fetchedUrls.some(
          (u) => u.includes('/messages/m3-promo') && u.includes('format=full'),
        ),
      ).toBe(false);
      expect(ctx.transactions.getMonthlySpendTotalMinor('2026-12', 'SGD')).toBe(
        1480 + 8500,
      );

      // 3. 404 CHECKPOINT_EXPIRED automatic cp = null resync recovery without duplicates
      profileHistoryId = '200';
      searchResultIds = [m1Kopitiam.id, m2Review.id, m4Bill.id, m5Transfer.id];
      historyResponses = new Map([
        ['110', { status: 404, body: { error: { code: 404 } } }],
      ]);

      const recoveryReport = await orchestrator.sync(adapter);
      expect(recoveryReport).toEqual({
        status: 'completed',
        sourceId: 'gmail',
        insertedCount: 1,
        duplicateCount: 2,
        reviewCount: 1,
        ignoredCount: 0,
        pagesFetched: 2,
        checkpointCursor: '200',
        errorCode: null,
      });
      expect(ctx.transactions.listByMonth('2026-12')).toHaveLength(3);
      expect(ctx.reviews.countPending()).toBe(1);
      expect(ctx.transactions.getMonthlySpendTotalMinor('2026-12', 'SGD')).toBe(
        1480 + 8500 + 2000,
      );

      // 4. 401 silent refresh recovery
      requiredToken = 'tok-refreshed';
      historyResponses = new Map([
        [
          '200',
          {
            status: 200,
            body: {
              historyId: '210',
              history: [
                { messagesAdded: [{ message: { id: m6Refund.id } }] },
              ],
            },
          },
        ],
      ]);

      const refreshReport = await orchestrator.sync(adapter);
      expect(refreshReport).toEqual({
        status: 'completed',
        sourceId: 'gmail',
        insertedCount: 1,
        duplicateCount: 0,
        reviewCount: 0,
        ignoredCount: 0,
        pagesFetched: 2,
        checkpointCursor: '210',
        errorCode: null,
      });
      expect(sdk.clearCachedAccessToken).toHaveBeenCalledWith('tok-initial');
      expect(sdk.signInSilently).toHaveBeenCalledTimes(1);
      // Refund has countsTowardSpend=false, so spend total remains 11980
      expect(ctx.transactions.getMonthlySpendTotalMinor('2026-12', 'SGD')).toBe(
        11980,
      );

      // 5. Persistent 401 (silent refresh fails) -> 'auth_required' preserving cursor '210'
      const preAuthState = ctx.syncState.getBySourceId('gmail');
      requiredToken = 'tok-never-issued';
      allowSilentRefresh = false;

      const authFailedReport = await orchestrator.sync(adapter);
      expect(authFailedReport).toEqual({
        status: 'auth_required',
        sourceId: 'gmail',
        insertedCount: 0,
        duplicateCount: 0,
        reviewCount: 0,
        ignoredCount: 0,
        pagesFetched: 0,
        checkpointCursor: '210',
        errorCode: 'AUTH_REQUIRED',
      });
      expect(ctx.syncState.getBySourceId('gmail')).toMatchObject({
        cursor: '210',
        status: 'auth_required',
        lastSuccessAt: preAuthState?.lastSuccessAt,
        lastErrorCode: 'AUTH_REQUIRED',
      });

      // 6. revokeAndSignOut() wipes Keychain OAuth entry cleanly
      await authService.revokeAndSignOut();
      expect(sdk.revokeAccess).toHaveBeenCalledTimes(1);
      expect(sdk.signOut).toHaveBeenCalledTimes(1);
      expect(oauthKeychain.has(GMAIL_OAUTH_KEYCHAIN_ITEM)).toBe(false);
      sdk.getTokens.mockRejectedValueOnce(new Error('signed out'));
      await expect(authService.getAccessToken()).rejects.toThrow(
        SourceAdapterError,
      );
    } finally {
      ctx.nodeDb.closeSync();
    }
  });
});
