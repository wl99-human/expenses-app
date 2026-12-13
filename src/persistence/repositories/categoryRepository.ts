import { and, asc, eq } from 'drizzle-orm';
import {
  DEFAULT_SEED_CATEGORY_RULES,
  SYSTEM_CATEGORIES,
  buildUserCategoryRuleDraft,
  normalizePattern,
} from '../../domain';
import type { AppDatabase } from '../database';
import {
  categories,
  categoryRules,
  type CategoryRow,
  type CategoryRuleRow,
} from '../schema';

export interface UpsertUserCategoryRuleInput {
  readonly id: string;
  readonly counterparty: string;
  readonly categoryId: string;
  readonly nowIso?: string | undefined;
}

export class CategoryRepository {
  constructor(private readonly db: AppDatabase) {}

  seedDefaults(nowIso?: string): void {
    const now = nowIso ?? new Date().toISOString();

    this.db.transaction((tx) => {
      for (const category of SYSTEM_CATEGORIES) {
        tx.insert(categories)
          .values({
            id: category.id,
            name: category.name,
            icon: category.icon,
            color: category.color,
            isSystem: category.isSystem,
            sortOrder: category.sortOrder,
            createdAt: now,
          })
          .onConflictDoNothing()
          .run();
      }

      for (const rule of DEFAULT_SEED_CATEGORY_RULES) {
        tx.insert(categoryRules)
          .values({
            id: rule.id,
            pattern: normalizePattern(rule.pattern),
            matchType: rule.matchType,
            categoryId: rule.categoryId,
            priority: rule.priority,
            source: rule.source,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoNothing()
          .run();
      }
    });
  }

  listCategories(): CategoryRow[] {
    return this.db
      .select()
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(categories.id))
      .all();
  }

  listRules(): CategoryRuleRow[] {
    return this.db
      .select()
      .from(categoryRules)
      .orderBy(asc(categoryRules.priority), asc(categoryRules.id))
      .all();
  }

  upsertUserRule(input: UpsertUserCategoryRuleInput): CategoryRuleRow {
    const draft = buildUserCategoryRuleDraft(
      input.counterparty,
      input.categoryId,
    );
    const now = input.nowIso ?? new Date().toISOString();

    return this.db.transaction((tx) => {
      const existing = tx
        .select()
        .from(categoryRules)
        .where(
          and(
            eq(categoryRules.pattern, draft.pattern),
            eq(categoryRules.matchType, draft.matchType),
          ),
        )
        .get();

      if (existing) {
        return tx
          .update(categoryRules)
          .set({
            categoryId: draft.categoryId,
            priority: draft.priority,
            source: draft.source,
            updatedAt: now,
          })
          .where(eq(categoryRules.id, existing.id))
          .returning()
          .get();
      }

      return tx
        .insert(categoryRules)
        .values({
          id: input.id,
          pattern: draft.pattern,
          matchType: draft.matchType,
          categoryId: draft.categoryId,
          priority: draft.priority,
          source: draft.source,
          createdAt: now,
          updatedAt: now,
        })
        .returning()
        .get();
    });
  }
}
