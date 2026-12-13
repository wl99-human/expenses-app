import { describe, expect, it, jest } from '@jest/globals';
import {
  DB_KEYCHAIN_ITEM,
  KEYCHAIN_ACCESSIBILITY,
  deleteDatabaseKey,
  getOrProvisionDatabaseKeyHex,
  type RandomBytesProvider,
  type SecureStoreAdapter,
  type SecureStoreSetOptions,
} from '../keychain';

const EXPECTED_ACCESSIBILITY = 'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY';

function createMemorySecureStore(
  initial: Record<string, string> = {},
): SecureStoreAdapter & {
  lastSetOptions: Record<string, unknown> | null;
  store: Map<string, string>;
} {
  const store = new Map<string, string>(Object.entries(initial));
  const adapter = {
    lastSetOptions: null as Record<string, unknown> | null,
    store,
    async getItemAsync(key: string): Promise<string | null> {
      return store.get(key) ?? null;
    },
    async setItemAsync(
      key: string,
      value: string,
      options?: SecureStoreSetOptions,
    ): Promise<void> {
      adapter.lastSetOptions = options ? { ...options } : null;
      store.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      store.delete(key);
    },
  };
  return adapter;
}

describe('keychain database key management', () => {
  it('uses canonical keychain item key and AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY constant', () => {
    expect(DB_KEYCHAIN_ITEM).toBe('expenses_db_key_v1');
    expect(KEYCHAIN_ACCESSIBILITY).toBe(EXPECTED_ACCESSIBILITY);
  });

  it('provisions a 32-byte key as 64-char hex with AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY on first run', async () => {
    const secureStore = createMemorySecureStore();
    const deterministicBytes = new Uint8Array(32);
    for (let i = 0; i < 32; i += 1) {
      deterministicBytes[i] = i;
    }
    const randomBytes = jest.fn<RandomBytesProvider>(
      () => deterministicBytes,
    );

    const keyHex = await getOrProvisionDatabaseKeyHex({
      secureStore,
      randomBytes,
    });

    expect(randomBytes).toHaveBeenCalledWith(32);
    expect(keyHex).toHaveLength(64);
    expect(keyHex).toMatch(/^[0-9a-f]{64}$/);
    expect(keyHex).toBe(
      '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
    );
    expect(secureStore.store.get(DB_KEYCHAIN_ITEM)).toBe(keyHex);
    expect(secureStore.lastSetOptions).toEqual({
      keychainAccessible: EXPECTED_ACCESSIBILITY,
    });
  });

  it('returns existing valid 64-hex key without regenerating', async () => {
    const existingHex = 'ab'.repeat(32);
    const secureStore = createMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: existingHex,
    });
    const randomBytes = jest.fn<RandomBytesProvider>(
      () => new Uint8Array(32),
    );

    const keyHex = await getOrProvisionDatabaseKeyHex({
      secureStore,
      randomBytes,
    });

    expect(keyHex).toBe(existingHex);
    expect(randomBytes).not.toHaveBeenCalled();
  });

  it('fails closed when stored key is malformed or wrong length without overwriting', async () => {
    const malformedStore = createMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: 'not-hex',
    });
    const randomBytes = jest.fn<RandomBytesProvider>(
      () => new Uint8Array(32),
    );

    await expect(
      getOrProvisionDatabaseKeyHex({
        secureStore: malformedStore,
        randomBytes,
      }),
    ).rejects.toThrow(/key/i);
    expect(malformedStore.store.get(DB_KEYCHAIN_ITEM)).toBe('not-hex');
    expect(randomBytes).not.toHaveBeenCalled();

    const shortStore = createMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: 'ab'.repeat(16),
    });

    await expect(
      getOrProvisionDatabaseKeyHex({
        secureStore: shortStore,
        randomBytes,
      }),
    ).rejects.toThrow(/key/i);
    expect(shortStore.store.get(DB_KEYCHAIN_ITEM)).toBe('ab'.repeat(16));
  });

  it('rejects generated keys that are not 32 bytes', async () => {
    const secureStore = createMemorySecureStore();
    const randomBytes = jest.fn<RandomBytesProvider>(
      () => new Uint8Array(16),
    );

    await expect(
      getOrProvisionDatabaseKeyHex({ secureStore, randomBytes }),
    ).rejects.toThrow(/32 bytes/);
    expect(secureStore.store.has(DB_KEYCHAIN_ITEM)).toBe(false);
  });

  it('deletes the database key from Keychain', async () => {
    const existingHex = 'cd'.repeat(32);
    const secureStore = createMemorySecureStore({
      [DB_KEYCHAIN_ITEM]: existingHex,
    });

    await deleteDatabaseKey({ secureStore });

    expect(secureStore.store.has(DB_KEYCHAIN_ITEM)).toBe(false);
  });
});
