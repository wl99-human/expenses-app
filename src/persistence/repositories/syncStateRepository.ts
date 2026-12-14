import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../database';
import { syncState, type SyncStateRow, type SyncStatus } from '../schema';

export const SANITIZED_ERROR_CODE_RE = /^[A-Z0-9_]{1,64}$/;

export interface UpsertSyncStateInput {
  readonly sourceId: string;
  readonly cursor?: string | null | undefined;
  readonly status: SyncStatus;
  readonly lastSyncAt?: string | null | undefined;
  readonly lastSuccessAt?: string | null | undefined;
  readonly lastErrorCode?: string | null | undefined;
  readonly nowIso?: string | undefined;
}

export function validateSanitizedErrorCode(
  code: string | null | undefined,
): string | null {
  if (code === null || code === undefined) {
    return null;
  }
  if (!SANITIZED_ERROR_CODE_RE.test(code)) {
    throw new Error(
      'Invalid lastErrorCode: must match /^[A-Z0-9_]{1,64}$/ without PII or stack traces',
    );
  }
  return code;
}

export class SyncStateRepository {
  constructor(private readonly db: AppDatabase) {}

  getBySourceId(sourceId: string): SyncStateRow | null {
    return (
      this.db
        .select()
        .from(syncState)
        .where(eq(syncState.sourceId, sourceId))
        .get() ?? null
    );
  }

  upsertState(input: UpsertSyncStateInput): SyncStateRow {
    const sanitizedErrorCode =
      input.lastErrorCode !== undefined
        ? validateSanitizedErrorCode(input.lastErrorCode)
        : undefined;
    const now = input.nowIso ?? new Date().toISOString();

    return this.db.transaction((tx) => {
      const existing = tx
        .select()
        .from(syncState)
        .where(eq(syncState.sourceId, input.sourceId))
        .get();

      if (existing) {
        return tx
          .update(syncState)
          .set({
            cursor: input.cursor !== undefined ? input.cursor : existing.cursor,
            status: input.status,
            lastSyncAt:
              input.lastSyncAt !== undefined
                ? input.lastSyncAt
                : existing.lastSyncAt,
            lastSuccessAt:
              input.lastSuccessAt !== undefined
                ? input.lastSuccessAt
                : existing.lastSuccessAt,
            lastErrorCode:
              sanitizedErrorCode !== undefined
                ? sanitizedErrorCode
                : existing.lastErrorCode,
            updatedAt: now,
          })
          .where(eq(syncState.sourceId, input.sourceId))
          .returning()
          .get();
      }

      return tx
        .insert(syncState)
        .values({
          sourceId: input.sourceId,
          cursor: input.cursor ?? null,
          status: input.status,
          lastSyncAt: input.lastSyncAt ?? null,
          lastSuccessAt: input.lastSuccessAt ?? null,
          lastErrorCode: sanitizedErrorCode ?? null,
          updatedAt: now,
        })
        .returning()
        .get();
    });
  }
}
