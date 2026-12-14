/** @jest-environment node */

import { describe, expect, it } from '@jest/globals';
import type {
  SQLiteBindParams,
  SQLiteBindValue,
  SQLiteDatabase,
  SQLiteExecuteAsyncResult,
  SQLiteExecuteSyncResult,
  SQLiteRunResult,
  SQLiteStatement,
  SQLiteVariadicBindParams,
} from 'expo-sqlite';

declare const require: (id: string) => unknown;

type SQLInputValue = null | number | bigint | string | Uint8Array;

interface NodeSqliteColumn {
  name: string;
}

interface NodeSqliteRunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

interface NodeSqliteStatementSync {
  run(...params: SQLInputValue[]): NodeSqliteRunResult;
  all(...params: SQLInputValue[]): unknown[];
  columns(): NodeSqliteColumn[];
  setReturnArrays(enabled: boolean): void;
}

interface NodeSqliteDatabaseSync {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatementSync;
  close(): void;
}

export type NodeSqliteTestDatabase = SQLiteDatabase & {
  readonly executedPragmas: readonly string[];
  readonly executedSql: readonly string[];
};

function toNodeBindValue(value: SQLiteBindValue): SQLInputValue {
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return value;
}

function normalizePositionalArgs(args: unknown[]): SQLInputValue[] {
  if (args.length === 0) {
    return [];
  }
  const first = args[0];
  if (Array.isArray(first)) {
    return first.map((item) => toNodeBindValue(item as SQLiteBindValue));
  }
  if (
    args.length === 1 &&
    typeof first === 'object' &&
    first !== null &&
    !(first instanceof Uint8Array)
  ) {
    const named: Record<string, SQLInputValue> = {};
    for (const [k, v] of Object.entries(
      first as Record<string, SQLiteBindValue>,
    )) {
      named[k] = toNodeBindValue(v);
    }
    return [named as unknown as SQLInputValue];
  }
  return args.map((item) => toNodeBindValue(item as SQLiteBindValue));
}

function executeNodeStatement<T>(
  stmt: NodeSqliteStatementSync,
  rawMode: boolean,
  args: unknown[],
): {
  rows: T[];
  changes: number;
  lastInsertRowId: number;
} {
  const params = normalizePositionalArgs(args);
  const hasColumns = stmt.columns().length > 0;
  if (hasColumns) {
    stmt.setReturnArrays(rawMode);
    const rows = stmt.all(...params) as T[];
    return {
      rows,
      changes: 0,
      lastInsertRowId: 0,
    };
  }
  const result = stmt.run(...params);
  return {
    rows: [],
    changes: Number(result.changes),
    lastInsertRowId: Number(result.lastInsertRowid),
  };
}

function createSyncResult<T>(
  rows: T[],
  changes: number,
  lastInsertRowId: number,
): SQLiteExecuteSyncResult<T> {
  let cursor = 0;
  const iterator: SQLiteExecuteSyncResult<T> = {
    lastInsertRowId,
    changes,
    getFirstSync(): T | null {
      return rows[0] ?? null;
    },
    getAllSync(): T[] {
      return rows;
    },
    resetSync(): void {
      cursor = 0;
    },
    next(): IteratorResult<T> {
      if (cursor < rows.length) {
        const value = rows[cursor] as T;
        cursor += 1;
        return { value, done: false };
      }
      return { value: undefined, done: true };
    },
    [Symbol.iterator](): IterableIterator<T> {
      return iterator;
    },
  };
  return iterator;
}

function createAsyncResult<T>(
  rows: T[],
  changes: number,
  lastInsertRowId: number,
): SQLiteExecuteAsyncResult<T> {
  let cursor = 0;
  const iterator: SQLiteExecuteAsyncResult<T> = {
    lastInsertRowId,
    changes,
    async getFirstAsync(): Promise<T | null> {
      return rows[0] ?? null;
    },
    async getAllAsync(): Promise<T[]> {
      return rows;
    },
    async resetAsync(): Promise<void> {
      cursor = 0;
    },
    async next(): Promise<IteratorResult<T>> {
      if (cursor < rows.length) {
        const value = rows[cursor] as T;
        cursor += 1;
        return { value, done: false };
      }
      return { value: undefined, done: true };
    },
    [Symbol.asyncIterator](): AsyncIterableIterator<T> {
      return iterator;
    },
  };
  return iterator;
}

export function createNodeSqliteTestDatabase(
  location = ':memory:',
): NodeSqliteTestDatabase {
  const { DatabaseSync } = require('node:sqlite') as {
    DatabaseSync: new (path: string) => NodeSqliteDatabaseSync;
  };
  const native = new DatabaseSync(location);
  const executedPragmas: string[] = [];
  const executedSql: string[] = [];
  let inTransaction = false;
  let closed = false;

  const recordSql = (source: string): void => {
    const trimmed = source.trim();
    executedSql.push(trimmed);
    for (const statement of trimmed.split(';')) {
      const s = statement.trim();
      if (/^PRAGMA\b/i.test(s)) {
        executedPragmas.push(`${s};`);
      }
    }
  };

  const prepareSync = (source: string): SQLiteStatement => {
    recordSql(source);
    const stmt = native.prepare(source);
    const wrapped = {
      executeSync<T>(
        paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
        ...rest: SQLiteVariadicBindParams
      ): SQLiteExecuteSyncResult<T> {
        const args =
          paramsOrFirst === undefined ? [] : [paramsOrFirst, ...rest];
        const { rows, changes, lastInsertRowId } = executeNodeStatement<T>(
          stmt,
          false,
          args,
        );
        return createSyncResult(rows, changes, lastInsertRowId);
      },
      executeForRawResultSync<T extends object>(
        paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
        ...rest: SQLiteVariadicBindParams
      ): SQLiteExecuteSyncResult<T[keyof T][]> {
        const args =
          paramsOrFirst === undefined ? [] : [paramsOrFirst, ...rest];
        const { rows, changes, lastInsertRowId } = executeNodeStatement<
          T[keyof T][]
        >(stmt, true, args);
        return createSyncResult(rows, changes, lastInsertRowId);
      },
      async executeAsync<T>(
        paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
        ...rest: SQLiteVariadicBindParams
      ): Promise<SQLiteExecuteAsyncResult<T>> {
        const args =
          paramsOrFirst === undefined ? [] : [paramsOrFirst, ...rest];
        const { rows, changes, lastInsertRowId } = executeNodeStatement<T>(
          stmt,
          false,
          args,
        );
        return createAsyncResult(rows, changes, lastInsertRowId);
      },
      async executeForRawResultAsync<T extends object>(
        paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
        ...rest: SQLiteVariadicBindParams
      ): Promise<SQLiteExecuteAsyncResult<T[keyof T][]>> {
        const args =
          paramsOrFirst === undefined ? [] : [paramsOrFirst, ...rest];
        const { rows, changes, lastInsertRowId } = executeNodeStatement<
          T[keyof T][]
        >(stmt, true, args);
        return createAsyncResult(rows, changes, lastInsertRowId);
      },
      getColumnNamesSync(): string[] {
        return stmt.columns().map((col) => col.name);
      },
      async getColumnNamesAsync(): Promise<string[]> {
        return stmt.columns().map((col) => col.name);
      },
      finalizeSync(): void {
        // node:sqlite finalizes statements on GC; no-op for Expo compatibility
      },
      async finalizeAsync(): Promise<void> {
        // node:sqlite finalizes statements on GC; no-op for Expo compatibility
      },
    };
    return wrapped as unknown as SQLiteStatement;
  };

  const execSync = (source: string): void => {
    recordSql(source);
    native.exec(source);
  };

  const executeWithArgs = <T>(
    stmt: SQLiteStatement,
    paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
    ...rest: SQLiteVariadicBindParams
  ): SQLiteExecuteSyncResult<T> => {
    if (paramsOrFirst === undefined && rest.length === 0) {
      return stmt.executeSync<T>();
    }
    if (rest.length === 0) {
      return stmt.executeSync<T>(paramsOrFirst as SQLiteBindParams);
    }
    return stmt.executeSync<T>(paramsOrFirst as SQLiteBindValue, ...rest);
  };

  const runSync = (
    source: string,
    paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
    ...rest: SQLiteVariadicBindParams
  ): SQLiteRunResult => {
    const stmt = prepareSync(source);
    const res = executeWithArgs(stmt, paramsOrFirst, ...rest);
    return {
      changes: res.changes,
      lastInsertRowId: res.lastInsertRowId,
    };
  };

  const getFirstSync = <T>(
    source: string,
    paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
    ...rest: SQLiteVariadicBindParams
  ): T | null => {
    const stmt = prepareSync(source);
    return executeWithArgs<T>(stmt, paramsOrFirst, ...rest).getFirstSync();
  };

  const getAllSync = <T>(
    source: string,
    paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
    ...rest: SQLiteVariadicBindParams
  ): T[] => {
    const stmt = prepareSync(source);
    return executeWithArgs<T>(stmt, paramsOrFirst, ...rest).getAllSync();
  };

  const withTransactionSync = (task: () => void): void => {
    execSync('BEGIN');
    inTransaction = true;
    try {
      task();
      execSync('COMMIT');
      inTransaction = false;
    } catch (error) {
      try {
        execSync('ROLLBACK');
      } finally {
        inTransaction = false;
      }
      throw error;
    }
  };

  const adapter = {
    databasePath: location,
    options: {},
    nativeDatabase: {} as SQLiteDatabase['nativeDatabase'],
    executedPragmas,
    executedSql,
    isInTransactionSync: () => inTransaction,
    isInTransactionAsync: async () => inTransaction,
    execSync,
    runSync,
    prepareSync,
    getFirstSync,
    getAllSync,
    getEachSync<T>(
      source: string,
      paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
      ...rest: SQLiteVariadicBindParams
    ): IterableIterator<T> {
      const stmt = prepareSync(source);
      return executeWithArgs<T>(stmt, paramsOrFirst, ...rest);
    },
    withTransactionSync,
    closeSync(): void {
      if (!closed) {
        closed = true;
        native.close();
      }
    },
    async execAsync(source: string): Promise<void> {
      execSync(source);
    },
    async runAsync(
      source: string,
      paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
      ...rest: SQLiteVariadicBindParams
    ): Promise<SQLiteRunResult> {
      return runSync(source, paramsOrFirst as SQLiteBindParams, ...rest);
    },
    async prepareAsync(source: string): Promise<SQLiteStatement> {
      return prepareSync(source);
    },
    async getFirstAsync<T>(
      source: string,
      paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
      ...rest: SQLiteVariadicBindParams
    ): Promise<T | null> {
      return getFirstSync<T>(
        source,
        paramsOrFirst as SQLiteBindParams,
        ...rest,
      );
    },
    async getAllAsync<T>(
      source: string,
      paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
      ...rest: SQLiteVariadicBindParams
    ): Promise<T[]> {
      return getAllSync<T>(source, paramsOrFirst as SQLiteBindParams, ...rest);
    },
    async *getEachAsync<T>(
      source: string,
      paramsOrFirst?: SQLiteBindParams | SQLiteBindValue,
      ...rest: SQLiteVariadicBindParams
    ): AsyncIterableIterator<T> {
      const rows = getAllSync<T>(
        source,
        paramsOrFirst as SQLiteBindParams,
        ...rest,
      );
      for (const row of rows) {
        yield row;
      }
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      execSync('BEGIN');
      inTransaction = true;
      try {
        await task();
        execSync('COMMIT');
        inTransaction = false;
      } catch (error) {
        try {
          execSync('ROLLBACK');
        } finally {
          inTransaction = false;
        }
        throw error;
      }
    },
    async closeAsync(): Promise<void> {
      if (!closed) {
        closed = true;
        native.close();
      }
    },
  };

  return adapter as unknown as NodeSqliteTestDatabase;
}

if (
  typeof expect === 'function' &&
  typeof expect.getState === 'function' &&
  expect.getState().testPath?.endsWith('nodeSqliteAdapter.ts')
) {
  describe('nodeSqliteAdapter helper', () => {
    it('executes basic queries via node:sqlite', () => {
      const db = createNodeSqliteTestDatabase();
      try {
        db.execSync('CREATE TABLE sample (id TEXT PRIMARY KEY);');
        db.runSync('INSERT INTO sample (id) VALUES (?);', ['row_1']);
        const row = db.getFirstSync<{ id: string }>(
          'SELECT id FROM sample WHERE id = ?;',
          ['row_1'],
        );
        expect(row?.id).toBe('row_1');
      } finally {
        db.closeSync();
      }
    });
  });
}
