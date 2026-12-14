import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { DEFAULT_DATABASE_NAME } from './database';
import {
  DB_KEYCHAIN_ITEM,
  createExpoSecureStoreAdapter,
  deleteDatabaseKey,
  type SecureStoreAdapter,
} from './keychain';

export type DeleteDatabaseFn = (
  dbName: string,
  directory?: string,
) => Promise<void>;

export interface DisconnectAndWipeOptions {
  readonly activeSyncAbortController?: AbortController | null | undefined;
  readonly pauseBackgroundTasks?: (() => Promise<void> | void) | undefined;
  readonly revokeOAuth?: (() => Promise<void>) | undefined;
  readonly sqliteDb?: Pick<SQLiteDatabase, 'closeAsync'> | null | undefined;
  readonly dbName?: string | undefined;
  readonly directory?: string | undefined;
  readonly deleteDatabase?: DeleteDatabaseFn | undefined;
  readonly deleteSidecarFile?: DeleteDatabaseFn | undefined;
  readonly secureStore?: SecureStoreAdapter | undefined;
  readonly extraKeychainKeys?: readonly string[] | undefined;
  readonly resetInMemoryState?: (() => Promise<void> | void) | undefined;
}

export interface DisconnectAndWipeResult {
  readonly oauthRevoked: boolean;
  readonly deletedDbFiles: readonly string[];
  readonly deletedKeychainKeys: readonly string[];
}

const defaultDeleteDatabase: DeleteDatabaseFn = (dbName, directory) =>
  SQLite.deleteDatabaseAsync(dbName, directory);

export async function disconnectAndWipe(
  options: DisconnectAndWipeOptions = {},
): Promise<DisconnectAndWipeResult> {
  const dbName = options.dbName ?? DEFAULT_DATABASE_NAME;
  const deleteDatabase = options.deleteDatabase ?? defaultDeleteDatabase;
  const deleteSidecarFile = options.deleteSidecarFile ?? deleteDatabase;
  const secureStore = options.secureStore ?? createExpoSecureStoreAdapter();

  if (options.activeSyncAbortController) {
    options.activeSyncAbortController.abort();
  }

  if (options.pauseBackgroundTasks) {
    await options.pauseBackgroundTasks();
  }

  let oauthRevoked = true;
  if (options.revokeOAuth) {
    try {
      await options.revokeOAuth();
    } catch {
      oauthRevoked = false;
    }
  }

  if (options.sqliteDb) {
    await options.sqliteDb.closeAsync();
  }

  const deletedDbFiles: string[] = [];
  await deleteDatabase(dbName, options.directory);
  deletedDbFiles.push(dbName);

  for (const suffix of ['-wal', '-shm'] as const) {
    const sidecarName = `${dbName}${suffix}`;
    try {
      await deleteSidecarFile(sidecarName, options.directory);
      deletedDbFiles.push(sidecarName);
    } catch {
      // Sidecar files may not exist depending on SQLite journal mode
    }
  }

  const deletedKeychainKeys: string[] = [];
  await deleteDatabaseKey({ secureStore });
  deletedKeychainKeys.push(DB_KEYCHAIN_ITEM);

  for (const extraKey of options.extraKeychainKeys ?? []) {
    await secureStore.deleteItemAsync(extraKey);
    deletedKeychainKeys.push(extraKey);
  }

  if (options.resetInMemoryState) {
    await options.resetInMemoryState();
  }

  return {
    oauthRevoked,
    deletedDbFiles,
    deletedKeychainKeys,
  };
}
