/** @jest-environment node */

import { describe, expect, it, jest } from '@jest/globals';
import {
  assertEncryptedSqliteHeader,
  openEncryptedDatabase,
  runBundledMigrations,
} from '../database';
import { DB_KEYCHAIN_ITEM, type SecureStoreAdapter } from '../keychain';
import { BUNDLED_MIGRATIONS } from '../migrations/migrations';
import * as schema from '../schema';
import { createNodeSqliteTestDatabase } from './helpers/nodeSqliteAdapter';

jest.mock('expo-sqlite', () => ({}));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 1,
}));
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn(),
}));

function makeSecureStore(initial: Record<string, string> = {}): SecureStoreAdapter {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    async getItemAsync(key: string) {
      return map.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      map.set(key, value);
    },
    async deleteItemAsync(key: string) {
      map.delete(key);
    },
  };
}

function encodeAscii(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    bytes[i] = text.charCodeAt(i);
  }
  return bytes;
}

describe('SQLCipher encrypted database opener and migration runner', () => {
  it('rejects plaintext SQLite header bytes and accepts encrypted random bytes', () => {
    const plaintextHeader = encodeAscii('SQLite format 3\0extra-bytes');
    expect(() => assertEncryptedSqliteHeader(plaintextHeader)).toThrow(
      /plaintext|SQLCipher|encrypted/i,
    );

    const encryptedHeader = new Uint8Array(32);
    for (let i = 0; i < encryptedHeader.length; i += 1) {
      encryptedHeader[i] = (i * 37 + 11) % 256;
    }
    expect(() => assertEncryptedSqliteHeader(encryptedHeader)).not.toThrow();
    expect(() => assertEncryptedSqliteHeader(new Uint8Array(4))).not.toThrow();
  });

  it('closes sqliteDb and fails closed when sqlite_master verification throws after PRAGMA key', async () => {
    const keyHex = 'cc'.repeat(32);
    const secureStore = makeSecureStore({ [DB_KEYCHAIN_ITEM]: keyHex });
    const nodeDb = createNodeSqliteTestDatabase();
    const closeSpy = jest.spyOn(nodeDb, 'closeAsync');
    jest.spyOn(nodeDb, 'getFirstSync').mockImplementation(() => {
      throw new Error('file is not a database');
    });

    await expect(
      openEncryptedDatabase({
        secureStore,
        sqliteOpener: async () => nodeDb,
      }),
    ).rejects.toThrow('file is not a database');

    expect(closeSpy).toHaveBeenCalledTimes(1);
  });

  it('fails closed when Keychain read throws without opening SQLite', async () => {
    const failingStore: SecureStoreAdapter = {
      async getItemAsync() {
        throw new Error('Keychain locked');
      },
      async setItemAsync() {},
      async deleteItemAsync() {},
    };
    const sqliteOpener = jest.fn(async () => createNodeSqliteTestDatabase());

    await expect(
      openEncryptedDatabase({
        secureStore: failingStore,
        sqliteOpener,
      }),
    ).rejects.toThrow('Keychain locked');

    expect(sqliteOpener).not.toHaveBeenCalled();
  });

  it('fails closed when existing database file header is plaintext SQLite', async () => {
    const keyHex = 'aa'.repeat(32);
    const secureStore = makeSecureStore({ [DB_KEYCHAIN_ITEM]: keyHex });
    const sqliteOpener = jest.fn(async () => createNodeSqliteTestDatabase());

    await expect(
      openEncryptedDatabase({
        secureStore,
        sqliteOpener,
        fileHeaderReader: async () => encodeAscii('SQLite format 3\0'),
      }),
    ).rejects.toThrow(/plaintext|SQLCipher|encrypted/i);

    expect(sqliteOpener).not.toHaveBeenCalled();
  });

  it('executes PRAGMA key before sqlite_master verification, enables foreign_keys, and runs migrations idempotently', async () => {
    const keyHex = '0f'.repeat(32);
    const secureStore = makeSecureStore({ [DB_KEYCHAIN_ITEM]: keyHex });
    const nodeDb = createNodeSqliteTestDatabase();

    try {
      const handle = await openEncryptedDatabase({
        secureStore,
        sqliteOpener: async () => nodeDb,
        fileHeaderReader: async () => null,
      });

      const pragmaKeyIndex = nodeDb.executedSql.findIndex((sqlText) =>
        sqlText.includes(`PRAGMA key = "x'${keyHex}'";`),
      );
      const foreignKeysIndex = nodeDb.executedSql.findIndex((sqlText) =>
        sqlText.includes('PRAGMA foreign_keys = ON;'),
      );
      const verifyIndex = nodeDb.executedSql.findIndex((sqlText) =>
        sqlText.includes('SELECT count(*) FROM sqlite_master'),
      );

      expect(pragmaKeyIndex).toBe(0);
      expect(foreignKeysIndex).toBeGreaterThan(pragmaKeyIndex);
      expect(verifyIndex).toBeGreaterThan(pragmaKeyIndex);

      const applied = nodeDb.getAllSync<{ id: string }>(
        'SELECT id FROM __drizzle_migrations ORDER BY id',
      );
      expect(applied.map((row) => row.id)).toEqual(
        BUNDLED_MIGRATIONS.map((m) => m.id),
      );

      // Re-running migrations is idempotent
      runBundledMigrations(nodeDb);
      const appliedAfter = nodeDb.getAllSync<{ id: string }>(
        'SELECT id FROM __drizzle_migrations ORDER BY id',
      );
      expect(appliedAfter).toHaveLength(BUNDLED_MIGRATIONS.length);

      // Drizzle wrapper works end-to-end
      handle.db
        .insert(schema.syncState)
        .values({
          sourceId: 'gmail_default',
          cursor: '12345',
          status: 'idle',
          lastSyncAt: null,
          lastSuccessAt: null,
          lastErrorCode: null,
          updatedAt: '2026-12-13T00:00:00.000Z',
        })
        .run();

      const rows = handle.db.select().from(schema.syncState).all();
      expect(rows).toHaveLength(1);
      expect(rows[0]?.cursor).toBe('12345');
    } finally {
      nodeDb.closeSync();
    }
  });
});
