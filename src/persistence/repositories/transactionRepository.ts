import { and, desc, eq, gte, lt, sql } from 'drizzle-orm';
import {
  assertSafeIntegerMinor,
  countsTowardSpend,
  normalizeCurrency,
  type TxnKind,
} from '../../domain';
import type { AppDatabase } from '../database';
import { transactions, type TransactionRow } from '../schema';

const YEAR_MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export interface InsertTransactionInput {
  readonly id: string;
  readonly sourceId: string;
  readonly sourceMessageId: string;
  readonly providerId: string;
  readonly providerRef: string | null;
  readonly kind: TxnKind;
  readonly amountMinor: number;
  readonly currency: string;
  readonly counterparty: string;
  readonly occurredAt: string;
  readonly parserVersion: string;
  readonly isExcluded?: boolean | undefined;
  readonly categoryId?: string | null | undefined;
  readonly note?: string | null | undefined;
  readonly nowIso?: string | undefined;
}

export type InsertTransactionResult =
  | { readonly inserted: true; readonly transaction: TransactionRow }
  | {
      readonly inserted: false;
      readonly duplicateBy: 'provider_ref' | 'source_message_id';
      readonly transaction: TransactionRow;
    };

export interface UpdateTransactionUserFields {
  readonly categoryId?: string | null | undefined;
  readonly note?: string | null | undefined;
  readonly isExcluded?: boolean | undefined;
}

/**
 * Computes UTC ISO bounds `[startIso, endExclusiveIso)` for a calendar `YYYY-MM`
 * shifted by `timezoneOffsetMinutes` (e.g. `+480` for Asia/Singapore `+08:00`).
 */
export function getMonthRangeUtc(
  yearMonth: string,
  timezoneOffsetMinutes = 0,
): {
  readonly startIso: string;
  readonly endExclusiveIso: string;
} {
  if (!Number.isFinite(timezoneOffsetMinutes)) {
    throw new Error(
      `Invalid timezoneOffsetMinutes: ${String(timezoneOffsetMinutes)}`,
    );
  }
  const match = YEAR_MONTH_RE.exec(yearMonth);
  if (!match) {
    throw new Error(`Invalid yearMonth "${yearMonth}"; expected YYYY-MM`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const offsetMs = timezoneOffsetMinutes * 60_000;
  const startIso = new Date(Date.UTC(year, month - 1, 1) - offsetMs).toISOString();
  const endExclusiveIso = new Date(
    Date.UTC(nextYear, nextMonth - 1, 1) - offsetMs,
  ).toISOString();
  return { startIso, endExclusiveIso };
}

export class TransactionRepository {
  constructor(private readonly db: AppDatabase) {}

  insertIfNew(input: InsertTransactionInput): InsertTransactionResult {
    assertSafeIntegerMinor(input.amountMinor);
    const normalizedCurrency = normalizeCurrency(input.currency);
    const now = input.nowIso ?? new Date().toISOString();
    const shouldCountTowardSpend = countsTowardSpend(input.kind);

    return this.db.transaction((tx) => {
      if (input.providerRef !== null) {
        const existingByRef = tx
          .select()
          .from(transactions)
          .where(
            and(
              eq(transactions.providerId, input.providerId),
              eq(transactions.providerRef, input.providerRef),
            ),
          )
          .get();

        if (existingByRef) {
          return {
            inserted: false,
            duplicateBy: 'provider_ref',
            transaction: existingByRef,
          };
        }
      }

      const existingByMsg = tx
        .select()
        .from(transactions)
        .where(
          and(
            eq(transactions.sourceId, input.sourceId),
            eq(transactions.sourceMessageId, input.sourceMessageId),
          ),
        )
        .get();

      if (existingByMsg) {
        return {
          inserted: false,
          duplicateBy: 'source_message_id',
          transaction: existingByMsg,
        };
      }

      const created = tx
        .insert(transactions)
        .values({
          id: input.id,
          sourceId: input.sourceId,
          sourceMessageId: input.sourceMessageId,
          providerId: input.providerId,
          providerRef: input.providerRef,
          kind: input.kind,
          amountMinor: input.amountMinor,
          currency: normalizedCurrency,
          counterparty: input.counterparty,
          occurredAt: input.occurredAt,
          parserVersion: input.parserVersion,
          countsTowardSpend: shouldCountTowardSpend,
          isExcluded: input.isExcluded ?? false,
          categoryId: input.categoryId ?? null,
          note: input.note ?? null,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();

      return {
        inserted: true,
        transaction: created,
      };
    });
  }

  getById(id: string): TransactionRow | null {
    return (
      this.db
        .select()
        .from(transactions)
        .where(eq(transactions.id, id))
        .get() ?? null
    );
  }

  listByMonth(yearMonth: string, timezoneOffsetMinutes = 0): TransactionRow[] {
    const { startIso, endExclusiveIso } = getMonthRangeUtc(
      yearMonth,
      timezoneOffsetMinutes,
    );
    return this.db
      .select()
      .from(transactions)
      .where(
        and(
          gte(transactions.occurredAt, startIso),
          lt(transactions.occurredAt, endExclusiveIso),
        ),
      )
      .orderBy(
        desc(transactions.occurredAt),
        desc(transactions.createdAt),
        desc(transactions.id),
      )
      .all();
  }

  updateUserFields(
    id: string,
    patch: UpdateTransactionUserFields,
    nowIso?: string,
  ): TransactionRow | null {
    const updatedAt = nowIso ?? new Date().toISOString();
    const setValues: Partial<typeof transactions.$inferInsert> = {
      updatedAt,
    };

    if ('categoryId' in patch && patch.categoryId !== undefined) {
      setValues.categoryId = patch.categoryId;
    }
    if ('note' in patch && patch.note !== undefined) {
      setValues.note = patch.note;
    }
    if (patch.isExcluded !== undefined) {
      setValues.isExcluded = patch.isExcluded;
    }

    const updated = this.db
      .update(transactions)
      .set(setValues)
      .where(eq(transactions.id, id))
      .returning()
      .get();

    return updated ?? null;
  }

  getMonthlySpendTotalMinor(
    yearMonth: string,
    currency = 'SGD',
    timezoneOffsetMinutes = 0,
  ): number {
    const { startIso, endExclusiveIso } = getMonthRangeUtc(
      yearMonth,
      timezoneOffsetMinutes,
    );
    const normalizedCurrency = normalizeCurrency(currency);
    const row = this.db
      .select({
        total: sql<number>`COALESCE(SUM(${transactions.amountMinor}), 0)`,
      })
      .from(transactions)
      .where(
        and(
          gte(transactions.occurredAt, startIso),
          lt(transactions.occurredAt, endExclusiveIso),
          eq(transactions.currency, normalizedCurrency),
          eq(transactions.countsTowardSpend, true),
          eq(transactions.isExcluded, false),
        ),
      )
      .get();

    return Number(row?.total ?? 0);
  }
}
