import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  GoogleSignin,
  type ConfigureParams,
  type GetTokensResponse,
  type SignInResponse,
  type SignInSilentlyResponse,
  type User,
} from '@react-native-google-signin/google-signin';
import * as SecureStore from 'expo-secure-store';
import { SourceAdapterError } from '../errors';
import {
  GMAIL_KEYCHAIN_ACCESSIBILITY,
  GMAIL_OAUTH_KEYCHAIN_ITEM,
  GMAIL_READONLY_SCOPE,
  GmailAuthService,
  createExpoOAuthSecureStore,
  type GmailTokenProvider,
  type GoogleSigninSdkPort,
  type OAuthSecureStorePort,
  type OAuthSecureStoreSetOptions,
} from '../gmailAuth';

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 2,
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
    SIGN_IN_REQUIRED: 'SIGN_IN_REQUIRED',
    NULL_PRESENTER: 'NULL_PRESENTER',
  },
  GoogleSignin: {
    configure: jest.fn(),
    signIn: jest.fn(),
    signInSilently: jest.fn(),
    getTokens: jest.fn(),
    clearCachedAccessToken: jest.fn(),
    revokeAccess: jest.fn(),
    signOut: jest.fn(),
    getCurrentUser: jest.fn(),
  },
}));

const EXPECTED_ACCESSIBILITY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';

function makeUser(overrides: Partial<User> = {}): User {
  return {
    user: {
      id: 'user-123',
      name: 'Test User',
      email: 'payer@example.com',
      photo: null,
      familyName: 'User',
      givenName: 'Test',
    },
    scopes: [GMAIL_READONLY_SCOPE],
    idToken: 'id-token-1',
    serverAuthCode: null,
    ...overrides,
  };
}

function createMemoryOAuthStore(
  initial: Record<string, string> = {},
): OAuthSecureStorePort & {
  store: Map<string, string>;
  setCalls: {
    key: string;
    value: string;
    options: OAuthSecureStoreSetOptions | undefined;
  }[];
  deleteCalls: string[];
} {
  const store = new Map<string, string>(Object.entries(initial));
  const setCalls: {
    key: string;
    value: string;
    options: OAuthSecureStoreSetOptions | undefined;
  }[] = [];
  const deleteCalls: string[] = [];

  return {
    store,
    setCalls,
    deleteCalls,
    async getItemAsync(key: string): Promise<string | null> {
      return store.get(key) ?? null;
    },
    async setItemAsync(
      key: string,
      value: string,
      options?: OAuthSecureStoreSetOptions,
    ): Promise<void> {
      setCalls.push({ key, value, options });
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      deleteCalls.push(key);
      store.delete(key);
    },
  };
}

function createMockSdk(
  overrides: Partial<jest.Mocked<GoogleSigninSdkPort>> = {},
): jest.Mocked<GoogleSigninSdkPort> {
  return {
    configure: jest.fn<(options?: ConfigureParams) => void>(),
    signIn: jest
      .fn<() => Promise<SignInResponse>>()
      .mockResolvedValue({ type: 'success', data: makeUser() }),
    signInSilently: jest
      .fn<() => Promise<SignInSilentlyResponse>>()
      .mockResolvedValue({ type: 'success', data: makeUser() }),
    getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
      idToken: 'id-token-1',
      accessToken: 'access-token-1',
    }),
    clearCachedAccessToken: jest
      .fn<(tokenString: string) => Promise<null>>()
      .mockResolvedValue(null),
    revokeAccess: jest.fn<() => Promise<null>>().mockResolvedValue(null),
    signOut: jest.fn<() => Promise<null>>().mockResolvedValue(null),
    getCurrentUser: jest.fn<() => User | null>().mockReturnValue(makeUser()),
    ...overrides,
  };
}

describe('gmailAuth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('exports canonical Gmail scope, Keychain item key, and accessibility constant', () => {
    expect(GMAIL_READONLY_SCOPE).toBe(
      'https://www.googleapis.com/auth/gmail.readonly',
    );
    expect(GMAIL_OAUTH_KEYCHAIN_ITEM).toBe('expenses_gmail_oauth_v1');
    expect(GMAIL_KEYCHAIN_ACCESSIBILITY).toBe(EXPECTED_ACCESSIBILITY);
  });

  describe('createExpoOAuthSecureStore', () => {
    it('delegates get/set/delete with AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY', async () => {
      const mockedStore = jest.mocked(SecureStore);
      mockedStore.getItemAsync.mockResolvedValue('cached-json');
      mockedStore.setItemAsync.mockResolvedValue(undefined);
      mockedStore.deleteItemAsync.mockResolvedValue(undefined);

      const store = createExpoOAuthSecureStore();

      await expect(store.getItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM)).resolves.toBe(
        'cached-json',
      );
      expect(mockedStore.getItemAsync).toHaveBeenCalledWith(
        GMAIL_OAUTH_KEYCHAIN_ITEM,
      );

      await store.setItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM, 'payload-1');
      await store.setItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM, 'payload-2', {
        keychainAccessible: GMAIL_KEYCHAIN_ACCESSIBILITY,
      });

      expect(mockedStore.setItemAsync).toHaveBeenNthCalledWith(
        1,
        GMAIL_OAUTH_KEYCHAIN_ITEM,
        'payload-1',
        {
          keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
        },
      );
      expect(mockedStore.setItemAsync).toHaveBeenNthCalledWith(
        2,
        GMAIL_OAUTH_KEYCHAIN_ITEM,
        'payload-2',
        {
          keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
        },
      );

      await store.deleteItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM);
      expect(mockedStore.deleteItemAsync).toHaveBeenCalledWith(
        GMAIL_OAUTH_KEYCHAIN_ITEM,
      );
    });

    it('fails closed when a non-canonical keychainAccessible option is passed', async () => {
      const mockedStore = jest.mocked(SecureStore);
      const store = createExpoOAuthSecureStore();

      await expect(
        store.setItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM, 'payload', {
          keychainAccessible: 'INVALID_ACCESSIBILITY' as never,
        }),
      ).rejects.toThrow(/AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY/);

      await expect(
        store.setItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM, 'payload', {
          keychainAccessible: 99 as never,
        }),
      ).rejects.toThrow(/AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY/);

      expect(mockedStore.setItemAsync).not.toHaveBeenCalled();
    });
  });

  describe('GmailAuthService.configure', () => {
    it('defaults scopes to [GMAIL_READONLY_SCOPE] and forwards optional params', () => {
      const sdk = createMockSdk();
      const service = new GmailAuthService({
        sdk,
        secureStore: createMemoryOAuthStore(),
      });

      service.configure();
      expect(sdk.configure).toHaveBeenNthCalledWith(1, {
        scopes: [GMAIL_READONLY_SCOPE],
      });

      service.configure({
        scopes: [GMAIL_READONLY_SCOPE],
        iosClientId: 'ios-client-123',
        webClientId: 'web-client-123',
        offlineAccess: false,
        hostedDomain: 'example.com',
        forceCodeForRefreshToken: false,
        accountName: 'payer@example.com',
        openIdRealm: 'example.com',
        profileImageSize: 64,
      });

      expect(sdk.configure).toHaveBeenNthCalledWith(2, {
        scopes: [GMAIL_READONLY_SCOPE],
        iosClientId: 'ios-client-123',
        webClientId: 'web-client-123',
        offlineAccess: false,
        hostedDomain: 'example.com',
        forceCodeForRefreshToken: false,
        accountName: 'payer@example.com',
        openIdRealm: 'example.com',
        profileImageSize: 64,
      });

      service.configure({
        googleServicePlistPath: 'GoogleService-Info-Staging',
      });
      expect(sdk.configure).toHaveBeenNthCalledWith(3, {
        scopes: [GMAIL_READONLY_SCOPE],
        googleServicePlistPath: 'GoogleService-Info-Staging',
      });
    });

    it('rejects non-readonly or empty scopes before calling sdk.configure', () => {
      const sdk = createMockSdk();
      const service = new GmailAuthService({
        sdk,
        secureStore: createMemoryOAuthStore(),
      });

      expect(() =>
        service.configure({
          scopes: ['https://www.googleapis.com/auth/gmail.modify'],
        }),
      ).toThrow(/gmail\.readonly/);

      expect(() =>
        service.configure({
          scopes: [GMAIL_READONLY_SCOPE, 'email'],
        }),
      ).toThrow(/gmail\.readonly/);

      expect(() =>
        service.configure({
          scopes: [],
        }),
      ).toThrow(/gmail\.readonly/);

      expect(sdk.configure).not.toHaveBeenCalled();
    });
  });

  describe('GmailAuthService.signIn', () => {
    it('persists session with AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY and returns authenticated', async () => {
      const sdk = createMockSdk({
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-1',
          accessToken: 'fresh-access-token',
        }),
      });
      const secureStore = createMemoryOAuthStore();
      const service = new GmailAuthService({ sdk, secureStore });

      const outcome = await service.signIn({ loginHint: 'payer@example.com' });

      expect(sdk.signIn).toHaveBeenCalledWith({
        loginHint: 'payer@example.com',
      });
      expect(outcome).toEqual({
        status: 'authenticated',
        accountEmail: 'payer@example.com',
      });
      expect(secureStore.setCalls).toEqual([
        {
          key: GMAIL_OAUTH_KEYCHAIN_ITEM,
          value: JSON.stringify({
            accessToken: 'fresh-access-token',
            accountEmail: 'payer@example.com',
          }),
          options: { keychainAccessible: GMAIL_KEYCHAIN_ACCESSIBILITY },
        },
      ]);
    });

    it('returns cancelled when SDK returns cancelled response or SIGN_IN_CANCELLED error', async () => {
      const sdkCancelled = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockResolvedValue({ type: 'cancelled', data: null }),
      });
      const store1 = createMemoryOAuthStore();
      const service1 = new GmailAuthService({
        sdk: sdkCancelled,
        secureStore: store1,
      });

      await expect(service1.signIn()).resolves.toEqual({ status: 'cancelled' });
      expect(store1.setCalls).toHaveLength(0);

      const nativeCancelErr = Object.assign(new Error('User cancelled'), {
        code: 'SIGN_IN_CANCELLED',
      });
      const sdkErrorCancel = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue(nativeCancelErr),
      });
      const service2 = new GmailAuthService({
        sdk: sdkErrorCancel,
        secureStore: createMemoryOAuthStore(),
      });

      await expect(service2.signIn()).resolves.toEqual({ status: 'cancelled' });

      const customCancelErr = Object.assign(new Error('Custom cancel'), {
        code: 'CUSTOM_CANCEL',
      });
      const sdkCustomCancel = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue(customCancelErr),
      });
      const service3 = new GmailAuthService({
        sdk: sdkCustomCancel,
        secureStore: createMemoryOAuthStore(),
        cancelledErrorCode: 'CUSTOM_CANCEL',
      });

      await expect(service3.signIn()).resolves.toEqual({ status: 'cancelled' });
    });

    it('returns access_denied for Testing-mode unapproved tester errors', async () => {
      const accessDeniedCodeErr = Object.assign(new Error('OAuth blocked'), {
        code: 'access_denied',
      });
      const sdk1 = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue(accessDeniedCodeErr),
      });
      const service1 = new GmailAuthService({
        sdk: sdk1,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service1.signIn()).resolves.toEqual({
        status: 'access_denied',
      });

      const unapprovedTesterErr = new Error(
        'Access blocked: app is in testing mode for unapproved test user',
      );
      const sdk2 = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue(unapprovedTesterErr),
      });
      const service2 = new GmailAuthService({
        sdk: sdk2,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service2.signIn()).resolves.toEqual({
        status: 'access_denied',
      });

      const stringDeniedSdk = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue('access_denied'),
      });
      const service3 = new GmailAuthService({
        sdk: stringDeniedSdk,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service3.signIn()).resolves.toEqual({
        status: 'access_denied',
      });
    });

    it('revokes access, signs out best-effort, and returns scope_missing if gmail.readonly was not granted', async () => {
      const sdk = createMockSdk({
        signIn: jest.fn<() => Promise<SignInResponse>>().mockResolvedValue({
          type: 'success',
          data: makeUser({ scopes: ['email', 'profile'] }),
        }),
        revokeAccess: jest
          .fn<() => Promise<null>>()
          .mockRejectedValue(new Error('revoke failed')),
        signOut: jest
          .fn<() => Promise<null>>()
          .mockRejectedValue(new Error('signOut failed')),
      });
      const secureStore = createMemoryOAuthStore();
      const service = new GmailAuthService({ sdk, secureStore });

      const outcome = await service.signIn();

      expect(outcome).toEqual({ status: 'scope_missing' });
      expect(sdk.revokeAccess).toHaveBeenCalledTimes(1);
      expect(sdk.signOut).toHaveBeenCalledTimes(1);
      expect(sdk.getTokens).not.toHaveBeenCalled();
      expect(secureStore.setCalls).toHaveLength(0);
    });

    it('throws SourceAdapterError(AUTH_REQUIRED) when accessToken or email is empty or signIn/getTokens fails', async () => {
      const emptyTokenSdk = createMockSdk({
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-1',
          accessToken: '   ',
        }),
      });
      const service1 = new GmailAuthService({
        sdk: emptyTokenSdk,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service1.signIn()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });

      const emptyEmailSdk = createMockSdk({
        signIn: jest.fn<() => Promise<SignInResponse>>().mockResolvedValue({
          type: 'success',
          data: makeUser({
            user: {
              id: 'user-1',
              name: null,
              email: '   ',
              photo: null,
              familyName: null,
              givenName: null,
            },
          }),
        }),
      });
      const service2 = new GmailAuthService({
        sdk: emptyEmailSdk,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service2.signIn()).rejects.toBeInstanceOf(
        SourceAdapterError,
      );

      const unknownFailureSdk = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue(new Error('unexpected native failure')),
      });
      const service3 = new GmailAuthService({
        sdk: unknownFailureSdk,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service3.signIn()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });

      const getTokensFailsSdk = createMockSdk({
        getTokens: jest
          .fn<() => Promise<GetTokensResponse>>()
          .mockRejectedValue(new Error('token fetch failed')),
      });
      const service4 = new GmailAuthService({
        sdk: getTokensFailsSdk,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service4.signIn()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });

      const nonObjectErrSdk = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue(42),
      });
      const service5 = new GmailAuthService({
        sdk: nonObjectErrSdk,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service5.signIn()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });

      const nonStringMessageErrSdk = createMockSdk({
        signIn: jest
          .fn<() => Promise<SignInResponse>>()
          .mockRejectedValue({ code: 'UNKNOWN', message: 123 }),
      });
      const service6 = new GmailAuthService({
        sdk: nonStringMessageErrSdk,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service6.signIn()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });
    });
  });

  describe('GmailAuthService.getAccessToken', () => {
    it('returns valid cached accessToken from Keychain without calling sdk.getTokens', async () => {
      const sdk = createMockSdk();
      const secureStore = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: JSON.stringify({
          accessToken: 'cached-token-123',
          accountEmail: 'payer@example.com',
        }),
      });
      const provider: GmailTokenProvider = new GmailAuthService({
        sdk,
        secureStore,
      });

      await expect(provider.getAccessToken()).resolves.toBe('cached-token-123');
      expect(sdk.getTokens).not.toHaveBeenCalled();
    });

    it('falls back to sdk.getTokens and persists session when cache is empty or malformed', async () => {
      const sdk = createMockSdk({
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-2',
          accessToken: 'sdk-token-2',
        }),
        getCurrentUser: jest
          .fn<() => User | null>()
          .mockReturnValue(makeUser()),
      });
      const secureStore = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: '{invalid-json',
      });
      const service = new GmailAuthService({ sdk, secureStore });

      await expect(service.getAccessToken()).resolves.toBe('sdk-token-2');
      expect(sdk.getTokens).toHaveBeenCalledTimes(1);
      expect(secureStore.setCalls).toEqual([
        {
          key: GMAIL_OAUTH_KEYCHAIN_ITEM,
          value: JSON.stringify({
            accessToken: 'sdk-token-2',
            accountEmail: 'payer@example.com',
          }),
          options: { keychainAccessible: GMAIL_KEYCHAIN_ACCESSIBILITY },
        },
      ]);
    });

    it('uses empty accountEmail fallback when cached token is empty and getCurrentUser is null', async () => {
      const sdk = createMockSdk({
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-3',
          accessToken: 'sdk-token-3',
        }),
        getCurrentUser: jest.fn<() => User | null>().mockReturnValue(null),
      });
      const secureStore = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: JSON.stringify({
          accessToken: '',
          accountEmail: 'fallback@example.invalid',
        }),
      });
      const service = new GmailAuthService({ sdk, secureStore });

      await expect(service.getAccessToken()).resolves.toBe('sdk-token-3');
      expect(secureStore.setCalls[0]?.value).toBe(
        JSON.stringify({
          accessToken: 'sdk-token-3',
          accountEmail: 'fallback@example.invalid',
        }),
      );

      const storeNoCache = createMemoryOAuthStore();
      const serviceNoCache = new GmailAuthService({
        sdk,
        secureStore: storeNoCache,
      });
      await expect(serviceNoCache.getAccessToken()).resolves.toBe('sdk-token-3');
      expect(storeNoCache.setCalls[0]?.value).toBe(
        JSON.stringify({
          accessToken: 'sdk-token-3',
          accountEmail: '',
        }),
      );
    });

    it('throws SourceAdapterError(AUTH_REQUIRED) when sdk.getTokens fails or returns empty token', async () => {
      const sdkFail = createMockSdk({
        getTokens: jest
          .fn<() => Promise<GetTokensResponse>>()
          .mockRejectedValue(new Error('not signed in')),
      });
      const service1 = new GmailAuthService({
        sdk: sdkFail,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service1.getAccessToken()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });

      const sdkEmpty = createMockSdk({
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-4',
          accessToken: '',
        }),
      });
      const service2 = new GmailAuthService({
        sdk: sdkEmpty,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service2.getAccessToken()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });
    });
  });

  describe('GmailAuthService.refreshAccessToken', () => {
    it('clears expired token best-effort, signs in silently, persists fresh token, and returns it', async () => {
      const sdk = createMockSdk({
        clearCachedAccessToken: jest
          .fn<(tokenString: string) => Promise<null>>()
          .mockRejectedValue(new Error('ios noop / cache miss')),
        signInSilently: jest
          .fn<() => Promise<SignInSilentlyResponse>>()
          .mockResolvedValue({
            type: 'success',
            data: makeUser(),
          }),
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-fresh',
          accessToken: 'refreshed-token-1',
        }),
      });
      const secureStore = createMemoryOAuthStore();
      const service = new GmailAuthService({ sdk, secureStore });

      await expect(service.refreshAccessToken('stale-token-0')).resolves.toBe(
        'refreshed-token-1',
      );
      expect(sdk.clearCachedAccessToken).toHaveBeenCalledWith('stale-token-0');
      expect(sdk.signInSilently).toHaveBeenCalledTimes(1);
      expect(sdk.getTokens).toHaveBeenCalledTimes(1);
      expect(secureStore.setCalls).toEqual([
        {
          key: GMAIL_OAUTH_KEYCHAIN_ITEM,
          value: JSON.stringify({
            accessToken: 'refreshed-token-1',
            accountEmail: 'payer@example.com',
          }),
          options: { keychainAccessible: GMAIL_KEYCHAIN_ACCESSIBILITY },
        },
      ]);
    });

    it('skips clearCachedAccessToken when expiredToken is omitted or blank', async () => {
      const sdk = createMockSdk({
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-fresh-2',
          accessToken: 'refreshed-token-2',
        }),
      });
      const service = new GmailAuthService({
        sdk,
        secureStore: createMemoryOAuthStore(),
      });

      await expect(service.refreshAccessToken()).resolves.toBe(
        'refreshed-token-2',
      );
      await expect(service.refreshAccessToken('   ')).resolves.toBe(
        'refreshed-token-2',
      );
      expect(sdk.clearCachedAccessToken).not.toHaveBeenCalled();
    });

    it('throws SourceAdapterError(AUTH_REQUIRED) on noSavedCredentialFound, empty token, or SDK error', async () => {
      const sdkNoCred = createMockSdk({
        signInSilently: jest
          .fn<() => Promise<SignInSilentlyResponse>>()
          .mockResolvedValue({ type: 'noSavedCredentialFound', data: null }),
      });
      const service1 = new GmailAuthService({
        sdk: sdkNoCred,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service1.refreshAccessToken()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });

      const sdkEmptyToken = createMockSdk({
        getTokens: jest.fn<() => Promise<GetTokensResponse>>().mockResolvedValue({
          idToken: 'id-1',
          accessToken: '',
        }),
      });
      const service2 = new GmailAuthService({
        sdk: sdkEmptyToken,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service2.refreshAccessToken()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });

      const sdkThrows = createMockSdk({
        signInSilently: jest
          .fn<() => Promise<SignInSilentlyResponse>>()
          .mockRejectedValue(new Error('silent sign-in failed')),
      });
      const service3 = new GmailAuthService({
        sdk: sdkThrows,
        secureStore: createMemoryOAuthStore(),
      });
      await expect(service3.refreshAccessToken()).rejects.toMatchObject({
        name: 'SourceAdapterError',
        code: 'AUTH_REQUIRED',
      });
    });
  });

  describe('GmailAuthService.getConnectedAccountEmail', () => {
    it('reads cached accountEmail first, then falls back to sdk.getCurrentUser() or null', async () => {
      const sdk = createMockSdk({
        getCurrentUser: jest.fn<() => User | null>().mockReturnValue(
          makeUser({
            user: {
              id: 'u2',
              name: 'Fallback User',
              email: 'fallback@example.invalid',
              photo: null,
              familyName: null,
              givenName: null,
            },
          }),
        ),
      });

      const storeWithEmail = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: JSON.stringify({
          accessToken: 'tok-1',
          accountEmail: 'cached@example.com',
        }),
      });
      const service1 = new GmailAuthService({
        sdk,
        secureStore: storeWithEmail,
      });
      await expect(service1.getConnectedAccountEmail()).resolves.toBe(
        'cached@example.com',
      );
      expect(sdk.getCurrentUser).not.toHaveBeenCalled();

      const emptyStore = createMemoryOAuthStore();
      const service2 = new GmailAuthService({ sdk, secureStore: emptyStore });
      await expect(service2.getConnectedAccountEmail()).resolves.toBe(
        'fallback@example.invalid',
      );

      const sdkNoUser = createMockSdk({
        getCurrentUser: jest.fn<() => User | null>().mockReturnValue(null),
      });
      const service3 = new GmailAuthService({
        sdk: sdkNoUser,
        secureStore: emptyStore,
      });
      await expect(service3.getConnectedAccountEmail()).resolves.toBeNull();
    });

    it('returns null when cached JSON is not a valid object or has blank email and no current user', async () => {
      const sdk = createMockSdk({
        getCurrentUser: jest.fn<() => User | null>().mockReturnValue(null),
      });
      const storeWithArray = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: '[]',
      });
      const service1 = new GmailAuthService({
        sdk,
        secureStore: storeWithArray,
      });
      await expect(service1.getConnectedAccountEmail()).resolves.toBeNull();

      const storeWithNull = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: 'null',
      });
      const service2 = new GmailAuthService({
        sdk,
        secureStore: storeWithNull,
      });
      await expect(service2.getConnectedAccountEmail()).resolves.toBeNull();

      const storeWithEmptyFields = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: '{}',
      });
      const service3 = new GmailAuthService({
        sdk,
        secureStore: storeWithEmptyFields,
      });
      await expect(service3.getConnectedAccountEmail()).resolves.toBeNull();
    });
  });

  describe('GmailAuthService.revokeAndSignOut', () => {
    it('revokes access, signs out, and deletes Keychain item even when SDK calls reject', async () => {
      const sdk = createMockSdk({
        revokeAccess: jest
          .fn<() => Promise<null>>()
          .mockRejectedValue(new Error('offline')),
        signOut: jest
          .fn<() => Promise<null>>()
          .mockRejectedValue(new Error('already signed out')),
      });
      const secureStore = createMemoryOAuthStore({
        [GMAIL_OAUTH_KEYCHAIN_ITEM]: JSON.stringify({
          accessToken: 'tok-1',
          accountEmail: 'payer@example.com',
        }),
      });
      const service = new GmailAuthService({ sdk, secureStore });

      await expect(service.revokeAndSignOut()).resolves.toBeUndefined();
      expect(sdk.revokeAccess).toHaveBeenCalledTimes(1);
      expect(sdk.signOut).toHaveBeenCalledTimes(1);
      expect(secureStore.deleteCalls).toEqual([GMAIL_OAUTH_KEYCHAIN_ITEM]);
      expect(secureStore.store.has(GMAIL_OAUTH_KEYCHAIN_ITEM)).toBe(false);
    });
  });

  describe('default dependencies', () => {
    it('wires GoogleSignin and createExpoOAuthSecureStore when options are omitted', async () => {
      const mockedGoogleSignin = jest.mocked(GoogleSignin);
      const mockedSecureStore = jest.mocked(SecureStore);
      mockedSecureStore.getItemAsync.mockResolvedValue(
        JSON.stringify({
          accessToken: 'default-store-token',
          accountEmail: 'default@example.com',
        }),
      );

      const service = new GmailAuthService();
      service.configure();
      expect(mockedGoogleSignin.configure).toHaveBeenCalledWith({
        scopes: [GMAIL_READONLY_SCOPE],
      });
      await expect(service.getAccessToken()).resolves.toBe(
        'default-store-token',
      );

      const serviceWithCustomCancel = new GmailAuthService({
        cancelledErrorCode: 'CUSTOM_CANCEL',
      });
      mockedGoogleSignin.signIn.mockRejectedValueOnce(
        Object.assign(new Error('Cancelled'), { code: 'CUSTOM_CANCEL' }),
      );
      await expect(serviceWithCustomCancel.signIn()).resolves.toEqual({
        status: 'cancelled',
      });
    });
  });
});
