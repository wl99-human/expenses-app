import { describe, expect, it } from '@jest/globals';
import {
  assertValidKeyByteLength,
  DATABASE_FILENAME,
  DB_ENCRYPTION_KEY_BYTES,
  KEYCHAIN_ACCESSIBILITY,
} from '../index';

describe('persistence foundation', () => {
  it('defines canonical SQLCipher database filename and Keychain accessibility', () => {
    expect(DATABASE_FILENAME).toBe('expenses.db');
    expect(KEYCHAIN_ACCESSIBILITY).toBe('AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY');
    expect(DB_ENCRYPTION_KEY_BYTES).toBe(32);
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
});
