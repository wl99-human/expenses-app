import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

export const DB_KEYCHAIN_ITEM = 'expenses_db_key_v1' as const;

export const KEYCHAIN_ACCESSIBILITY =
  'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY' as const;

export const DB_KEY_BYTES = 32 as const;

const HEX_KEY_PATTERN = /^[0-9a-fA-F]{64}$/;

export interface SecureStoreSetOptions {
  readonly keychainAccessible?: typeof KEYCHAIN_ACCESSIBILITY | undefined;
}

export interface SecureStoreAdapter {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(
    key: string,
    value: string,
    options?: SecureStoreSetOptions,
  ): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export type RandomBytesProvider = (byteCount: number) => Uint8Array;

export interface KeychainOptions {
  readonly secureStore?: SecureStoreAdapter | undefined;
  readonly randomBytes?: RandomBytesProvider | undefined;
}

export function createExpoSecureStoreAdapter(): SecureStoreAdapter {
  return {
    getItemAsync: (key) => SecureStore.getItemAsync(key),
    setItemAsync: async (key, value, options) => {
      if (
        options?.keychainAccessible !== undefined &&
        options.keychainAccessible !== KEYCHAIN_ACCESSIBILITY
      ) {
        throw new Error(
          `Unsupported Keychain accessibility; only ${KEYCHAIN_ACCESSIBILITY} is permitted`,
        );
      }
      await SecureStore.setItemAsync(key, value, {
        keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
      });
    },
    deleteItemAsync: (key) => SecureStore.deleteItemAsync(key),
  };
}

function encodeBytesToHex(bytes: Uint8Array): string {
  if (bytes.length !== DB_KEY_BYTES) {
    throw new Error(
      `Generated SQLCipher key must be ${DB_KEY_BYTES} bytes (received ${bytes.length})`,
    );
  }
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return hex;
}

export function validateDatabaseKeyHex(candidate: string): string {
  if (!HEX_KEY_PATTERN.test(candidate)) {
    throw new Error(
      'Stored SQLCipher database key in Keychain is malformed; failing closed',
    );
  }
  return candidate.toLowerCase();
}

export async function getOrProvisionDatabaseKeyHex(
  options: KeychainOptions = {},
): Promise<string> {
  const secureStore = options.secureStore ?? createExpoSecureStoreAdapter();
  const randomBytes = options.randomBytes ?? getRandomBytes;

  const existing = await secureStore.getItemAsync(DB_KEYCHAIN_ITEM);
  if (existing !== null) {
    return validateDatabaseKeyHex(existing);
  }

  const generatedBytes = randomBytes(DB_KEY_BYTES);
  const keyHex = encodeBytesToHex(generatedBytes);

  await secureStore.setItemAsync(DB_KEYCHAIN_ITEM, keyHex, {
    keychainAccessible: KEYCHAIN_ACCESSIBILITY,
  });

  return keyHex;
}

export async function deleteDatabaseKey(
  options: Pick<KeychainOptions, 'secureStore'> = {},
): Promise<void> {
  const secureStore = options.secureStore ?? createExpoSecureStoreAdapter();
  await secureStore.deleteItemAsync(DB_KEYCHAIN_ITEM);
}
