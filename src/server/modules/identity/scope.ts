// The scoped data layer (TEN-1, SPEC-identity §4 "T18a: design and threat model").
//
// forCompany() is the only way modules reach company-owned tables. It hands out Drizzle's own query
// builders, so modules keep Drizzle's syntax and types, with the company added at every point where
// a query could reach another company:
// - select … from: only company tables, and the company is in the WHERE
// - .where(): combined with the company on every call, because Drizzle keeps only the last one
// - inner and left joins: only company tables, with the company in the ON
// - insert: the scope sets company_id, and refuses rows that name one, upserts and insert … select
// - update: company_id can't be in SET, and the WHERE always has the company
// - delete: the WHERE always has the company
// Anything else that could reach past the company (other joins, set operators like union, raw SQL
// and subqueries in FROM, tables without company_id) throws TenantScopeError: a bug in our code,
// never a user error.
// What the scope can't see: SQL written by hand inside a sql`` template, such as a subquery. ESLint
// keeps Drizzle's QueryBuilder out of modules, and code review checks sql`` in module code.
import { and, eq, is, SQL } from 'drizzle-orm';
import {
  MySqlColumn,
  MySqlTable,
  type MySqlDeleteBase,
  type MySqlInsertBase,
  type MySqlInsertValue,
  type MySqlUpdateBase,
  type MySqlUpdateSetSource,
} from 'drizzle-orm/mysql-core';
import type { MySql2PreparedQueryHKT, MySql2QueryResultHKT } from 'drizzle-orm/mysql2';
import type { Database } from '../../db/client.ts';

/** What the scope runs queries on: the database, or a transaction on it. */
type Executor = Pick<
  Database,
  'select' | 'insert' | 'update' | 'delete' | '$count' | 'transaction'
>;

/** A table whose rows belong to one company. */
export type CompanyTable = MySqlTable & { companyId: MySqlColumn };

/** A new row for a company table, without company_id: the scope sets it. */
type CompanyInsertValue<T extends CompanyTable> = Omit<MySqlInsertValue<T>, 'companyId'>;
/** A change to a company table's rows. company_id can't change: rows never move company. */
type CompanyUpdateSet<T extends CompanyTable> = Omit<MySqlUpdateSetSource<T>, 'companyId'>;

interface ScopedInsert<T extends CompanyTable> {
  values(
    rows: CompanyInsertValue<T> | CompanyInsertValue<T>[],
  ): MySqlInsertBase<T, MySql2QueryResultHKT, MySql2PreparedQueryHKT>;
}
interface ScopedUpdate<T extends CompanyTable> {
  set(
    values: CompanyUpdateSet<T>,
  ): MySqlUpdateBase<T, MySql2QueryResultHKT, MySql2PreparedQueryHKT>;
}
type ScopedDelete<T extends CompanyTable> = MySqlDeleteBase<
  T,
  MySql2QueryResultHKT,
  MySql2PreparedQueryHKT
>;

export interface CompanyScope {
  readonly companyId: string;
  /** Drizzle's select. `from()` and joins take only company tables. */
  readonly select: Database['select'];
  insert<T extends CompanyTable>(table: T): ScopedInsert<T>;
  update<T extends CompanyTable>(table: T): ScopedUpdate<T>;
  delete<T extends CompanyTable>(table: T): ScopedDelete<T>;
  /** The number of this company's rows in `table` that match `where`. */
  count(table: CompanyTable, where?: SQL): Promise<number>;
  /** Runs `work` in a transaction, with a scope for the same company. */
  transaction<R>(work: (scope: CompanyScope) => Promise<R>): Promise<R>;
}

/** A query that would reach past the company. Always a bug in our code. */
export class TenantScopeError extends Error {
  constructor(message: string) {
    super(`${message} (TEN-1: company-owned data only goes through the company scope)`);
    this.name = 'TenantScopeError';
  }
}

type Condition = SQL | undefined;
type ConditionInput = Condition | ((fields: unknown) => Condition);

/** The company_id column of a company table, or a TenantScopeError for anything else. */
function companyColumn(source: unknown, use: string): MySqlColumn {
  if (is(source, MySqlTable)) {
    const column = (source as unknown as Record<string, unknown>).companyId;
    if (is(column, MySqlColumn) && column.name === 'company_id') return column;
  }
  throw new TenantScopeError(`${use} needs a table with company_id`);
}

/** `condition` AND the company, keeping Drizzle's function form working. */
function withCompany(condition: ConditionInput, company: SQL): ConditionInput {
  if (typeof condition === 'function') {
    return (fields: unknown) => and(company, condition(fields));
  }
  return and(company, condition);
}

function refuse(what: string): () => never {
  return () => {
    throw new TenantScopeError(`${what} isn't allowed through the company scope`);
  };
}

interface Filterable {
  where(condition: ConditionInput): unknown;
}

/** Makes every .where() on `query` keep the company, and applies it now for queries without one. */
function keepCompanyInWhere(query: Filterable, company: SQL): void {
  const where = query.where.bind(query);
  query.where = (condition: ConditionInput) => where(withCompany(condition, company));
  query.where(undefined);
}

type Join = (table: unknown, on: ConditionInput, onIndex?: unknown) => unknown;
/** Select methods the scope refuses, because each could reach past the company. */
const refusedSelectMethods = [
  // A right join keeps every row of the joined table, a cross join pairs every row, and a lateral
  // join reads a subquery.
  'rightJoin',
  'crossJoin',
  'innerJoinLateral',
  'leftJoinLateral',
  'crossJoinLateral',
  // Set operators run another query through the scope's connection, and Drizzle's QueryBuilder can
  // build one with no company in it.
  'union',
  'unionAll',
  'intersect',
  'intersectAll',
  'except',
  'exceptAll',
] as const;

type SelectQuery = Filterable & {
  innerJoin: Join;
  leftJoin: Join;
} & Record<(typeof refusedSelectMethods)[number], unknown>;

function guardSelect(query: SelectQuery, companyId: string, company: SQL): void {
  keepCompanyInWhere(query, company);
  for (const name of ['innerJoin', 'leftJoin'] as const) {
    const join = query[name].bind(query);
    query[name] = (table, on, onIndex) => {
      const joined = eq(companyColumn(table, name), companyId);
      return join(table, withCompany(on, joined), onIndex);
    };
  }
  // None of these is needed yet. If a module needs one, it gets a guarded version here first.
  for (const name of refusedSelectMethods) {
    query[name] = refuse(name);
  }
}

function scopedSelect(executor: Executor, companyId: string): Database['select'] {
  return ((fields?: Parameters<Database['select']>[0]) => {
    const builder = executor.select(fields as never) as unknown as {
      from(source: unknown, onIndex?: unknown): SelectQuery;
    };
    const from = builder.from.bind(builder);
    builder.from = (source, onIndex) => {
      const company = eq(companyColumn(source, 'select … from'), companyId);
      const query = from(source, onIndex);
      guardSelect(query, companyId, company);
      return query;
    };
    return builder;
  }) as Database['select'];
}

function hasCompanyId(row: unknown): boolean {
  return typeof row === 'object' && row !== null && Object.hasOwn(row, 'companyId');
}

function createScope(executor: Executor, companyId: string): CompanyScope {
  return {
    companyId,
    select: scopedSelect(executor, companyId),

    insert<T extends CompanyTable>(table: T): ScopedInsert<T> {
      companyColumn(table, 'insert');
      const builder = executor.insert(table);
      const values = builder.values.bind(builder) as (rows: unknown) => {
        onDuplicateKeyUpdate: unknown;
      };
      const scopedBuilder = builder as unknown as Record<string, unknown>;
      scopedBuilder.select = refuse('insert … select');
      scopedBuilder.values = (rows: unknown) => {
        const list: unknown[] = Array.isArray(rows) ? rows : [rows];
        if (list.some(hasCompanyId)) {
          throw new TenantScopeError('a new row named a company: the scope sets company_id');
        }
        const stamped = list.map((row) => ({ ...(row as object), companyId }));
        const query = values(Array.isArray(rows) ? stamped : stamped[0]);
        // ON DUPLICATE KEY UPDATE would update an existing row with the same key, whatever its
        // company. Look the row up through the scope and update it instead.
        query.onDuplicateKeyUpdate = refuse('onDuplicateKeyUpdate');
        return query;
      };
      return builder;
    },

    update<T extends CompanyTable>(table: T): ScopedUpdate<T> {
      const company = eq(companyColumn(table, 'update'), companyId);
      const builder = executor.update(table);
      const set = builder.set.bind(builder) as (values: unknown) => Filterable;
      (builder as unknown as Record<string, unknown>).set = (values: unknown) => {
        if (hasCompanyId(values)) {
          throw new TenantScopeError('an update tried to change company_id');
        }
        const query = set(values);
        keepCompanyInWhere(query, company);
        return query;
      };
      return builder;
    },

    delete(table) {
      const company = eq(companyColumn(table, 'delete'), companyId);
      const query = executor.delete(table);
      keepCompanyInWhere(query, company);
      return query;
    },

    count(table, where) {
      const company = eq(companyColumn(table, 'count'), companyId);
      return Promise.resolve(executor.$count(table, and(company, where)));
    },

    transaction(work) {
      return executor.transaction((tx) => work(createScope(tx, companyId)));
    },
  };
}

/**
 * The company scope: every query made through it only sees and changes `companyId`'s rows.
 * The company always comes from the session, checked against the workspace in the URL (T19),
 * never from the request.
 */
export function forCompany(executor: Executor, companyId: string): CompanyScope {
  if (companyId === '') throw new TenantScopeError('a company scope needs a company ID');
  return createScope(executor, companyId);
}
