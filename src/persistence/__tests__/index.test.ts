import { describe, expect, it, jest } from '@jest/globals';
import {
  BUNDLED_MIGRATIONS,
  CategoryRepository,
  DATABASE_FILENAME,
  DB_ENCRYPTION_KEY_BYTES,
  DB_KEYCHAIN_ITEM,
  KEYCHAIN_ACCESSIBILITY,
  ReviewRepository,
  SyncStateRepository,
  TransactionRepository,
  assertEncryptedSqliteHeader,
  assertValidKeyByteLength,
  categories,
  categoryRules,
  deleteDatabaseKey,
  disconnectAndWipe,
  getOrProvisionDatabaseKeyHex,
  openEncryptedDatabase,
  reviewItems,
  runBundledMigrations,
  syncState,
  transactions,
} from '../index';

jest.mock('expo-sqlite', () => ({
  deleteDatabaseAsync: jest.fn(),
}));

describe('persistence foundation and public API exports', () => {
  it('defines canonical SQLCipher database filename and Keychain accessibility', () => {
    expect(DATABASE_FILENAME).toBe('expenses.db');
    expect(KEYCHAIN_ACCESSIBILITY).toBe('AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY');
    expect(DB_ENCRYPTION_KEY_BYTES).toBe(32);
    expect(DB_KEYCHAIN_ITEM).toBe('expenses_db_key_v1');
  });

  it('accepts a 32-byte key length', () => {
    expect(() => assertValidKeyByteLength(32)).not.toThrow();
  });

  it('rejects non-32-byte or non-integer key lengths', () => {
    expect(() => assertValidKeyByteLength(16)).toThrow(
      'SQLCipher encryption key must be 32 bytes',
    );
    expect(() => assertValidKeyByteLength(0)).toThrow(
      'SQLCipher encryption key must be 32 bytes',
    );
    expect(() => assertValidKeyByteLength(32.5)).toThrow(
      'SQLCipher encryption key must be 32 bytes',
    );
    expect(() => assertValidKeyByteLength(-1)).toThrow(
      'SQLCipher encryption key must be 32 bytes',
    );
  });

  it('exports schema tables, migrations, crypto/keychain/db helpers, wipe, and repositories', () => {
    expect(BUNDLED_MIGRATIONS.length).toBeGreaterThan(0);
    expect(categories).toBeDefined();
    expect(transactions).toBeDefined();
    expect(reviewItems).toBeDefined();
    expect(categoryRules).toBeDefined();
    expect(syncState).toBeDefined();
    expect(typeof getOrProvisionDatabaseKeyHex).toBe('function');
    expect(typeof deleteDatabaseKey).toBe('function');
    expect(typeof assertEncryptedSqliteHeader).toBe('function');
    expect(typeof runBundledMigrations).toBe('function');
    expect(typeof openEncryptedDatabase).toBe('function');
    expect(typeof disconnectAndWipe).toBe('function');
    expect(typeof TransactionRepository).toBe('function');
    expect(typeof ReviewRepository).toBe('function');
    expect(typeof SyncStateRepository).toBe('function');
    expect(typeof CategoryRepository).toBe('function');
  });
});
