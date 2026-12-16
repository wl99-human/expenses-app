import type {
  ConfigureParams,
  GetTokensResponse,
  SignInParams,
  SignInResponse,
  SignInSilentlyResponse,
  User,
} from '@react-native-google-signin/google-signin';
import * as SecureStore from 'expo-secure-store';
import { SourceAdapterError } from './errors';

type GoogleSigninModule = typeof import('@react-native-google-signin/google-signin');

function loadGoogleSigninModule(): GoogleSigninModule {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@react-native-google-signin/google-signin') as GoogleSigninModule;
}

export const GMAIL_READONLY_SCOPE =
  'https://www.googleapis.com/auth/gmail.readonly' as const;

export const GMAIL_OAUTH_KEYCHAIN_ITEM = 'expenses_gmail_oauth_v1' as const;

export const GMAIL_KEYCHAIN_ACCESSIBILITY =
  'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY' as const;

export interface GmailTokenProvider {
  getAccessToken(): Promise<string>;
  refreshAccessToken(expiredToken?: string): Promise<string>;
}

export interface GoogleSigninSdkPort {
  configure(options?: ConfigureParams): void;
  signIn(options?: SignInParams): Promise<SignInResponse>;
  signInSilently(): Promise<SignInSilentlyResponse>;
  getTokens(): Promise<GetTokensResponse>;
  clearCachedAccessToken(tokenString: string): Promise<null | void>;
  revokeAccess(): Promise<null | void>;
  signOut(): Promise<null | void>;
  getCurrentUser(): User | null;
}

export interface OAuthSecureStoreSetOptions {
  readonly keychainAccessible?: typeof GMAIL_KEYCHAIN_ACCESSIBILITY | undefined;
}

export interface OAuthSecureStorePort {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(
    key: string,
    value: string,
    options?: OAuthSecureStoreSetOptions,
  ): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export type GmailSignInOutcome =
  | { readonly status: 'authenticated'; readonly accountEmail: string }
  | { readonly status: 'cancelled' }
  | { readonly status: 'access_denied' }
  | { readonly status: 'scope_missing' };

export interface GmailAuthConfigureOptions {
  readonly scopes?: readonly string[] | undefined;
  readonly iosClientId?: string | undefined;
  readonly googleServicePlistPath?: string | undefined;
  readonly webClientId?: string | undefined;
  readonly offlineAccess?: boolean | undefined;
  readonly hostedDomain?: string | undefined;
  readonly forceCodeForRefreshToken?: boolean | undefined;
  readonly accountName?: string | undefined;
  readonly openIdRealm?: string | undefined;
  readonly profileImageSize?: number | undefined;
}

export interface GmailAuthServiceOptions {
  readonly sdk?: GoogleSigninSdkPort | undefined;
  readonly secureStore?: OAuthSecureStorePort | undefined;
  readonly cancelledErrorCode?: string | undefined;
}

interface CachedOAuthSession {
  readonly accessToken: string;
  readonly accountEmail: string;
}

/**
 * Creates a fail-closed expo-secure-store adapter locked to AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY.
 */
export function createExpoOAuthSecureStore(): OAuthSecureStorePort {
  return {
    getItemAsync: (key) => SecureStore.getItemAsync(key),
    setItemAsync: async (key, value, options) => {
      if (
        options?.keychainAccessible !== undefined &&
        options.keychainAccessible !== GMAIL_KEYCHAIN_ACCESSIBILITY
      ) {
        throw new Error(
          `Unsupported Keychain accessibility; only ${GMAIL_KEYCHAIN_ACCESSIBILITY} is permitted`,
        );
      }
      await SecureStore.setItemAsync(key, value, {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      });
    },
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
  };
}

function buildConfigureParams(
  options: GmailAuthConfigureOptions,
): ConfigureParams {
  const requestedScopes = options.scopes ?? [GMAIL_READONLY_SCOPE];
  if (
    requestedScopes.length === 0 ||
    requestedScopes.some((scope) => scope !== GMAIL_READONLY_SCOPE)
  ) {
    throw new Error(
      `Only ${GMAIL_READONLY_SCOPE} may be requested for Gmail ingestion`,
    );
  }

  const base: Omit<ConfigureParams, 'iosClientId' | 'googleServicePlistPath'> =
    {
      scopes: [GMAIL_READONLY_SCOPE],
    };
  if (options.webClientId !== undefined) base.webClientId = options.webClientId;
  if (options.offlineAccess !== undefined) {
    base.offlineAccess = options.offlineAccess;
  }
  if (options.hostedDomain !== undefined) {
    base.hostedDomain = options.hostedDomain;
  }
  if (options.forceCodeForRefreshToken !== undefined) {
    base.forceCodeForRefreshToken = options.forceCodeForRefreshToken;
  }
  if (options.accountName !== undefined) base.accountName = options.accountName;
  if (options.openIdRealm !== undefined) base.openIdRealm = options.openIdRealm;
  if (options.profileImageSize !== undefined) {
    base.profileImageSize = options.profileImageSize;
  }

  if (options.iosClientId !== undefined) {
    return { ...base, iosClientId: options.iosClientId };
  }
  if (options.googleServicePlistPath !== undefined) {
    return { ...base, googleServicePlistPath: options.googleServicePlistPath };
  }
  return base;
}

function readErrorField(error: unknown): { code?: string; message: string } {
  if (typeof error !== 'object' || error === null) {
    return { message: typeof error === 'string' ? error : '' };
  }
  const record = error as { code?: unknown; message?: unknown };
  const result: { code?: string; message: string } = {
    message: typeof record.message === 'string' ? record.message : '',
  };
  if (typeof record.code === 'string') {
    result.code = record.code;
  }
  return result;
}

function isCancelledError(error: unknown, cancelledErrorCode: string): boolean {
  const { code } = readErrorField(error);
  return (
    code !== undefined &&
    new Set(['SIGN_IN_CANCELLED', cancelledErrorCode]).has(code)
  );
}

function isAccessDeniedError(error: unknown): boolean {
  const { code, message } = readErrorField(error);
  if (code !== undefined && /^(?:access_denied|ACCESS_DENIED)$/i.test(code)) {
    return true;
  }
  return /access_denied|access denied|unapproved|test\s*user|has not given you access/i.test(
    message,
  );
}

function parseCachedSession(raw: string | null): CachedOAuthSession | null {
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const accessToken =
      typeof record.accessToken === 'string' ? record.accessToken : '';
    const accountEmail =
      typeof record.accountEmail === 'string' ? record.accountEmail : '';
    return { accessToken, accountEmail };
  } catch {
    return null;
  }
}

/**
 * Minimal-scope Google OAuth service for on-device Gmail ingestion with Keychain session caching.
 */
export class GmailAuthService implements GmailTokenProvider {
  private readonly sdk: GoogleSigninSdkPort;
  private readonly secureStore: OAuthSecureStorePort;
  private readonly cancelledErrorCode: string;

  constructor(options: GmailAuthServiceOptions = {}) {
    if (options.sdk !== undefined) {
      this.sdk = options.sdk;
      this.cancelledErrorCode =
        options.cancelledErrorCode ?? 'SIGN_IN_CANCELLED';
    } else {
      const mod = loadGoogleSigninModule();
      this.sdk = mod.GoogleSignin;
      this.cancelledErrorCode =
        options.cancelledErrorCode ?? mod.statusCodes.SIGN_IN_CANCELLED;
    }
    this.secureStore = options.secureStore ?? createExpoOAuthSecureStore();
  }

  /**
   * Configures the Google Sign-In SDK strictly for gmail.readonly scope.
   */
  configure(options: GmailAuthConfigureOptions = {}): void {
    const params = buildConfigureParams(options);
    this.sdk.configure(params);
  }

  /**
   * Runs interactive Google sign-in, verifying gmail.readonly consent and caching the session.
   */
  async signIn(options?: SignInParams): Promise<GmailSignInOutcome> {
    let response: SignInResponse;
    try {
      response =
        options !== undefined
          ? await this.sdk.signIn(options)
          : await this.sdk.signIn();
    } catch (error) {
      if (isCancelledError(error, this.cancelledErrorCode)) {
        return { status: 'cancelled' };
      }
      if (isAccessDeniedError(error)) {
        return { status: 'access_denied' };
      }
      throw new SourceAdapterError(
        'AUTH_REQUIRED',
        undefined,
        'Google sign-in failed',
      );
    }

    if (response.type === 'cancelled') {
      return { status: 'cancelled' };
    }

    if (!response.data.scopes.includes(GMAIL_READONLY_SCOPE)) {
      await this.bestEffortSdkSignOut();
      return { status: 'scope_missing' };
    }

    try {
      const tokens = await this.sdk.getTokens();
      const accountEmail = response.data.user.email.trim();
      if (
        tokens.accessToken.trim().length === 0 ||
        accountEmail.length === 0
      ) {
        throw new SourceAdapterError(
          'AUTH_REQUIRED',
          undefined,
          'Missing Gmail OAuth access token or account email',
        );
      }
      await this.persistSession(tokens.accessToken, accountEmail);
      return { status: 'authenticated', accountEmail };
    } catch (error) {
      if (error instanceof SourceAdapterError) {
        throw error;
      }
      throw new SourceAdapterError(
        'AUTH_REQUIRED',
        undefined,
        'Failed to complete Gmail OAuth sign-in',
      );
    }
  }

  /**
   * Returns a valid cached access token or retrieves and caches one from the native SDK.
   */
  async getAccessToken(): Promise<string> {
    const cached = parseCachedSession(
      await this.secureStore.getItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM),
    );
    if (cached !== null && cached.accessToken.trim().length > 0) {
      return cached.accessToken;
    }

    try {
      const tokens = await this.sdk.getTokens();
      if (tokens.accessToken.trim().length === 0) {
        throw new SourceAdapterError(
          'AUTH_REQUIRED',
          undefined,
          'Missing Gmail OAuth access token',
        );
      }
      const accountEmail =
        this.sdk.getCurrentUser()?.user.email ?? cached?.accountEmail ?? '';
      await this.persistSession(tokens.accessToken, accountEmail);
      return tokens.accessToken;
    } catch (error) {
      if (error instanceof SourceAdapterError) {
        throw error;
      }
      throw new SourceAdapterError(
        'AUTH_REQUIRED',
        undefined,
        'Failed to obtain Gmail OAuth access token',
      );
    }
  }

  /**
   * Refreshes an expired access token via silent sign-in and updates the Keychain cache.
   */
  async refreshAccessToken(expiredToken?: string): Promise<string> {
    if (expiredToken !== undefined && expiredToken.trim().length > 0) {
      try {
        await this.sdk.clearCachedAccessToken(expiredToken);
      } catch {
        // Best-effort cache eviction before silent refresh.
      }
    }

    try {
      const silentResult = await this.sdk.signInSilently();
      if (silentResult.type !== 'success') {
        throw new SourceAdapterError(
          'AUTH_REQUIRED',
          undefined,
          'Silent Gmail sign-in required',
        );
      }
      const tokens = await this.sdk.getTokens();
      if (tokens.accessToken.trim().length === 0) {
        throw new SourceAdapterError(
          'AUTH_REQUIRED',
          undefined,
          'Missing refreshed Gmail OAuth access token',
        );
      }
      await this.persistSession(
        tokens.accessToken,
        silentResult.data.user.email,
      );
      return tokens.accessToken;
    } catch (error) {
      if (error instanceof SourceAdapterError) {
        throw error;
      }
      throw new SourceAdapterError(
        'AUTH_REQUIRED',
        undefined,
        'Failed to refresh Gmail OAuth access token',
      );
    }
  }

  /**
   * Reads the connected account email from Keychain cache or current Google user state.
   */
  async getConnectedAccountEmail(): Promise<string | null> {
    const cached = parseCachedSession(
      await this.secureStore.getItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM),
    );
    if (cached !== null && cached.accountEmail.trim().length > 0) {
      return cached.accountEmail;
    }
    const currentEmail = this.sdk.getCurrentUser()?.user.email ?? '';
    return currentEmail.trim().length > 0 ? currentEmail : null;
  }

  /**
   * Revokes OAuth consent and signs out best-effort, then wipes the Keychain session entry.
   */
  async revokeAndSignOut(): Promise<void> {
    await this.bestEffortSdkSignOut();
    await this.secureStore.deleteItemAsync(GMAIL_OAUTH_KEYCHAIN_ITEM);
  }

  private async persistSession(
    accessToken: string,
    accountEmail: string,
  ): Promise<void> {
    await this.secureStore.setItemAsync(
      GMAIL_OAUTH_KEYCHAIN_ITEM,
      JSON.stringify({ accessToken, accountEmail }),
      { keychainAccessible: GMAIL_KEYCHAIN_ACCESSIBILITY },
    );
  }

  private async bestEffortSdkSignOut(): Promise<void> {
    try {
      await this.sdk.revokeAccess();
    } catch {
      // Best-effort revoke; continue sign-out and Keychain wipe.
    }
    try {
      await this.sdk.signOut();
    } catch {
      // Best-effort sign-out; continue Keychain wipe.
    }
  }
}
