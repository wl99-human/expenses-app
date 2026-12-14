import { describe, expect, it, jest } from '@jest/globals';
import { DB_KEYCHAIN_ITEM, type SecureStoreAdapter } from '../keychain';
import { disconnectAndWipe } from '../wipe';

jest.mock('expo-sqlite', () => ({
  deleteDatabaseAsync: jest.fn(),
}));

describe('disconnectAndWipe', () => {
  it('cancels active sync, revokes OAuth, closes DB, deletes DB and WAL/SHM sidecars, deletes all Keychain keys, and resets memory state', async () => {
    const events: string[] = [];
    const abortController = new AbortController();
    abortController.signal.addEventListener('abort', () => {
      events.push('sync_aborted');
    });

    const keychainMap = new Map<string, string>([
      [DB_KEYCHAIN_ITEM, 'aa'.repeat(32)],
      ['oauth_refresh_token_v1', 'secret-token'],
      ['oauth_access_token_v1', 'access-token'],
    ]);
    const secureStore: SecureStoreAdapter = {
      async getItemAsync(key: string) {
        return keychainMap.get(key) ?? null;
      },
      async setItemAsync(key: string, value: string) {
        keychainMap.set(key, value);
      },
      async deleteItemAsync(key: string) {
        events.push(`keychain_delete:${key}`);
        keychainMap.delete(key);
      },
    };

    const existingFiles = new Set<string>([
      'expenses.db',
      'expenses.db-wal',
      'expenses.db-shm',
    ]);

    const result = await disconnectAndWipe({
      activeSyncAbortController: abortController,
      pauseBackgroundTasks: async () => {
        events.push('bg_paused');
      },
      revokeOAuth: async () => {
        events.push('oauth_revoked');
      },
      sqliteDb: {
        async closeAsync() {
          events.push('db_closed');
        },
      },
      dbName: 'expenses.db',
      directory: '/mock/sqlite',
      deleteDatabase: async (name: string) => {
        events.push(`db_delete:${name}`);
        existingFiles.delete(name);
      },
      deleteSidecarFile: async (name: string) => {
        events.push(`sidecar_delete:${name}`);
        existingFiles.delete(name);
      },
      secureStore,
      extraKeychainKeys: ['oauth_refresh_token_v1', 'oauth_access_token_v1'],
      resetInMemoryState: () => {
        events.push('memory_reset');
      },
    });

    expect(abortController.signal.aborted).toBe(true);
    expect(result.oauthRevoked).toBe(true);
    expect(existingFiles.size).toBe(0);
    expect(keychainMap.size).toBe(0);

    // Ordering guarantees: abort -> bg pause -> oauth -> close DB -> delete files -> delete keychain -> reset memory
    expect(events).toEqual([
      'sync_aborted',
      'bg_paused',
      'oauth_revoked',
      'db_closed',
      'db_delete:expenses.db',
      'sidecar_delete:expenses.db-wal',
      'sidecar_delete:expenses.db-shm',
      `keychain_delete:${DB_KEYCHAIN_ITEM}`,
      'keychain_delete:oauth_refresh_token_v1',
      'keychain_delete:oauth_access_token_v1',
      'memory_reset',
    ]);
  });

  it('completes full local wipe even when revokeOAuth throws offline', async () => {
    const keychainMap = new Map<string, string>([
      [DB_KEYCHAIN_ITEM, 'bb'.repeat(32)],
      ['oauth_refresh_token_v1', 'secret-token'],
    ]);
    const secureStore: SecureStoreAdapter = {
      async getItemAsync(key: string) {
        return keychainMap.get(key) ?? null;
      },
      async setItemAsync(key: string, value: string) {
        keychainMap.set(key, value);
      },
      async deleteItemAsync(key: string) {
        keychainMap.delete(key);
      },
    };

    const deletedFiles: string[] = [];
    const closeAsync = jest.fn(async () => {});
    const resetInMemoryState = jest.fn<() => void>();

    const result = await disconnectAndWipe({
      revokeOAuth: async () => {
        throw new Error('Network request failed (offline)');
      },
      sqliteDb: { closeAsync },
      deleteDatabase: async (name: string) => {
        deletedFiles.push(name);
      },
      deleteSidecarFile: async (name: string) => {
        if (name.endsWith('-shm')) {
          throw new Error('ENOENT');
        }
        deletedFiles.push(name);
      },
      secureStore,
      extraKeychainKeys: ['oauth_refresh_token_v1'],
      resetInMemoryState,
    });

    expect(result.oauthRevoked).toBe(false);
    expect(closeAsync).toHaveBeenCalledTimes(1);
    expect(deletedFiles).toEqual(['expenses.db', 'expenses.db-wal']);
    expect(keychainMap.size).toBe(0);
    expect(resetInMemoryState).toHaveBeenCalledTimes(1);
  });
});
