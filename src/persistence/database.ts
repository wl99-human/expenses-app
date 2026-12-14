import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import * as SQLite from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import {
  getOrProvisionDatabaseKeyHex,
  validateDatabaseKeyHex,
  type RandomBytesProvider,
  type SecureStoreAdapter,
} from './keychain';
import {
  BUNDLED_MIGRATIONS,
  type BundledMigration,
} from './migrations/migrations';
import * as schema from './schema';

export const DEFAULT_DATABASE_NAME = 'expenses.db' as const;

const PLAINTEXT_SQLITE_PREFIX = 'SQLite format 3\0';

export type AppDatabase = ExpoSQLiteDatabase<typeof schema>;

export interface EncryptedDatabaseHandle {
  readonly db: AppDatabase;
  readonly sqliteDb: SQLiteDatabase;
}

export type SqliteDatabaseOpener = (
  dbName: string,
  directory?: string,
) => Promise<SQLiteDatabase>;

export type FileHeaderReader = (
  dbName: string,
  directory?: string,
) => Promise<Uint8Array | null>;

export interface OpenEncryptedDatabaseOptions {
  readonly dbName?: string | undefined;
  readonly directory?: string | undefined;
  readonly secureStore?: SecureStoreAdapter | undefined;
  readonly randomBytes?: RandomBytesProvider | undefined;
  readonly sqliteOpener?: SqliteDatabaseOpener | undefined;
  readonly fileHeaderReader?: FileHeaderReader | undefined;
}

export function assertEncryptedSqliteHeader(headerBytes: Uint8Array): void {
  if (headerBytes.length < PLAINTEXT_SQLITE_PREFIX.length) {
    return;
  }
  for (let i = 0; i < PLAINTEXT_SQLITE_PREFIX.length; i += 1) {
    if (headerBytes[i] !== PLAINTEXT_SQLITE_PREFIX.charCodeAt(i)) {
      return;
    }
  }
  throw new Error(
    'Refusing to open plaintext SQLite database; SQLCipher encryption is required',
  );
}

export function runBundledMigrations(
  sqliteDb: SQLiteDatabase,
  migrations: readonly BundledMigration[] = BUNDLED_MIGRATIONS,
): void {
  sqliteDb.execSync(
    'CREATE TABLE IF NOT EXISTS __drizzle_migrations (id TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL);',
  );

  const appliedRows = sqliteDb.getAllSync<{ id: string }>(
    'SELECT id FROM __drizzle_migrations;',
  );
  const appliedIds = new Set(appliedRows.map((row) => row.id));

  for (const migration of migrations) {
    if (appliedIds.has(migration.id)) {
      continue;
    }

    const statements = migration.sql
      .split('--> statement-breakpoint')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);

    sqliteDb.withTransactionSync(() => {
      for (const statement of statements) {
        sqliteDb.execSync(statement);
      }
      sqliteDb.runSync(
        'INSERT INTO __drizzle_migrations (id, applied_at) VALUES (?, ?);',
        [migration.id, new Date().toISOString()],
      );
    });
  }
}

const defaultSqliteOpener: SqliteDatabaseOpener = (dbName, directory) =>
  SQLite.openDatabaseAsync(dbName, undefined, directory);

export async function openEncryptedDatabase(
  options: OpenEncryptedDatabaseOptions = {},
): Promise<EncryptedDatabaseHandle> {
  const dbName = options.dbName ?? DEFAULT_DATABASE_NAME;
  const rawKeyHex = await getOrProvisionDatabaseKeyHex({
    secureStore: options.secureStore,
    randomBytes: options.randomBytes,
  });
  const keyHex = validateDatabaseKeyHex(rawKeyHex);

  if (options.fileHeaderReader) {
    const existingHeader = await options.fileHeaderReader(
      dbName,
      options.directory,
    );
    if (existingHeader !== null) {
      assertEncryptedSqliteHeader(existingHeader);
    }
  }

  const opener = options.sqliteOpener ?? defaultSqliteOpener;
  const sqliteDb = await opener(dbName, options.directory);

  try {
    sqliteDb.execSync(`PRAGMA key = "x'${keyHex}'";`);
    sqliteDb.execSync('PRAGMA foreign_keys = ON;');
    sqliteDb.getFirstSync('SELECT count(*) FROM sqlite_master;');
    runBundledMigrations(sqliteDb);
    const db = drizzle(sqliteDb, { schema });
    return { db, sqliteDb };
  } catch (error) {
    try {
      await sqliteDb.closeAsync();
    } catch {
      // Preserve original open/decrypt failure
    }
    throw error;
  }
}
