import { and, desc, eq, sql } from 'drizzle-orm';
import type { AppDatabase } from '../database';
import { reviewItems, type ReviewItemRow } from '../schema';

export interface UpsertReviewItemInput {
  readonly id: string;
  readonly sourceId: string;
  readonly sourceMessageId: string;
  readonly providerId?: string | null | undefined;
  readonly receivedAt: string;
  readonly subject: string;
  readonly bodyText: string;
  readonly reason: string;
  readonly partialJson?: string | null | undefined;
  readonly nowIso?: string | undefined;
}

export class ReviewRepository {
  constructor(private readonly db: AppDatabase) {}

  upsertPending(input: UpsertReviewItemInput): ReviewItemRow {
    const now = input.nowIso ?? new Date().toISOString();

    return this.db.transaction((tx) => {
      const existing = tx
        .select()
        .from(reviewItems)
        .where(
          and(
            eq(reviewItems.sourceId, input.sourceId),
            eq(reviewItems.sourceMessageId, input.sourceMessageId),
          ),
        )
        .get();

      if (existing) {
        if (existing.status !== 'pending') {
          return existing;
        }
        return tx
          .update(reviewItems)
          .set({
            providerId:
              input.providerId !== undefined
                ? input.providerId
                : existing.providerId,
            receivedAt: input.receivedAt,
            subject: input.subject,
            bodyText: input.bodyText,
            reason: input.reason,
            partialJson:
              input.partialJson !== undefined
                ? input.partialJson
                : existing.partialJson,
            updatedAt: now,
          })
          .where(eq(reviewItems.id, existing.id))
          .returning()
          .get();
      }

      return tx
        .insert(reviewItems)
        .values({
          id: input.id,
          sourceId: input.sourceId,
          sourceMessageId: input.sourceMessageId,
          providerId: input.providerId ?? null,
          receivedAt: input.receivedAt,
          subject: input.subject,
          bodyText: input.bodyText,
          reason: input.reason,
          partialJson: input.partialJson ?? null,
          status: 'pending',
          resolvedTransactionId: null,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    });
  }

  getById(id: string): ReviewItemRow | null {
    return (
      this.db
        .select()
        .from(reviewItems)
        .where(eq(reviewItems.id, id))
        .get() ?? null
    );
  }

  listPending(): ReviewItemRow[] {
    return this.db
      .select()
      .from(reviewItems)
      .where(eq(reviewItems.status, 'pending'))
      .orderBy(
        desc(reviewItems.receivedAt),
        desc(reviewItems.createdAt),
        desc(reviewItems.id),
      )
      .all();
  }

  countPending(): number {
    const row = this.db
      .select({
        count: sql<number>`COUNT(*)`,
      })
      .from(reviewItems)
      .where(eq(reviewItems.status, 'pending'))
      .get();

    return Number(row?.count ?? 0);
  }

  markResolved(
    id: string,
    resolvedTransactionId: string,
    nowIso?: string,
  ): ReviewItemRow | null {
    const updatedAt = nowIso ?? new Date().toISOString();
    return (
      this.db
        .update(reviewItems)
        .set({
          status: 'resolved',
          resolvedTransactionId,
          updatedAt,
        })
        .where(eq(reviewItems.id, id))
        .returning()
        .get() ?? null
    );
  }

  markDismissed(id: string, nowIso?: string): ReviewItemRow | null {
    const updatedAt = nowIso ?? new Date().toISOString();
    return (
      this.db
        .update(reviewItems)
        .set({
          status: 'dismissed',
          resolvedTransactionId: null,
          updatedAt,
        })
        .where(eq(reviewItems.id, id))
        .returning()
        .get() ?? null
    );
  }
}
