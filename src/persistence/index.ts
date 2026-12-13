export const DATABASE_FILENAME = 'expenses.db' as const;

export const KEYCHAIN_ACCESSIBILITY =
  'AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY' as const;

export const DB_ENCRYPTION_KEY_BYTES = 32 as const;

/** Ensures SQLCipher encryption keys are strictly 256-bit (32 integer bytes). */
export function assertValidKeyByteLength(byteLength: number): void {
  if (!Number.isInteger(byteLength) || byteLength !== DB_ENCRYPTION_KEY_BYTES) {
    throw new Error(
      `SQLCipher encryption key must be ${DB_ENCRYPTION_KEY_BYTES} bytes`,
    );
  }
}
