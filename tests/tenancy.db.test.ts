// The TEN-1 sweep (security_Rules.md §3, SPEC-identity §4). It grows with every module:
// - every company-owned table in the schema is found here by itself, and swept with the seed's two
//   companies: company A's scope tries to read, list, count, change and delete company B's rows, by
//   ID and by filter, and to write rows for B
// - every table without company_id must be listed in COMPLIANCE.md §2
// - IDs are random UUIDs, never counters
// - every route is checked: a route under /api/c/:workspace/ needs a sweep entry below, and a
//   non-public route outside it must be listed as account-level, with the reason
// The per-route checks (404 with no B data, and A's session refused on B's workspace) start with the
// first company routes, after sign-in (T19).
import { readFileSync } from 'node:fs';
import { and, eq, getTableColumns, getTableName, inArray, is, sql } from 'drizzle-orm';
import { getTableConfig, MySqlColumn, MySqlTable } from 'drizzle-orm/mysql-core';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/server/app.ts';
import { loadConfig } from '../src/server/config/env.ts';
import { createDatabase, type DatabaseHandle } from '../src/server/db/client.ts';
import * as schema from '../src/server/db/schema/index.ts';
import { memoryMailer } from '../src/server/mail/mailer.ts';
import {
  forCompany,
  TenantScopeError,
  type CompanyScope,
  type CompanyTable,
} from '../src/server/modules/identity/scope.ts';
import { demoCompanies, seedDemoCompanies } from '../src/server/modules/identity/seed.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from './setup/db.ts';

// The schema also exports value lists (roles, countries…), so only the tables are kept.
const allTables = Object.values(schema as Record<string, unknown>).filter(
  (value): value is MySqlTable => is(value, MySqlTable),
);
const isCompanyTable = (table: MySqlTable): table is CompanyTable =>
  is(getTableColumns(table).companyId, MySqlColumn);
const companyTables = allTables.filter(isCompanyTable);

/**
 * For each company-owned table, a change the sweep tries to make to company B's rows through
 * company A's scope. A new table with company_id fails the sweep until it's added here, and until
 * the seed gives it rows in both companies.
 */
const attemptedChanges: Record<string, Record<string, unknown>> = {
  memberships: { status: 'disabled' },
};

describe('the schema', () => {
  it('has company-owned tables to sweep', () => {
    expect(companyTables.map((table) => getTableName(table))).toContain('memberships');
  });

  it('has a sweep entry for every company-owned table, and none left over', () => {
    expect(companyTables.map((table) => getTableName(table)).sort()).toEqual(
      Object.keys(attemptedChanges).sort(),
    );
  });

  it('lists every table without company_id in COMPLIANCE.md §2, and nothing else', () => {
    const compliance = readFileSync(new URL('../COMPLIANCE.md', import.meta.url), 'utf8');
    const section = compliance.split('## 2. Tables without `company_id`')[1]?.split('\n## ')[0];
    expect(section).toBeDefined();
    const listed = new Set(
      (section ?? '')
        .split('\n')
        .filter((line) => line.startsWith('| `'))
        .flatMap((line) => [...(line.split('|')[1] ?? '').matchAll(/`([a-z_]+)`/g)])
        .map((match) => match[1]),
    );
    listed.delete('__drizzle_migrations'); // Drizzle's own table, not in our schema
    const withoutCompany = allTables
      .filter((table) => !isCompanyTable(table))
      .map((table) => getTableName(table));
    expect([...listed].sort()).toEqual(withoutCompany.sort());
  });

  it('uses random UUIDs for IDs, never counters', () => {
    for (const table of allTables) {
      const { columns } = getTableConfig(table);
      for (const column of columns) {
        expect(column, `${getTableName(table)}.${column.name}`).not.toMatchObject({
          autoIncrement: true,
        });
      }
      const id = columns.find((column) => column.name === 'id');
      if (isCompanyTable(table)) expect(id, getTableName(table)).toBeDefined();
      if (id) {
        expect(id.primary, `${getTableName(table)}.id is the primary key`).toBe(true);
        expect(id.getSQLType(), `${getTableName(table)}.id`).toBe('varchar(36)');
      }
    }
  });
});

describe('cross-company sweep (TEN-1)', () => {
  let handle: DatabaseHandle;
  let companyA: string;
  let companyB: string;
  let scopeA: CompanyScope;

  beforeAll(async () => {
    await truncateAllTables(testMigrateLogin());
    handle = createDatabase(testAppLogin());
    await seedDemoCompanies(handle.db, new Date('2026-12-09T09:00:00.000Z'));
    const [first, second] = demoCompanies;
    const slugs = [first?.slug ?? '', second?.slug ?? ''];
    const rows = await handle.db
      .select({ id: schema.companies.id, slug: schema.companies.slug })
      .from(schema.companies)
      .where(inArray(schema.companies.slug, slugs));
    companyA = rows.find((row) => row.slug === slugs[0])?.id ?? '';
    companyB = rows.find((row) => row.slug === slugs[1])?.id ?? '';
    scopeA = forCompany(handle.db, companyA);
  });

  afterAll(async () => {
    await truncateAllTables(testMigrateLogin());
    await handle.close();
  });

  /** Every row of `table` in company B, straight from the database. */
  async function rowsOfB(table: CompanyTable): Promise<Record<string, unknown>[]> {
    const id = getTableColumns(table).id as MySqlColumn;
    return handle.db.select().from(table).where(eq(table.companyId, companyB)).orderBy(id);
  }

  async function idsOf(table: CompanyTable, companyId: string): Promise<string[]> {
    const id = getTableColumns(table).id as MySqlColumn;
    const rows = await handle.db.select({ id }).from(table).where(eq(table.companyId, companyId));
    return rows.map((row) => String(row.id));
  }

  describe.each(companyTables.map((table) => [getTableName(table), table] as const))(
    '%s',
    (name, table) => {
      const id = () => getTableColumns(table).id as MySqlColumn;

      it('has seed rows in both companies', async () => {
        expect((await idsOf(table, companyA)).length).toBeGreaterThan(0);
        expect((await idsOf(table, companyB)).length).toBeGreaterThan(0);
      });

      it('lists only company A’s rows', async () => {
        const rows = (await scopeA.select().from(table)) as Record<string, unknown>[];
        expect(rows.map((row) => row.id).sort()).toEqual((await idsOf(table, companyA)).sort());
        expect(rows.every((row) => row.companyId === companyA)).toBe(true);
      });

      it('reads none of B’s rows by ID', async () => {
        const bIds = await idsOf(table, companyB);
        expect(await scopeA.select().from(table).where(inArray(id(), bIds))).toEqual([]);
      });

      it('reads none of B’s rows by filter', async () => {
        expect(await scopeA.select().from(table).where(eq(table.companyId, companyB))).toEqual([]);
        expect(
          await scopeA
            .select()
            .from(table)
            .where(and(eq(table.companyId, companyB), sql`1 = 1`)),
        ).toEqual([]);
      });

      it('counts none of B’s rows', async () => {
        expect(await scopeA.count(table)).toBe((await idsOf(table, companyA)).length);
        expect(await scopeA.count(table, eq(table.companyId, companyB))).toBe(0);
        expect(await scopeA.count(table, inArray(id(), await idsOf(table, companyB)))).toBe(0);
      });

      it('changes none of B’s rows, by ID or by filter', async () => {
        const before = await rowsOfB(table);
        const change = attemptedChanges[name] as never;
        const [byId] = await scopeA
          .update(table)
          .set(change)
          .where(inArray(id(), await idsOf(table, companyB)));
        const [byFilter] = await scopeA
          .update(table)
          .set(change)
          .where(eq(table.companyId, companyB));
        expect([byId.affectedRows, byFilter.affectedRows]).toEqual([0, 0]);
        expect(await rowsOfB(table)).toEqual(before);
      });

      it('deletes none of B’s rows, by ID or by filter', async () => {
        const before = await rowsOfB(table);
        const [byId] = await scopeA
          .delete(table)
          .where(inArray(id(), await idsOf(table, companyB)));
        const [byFilter] = await scopeA.delete(table).where(eq(table.companyId, companyB));
        expect([byId.affectedRows, byFilter.affectedRows]).toEqual([0, 0]);
        expect(await rowsOfB(table)).toEqual(before);
      });

      it('can’t write a row for B or move a row to B', async () => {
        const before = await rowsOfB(table);
        expect(() => scopeA.insert(table).values({ companyId: companyB })).toThrow(
          TenantScopeError,
        );
        expect(() => scopeA.update(table).set({ companyId: companyB } as never)).toThrow(
          TenantScopeError,
        );
        expect(await rowsOfB(table)).toEqual(before);
      });
    },
  );
});

describe('routes', () => {
  const workspacePrefix = '/api/c/:workspace/';

  /**
   * Routes under /api/c/:workspace/, each with the cross-company checks it gets: by ID, by filter
   * and with B's workspace in the URL. Empty until the first company routes, after sign-in (T19).
   */
  const companyRouteSweeps: Record<string, never> = {};

  /** Non-public routes outside the workspace path, with why they hold no company data. */
  const accountRoutes: Record<string, string> = {};

  let handle: DatabaseHandle;
  let app: FastifyInstance;

  beforeAll(async () => {
    handle = createDatabase(testAppLogin());
    app = await buildApp(loadConfig({ NODE_ENV: 'test' }), {
      identity: { db: handle.db, mailer: memoryMailer() },
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await handle.close();
  });

  const key = (route: { methods: string[]; url: string }) =>
    `${route.methods.join(',')} ${route.url}`;

  it('sees every route, the identity routes included', () => {
    const urls = app.routeInventory.map((route) => route.url);
    expect(urls).toContain('/api/health');
    expect(urls).toContain('/api/signup');
  });

  it('has a sweep entry for every route under the workspace path', () => {
    const missing = app.routeInventory
      .filter((route) => route.url.startsWith(workspacePrefix))
      .map(key)
      .filter((route) => !(route in companyRouteSweeps));
    expect(missing).toEqual([]);
  });

  it('puts every other non-public route on the account-level list, with a reason', () => {
    const unexplained = app.routeInventory
      .filter((route) => !route.url.startsWith(workspacePrefix) && route.access !== 'public')
      .map(key)
      .filter((route) => !(route in accountRoutes));
    expect(unexplained).toEqual([]);
  });
});
