import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import type { TxnKind } from '../domain';

export type ReviewItemStatus = 'pending' | 'resolved' | 'dismissed';

export type CategoryRuleMatchType = 'exact' | 'contains';

export type CategoryRuleSource = 'seed' | 'user';

export type SyncStatus = 'idle' | 'syncing' | 'error' | 'auth_required';

export const categories = sqliteTable('categories', {
  id: text('id').primaryKey(),
  name: text('name').notNull().unique(),
  icon: text('icon'),
  color: text('color'),
  isSystem: integer('is_system', { mode: 'boolean' }).notNull().default(false),
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: text('created_at').notNull(),
});

export const transactions = sqliteTable(
  'transactions',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id').notNull(),
    sourceMessageId: text('source_message_id').notNull(),
    providerId: text('provider_id').notNull(),
    providerRef: text('provider_ref'),
    kind: text('kind').$type<TxnKind>().notNull(),
    amountMinor: integer('amount_minor').notNull(),
    currency: text('currency').notNull(),
    counterparty: text('counterparty').notNull(),
    occurredAt: text('occurred_at').notNull(),
    parserVersion: text('parser_version').notNull(),
    countsTowardSpend: integer('counts_toward_spend', {
      mode: 'boolean',
    }).notNull(),
    isExcluded: integer('is_excluded', { mode: 'boolean' })
      .notNull()
      .default(false),
    categoryId: text('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    note: text('note'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('transactions_provider_ref_uidx')
      .on(t.providerId, t.providerRef)
      .where(sql`${t.providerRef} IS NOT NULL`),
    uniqueIndex('transactions_source_msg_uidx').on(
      t.sourceId,
      t.sourceMessageId,
    ),
    index('transactions_occurred_at_idx').on(t.occurredAt),
  ],
);

export const reviewItems = sqliteTable(
  'review_items',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id').notNull(),
    sourceMessageId: text('source_message_id').notNull(),
    providerId: text('provider_id'),
    receivedAt: text('received_at').notNull(),
    subject: text('subject').notNull(),
    bodyText: text('body_text').notNull(),
    reason: text('reason').notNull(),
    partialJson: text('partial_json'),
    status: text('status').$type<ReviewItemStatus>().notNull(),
    resolvedTransactionId: text('resolved_transaction_id').references(
      () => transactions.id,
      { onDelete: 'set null' },
    ),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('review_items_source_msg_uidx').on(
      t.sourceId,
      t.sourceMessageId,
    ),
    index('review_items_status_idx').on(t.status, t.receivedAt),
  ],
);

export const categoryRules = sqliteTable(
  'category_rules',
  {
    id: text('id').primaryKey(),
    pattern: text('pattern').notNull(),
    matchType: text('match_type')
      .$type<CategoryRuleMatchType>()
      .notNull()
      .default('contains'),
    categoryId: text('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    priority: integer('priority').notNull().default(100),
    source: text('source').$type<CategoryRuleSource>().notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    uniqueIndex('category_rules_pattern_type_uidx').on(
      t.pattern,
      t.matchType,
    ),
    index('category_rules_priority_idx').on(t.priority),
  ],
);

export const syncState = sqliteTable('sync_state', {
  sourceId: text('source_id').primaryKey(),
  cursor: text('cursor'),
  status: text('status').$type<SyncStatus>().notNull(),
  lastSyncAt: text('last_sync_at'),
  lastSuccessAt: text('last_success_at'),
  lastErrorCode: text('last_error_code'),
  updatedAt: text('updated_at').notNull(),
});

export type CategoryRow = typeof categories.$inferSelect;
export type NewCategoryRow = typeof categories.$inferInsert;

export type TransactionRow = typeof transactions.$inferSelect;
export type NewTransactionRow = typeof transactions.$inferInsert;

export type ReviewItemRow = typeof reviewItems.$inferSelect;
export type NewReviewItemRow = typeof reviewItems.$inferInsert;

export type CategoryRuleRow = typeof categoryRules.$inferSelect;
export type NewCategoryRuleRow = typeof categoryRules.$inferInsert;

export type SyncStateRow = typeof syncState.$inferSelect;
export type NewSyncStateRow = typeof syncState.$inferInsert;
