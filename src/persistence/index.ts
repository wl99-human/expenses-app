import { DEFAULT_DATABASE_NAME } from './database';
import { DB_KEY_BYTES } from './keychain';

export const DATABASE_FILENAME = DEFAULT_DATABASE_NAME;

export const DB_ENCRYPTION_KEY_BYTES = DB_KEY_BYTES;

/** Ensures SQLCipher encryption keys are strictly 256-bit (32 integer bytes). */
export function assertValidKeyByteLength(byteLength: number): void {
  if (!Number.isInteger(byteLength) || byteLength !== DB_ENCRYPTION_KEY_BYTES) {
    throw new Error(
      `SQLCipher encryption key must be ${DB_ENCRYPTION_KEY_BYTES} bytes`,
    );
  }
}

export * from './schema';
export * from './migrations/migrations';
export * from './keychain';
export * from './database';
export * from './wipe';
export * from './repositories/transactionRepository';
export * from './repositories/reviewRepository';
export * from './repositories/syncStateRepository';
export * from './repositories/categoryRepository';
