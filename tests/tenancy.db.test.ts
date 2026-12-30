// The TEN-1 sweep (security_Rules.md §3, SPEC-identity §4). It grows with every module:
// - every company-owned table in the schema is found here by itself, and swept with the seed's two
//   companies: company A's scope tries to read, list, count, change and delete company B's rows, by
//   ID and by filter, and to write rows for B
// - every table without company_id must be listed in COMPLIANCE.md §2
// - IDs are random UUIDs, never counters
// - every route is checked: a route under /api/c/:workspace/ needs a sweep entry below, which signs
//   in as company A and tries the route on company B, and a non-public route outside it must be
//   listed as account-level, with the reason
// - every route that needs a session refuses one without 2FA (ADM-2, AUTH-4), and only the listed
//   setup routes are open before it (T20)
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, getTableColumns, getTableName, inArray, is, sql } from 'drizzle-orm';
import { getTableConfig, MySqlColumn, MySqlTable } from 'drizzle-orm/mysql-core';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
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
import { seedDemoAppointments } from '../src/server/modules/calendar/seed.ts';
import { seedDemoCustomers, seedDemoNotes } from '../src/server/modules/customers/seed.ts';
import { createReceipts } from '../src/server/modules/finance/receipts.ts';
import { seedDemoExpenses } from '../src/server/modules/finance/seed.ts';
import { seedDemoDetails } from '../src/server/modules/company/seed.ts';
import { companyTransaction } from '../src/server/modules/identity/company-record.ts';
import { contactsInCompany } from '../src/server/modules/identity/members.ts';
import { hashPassword } from '../src/server/modules/identity/passwords.ts';
import { demoCompanies, seedDemoCompanies } from '../src/server/modules/identity/seed.ts';
import { seedDemoInvoices } from '../src/server/modules/sales/seed-invoices.ts';
import { seedDemoQuotes } from '../src/server/modules/sales/seed.ts';
import {
  seedDemoAdjustments,
  seedDemoLeave,
  seedDemoProfiles,
} from '../src/server/modules/staff/seed.ts';
import { createFieldCipher } from '../src/server/security/field-crypto.ts';
import type { Reports } from '../src/shared/insights/reports.ts';
import { makePdf } from './fixtures/pdfs.ts';
import { csrfHeaders } from './setup/csrf.ts';
import {
  seedDemoComments,
  seedDemoProjects,
  seedDemoTasks,
} from '../src/server/modules/tasks/seed.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from './setup/db.ts';
import { totpCode } from './setup/totp.ts';
import { giveTwoFactor } from './setup/two-factor.ts';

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
  appointment_people: { appointmentId: 'changed by the sweep' },
  appointments: { title: 'changed by the sweep' },
  company_profiles: { city: 'changed by the sweep' },
  customer_notes: { body: 'changed by the sweep' },
  customer_tags: { tag: 'changed by the sweep' },
  customers: { name: 'changed by the sweep' },
  document_counters: { last: 99 },
  expenses: { supplier: 'changed by the sweep' },
  invitations: { role: 'owner' },
  invoice_lines: { description: 'changed by the sweep' },
  invoices: { reference: 'changed by the sweep' },
  leave_adjustments: { halfDays: 99 },
  leave_requests: { status: 'cancelled' },
  memberships: { status: 'disabled' },
  notifications: { count: 99 },
  project_members: { projectId: 'changed by the sweep' },
  projects: { name: 'changed by the sweep' },
  quote_lines: { description: 'changed by the sweep' },
  quotes: { reference: 'changed by the sweep' },
  security_events: { outcome: 'changed by the sweep' },
  sessions: { userAgent: 'changed by the sweep' },
  staff_profiles: { position: 'changed by the sweep' },
  task_comments: { body: 'changed by the sweep' },
  tasks: { title: 'changed by the sweep' },
};

/**
 * Rows for company tables the seed can't fill, given a company and one of its members. Sessions only
 * exist once someone signs in, so the sweep makes one per company.
 */
const sweepRows: Record<string, (companyId: string, userId: string, at: Date) => object> = {
  invitations: (companyId, userId, at) => ({
    id: randomUUID(),
    companyId,
    email: `invited-${randomBytes(4).toString('hex')}@example.com`,
    role: 'employee',
    tokenHash: randomBytes(32).toString('hex'),
    invitedBy: userId,
    language: 'en',
    expiresAt: new Date(at.getTime() + 7 * 24 * 60 * 60_000),
    createdAt: at,
  }),
  // The seed sends no notifications, so the sweep stores one per company (T26).
  notifications: (companyId, userId, at) => ({
    id: randomUUID(),
    companyId,
    userId,
    type: 'member.joined',
    subjectKind: 'member',
    subjectId: randomUUID(),
    actorUserId: userId,
    count: 1,
    params: { role: 'employee' },
    createdAt: at,
    updatedAt: at,
    readAt: null,
  }),
  // The seed logs no events, so the sweep stores one per company (T24).
  security_events: (companyId, userId, at) => ({
    id: randomUUID(),
    createdAt: at,
    event: 'role_changed',
    outcome: 'succeeded',
    companyId,
    userId,
    targetUserId: userId,
    ip: '192.0.2.10',
    userAgent: 'the sweep',
    requestId: randomUUID(),
    method: 'PATCH',
    path: '/api/c/sweep/members',
    details: { from: 'employee', to: 'manager' },
  }),
  sessions: (companyId, userId, at) => ({
    id: randomUUID(),
    token: randomBytes(16).toString('hex'),
    userId,
    companyId,
    expiresAt: new Date(at.getTime() + 60 * 60_000),
    lastSeenAt: at,
    createdAt: at,
    updatedAt: at,
  }),
};

/** Company A and B in the sweeps: the seed's Swedish and German companies. */
const [seedA, seedB] = demoCompanies;
if (seedA === undefined || seedB === undefined) throw new Error('the seed needs two companies');
const ownerOf = (company: typeof seedA) => company.people.find((p) => p.role === 'owner');
/** An Employee of A: the sweeps sign in as them in A and try B. Nobody is in both (T23a). */
const memberOfA = seedA.people.find((p) => p.role === 'employee');

/** The app's settings. The seed seals VAT IDs and leave with the same key, so the app can open them. */
/** Company A's export makes the PDFs of its quotes and invoices here (T44). */
const storageDir = mkdtempSync(join(tmpdir(), 'erp-tenancy-'));
const config = loadConfig({
  NODE_ENV: 'test',
  APP_ORIGIN: 'https://erp.example.com',
  STORAGE_DIR: storageDir,
});

/** The seed's customers, notes, work details, leave, projects, tasks, quotes, appointments and so on. */
async function seedCompanyData(handle: DatabaseHandle, at: Date): Promise<void> {
  for (const { id, slug, name, country } of await handle.db.select().from(schema.companies)) {
    const scope = forCompany(handle.db, id);
    const created = await seedDemoCustomers(scope, createFieldCipher(config.dataKey), slug, at);
    if (created === 0) throw new Error(`no demo customers for ${slug}`);
    if ((await seedDemoNotes(scope, slug)) === 0) throw new Error(`no demo notes for ${slug}`);
    const contacts = (ids: readonly string[]) => contactsInCompany(scope, handle.db, ids);
    const profiles = await seedDemoProfiles(scope, contacts, slug, at);
    if (profiles === 0) throw new Error(`no demo work details for ${slug}`);
    const leave = await seedDemoLeave(scope, createFieldCipher(config.dataKey), contacts, slug, at);
    if (leave === 0) throw new Error(`no demo leave for ${slug}`);
    const adjusted = await seedDemoAdjustments(scope, contacts, slug, at);
    if (adjusted === 0) throw new Error(`no demo adjustments for ${slug}`);
    const projects = await seedDemoProjects(scope, contacts, slug, at);
    if (projects === 0) throw new Error(`no demo projects for ${slug}`);
    const tasks = await seedDemoTasks(scope, contacts, slug, at);
    if (tasks === 0) throw new Error(`no demo tasks for ${slug}`);
    const comments = await seedDemoComments(scope, contacts, slug);
    if (comments === 0) throw new Error(`no demo comments for ${slug}`);
    const booked = await seedDemoAppointments(scope, contacts, slug, at);
    if (booked === 0) throw new Error(`no demo appointments for ${slug}`);
    const sources = {
      cipher: createFieldCipher(config.dataKey),
      transaction: companyTransaction(handle.db),
      contacts,
    };
    if (!(await seedDemoDetails(id, sources.transaction, sources.cipher, slug, at))) {
      throw new Error(`no demo details for ${slug}`);
    }
    const quotes = await seedDemoQuotes(scope, sources, { name, country }, slug, at);
    if (quotes === 0) throw new Error(`no demo quotes for ${slug}`);
    const invoices = await seedDemoInvoices(scope, sources, { name, country }, slug, at);
    if (invoices === 0) throw new Error(`no demo invoices for ${slug}`);
    const receipts = createReceipts({ cipher: sources.cipher, storageDir });
    const spent = await seedDemoExpenses(scope, { contacts, receipts }, slug, at);
    if (spent === 0) throw new Error(`no demo expenses for ${slug}`);
  }
}

describe('the schema', () => {
  it('gives each account one company: memberships.user_id alone is a unique key (T23a)', () => {
    const { indexes } = getTableConfig(schema.memberships);
    const uniqueKeys = indexes
      .filter((index) => index.config.unique)
      .map((index) => index.config.columns.map((column) => (column as MySqlColumn).name));
    expect(uniqueKeys).toContainEqual(['user_id']);
  });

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
    await seedCompanyData(handle, new Date('2026-12-09T09:00:00.000Z'));
    const [first, second] = demoCompanies;
    const slugs = [first?.slug ?? '', second?.slug ?? ''];
    const rows = await handle.db
      .select({ id: schema.companies.id, slug: schema.companies.slug })
      .from(schema.companies)
      .where(inArray(schema.companies.slug, slugs));
    companyA = rows.find((row) => row.slug === slugs[0])?.id ?? '';
    companyB = rows.find((row) => row.slug === slugs[1])?.id ?? '';
    scopeA = forCompany(handle.db, companyA);
    const at = new Date('2026-12-09T09:00:00.000Z');
    for (const companyId of [companyA, companyB]) {
      const [member] = await handle.db
        .select({ userId: schema.memberships.userId })
        .from(schema.memberships)
        .where(eq(schema.memberships.companyId, companyId))
        .limit(1);
      for (const [name, row] of Object.entries(sweepRows)) {
        const table = companyTables.find((t) => getTableName(t) === name);
        if (table === undefined || member === undefined)
          throw new Error(`no sweep rows for ${name}`);
        await handle.db.insert(table).values(row(companyId, member.userId, at) as never);
      }
    }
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

// Each route takes several requests and sign-ins, which took longer than the usual 5 s once on a slow
// machine at GitHub.
describe('routes', { timeout: 30_000 }, () => {
  const workspacePrefix = '/api/c/:workspace/';
  const password = 'sweep-password-for-everyone-1';

  interface Company {
    id: string;
    slug: string;
    name: string;
  }

  /** What a route sweep can do: requests as a browser would make them, and B's rows. */
  interface Sweep {
    a: Company;
    b: Company;
    request(
      method: 'GET' | 'HEAD' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
      url: string,
      /** `contentType` for a payload that's a file. */
      options?: { cookie?: string; payload?: object; contentType?: string },
    ): Promise<LightMyRequestResponse>;
    /**
     * Signs in through the app, as a browser would, and returns the session cookie. For someone
     * with 2FA on, it sends the code too.
     */
    signIn(workspace: string, email: string): Promise<string>;
    /** Gives someone 2FA, once, and returns the key their authenticator app would hold. */
    withTwoFactor(email: string): Promise<string>;
    /** Fails if the response shows anything of company B's: its name, people, customers or IDs. */
    expectNoDataOfB(res: LightMyRequestResponse): Promise<void>;
    sessionsOf(companyId: string): Promise<unknown[]>;
    /** A's Owner, signed in with a code and re-authenticated, so every Owner action is open (T21). */
    ownerOfA(): Promise<string>;
    invitationsOf(companyId: string): Promise<(typeof schema.invitations.$inferSelect)[]>;
    membershipsOf(companyId: string): Promise<(typeof schema.memberships.$inferSelect)[]>;
    /** B's people (nobody is in both companies, T23a). */
    peopleOfB: readonly { id: string; email: string }[];
    /** A person's 2FA row, if they have one. */
    twoFactorOf(userId: string): Promise<(typeof schema.twoFactors.$inferSelect)[]>;
    /** A's Employee, signed in to A with a code: a session for the routes everyone may use. */
    employeeOfA(): Promise<string>;
    notificationsOf(companyId: string): Promise<(typeof schema.notifications.$inferSelect)[]>;
    /** A company's profile row and its own row in `companies` (T27). */
    profileOf(companyId: string): Promise<unknown[]>;
    /** A company's customers, oldest first, and all their tags (T32) and notes (T33). */
    customersOf(companyId: string): Promise<{
      customers: (typeof schema.customers.$inferSelect)[];
      tags: (typeof schema.customerTags.$inferSelect)[];
      notes: (typeof schema.customerNotes.$inferSelect)[];
    }>;
    /** A company's work details, by person (T34). */
    staffOf(companyId: string): Promise<(typeof schema.staffProfiles.$inferSelect)[]>;
    /** A company's leave (T35). */
    leaveOf(companyId: string): Promise<(typeof schema.leaveRequests.$inferSelect)[]>;
    /** The leave adjustments of a company's people (T36). */
    adjustmentsOf(companyId: string): Promise<(typeof schema.leaveAdjustments.$inferSelect)[]>;
    projectsOf(companyId: string): Promise<{
      projects: (typeof schema.projects.$inferSelect)[];
      members: (typeof schema.projectMembers.$inferSelect)[];
    }>;
    tasksOf(companyId: string): Promise<(typeof schema.tasks.$inferSelect)[]>;
    /** The comments on a company's tasks (T41). */
    commentsOf(companyId: string): Promise<(typeof schema.taskComments.$inferSelect)[]>;
    /** A company's appointments and who is on them (T47). */
    appointmentsOf(companyId: string): Promise<{
      appointments: (typeof schema.appointments.$inferSelect)[];
      people: (typeof schema.appointmentPeople.$inferSelect)[];
    }>;
    /** A company's expenses (T50). */
    expensesOf(companyId: string): Promise<(typeof schema.expenses.$inferSelect)[]>;
    /** A company's quotes, their lines and the last numbers given (T42). */
    quotesOf(companyId: string): Promise<{
      quotes: (typeof schema.quotes.$inferSelect)[];
      lines: (typeof schema.quoteLines.$inferSelect)[];
      counters: (typeof schema.documentCounters.$inferSelect)[];
    }>;
    /** Its invoices (T43), as `quotesOf`. */
    invoicesOf(companyId: string): Promise<{
      invoices: (typeof schema.invoices.$inferSelect)[];
      lines: (typeof schema.invoiceLines.$inferSelect)[];
      counters: (typeof schema.documentCounters.$inferSelect)[];
    }>;
  }

  /**
   * Routes under /api/c/:workspace/, each with the cross-company checks it gets: by ID, by filter
   * and with B's workspace in the URL, signed in as company A.
   */
  const companyRouteSweeps: Record<string, (t: Sweep) => Promise<void>> = {
    // A's owner, with her right password, can't sign in to B.
    'POST /api/c/:workspace/session': async (t) => {
      const before = await t.sessionsOf(t.b.id);
      const res = await t.request('POST', `/api/c/${t.b.slug}/session`, {
        payload: { email: ownerOf(seedA)?.email, password, language: 'en' },
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect(await t.sessionsOf(t.b.id)).toEqual(before);
    },
    // A session from A is refused on B's workspace.
    'GET /api/c/:workspace/session': async (t) => {
      const cookie = await t.signIn(t.a.slug, memberOfA?.email ?? '');
      const res = await t.request('GET', `/api/c/${t.b.slug}/session`, { cookie });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect((await t.request('GET', `/api/c/${t.a.slug}/session`, { cookie })).statusCode).toBe(
        200,
      );
    },
    // Fastify answers HEAD for every GET: the same check, with no body at all.
    'HEAD /api/c/:workspace/session': async (t) => {
      const cookie = await t.signIn(t.a.slug, memberOfA?.email ?? '');
      const res = await t.request('HEAD', `/api/c/${t.b.slug}/session`, { cookie });
      expect(res.statusCode).toBe(401);
      expect(res.body).toBe('');
    },
    // Logging out on B's workspace with A's session ends neither A's session nor B's.
    'DELETE /api/c/:workspace/session': async (t) => {
      const cookieB = await t.signIn(t.b.slug, ownerOf(seedB)?.email ?? '');
      const cookieA = await t.signIn(t.a.slug, ownerOf(seedA)?.email ?? '');
      const res = await t.request('DELETE', `/api/c/${t.b.slug}/session`, { cookie: cookieA });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect(
        (await t.request('GET', `/api/c/${t.b.slug}/session`, { cookie: cookieB })).statusCode,
      ).toBe(200);
      expect(
        (await t.request('GET', `/api/c/${t.a.slug}/session`, { cookie: cookieA })).statusCode,
      ).toBe(200);
    },
    // A's owner, password right on A, sends the right code to B's step: no session for B (T20).
    'POST /api/c/:workspace/session/2fa': async (t) => {
      const email = ownerOf(seedA)?.email ?? '';
      const secret = await t.withTwoFactor(email);
      const password_ = await t.request('POST', `/api/c/${t.a.slug}/session`, {
        payload: { email, password, language: 'en' },
      });
      const step = [password_.headers['set-cookie'] ?? []]
        .flat()
        .find((c) => c.startsWith('erp_2fa='))
        ?.split(';')[0];
      expect(step).toBeDefined();
      const before = await t.sessionsOf(t.b.id);
      const res = await t.request('POST', `/api/c/${t.b.slug}/session/2fa`, {
        cookie: step,
        payload: { method: 'totp', code: totpCode(secret) },
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect(await t.sessionsOf(t.b.id)).toEqual(before);
    },
    // Setting 2FA up on B with a session from A: refused before anything is written.
    'POST /api/c/:workspace/two-factor/setup': async (t) => {
      const cookie = await t.signIn(t.a.slug, memberOfA?.email ?? '');
      const res = await t.request('POST', `/api/c/${t.b.slug}/two-factor/setup`, { cookie });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
    },
    'POST /api/c/:workspace/two-factor/setup/confirm': async (t) => {
      const cookie = await t.signIn(t.a.slug, memberOfA?.email ?? '');
      const res = await t.request('POST', `/api/c/${t.b.slug}/two-factor/setup/confirm`, {
        cookie,
        payload: { code: '123456' },
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
    },
    // Re-authenticating on B with A's session doesn't count, in B or in A.
    'POST /api/c/:workspace/reauth': async (t) => {
      const email = ownerOf(seedA)?.email ?? '';
      const secret = await t.withTwoFactor(email);
      const cookie = await t.signIn(t.a.slug, email);
      const res = await t.request('POST', `/api/c/${t.b.slug}/reauth`, {
        cookie,
        payload: { method: 'totp', code: totpCode(secret) },
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect(
        (await t.request('POST', `/api/c/${t.a.slug}/two-factor/backup-codes`, { cookie }))
          .statusCode,
      ).toBe(403);
    },
    'POST /api/c/:workspace/two-factor/backup-codes': async (t) => {
      const email = ownerOf(seedA)?.email ?? '';
      const secret = await t.withTwoFactor(email);
      const cookie = await t.signIn(t.a.slug, email);
      const reauth = await t.request('POST', `/api/c/${t.a.slug}/reauth`, {
        cookie,
        payload: { method: 'totp', code: totpCode(secret) },
      });
      expect(reauth.statusCode).toBe(204);
      const res = await t.request('POST', `/api/c/${t.b.slug}/two-factor/backup-codes`, {
        cookie,
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
    },
  };

  // The members routes (T21): A's Owner, signed in to A with a code confirmed, can't see or change
  // B's members or invitations: B's workspace refuses A's session, and B's IDs are 404 in A.
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/members': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const res = await t.request('GET', `/api/c/${t.b.slug}/members`, { cookie });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      const own = await t.request('GET', `/api/c/${t.a.slug}/members`, { cookie });
      expect(own.statusCode).toBe(200);
      await t.expectNoDataOfB(own);
    },
    'HEAD /api/c/:workspace/members': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const res = await t.request('HEAD', `/api/c/${t.b.slug}/members`, { cookie });
      expect(res.statusCode).toBe(401);
      expect(res.body).toBe('');
    },
    // The security log (T24): only A's own events, even when A's Owner asks for B's person.
    'GET /api/c/:workspace/security-log': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const res = await t.request('GET', `/api/c/${t.b.slug}/security-log`, { cookie });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      const own = await t.request('GET', `/api/c/${t.a.slug}/security-log`, { cookie });
      expect(own.statusCode).toBe(200);
      await t.expectNoDataOfB(own);
      const personOfB = t.peopleOfB[0]?.id ?? '';
      const aimed = await t.request('GET', `/api/c/${t.a.slug}/security-log?person=${personOfB}`, {
        cookie,
      });
      expect([aimed.statusCode, aimed.json()]).toEqual([200, { events: [], next: null }]);
    },
    'HEAD /api/c/:workspace/security-log': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const res = await t.request('HEAD', `/api/c/${t.b.slug}/security-log`, { cookie });
      expect(res.statusCode).toBe(401);
      expect(res.body).toBe('');
    },
    'POST /api/c/:workspace/invitations': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.invitationsOf(t.b.id);
      const res = await t.request('POST', `/api/c/${t.b.slug}/invitations`, {
        cookie,
        payload: { email: 'sweep@example.com', role: 'owner', language: 'en' },
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect(await t.invitationsOf(t.b.id)).toEqual(before);
    },
    'POST /api/c/:workspace/invitations/:id/resend': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const [invitation] = await t.invitationsOf(t.b.id);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request(
          'POST',
          `/api/c/${workspace}/invitations/${invitation?.id ?? ''}/resend`,
          { cookie },
        );
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
        await t.expectNoDataOfB(res);
      }
      expect((await t.invitationsOf(t.b.id))[0]).toEqual(invitation);
    },
    'DELETE /api/c/:workspace/invitations/:id': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const [invitation] = await t.invitationsOf(t.b.id);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request(
          'DELETE',
          `/api/c/${workspace}/invitations/${invitation?.id ?? ''}`,
          { cookie },
        );
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
      }
      expect((await t.invitationsOf(t.b.id))[0]).toEqual(invitation);
    },
    'POST /api/c/:workspace/members/:id/role': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const [member] = await t.membershipsOf(t.b.id);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request(
          'POST',
          `/api/c/${workspace}/members/${member?.id ?? ''}/role`,
          { cookie, payload: { role: 'employee' } },
        );
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
        await t.expectNoDataOfB(res);
      }
      expect((await t.membershipsOf(t.b.id))[0]).toEqual(member);
    },
    'POST /api/c/:workspace/members/:id/status': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const [member] = await t.membershipsOf(t.b.id);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request(
          'POST',
          `/api/c/${workspace}/members/${member?.id ?? ''}/status`,
          { cookie, payload: { status: 'disabled' } },
        );
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
      }
      expect((await t.membershipsOf(t.b.id))[0]).toEqual(member);
      expect(await t.sessionsOf(t.b.id)).toBeDefined();
    },
    'POST /api/c/:workspace/members/:id/two-factor-reset': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      // Someone in B, with 2FA on: A's Owner must not be able to reset it.
      const person = t.peopleOfB[0];
      const [member] = (await t.membershipsOf(t.b.id)).filter((row) => row.userId === person?.id);
      await t.withTwoFactor(person?.email ?? '');
      const twoFactorOf = () => t.twoFactorOf(member?.userId ?? '');
      const before = await twoFactorOf();
      expect(before).toHaveLength(1);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request(
          'POST',
          `/api/c/${workspace}/members/${member?.id ?? ''}/two-factor-reset`,
          { cookie, payload: { language: 'en' } },
        );
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
        await t.expectNoDataOfB(res);
      }
      expect(await twoFactorOf()).toEqual(before);
    },
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // The notification routes (T26): A's Employee sees only their own, never B's, whose notification
  // names B's person. B's workspace refuses A's session, and B's notification is 404 in A.
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/notifications/count': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const res = await t.request('GET', `/api/c/${t.b.slug}/notifications/count`, { cookie });
      expect(res.statusCode).toBe(401);
      const own = await t.request('GET', `/api/c/${t.a.slug}/notifications/count`, { cookie });
      expect([own.statusCode, own.json()]).toEqual([200, { unread: 0 }]);
    },
    'HEAD /api/c/:workspace/notifications/count': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const res = await t.request('HEAD', `/api/c/${t.b.slug}/notifications/count`, { cookie });
      expect(res.statusCode).toBe(401);
      expect(res.body).toBe('');
    },
    'GET /api/c/:workspace/notifications': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const res = await t.request('GET', `/api/c/${t.b.slug}/notifications`, { cookie });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      const own = await t.request('GET', `/api/c/${t.a.slug}/notifications`, { cookie });
      expect([own.statusCode, own.json()]).toEqual([200, { items: [], next: null }]);
    },
    'HEAD /api/c/:workspace/notifications': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const res = await t.request('HEAD', `/api/c/${t.b.slug}/notifications`, { cookie });
      expect(res.statusCode).toBe(401);
      expect(res.body).toBe('');
    },
    'POST /api/c/:workspace/notifications/:id/read': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const [notification] = await t.notificationsOf(t.b.id);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request(
          'POST',
          `/api/c/${workspace}/notifications/${notification?.id ?? ''}/read`,
          { cookie },
        );
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
        await t.expectNoDataOfB(res);
      }
      expect((await t.notificationsOf(t.b.id))[0]).toEqual(notification);
    },
    'POST /api/c/:workspace/notifications/read-all': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const before = await t.notificationsOf(t.b.id);
      expect(before[0]?.readAt).toBeNull();
      const res = await t.request('POST', `/api/c/${t.b.slug}/notifications/read-all`, { cookie });
      expect(res.statusCode).toBe(401);
      const own = await t.request('POST', `/api/c/${t.a.slug}/notifications/read-all`, { cookie });
      expect(own.statusCode).toBe(204);
      expect(await t.notificationsOf(t.b.id)).toEqual(before);
    },
    // Export and deletion (SPEC-privacy, T28): B's member, by ID, is 404 in A's workspace, and B's
    // workspace is refused before anything is read, exported or deleted.
    'POST /api/c/:workspace/privacy/export': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const [member] = await t.membershipsOf(t.b.id);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request('POST', `/api/c/${workspace}/privacy/export`, {
          cookie,
          payload: { scope: 'member', memberId: member?.id ?? '', language: 'en' },
        });
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
        await t.expectNoDataOfB(res);
      }
      const whole = await t.request('POST', `/api/c/${t.b.slug}/privacy/export`, {
        cookie,
        payload: { scope: 'company', language: 'en' },
      });
      expect(whole.statusCode).toBe(401);
      await t.expectNoDataOfB(whole);
    },
    'POST /api/c/:workspace/privacy/members/:id/erase': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.membershipsOf(t.b.id);
      const [member] = before;
      const person = t.peopleOfB.find((p) => p.id === member?.userId);
      for (const workspace of [t.a.slug, t.b.slug]) {
        const res = await t.request(
          'POST',
          `/api/c/${workspace}/privacy/members/${member?.id ?? ''}/erase`,
          { cookie, payload: { email: person?.email ?? '' } },
        );
        expect([workspace, res.statusCode]).toEqual([
          workspace,
          workspace === t.a.slug ? 404 : 401,
        ]);
        await t.expectNoDataOfB(res);
      }
      expect(await t.membershipsOf(t.b.id)).toEqual(before);
    },
    'POST /api/c/:workspace/privacy/company/delete': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = [await t.membershipsOf(t.b.id), await t.profileOf(t.b.id)];
      const res = await t.request('POST', `/api/c/${t.b.slug}/privacy/company/delete`, {
        cookie,
        payload: { workspace: t.b.slug, exported: true },
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect([await t.membershipsOf(t.b.id), await t.profileOf(t.b.id)]).toEqual(before);
    },
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // The deletion preview (T28): B's member by ID is 404 in A's workspace, and B's workspace is
  // refused, by GET and by HEAD alike.
  const erasurePreview = (method: 'GET' | 'HEAD') => async (t: Sweep) => {
    const cookie = await t.ownerOfA();
    const [member] = await t.membershipsOf(t.b.id);
    for (const workspace of [t.a.slug, t.b.slug]) {
      const res = await t.request(
        method,
        `/api/c/${workspace}/privacy/members/${member?.id ?? ''}/erasure`,
        { cookie },
      );
      expect([workspace, res.statusCode]).toEqual([workspace, workspace === t.a.slug ? 404 : 401]);
      if (method === 'HEAD') expect(res.body).toBe('');
      await t.expectNoDataOfB(res);
    }
  };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/privacy/members/:id/erasure': erasurePreview('GET'),
    'HEAD /api/c/:workspace/privacy/members/:id/erasure': erasurePreview('HEAD'),
    // The staff notice (T29): A's Employee reads A's, and B's workspace refuses them.
    'GET /api/c/:workspace/privacy/notice': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const res = await t.request('GET', `/api/c/${t.b.slug}/privacy/notice`, { cookie });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      const own = await t.request('GET', `/api/c/${t.a.slug}/privacy/notice`, { cookie });
      expect(own.json()).toMatchObject({ company: { name: t.a.name } });
      await t.expectNoDataOfB(own);
    },
    'HEAD /api/c/:workspace/privacy/notice': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const res = await t.request('HEAD', `/api/c/${t.b.slug}/privacy/notice`, { cookie });
      expect(res.statusCode).toBe(401);
      expect(res.body).toBe('');
    },
  } satisfies Record<string, (t: Sweep) => Promise<void>>);
  // The company profile (T27): A's Owner, with a fresh code, is refused on B's workspace before
  // anything is read or written; B's profile and country stay as they were.
  const companyWrite =
    (method: 'PUT' | 'DELETE', path: string, payload?: object) => async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.profileOf(t.b.id);
      const res = await t.request(method, `/api/c/${t.b.slug}/company${path}`, {
        cookie,
        ...(payload === undefined ? {} : { payload }),
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      expect(await t.profileOf(t.b.id)).toEqual(before);
    };
  const companyRead = (method: 'GET' | 'HEAD', path: string) => async (t: Sweep) => {
    const cookie = path === '' ? await t.ownerOfA() : await t.employeeOfA();
    const res = await t.request(method, `/api/c/${t.b.slug}/company${path}`, { cookie });
    expect(res.statusCode).toBe(401);
    if (method === 'HEAD') expect(res.body).toBe('');
    await t.expectNoDataOfB(res);
  };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/company': async (t: Sweep) => {
      await companyRead('GET', '')(t);
      const own = await t.request('GET', `/api/c/${t.a.slug}/company`, {
        cookie: await t.ownerOfA(),
      });
      expect(own.json()).toMatchObject({ profile: { name: t.a.name } });
      await t.expectNoDataOfB(own);
    },
    'HEAD /api/c/:workspace/company': companyRead('HEAD', ''),
    'PUT /api/c/:workspace/company': companyWrite('PUT', '', { name: 'Taken over' }),
    'PUT /api/c/:workspace/company/bank': companyWrite('PUT', '/bank', { iban: null, bic: null }),
    'PUT /api/c/:workspace/company/country': companyWrite('PUT', '/country', { country: 'SE' }),
    'GET /api/c/:workspace/company/logo': companyRead('GET', '/logo'),
    'HEAD /api/c/:workspace/company/logo': companyRead('HEAD', '/logo'),
    'PUT /api/c/:workspace/company/logo': companyWrite('PUT', '/logo', {}),
    'DELETE /api/c/:workspace/company/logo': companyWrite('DELETE', '/logo'),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Customers (T32). A's people never reach B's customers: B's workspace refuses their session, and
  // in A's own workspace a customer of B's answers 404 by ID, and isn't found by a search or a tag.
  const customerSearch = {
    search: '',
    tag: null,
    kind: null,
    archived: false,
    sort: 'name',
    direction: 'asc',
    language: 'en',
    page: 1,
  };
  const newCustomer = {
    kind: 'person',
    name: 'Changed by the sweep',
    contactPerson: null,
    email: null,
    phone: null,
    street: null,
    street2: null,
    postalCode: null,
    city: null,
    country: 'SE',
    vatId: null,
    tags: [],
  };
  /** B's oldest customer, who has notes, tried through both workspaces; nothing of B's may change. */
  const customerOfB =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (id: string, noteId: string) => string,
      payload?: (customer: typeof schema.customers.$inferSelect) => object,
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.customersOf(t.b.id);
      const [customer] = before.customers;
      const note = before.notes.find((one) => one.customerId === customer?.id);
      if (customer === undefined || note === undefined) {
        throw new Error('the seed gives B’s oldest customer notes');
      }
      for (const [workspace, status] of [
        [t.a.slug, 404],
        [t.b.slug, 401],
      ] as const) {
        const res = await t.request(method, `/api/c/${workspace}${path(customer.id, note.id)}`, {
          cookie,
          ...(payload === undefined ? {} : { payload: payload(customer) }),
        });
        expect([workspace, res.statusCode]).toEqual([workspace, status]);
        if (method === 'HEAD') expect(res.body).toBe('');
        await t.expectNoDataOfB(res);
      }
      expect(await t.customersOf(t.b.id)).toEqual(before);
    };
  const customerTagList = (method: 'GET' | 'HEAD') => async (t: Sweep) => {
    const cookie = await t.employeeOfA();
    const res = await t.request(method, `/api/c/${t.b.slug}/customers/tags`, { cookie });
    expect(res.statusCode).toBe(401);
    await t.expectNoDataOfB(res);
    const own = await t.request(method, `/api/c/${t.a.slug}/customers/tags`, { cookie });
    expect(own.statusCode).toBe(200);
    for (const { tag } of (await t.customersOf(t.b.id)).tags) expect(own.body).not.toContain(tag);
    if (method === 'HEAD') expect([res.body, own.body]).toEqual(['', '']);
  };
  Object.assign(companyRouteSweeps, {
    'POST /api/c/:workspace/customers/search': async (t: Sweep) => {
      const cookie = await t.employeeOfA();
      const { customers, tags } = await t.customersOf(t.b.id);
      const refused = await t.request('POST', `/api/c/${t.b.slug}/customers/search`, {
        cookie,
        payload: customerSearch,
      });
      expect(refused.statusCode).toBe(401);
      await t.expectNoDataOfB(refused);
      const [customer] = customers;
      for (const [filter, found] of [
        [{}, 7],
        [{ archived: true }, 1],
        [{ search: customer?.name ?? '' }, 0],
        [{ search: customer?.email ?? '' }, 0],
        [{ tag: tags[0]?.tag ?? '' }, 0],
      ] as const) {
        const res = await t.request('POST', `/api/c/${t.a.slug}/customers/search`, {
          cookie,
          payload: { ...customerSearch, ...filter },
        });
        expect([filter, res.json()]).toMatchObject([filter, { total: found }]);
        await t.expectNoDataOfB(res);
      }
    },
    'GET /api/c/:workspace/customers/tags': customerTagList('GET'),
    'HEAD /api/c/:workspace/customers/tags': customerTagList('HEAD'),
    'GET /api/c/:workspace/customers/:id': customerOfB('GET', (id) => `/customers/${id}`),
    'HEAD /api/c/:workspace/customers/:id': customerOfB('HEAD', (id) => `/customers/${id}`),
    'POST /api/c/:workspace/customers': async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.customersOf(t.b.id);
      const res = await t.request('POST', `/api/c/${t.b.slug}/customers`, {
        cookie,
        payload: newCustomer,
      });
      expect(res.statusCode).toBe(401);
      await t.expectNoDataOfB(res);
      // Nor can A name B as the company in its own workspace.
      const named = await t.request('POST', `/api/c/${t.a.slug}/customers`, {
        cookie,
        payload: { ...newCustomer, companyId: t.b.id },
      });
      expect(named.statusCode).toBe(422);
      expect(await t.customersOf(t.b.id)).toEqual(before);
    },
    'PUT /api/c/:workspace/customers/:id': customerOfB(
      'PUT',
      (id) => `/customers/${id}`,
      (customer) => ({ ...newCustomer, updatedAt: customer.updatedAt.toISOString() }),
    ),
    'POST /api/c/:workspace/customers/:id/status': customerOfB(
      'POST',
      (id) => `/customers/${id}/status`,
      () => ({ status: 'archived' }),
    ),
    'GET /api/c/:workspace/privacy/customers/:id/erasure': customerOfB(
      'GET',
      (id) => `/privacy/customers/${id}/erasure`,
    ),
    'HEAD /api/c/:workspace/privacy/customers/:id/erasure': customerOfB(
      'HEAD',
      (id) => `/privacy/customers/${id}/erasure`,
    ),
    'POST /api/c/:workspace/privacy/customers/:id/erase': customerOfB(
      'POST',
      (id) => `/privacy/customers/${id}/erase`,
      (customer) => ({ name: customer.name }),
    ),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);
  // Notes (T33). A customer of B's answers 404 with their notes and all, and a note of B's isn't
  // found under one of A's own customers either.
  const noteOfB =
    (method: 'PUT' | 'DELETE', payload?: object) =>
    async (t: Sweep): Promise<void> => {
      const body = payload === undefined ? [] : [() => payload];
      await customerOfB(method, (id, note) => `/customers/${id}/notes/${note}`, ...body)(t);
      const [own] = (await t.customersOf(t.a.id)).customers;
      await customerOfB(
        method,
        (_id, note) => `/customers/${own?.id ?? ''}/notes/${note}`,
        ...body,
      )(t);
    };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/customers/:id/notes': async (t: Sweep) => {
      await customerOfB('GET', (id) => `/customers/${id}/notes`)(t);
      // A cursor made from B's note gives A's own older notes, or none, and never B's.
      const { notes } = await t.customersOf(t.b.id);
      const { customers } = await t.customersOf(t.a.id);
      const cookie = await t.employeeOfA();
      for (const note of notes) {
        const before = `${note.createdAt.getTime() + 1}.${note.id}`;
        const res = await t.request(
          'GET',
          `/api/c/${t.a.slug}/customers/${customers[0]?.id ?? ''}/notes?before=${before}`,
          { cookie },
        );
        expect(res.statusCode).toBe(200);
        await t.expectNoDataOfB(res);
      }
    },
    'HEAD /api/c/:workspace/customers/:id/notes': customerOfB(
      'HEAD',
      (id) => `/customers/${id}/notes`,
    ),
    // The history (T55): a page mark made from something of B's gives A's own older entries, or none.
    'GET /api/c/:workspace/customers/:id/history': async (t: Sweep) => {
      await customerOfB('GET', (id) => `/customers/${id}/history`)(t);
      const { notes } = await t.customersOf(t.b.id);
      const { quotes } = await t.quotesOf(t.b.id);
      const marks = [
        ...notes.map(({ id, createdAt }) => ({ id, kind: 'time', at: createdAt })),
        ...quotes.map(({ id, createdAt }) => ({ id, kind: 'day', at: createdAt })),
      ];
      expect(new Set(marks.map(({ kind }) => kind)).size).toBe(2);
      const { customers } = await t.customersOf(t.a.id);
      const cookie = await t.ownerOfA();
      for (const { id, kind, at } of marks) {
        const before = `${at.toISOString().slice(0, 10)}.${kind}.${at.getTime() + 1}.${id}`;
        const res = await t.request(
          'GET',
          `/api/c/${t.a.slug}/customers/${customers[0]?.id ?? ''}/history?before=${before}`,
          { cookie },
        );
        expect(res.statusCode).toBe(200);
        await t.expectNoDataOfB(res);
      }
    },
    'HEAD /api/c/:workspace/customers/:id/history': customerOfB(
      'HEAD',
      (id) => `/customers/${id}/history`,
    ),
    'POST /api/c/:workspace/customers/:id/notes': customerOfB(
      'POST',
      (id) => `/customers/${id}/notes`,
      () => ({ body: 'Written by the sweep' }),
    ),
    'PUT /api/c/:workspace/customers/:id/notes/:noteId': noteOfB('PUT', {
      body: 'Changed by the sweep',
    }),
    'DELETE /api/c/:workspace/customers/:id/notes/:noteId': noteOfB('DELETE'),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);
  // Employee profiles (T34). A's Owner sees everyone in A and nobody in B: B's workspace refuses the
  // session, B's member answers 404 in A's, and can't become the manager of anyone in A.
  const staffRoute =
    (
      method: 'GET' | 'HEAD' | 'PUT',
      path: (memberId: string) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.staffOf(t.b.id);
      const adjusted = await t.adjustmentsOf(t.b.id);
      expect(before.length).toBeGreaterThan(0);
      expect(adjusted.length).toBeGreaterThan(0);
      const [member] = await t.membershipsOf(t.b.id);
      for (const [workspace, status] of [
        [t.a.slug, own],
        [t.b.slug, 401],
      ] as const) {
        const res = await t.request(method, `/api/c/${workspace}${path(member?.id ?? '')}`, {
          cookie,
          ...(payload === undefined ? {} : { payload }),
        });
        expect([workspace, res.statusCode]).toEqual([workspace, status]);
        if (method === 'HEAD') expect(res.body).toBe('');
        await t.expectNoDataOfB(res);
      }
      expect(await t.staffOf(t.b.id)).toEqual(before);
      expect(await t.adjustmentsOf(t.b.id)).toEqual(adjusted);
    };
  const workDetails = {
    phone: null,
    position: 'Changed by the sweep',
    startDate: null,
    leaveHalfDays: 60,
    managerId: null,
    updatedAt: null,
  };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/staff': staffRoute('GET', () => '/staff', { own: 200 }),
    'HEAD /api/c/:workspace/staff': staffRoute('HEAD', () => '/staff', { own: 200 }),
    'GET /api/c/:workspace/staff/:id': staffRoute('GET', (id) => `/staff/${id}`, { own: 404 }),
    'HEAD /api/c/:workspace/staff/:id': staffRoute('HEAD', (id) => `/staff/${id}`, { own: 404 }),
    'PUT /api/c/:workspace/staff/:id': async (t) => {
      await staffRoute('PUT', (id) => `/staff/${id}`, { own: 404, payload: workDetails })(t);
      const cookie = await t.ownerOfA();
      const employee = (await t.membershipsOf(t.a.id)).find((one) => one.role === 'employee');
      const ownerOfB = (await t.membershipsOf(t.b.id)).find((one) => one.role === 'owner');
      const before = await t.staffOf(t.a.id);
      const profile = before.find((one) => one.userId === employee?.userId);
      const res = await t.request('PUT', `/api/c/${t.a.slug}/staff/${employee?.id ?? ''}`, {
        cookie,
        payload: {
          ...workDetails,
          managerId: ownerOfB?.id,
          updatedAt: profile?.updatedAt.toISOString(),
        },
      });
      expect(res.statusCode).toBe(422);
      expect(res.json<{ error: { fields: unknown } }>().error.fields).toEqual({
        'body.managerId': 'not-a-manager',
      });
      await t.expectNoDataOfB(res);
      expect(await t.staffOf(t.a.id)).toEqual(before);
    },
    'PUT /api/c/:workspace/staff/:id/adjustment': staffRoute(
      'PUT',
      (id) => `/staff/${id}/adjustment`,
      { own: 404, payload: { year: new Date().getFullYear(), from: 0, to: 40 } },
    ),
    'PUT /api/c/:workspace/staff/me/phone': staffRoute('PUT', () => '/staff/me/phone', {
      own: 200,
      payload: { phone: '070-174 06 99' },
    }),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Leave (T35). As above: B's workspace refuses A's session, and each of B's leaves, whatever its
  // status, is 404 in A's workspace.
  const leaveRoute =
    (
      method: 'GET' | 'HEAD' | 'POST',
      path: (leave: { id: string; memberId: string }) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.leaveOf(t.b.id);
      expect(before.length).toBeGreaterThan(0);
      const members = await t.membershipsOf(t.b.id);
      for (const { id, userId } of before) {
        const memberId = members.find((one) => one.userId === userId)?.id ?? '';
        for (const [workspace, status] of [
          [t.a.slug, own],
          [t.b.slug, 401],
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path({ id, memberId })}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode]).toEqual([workspace, status]);
          if (method === 'HEAD') expect(res.body).toBe('');
          await t.expectNoDataOfB(res);
        }
        // One is enough where the path names none of them.
        if (path({ id, memberId }) === path({ id: '', memberId: '' })) break;
      }
      expect(await t.leaveOf(t.b.id)).toEqual(before);
    };
  // A week in about seven months, clear of the demo leave.
  const inDays = (days: number) =>
    new Date(Date.now() + days * 24 * 60 * 60_000).toISOString().slice(0, 10);
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/leave': async (t) => {
      await leaveRoute('GET', () => '/leave', { own: 200 })(t);
      await leaveRoute('GET', () => '/leave?view=team', { own: 200 })(t);
      // By filter: B's people have no leave in A.
      const ofPerson = (memberId: string) => `/leave?view=team&person=${memberId}`;
      await leaveRoute('GET', ({ memberId }) => ofPerson(memberId), { own: 200 })(t);
      const cookie = await t.ownerOfA();
      for (const { id } of await t.membershipsOf(t.b.id)) {
        const res = await t.request('GET', `/api/c/${t.a.slug}${ofPerson(id)}`, { cookie });
        expect(res.json()).toEqual({ items: [], total: 0, page: 1 });
      }
    },
    'HEAD /api/c/:workspace/leave': leaveRoute('HEAD', () => '/leave', { own: 200 }),
    'GET /api/c/:workspace/leave/new': leaveRoute('GET', () => '/leave/new', { own: 200 }),
    'HEAD /api/c/:workspace/leave/new': leaveRoute('HEAD', () => '/leave/new', { own: 200 }),
    'GET /api/c/:workspace/leave/:id': leaveRoute('GET', ({ id }) => `/leave/${id}`, { own: 404 }),
    'HEAD /api/c/:workspace/leave/:id': leaveRoute('HEAD', ({ id }) => `/leave/${id}`, {
      own: 404,
    }),
    'POST /api/c/:workspace/leave': leaveRoute('POST', () => '/leave', {
      own: 201,
      payload: {
        type: 'unpaid',
        firstDay: inDays(200),
        firstPart: 'morning',
        lastDay: inDays(206),
        lastPart: 'afternoon',
        comment: null,
      },
    }),
    'POST /api/c/:workspace/leave/:id/decision': leaveRoute(
      'POST',
      ({ id }) => `/leave/${id}/decision`,
      { own: 404, payload: { decision: 'approved' } },
    ),
    'POST /api/c/:workspace/leave/:id/cancel': async (t) => {
      for (const status of ['pending', 'approved']) {
        await leaveRoute('POST', ({ id }) => `/leave/${id}/cancel`, {
          own: 404,
          payload: { status },
        })(t);
      }
    },
    'POST /api/c/:workspace/leave/:id/last-day': leaveRoute(
      'POST',
      ({ id }) => `/leave/${id}/last-day`,
      { own: 404, payload: { from: inDays(0), to: inDays(1) } },
    ),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Projects (T38). As above: B's workspace refuses A's session, and each of B's projects is 404 in
  // A's. B's customers and people can't be put on a project of A's.
  const projectRoute =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (id: string) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.projectsOf(t.b.id);
      expect(before.projects.length).toBeGreaterThan(0);
      for (const { id } of before.projects) {
        for (const [workspace, status] of [
          [t.a.slug, own],
          [t.b.slug, 401],
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path(id)}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode]).toEqual([workspace, status]);
          if (method === 'HEAD') expect(res.body).toBe('');
          await t.expectNoDataOfB(res);
        }
        // One is enough where the path names none of them.
        if (path(id) === path('')) break;
      }
      expect(await t.projectsOf(t.b.id)).toEqual(before);
    };
  const newProject = {
    name: 'Changed by the sweep',
    description: null,
    customerId: null,
    memberIds: [],
  };
  /** B's customer and person, put on a project in A's own workspace: refused like an unknown ID. */
  const withSomeoneOfB =
    (method: 'POST' | 'PUT') =>
    async (t: Sweep): Promise<void> => {
      const cookie = await t.ownerOfA();
      const before = await t.projectsOf(t.a.id);
      const own = before.projects.find((project) => project.status === 'active');
      const path = method === 'POST' ? '/projects' : `/projects/${own?.id ?? ''}`;
      const [customer] = (await t.customersOf(t.b.id)).customers;
      const [member] = await t.membershipsOf(t.b.id);
      for (const [field, theirs] of [
        ['customerId', { customerId: customer?.id }],
        ['memberIds', { memberIds: [member?.id] }],
      ] as const) {
        const res = await t.request(method, `/api/c/${t.a.slug}${path}`, {
          cookie,
          payload: {
            ...newProject,
            ...theirs,
            ...(method === 'POST' ? {} : { updatedAt: own?.updatedAt.toISOString() }),
          },
        });
        expect([res.statusCode, res.json<{ error: { fields: unknown } }>().error.fields]).toEqual([
          422,
          { [`body.${field}`]: 'cannot_be_chosen' },
        ]);
        await t.expectNoDataOfB(res);
      }
      expect(await t.projectsOf(t.a.id)).toEqual(before);
    };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/projects': async (t) => {
      for (const status of ['active', 'done', 'archived']) {
        await projectRoute('GET', () => `/projects?status=${status}`, { own: 200 })(t);
      }
      // The totals count A's own only: all of them for the Owner, and Layla's two for Layla.
      const { projects: ofA } = await t.projectsOf(t.a.id);
      const active = ofA.filter((project) => project.status === 'active').length;
      for (const [cookie, total] of [
        [await t.ownerOfA(), active],
        [await t.employeeOfA(), 2],
      ] as const) {
        const res = await t.request('GET', `/api/c/${t.a.slug}/projects`, { cookie });
        expect(res.json()).toMatchObject({ total });
        await t.expectNoDataOfB(res);
      }
    },
    'HEAD /api/c/:workspace/projects': projectRoute('HEAD', () => '/projects', { own: 200 }),
    'GET /api/c/:workspace/projects/:id': projectRoute('GET', (id) => `/projects/${id}`, {
      own: 404,
    }),
    'HEAD /api/c/:workspace/projects/:id': projectRoute('HEAD', (id) => `/projects/${id}`, {
      own: 404,
    }),
    'GET /api/c/:workspace/tasks/people': async (t) => {
      await projectRoute('GET', () => '/tasks/people', { own: 200 })(t);
      // The people on a project of B's: there's no such project.
      await projectRoute('GET', (id) => `/tasks/people?project=${id}`, { own: 404 })(t);
    },
    'HEAD /api/c/:workspace/tasks/people': projectRoute('HEAD', () => '/tasks/people', {
      own: 200,
    }),
    'POST /api/c/:workspace/projects': async (t) => {
      await withSomeoneOfB('POST')(t);
      await projectRoute('POST', () => '/projects', { own: 201, payload: newProject })(t);
    },
    'PUT /api/c/:workspace/projects/:id': async (t) => {
      await withSomeoneOfB('PUT')(t);
      await projectRoute('PUT', (id) => `/projects/${id}`, {
        own: 404,
        payload: { ...newProject, updatedAt: new Date().toISOString() },
      })(t);
    },
    'POST /api/c/:workspace/projects/:id/status': projectRoute(
      'POST',
      (id) => `/projects/${id}/status`,
      { own: 404, payload: { from: 'active', to: 'archived' } },
    ),
    'DELETE /api/c/:workspace/projects/:id': projectRoute('DELETE', (id) => `/projects/${id}`, {
      own: 404,
    }),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Appointments (T47). B's workspace refuses A's session, and each of B's appointments is 404 in A,
  // also for A's Owner. B's people and customers can't be put on one of A's, nor looked for in A's
  // calendar, and nothing says when they're busy.
  const appointmentRoute =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (id: string) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.appointmentsOf(t.b.id);
      expect(before.appointments.length).toBeGreaterThan(0);
      for (const { id } of before.appointments) {
        for (const [workspace, status] of [
          [t.a.slug, own],
          [t.b.slug, 401],
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path(id)}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode, res.body]).toEqual([
            workspace,
            status,
            method === 'HEAD' ? '' : res.body,
          ]);
          await t.expectNoDataOfB(res);
        }
        // One is enough where the path names none of them.
        if (path(id) === path('')) break;
      }
      expect(await t.appointmentsOf(t.b.id)).toEqual(before);
    };
  /** An appointment for A's own Owner, at a time that B's first one is on too. */
  async function newAppointment(t: Sweep) {
    const [own] = await t.membershipsOf(t.a.id);
    const [theirs] = (await t.appointmentsOf(t.b.id)).appointments;
    // Both companies' clocks are an hour or two ahead of UTC, and this is around both.
    const day = theirs?.startsAt.toISOString().slice(0, 10) ?? '';
    return {
      title: 'Changed by the sweep',
      from: `${day}T00:00`,
      to: `${day}T23:55`,
      personIds: [own?.id],
      customerId: null,
      place: null,
      notes: null,
      despiteConflicts: false,
    };
  }
  const bookedWithSomeoneOfB =
    (method: 'POST' | 'PUT') =>
    async (t: Sweep): Promise<void> => {
      const cookie = await t.ownerOfA();
      const before = await t.appointmentsOf(t.a.id);
      const own = before.appointments[0];
      const path = method === 'POST' ? '/appointments' : `/appointments/${own?.id ?? ''}`;
      const payload = await newAppointment(t);
      const [member] = await t.membershipsOf(t.b.id);
      const [customer] = (await t.customersOf(t.b.id)).customers;
      for (const [field, theirs] of [
        ['personIds', { personIds: [...payload.personIds, member?.id] }],
        ['customerId', { customerId: customer?.id }],
      ] as const) {
        const res = await t.request(method, `/api/c/${t.a.slug}${path}`, {
          cookie,
          payload: {
            ...payload,
            ...theirs,
            ...(method === 'POST' ? {} : { updatedAt: own?.updatedAt.toISOString() }),
          },
        });
        // The same as for an ID that names nobody, with nothing about when they're busy.
        expect([res.statusCode, res.json<{ error: object }>().error]).toEqual([
          422,
          expect.objectContaining({ fields: { [`body.${field}`]: 'cannot_be_chosen' } }),
        ]);
        expect(res.body).not.toContain('details');
        await t.expectNoDataOfB(res);
      }
      expect(await t.appointmentsOf(t.a.id)).toEqual(before);
    };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/calendar': async (t) => {
      const [first] = (await t.appointmentsOf(t.b.id)).appointments;
      const day = first?.startsAt.toISOString().slice(0, 10) ?? '';
      const path = `/calendar?from=${day}&to=${day}&who=all`;
      await appointmentRoute('GET', () => path, { own: 200 })(t);
      // Someone at B is nobody here.
      const [member] = await t.membershipsOf(t.b.id);
      const res = await t.request(
        'GET',
        `/api/c/${t.a.slug}/calendar?from=${day}&to=${day}&who=${member?.id ?? ''}`,
        { cookie: await t.ownerOfA() },
      );
      expect(res.statusCode).toBe(422);
      await t.expectNoDataOfB(res);
    },
    'HEAD /api/c/:workspace/calendar': appointmentRoute(
      'HEAD',
      () => '/calendar?from=2027-01-11&to=2027-01-11',
      { own: 200 },
    ),
    'GET /api/c/:workspace/calendar/people': async (t) => {
      await appointmentRoute('GET', () => '/calendar/people', { own: 200 })(t);
      const res = await t.request('GET', `/api/c/${t.a.slug}/calendar/people`, {
        cookie: await t.ownerOfA(),
      });
      expect(res.json<{ people: unknown[] }>().people).toHaveLength(
        (await t.membershipsOf(t.a.id)).length,
      );
    },
    'HEAD /api/c/:workspace/calendar/people': appointmentRoute('HEAD', () => '/calendar/people', {
      own: 200,
    }),
    'GET /api/c/:workspace/appointments/:id': appointmentRoute(
      'GET',
      (id) => `/appointments/${id}`,
      { own: 404 },
    ),
    'HEAD /api/c/:workspace/appointments/:id': appointmentRoute(
      'HEAD',
      (id) => `/appointments/${id}`,
      { own: 404 },
    ),
    'POST /api/c/:workspace/appointments': async (t) => {
      await bookedWithSomeoneOfB('POST')(t);
      const payload = { ...(await newAppointment(t)), despiteConflicts: true };
      await appointmentRoute('POST', () => '/appointments', { own: 201, payload })(t);
    },
    'PUT /api/c/:workspace/appointments/:id': async (t) => {
      await bookedWithSomeoneOfB('PUT')(t);
      const payload = { ...(await newAppointment(t)), updatedAt: new Date().toISOString() };
      await appointmentRoute('PUT', (id) => `/appointments/${id}`, { own: 404, payload })(t);
    },
    'DELETE /api/c/:workspace/appointments/:id': appointmentRoute(
      'DELETE',
      (id) => `/appointments/${id}`,
      { own: 404 },
    ),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Expenses (T50). As above, for each of B's expenses and its receipt; and B's people and expenses
  // can't be named in one of A's, nor looked for in A's list.
  const expenseRoute =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (id: string) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.expensesOf(t.b.id);
      expect(before.length).toBeGreaterThan(0);
      for (const { id } of before) {
        for (const [workspace, status] of [
          [t.a.slug, own],
          [t.b.slug, 401],
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path(id)}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode, res.body]).toEqual([
            workspace,
            status,
            method === 'HEAD' ? '' : res.body,
          ]);
          await t.expectNoDataOfB(res);
        }
        // One is enough where the path names none of them.
        if (path(id) === path('')) break;
      }
      expect(await t.expensesOf(t.b.id)).toEqual(before);
    };
  const expenseOfA = {
    spentOn: new Date().toISOString().slice(0, 10),
    supplier: 'Changed by the sweep',
    amount: 100,
    vatRate: null,
    description: 'Changed by the sweep',
    paidBy: null,
  };
  const seenAt = () => ({ updatedAt: new Date().toISOString() });
  const expenseSearch = { search: '', status: null, month: null, person: null, page: 1 };
  /** A decision about B's expenses from A's workspace: there's nothing there to decide about. */
  const decisionRoute = (decision: string, body: object = {}) =>
    expenseRoute('POST', (id) => `/expenses/${id}/${decision}`, {
      own: 404,
      payload: { ...seenAt(), ...body },
    });
  const versioned = (path: string) => (id: string) =>
    `/expenses/${id}${path}?updatedAt=${seenAt().updatedAt}`;
  Object.assign(companyRouteSweeps, {
    'POST /api/c/:workspace/expenses/search': async (t) => {
      await expenseRoute('POST', () => '/expenses/search', { own: 200, payload: expenseSearch })(t);
      const [theirs] = await t.expensesOf(t.b.id);
      const [member] = await t.membershipsOf(t.b.id);
      for (const filter of [{ search: theirs?.supplier ?? '' }, { person: member?.id ?? '' }]) {
        const res = await t.request('POST', `/api/c/${t.a.slug}/expenses/search`, {
          cookie: await t.ownerOfA(),
          payload: { ...expenseSearch, ...filter },
        });
        expect(res.json()).toMatchObject({ items: [], total: 0, sum: 0, person: null });
      }
      const all = await t.request('POST', `/api/c/${t.a.slug}/expenses/search`, {
        cookie: await t.ownerOfA(),
        payload: expenseSearch,
      });
      expect(all.json<{ total: number }>().total).toBe((await t.expensesOf(t.a.id)).length);
    },
    'GET /api/c/:workspace/expenses/basis': async (t) => {
      await expenseRoute('GET', () => '/expenses/basis', { own: 200 })(t);
      const res = await t.request('GET', `/api/c/${t.a.slug}/expenses/basis`, {
        cookie: await t.ownerOfA(),
      });
      expect(res.json<{ people: unknown[] }>().people).toHaveLength(
        (await t.membershipsOf(t.a.id)).length,
      );
    },
    'HEAD /api/c/:workspace/expenses/basis': expenseRoute('HEAD', () => '/expenses/basis', {
      own: 200,
    }),
    // The overview (T51): the years together are A's own approved expenses, and nothing of B's.
    'GET /api/c/:workspace/finance/overview': async (t) => {
      await expenseRoute('GET', () => '/finance/overview', { own: 200 })(t);
      const read = async (query = '') => {
        const res = await t.request('GET', `/api/c/${t.a.slug}/finance/overview${query}`, {
          cookie: await t.ownerOfA(),
        });
        return res.json<{ years: number[]; total: { expenses: number } }>();
      };
      let shown = 0;
      for (const year of (await read()).years) {
        shown += (await read(`?year=${year}`)).total.expenses;
      }
      const own = (await t.expensesOf(t.a.id)).filter(({ status }) => status === 'approved');
      expect(own.length).toBeGreaterThan(0);
      expect(shown).toBe(own.reduce((sum, one) => sum + one.amount - (one.vatAmount ?? 0), 0));
    },
    'HEAD /api/c/:workspace/finance/overview': expenseRoute('HEAD', () => '/finance/overview', {
      own: 200,
    }),
    // The dashboard (T53): the open invoices and the waiting expenses are A's own, and nothing of B's.
    'GET /api/c/:workspace/dashboard': async (t) => {
      await expenseRoute('GET', () => '/dashboard', { own: 200 })(t);
      const res = await t.request('GET', `/api/c/${t.a.slug}/dashboard`, {
        cookie: await t.ownerOfA(),
      });
      const { waiting } = res.json<{ waiting: { expenses: number } }>();
      const own = (await t.expensesOf(t.a.id)).filter(({ status }) => status === 'waiting');
      expect(waiting.expenses).toBe(own.length);
    },
    'HEAD /api/c/:workspace/dashboard': expenseRoute('HEAD', () => '/dashboard', { own: 200 }),
    'GET /api/c/:workspace/expenses/:id': expenseRoute('GET', (id) => `/expenses/${id}`, {
      own: 404,
    }),
    'HEAD /api/c/:workspace/expenses/:id': expenseRoute('HEAD', (id) => `/expenses/${id}`, {
      own: 404,
    }),
    'POST /api/c/:workspace/expenses': async (t) => {
      const cookie = await t.ownerOfA();
      const before = await t.expensesOf(t.a.id);
      const [member] = await t.membershipsOf(t.b.id);
      const cancelled = (await t.expensesOf(t.b.id)).find(({ status }) => status === 'cancelled');
      for (const [field, theirs] of [
        ['paidBy', { paidBy: member?.id }],
        ['receiptFrom', { receiptFrom: cancelled?.id }],
      ] as const) {
        const res = await t.request('POST', `/api/c/${t.a.slug}/expenses`, {
          cookie,
          payload: { ...expenseOfA, receiptFrom: null, ...theirs },
        });
        // The same as for an ID that names nobody and nothing.
        expect([res.statusCode, res.json<{ error: object }>().error]).toEqual([
          422,
          expect.objectContaining({ fields: { [`body.${field}`]: 'not-found' } }),
        ]);
        await t.expectNoDataOfB(res);
      }
      expect(await t.expensesOf(t.a.id)).toEqual(before);
      const payload = { ...expenseOfA, receiptFrom: null };
      await expenseRoute('POST', () => '/expenses', { own: 201, payload })(t);
    },
    'PUT /api/c/:workspace/expenses/:id': expenseRoute('PUT', (id) => `/expenses/${id}`, {
      own: 404,
      payload: { ...expenseOfA, ...seenAt() },
    }),
    'DELETE /api/c/:workspace/expenses/:id': expenseRoute('DELETE', versioned(''), { own: 404 }),
    'POST /api/c/:workspace/expenses/:id/approve': decisionRoute('approve'),
    'POST /api/c/:workspace/expenses/:id/reject': decisionRoute('reject', { reason: null }),
    'POST /api/c/:workspace/expenses/:id/cancel': decisionRoute('cancel', { reason: 'x' }),
    'PUT /api/c/:workspace/expenses/:id/repayment': expenseRoute(
      'PUT',
      (id) => `/expenses/${id}/repayment`,
      { own: 404, payload: { ...seenAt(), repaidOn: expenseOfA.spentOn } },
    ),
    'DELETE /api/c/:workspace/expenses/:id/repayment': expenseRoute(
      'DELETE',
      versioned('/repayment'),
      { own: 404 },
    ),
    'GET /api/c/:workspace/expenses/:id/receipt': expenseRoute(
      'GET',
      (id) => `/expenses/${id}/receipt`,
      { own: 404 },
    ),
    'HEAD /api/c/:workspace/expenses/:id/receipt': expenseRoute(
      'HEAD',
      (id) => `/expenses/${id}/receipt`,
      { own: 404 },
    ),
    'PUT /api/c/:workspace/expenses/:id/receipt': async (t) => {
      const cookie = await t.ownerOfA();
      const before = await t.expensesOf(t.b.id);
      const [theirs] = before;
      for (const [workspace, status] of [
        [t.a.slug, 404],
        [t.b.slug, 401],
      ] as const) {
        const url = `/api/c/${workspace}${versioned('/receipt')(theirs?.id ?? '')}`;
        const res = await t.request('PUT', url, {
          cookie,
          payload: makePdf(),
          contentType: 'application/pdf',
        });
        expect([workspace, res.statusCode]).toEqual([workspace, status]);
        await t.expectNoDataOfB(res);
      }
      expect(await t.expensesOf(t.b.id)).toEqual(before);
    },
    'DELETE /api/c/:workspace/expenses/:id/receipt': expenseRoute('DELETE', versioned('/receipt'), {
      own: 404,
    }),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Tasks (T39). As above, for each of B's tasks; and B's projects and people can't be chosen for a
  // task of A's, nor looked for in A's list.
  const taskRoute =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (id: string) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.tasksOf(t.b.id);
      expect(before.length).toBeGreaterThan(0);
      for (const { id } of before) {
        for (const [workspace, status] of [
          [t.a.slug, own],
          [t.b.slug, 401],
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path(id)}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode]).toEqual([workspace, status]);
          if (method === 'HEAD') expect(res.body).toBe('');
          await t.expectNoDataOfB(res);
        }
        // One is enough where the path names none of them.
        if (path(id) === path('')) break;
      }
      expect(await t.tasksOf(t.b.id)).toEqual(before);
    };
  const newTask = {
    title: 'Changed by the sweep',
    description: null,
    projectId: null,
    assigneeId: null,
    dueOn: null,
    priority: 'normal',
    status: 'todo',
  };
  /** B's project and person, chosen for a task in A's own workspace: refused like an unknown ID. */
  const withSomethingOfB =
    (method: 'POST' | 'PUT') =>
    async (t: Sweep): Promise<void> => {
      const cookie = await t.ownerOfA();
      const before = await t.tasksOf(t.a.id);
      const own = before.find((task) => task.status === 'todo');
      const path = method === 'POST' ? '/tasks' : `/tasks/${own?.id ?? ''}`;
      const theirProject = (await t.projectsOf(t.b.id)).projects.find((p) => p.status === 'active');
      const [member] = await t.membershipsOf(t.b.id);
      for (const [field, theirs] of [
        ['projectId', { projectId: theirProject?.id }],
        ['assigneeId', { assigneeId: member?.id }],
      ] as const) {
        const res = await t.request(method, `/api/c/${t.a.slug}${path}`, {
          cookie,
          payload: {
            ...newTask,
            ...theirs,
            ...(method === 'POST' ? {} : { updatedAt: own?.updatedAt.toISOString() }),
          },
        });
        expect([res.statusCode, res.json<{ error: { fields: unknown } }>().error.fields]).toEqual([
          422,
          { [`body.${field}`]: 'cannot_be_chosen' },
        ]);
        await t.expectNoDataOfB(res);
      }
      expect(await t.tasksOf(t.a.id)).toEqual(before);
    };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/tasks': async (t) => {
      const cookie = await t.ownerOfA();
      const { projects: ofA } = await t.projectsOf(t.a.id);
      const archived = new Set(ofA.filter((p) => p.status === 'archived').map((p) => p.id));
      const tasksOfA = (await t.tasksOf(t.a.id)).filter(
        (task) => !archived.has(task.projectId ?? ''),
      );
      for (const status of ['todo', 'in_progress', 'done']) {
        const path = `/tasks?assignee=anyone&status=${status}`;
        await taskRoute('GET', () => path, { own: 200 })(t);
        // The total counts A's own only.
        const res = await t.request('GET', `/api/c/${t.a.slug}${path}`, { cookie });
        const total = tasksOfA.filter((task) => task.status === status).length;
        expect(res.json()).toMatchObject({ total });
      }
      // B's project or person as a filter finds nothing.
      const [project] = (await t.projectsOf(t.b.id)).projects;
      const [member] = await t.membershipsOf(t.b.id);
      for (const query of [
        `assignee=anyone&project=${project?.id ?? ''}`,
        `assignee=${member?.id ?? ''}`,
      ]) {
        const res = await t.request('GET', `/api/c/${t.a.slug}/tasks?${query}`, { cookie });
        expect([query, res.statusCode, res.json()]).toEqual([
          query,
          200,
          { items: [], total: 0, page: 1 },
        ]);
      }
    },
    'HEAD /api/c/:workspace/tasks': taskRoute('HEAD', () => '/tasks', { own: 200 }),
    'GET /api/c/:workspace/tasks/projects': async (t) => {
      await taskRoute('GET', () => '/tasks/projects', { own: 200 })(t);
      const { projects: ofA } = await t.projectsOf(t.a.id);
      const res = await t.request('GET', `/api/c/${t.a.slug}/tasks/projects`, {
        cookie: await t.ownerOfA(),
      });
      expect(res.json<{ projects: unknown[] }>().projects).toHaveLength(
        ofA.filter((project) => project.status !== 'archived').length,
      );
    },
    'HEAD /api/c/:workspace/tasks/projects': taskRoute('HEAD', () => '/tasks/projects', {
      own: 200,
    }),
    'GET /api/c/:workspace/tasks/:id': taskRoute('GET', (id) => `/tasks/${id}`, { own: 404 }),
    'HEAD /api/c/:workspace/tasks/:id': taskRoute('HEAD', (id) => `/tasks/${id}`, { own: 404 }),
    'POST /api/c/:workspace/tasks': async (t) => {
      await withSomethingOfB('POST')(t);
      await taskRoute('POST', () => '/tasks', { own: 201, payload: newTask })(t);
    },
    'PUT /api/c/:workspace/tasks/:id': async (t) => {
      await withSomethingOfB('PUT')(t);
      await taskRoute('PUT', (id) => `/tasks/${id}`, {
        own: 404,
        payload: { ...newTask, updatedAt: new Date().toISOString() },
      })(t);
    },
    'POST /api/c/:workspace/tasks/:id/status': taskRoute('POST', (id) => `/tasks/${id}/status`, {
      own: 404,
      payload: { from: 'todo', to: 'done' },
    }),
    'DELETE /api/c/:workspace/tasks/:id': taskRoute('DELETE', (id) => `/tasks/${id}`, { own: 404 }),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);
  // Comments (T41). Each of B's answers 404 with its task and all, and it isn't found under one of
  // A's own tasks either.
  const commentRoute =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (taskId: string, commentId: string) => string,
      payload?: object,
    ) =>
    async (t: Sweep): Promise<void> => {
      const cookie = await t.ownerOfA();
      const before = await t.commentsOf(t.b.id);
      expect(before.length).toBeGreaterThan(0);
      const [own] = await t.tasksOf(t.a.id);
      const underOwn = method === 'PUT' || method === 'DELETE';
      for (const { id, taskId } of before) {
        for (const [workspace, task, status] of [
          [t.a.slug, taskId, 404],
          [t.b.slug, taskId, 401],
          ...(underOwn ? [[t.a.slug, own?.id ?? '', 404] as const] : []),
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path(task, id)}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode]).toEqual([workspace, status]);
          if (method === 'HEAD') expect(res.body).toBe('');
          await t.expectNoDataOfB(res);
        }
      }
      expect(await t.commentsOf(t.b.id)).toEqual(before);
    };
  Object.assign(companyRouteSweeps, {
    'GET /api/c/:workspace/tasks/:id/comments': async (t: Sweep) => {
      await commentRoute('GET', (task) => `/tasks/${task}/comments`)(t);
      // A cursor made from B's comment gives A's own earlier ones, or none, and never B's.
      const cookie = await t.ownerOfA();
      const [own] = await t.commentsOf(t.a.id);
      for (const comment of await t.commentsOf(t.b.id)) {
        const before = `${comment.createdAt.getTime() + 1}.${comment.id}`;
        const res = await t.request(
          'GET',
          `/api/c/${t.a.slug}/tasks/${own?.taskId ?? ''}/comments?before=${before}`,
          { cookie },
        );
        expect(res.statusCode).toBe(200);
        await t.expectNoDataOfB(res);
      }
    },
    'HEAD /api/c/:workspace/tasks/:id/comments': commentRoute(
      'HEAD',
      (task) => `/tasks/${task}/comments`,
    ),
    'POST /api/c/:workspace/tasks/:id/comments': commentRoute(
      'POST',
      (task) => `/tasks/${task}/comments`,
      { body: 'Written by the sweep' },
    ),
    'PUT /api/c/:workspace/tasks/:id/comments/:commentId': commentRoute(
      'PUT',
      (task, comment) => `/tasks/${task}/comments/${comment}`,
      { body: 'Changed by the sweep' },
    ),
    'DELETE /api/c/:workspace/tasks/:id/comments/:commentId': commentRoute(
      'DELETE',
      (task, comment) => `/tasks/${task}/comments/${comment}`,
    ),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Quotes (T42). As above, for each of B's quotes; B's customers can't be chosen for a quote of A's,
  // nor looked for in A's list, and A's numbers never count B's.
  const quoteRoute =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (id: string) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.quotesOf(t.b.id);
      expect(before.quotes.length).toBeGreaterThan(0);
      for (const { id } of before.quotes) {
        for (const [workspace, status] of [
          [t.a.slug, own],
          [t.b.slug, 401],
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path(id)}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode]).toEqual([workspace, status]);
          if (method === 'HEAD') expect(res.body).toBe('');
          await t.expectNoDataOfB(res);
        }
        // One is enough where the path names none of them.
        if (path(id) === path('')) break;
      }
      expect(await t.quotesOf(t.b.id)).toEqual(before);
    };
  const newQuote = {
    customerId: null,
    lines: [],
    validUntil: null,
    reference: 'Changed by the sweep',
    text: null,
    language: 'en',
  };
  /** B's customer, chosen for a quote in A's own workspace: refused like an unknown ID. */
  const quoteForCustomerOfB =
    (method: 'POST' | 'PUT') =>
    async (t: Sweep): Promise<void> => {
      const cookie = await t.ownerOfA();
      const before = await t.quotesOf(t.a.id);
      const own = before.quotes.find((quote) => quote.status === 'draft');
      const [theirs] = (await t.customersOf(t.b.id)).customers;
      const path = method === 'POST' ? '/quotes' : `/quotes/${own?.id ?? ''}`;
      const res = await t.request(method, `/api/c/${t.a.slug}${path}`, {
        cookie,
        payload: {
          ...newQuote,
          customerId: theirs?.id,
          ...(method === 'POST' ? {} : { updatedAt: own?.updatedAt.toISOString() }),
        },
      });
      expect([res.statusCode, res.json<{ error: { fields: unknown } }>().error.fields]).toEqual([
        422,
        { 'body.customerId': 'cannot_be_chosen' },
      ]);
      await t.expectNoDataOfB(res);
      expect(await t.quotesOf(t.a.id)).toEqual(before);
    };
  const wholeList = { search: '', status: null, customerId: null, year: null, page: 1 };
  const updatedAt = '2026-12-01T09:00:00.000Z';
  Object.assign(companyRouteSweeps, {
    'POST /api/c/:workspace/quotes/search': async (t) => {
      const search = (payload: object) =>
        quoteRoute('POST', () => '/quotes/search', { own: 200, payload })(t);
      await search(wholeList);
      const cookie = await t.ownerOfA();
      const { quotes: ofA } = await t.quotesOf(t.a.id);
      const all = await t.request('POST', `/api/c/${t.a.slug}/quotes/search`, {
        cookie,
        payload: wholeList,
      });
      // The total counts A's own only.
      expect(all.json()).toMatchObject({ total: ofA.length });
      // B's customer, a name and a number of B's find nothing.
      const [customer] = (await t.customersOf(t.b.id)).customers;
      const theirs = (await t.quotesOf(t.b.id)).quotes.find((quote) => quote.number !== null);
      for (const narrowed of [
        { customerId: customer?.id },
        { search: theirs?.number },
        { search: theirs?.buyerName },
      ]) {
        const res = await t.request('POST', `/api/c/${t.a.slug}/quotes/search`, {
          cookie,
          payload: { ...wholeList, ...narrowed },
        });
        expect([narrowed, res.statusCode, res.json()]).toMatchObject([
          narrowed,
          200,
          { items: [], total: 0, customer: null },
        ]);
      }
    },
    'GET /api/c/:workspace/quotes/basis': quoteRoute('GET', () => '/quotes/basis', { own: 200 }),
    'HEAD /api/c/:workspace/quotes/basis': quoteRoute('HEAD', () => '/quotes/basis', { own: 200 }),
    'GET /api/c/:workspace/quotes/:id': quoteRoute('GET', (id) => `/quotes/${id}`, { own: 404 }),
    'HEAD /api/c/:workspace/quotes/:id': quoteRoute('HEAD', (id) => `/quotes/${id}`, { own: 404 }),
    'GET /api/c/:workspace/quotes/:id/pdf': quoteRoute('GET', (id) => `/quotes/${id}/pdf`, {
      own: 404,
    }),
    'HEAD /api/c/:workspace/quotes/:id/pdf': quoteRoute('HEAD', (id) => `/quotes/${id}/pdf`, {
      own: 404,
    }),
    'POST /api/c/:workspace/quotes': async (t) => {
      await quoteForCustomerOfB('POST')(t);
      await quoteRoute('POST', () => '/quotes', { own: 201, payload: newQuote })(t);
    },
    'PUT /api/c/:workspace/quotes/:id': async (t) => {
      await quoteForCustomerOfB('PUT')(t);
      await quoteRoute('PUT', (id) => `/quotes/${id}`, {
        own: 404,
        payload: { ...newQuote, updatedAt },
      })(t);
    },
    'DELETE /api/c/:workspace/quotes/:id': quoteRoute('DELETE', (id) => `/quotes/${id}`, {
      own: 404,
    }),
    'POST /api/c/:workspace/quotes/:id/send': quoteRoute('POST', (id) => `/quotes/${id}/send`, {
      own: 404,
      payload: { updatedAt, total: 100 },
    }),
    'POST /api/c/:workspace/quotes/:id/answer': quoteRoute('POST', (id) => `/quotes/${id}/answer`, {
      own: 404,
      payload: { from: 'sent', to: 'accepted' },
    }),
    'POST /api/c/:workspace/quotes/:id/copy': quoteRoute('POST', (id) => `/quotes/${id}/copy`, {
      own: 404,
    }),
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Invoices (T43), as the quotes. B's accepted quotes can't become an invoice in A either.
  const invoiceRoute =
    (
      method: 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE',
      path: (id: string) => string,
      { own, payload }: { own: number; payload?: object },
    ) =>
    async (t: Sweep) => {
      const cookie = await t.ownerOfA();
      const before = await t.invoicesOf(t.b.id);
      expect(before.invoices.length).toBeGreaterThan(0);
      for (const { id } of before.invoices) {
        for (const [workspace, status] of [
          [t.a.slug, own],
          [t.b.slug, 401],
        ] as const) {
          const res = await t.request(method, `/api/c/${workspace}${path(id)}`, {
            cookie,
            ...(payload === undefined ? {} : { payload }),
          });
          expect([workspace, res.statusCode]).toEqual([workspace, status]);
          if (method === 'HEAD') expect(res.body).toBe('');
          await t.expectNoDataOfB(res);
        }
        // One is enough where the path names none of them.
        if (path(id) === path('')) break;
      }
      expect(await t.invoicesOf(t.b.id)).toEqual(before);
    };
  const newInvoice = {
    customerId: null,
    lines: [],
    supplyFrom: null,
    supplyTo: null,
    paymentTermsDays: 30,
    reference: 'Changed by the sweep',
    text: null,
    language: 'en',
  };
  /** B's customer, chosen for an invoice in A's own workspace: refused like an unknown ID. */
  const invoiceForCustomerOfB =
    (method: 'POST' | 'PUT') =>
    async (t: Sweep): Promise<void> => {
      const cookie = await t.ownerOfA();
      const before = await t.invoicesOf(t.a.id);
      const own = before.invoices.find((invoice) => invoice.number === null);
      const [theirs] = (await t.customersOf(t.b.id)).customers;
      const path = method === 'POST' ? '/invoices' : `/invoices/${own?.id ?? ''}`;
      const res = await t.request(method, `/api/c/${t.a.slug}${path}`, {
        cookie,
        payload: {
          ...newInvoice,
          customerId: theirs?.id,
          ...(method === 'POST' ? {} : { updatedAt: own?.updatedAt.toISOString() }),
        },
      });
      expect([res.statusCode, res.json<{ error: { fields: unknown } }>().error.fields]).toEqual([
        422,
        { 'body.customerId': 'cannot_be_chosen' },
      ]);
      await t.expectNoDataOfB(res);
      expect(await t.invoicesOf(t.a.id)).toEqual(before);
    };
  Object.assign(companyRouteSweeps, {
    'POST /api/c/:workspace/invoices/search': async (t) => {
      const search = (payload: object) =>
        invoiceRoute('POST', () => '/invoices/search', { own: 200, payload })(t);
      await search(wholeList);
      const cookie = await t.ownerOfA();
      const { invoices: ofA } = await t.invoicesOf(t.a.id);
      const all = await t.request('POST', `/api/c/${t.a.slug}/invoices/search`, {
        cookie,
        payload: wholeList,
      });
      // The total counts A's own only.
      expect(all.json()).toMatchObject({ total: ofA.length });
      // B's customer, a name and a number of B's find nothing.
      const [customer] = (await t.customersOf(t.b.id)).customers;
      const theirs = (await t.invoicesOf(t.b.id)).invoices.find((one) => one.number !== null);
      for (const narrowed of [
        { customerId: customer?.id },
        { search: theirs?.number },
        { search: theirs?.buyerName },
      ]) {
        const res = await t.request('POST', `/api/c/${t.a.slug}/invoices/search`, {
          cookie,
          payload: { ...wholeList, ...narrowed },
        });
        expect([narrowed, res.statusCode, res.json()]).toMatchObject([
          narrowed,
          200,
          { items: [], total: 0, customer: null },
        ]);
      }
    },
    'GET /api/c/:workspace/invoices/:id': invoiceRoute('GET', (id) => `/invoices/${id}`, {
      own: 404,
    }),
    'HEAD /api/c/:workspace/invoices/:id': invoiceRoute('HEAD', (id) => `/invoices/${id}`, {
      own: 404,
    }),
    'GET /api/c/:workspace/invoices/:id/review': invoiceRoute(
      'GET',
      (id) => `/invoices/${id}/review`,
      { own: 404 },
    ),
    'HEAD /api/c/:workspace/invoices/:id/review': invoiceRoute(
      'HEAD',
      (id) => `/invoices/${id}/review`,
      { own: 404 },
    ),
    'GET /api/c/:workspace/invoices/:id/pdf': invoiceRoute('GET', (id) => `/invoices/${id}/pdf`, {
      own: 404,
    }),
    'HEAD /api/c/:workspace/invoices/:id/pdf': invoiceRoute('HEAD', (id) => `/invoices/${id}/pdf`, {
      own: 404,
    }),
    'POST /api/c/:workspace/invoices': async (t) => {
      await invoiceForCustomerOfB('POST')(t);
      await invoiceRoute('POST', () => '/invoices', { own: 201, payload: newInvoice })(t);
    },
    'PUT /api/c/:workspace/invoices/:id': async (t) => {
      await invoiceForCustomerOfB('PUT')(t);
      await invoiceRoute('PUT', (id) => `/invoices/${id}`, {
        own: 404,
        payload: { ...newInvoice, updatedAt },
      })(t);
    },
    'DELETE /api/c/:workspace/invoices/:id': invoiceRoute('DELETE', (id) => `/invoices/${id}`, {
      own: 404,
    }),
    'POST /api/c/:workspace/invoices/:id/issue': invoiceRoute(
      'POST',
      (id) => `/invoices/${id}/issue`,
      { own: 404, payload: { updatedAt, printed: '0'.repeat(64), confirmed: null } },
    ),
    // Payments and cancellations (T45). `ownerOfA` has just confirmed a code, so it isn't what stops it.
    'POST /api/c/:workspace/invoices/:id/payment': invoiceRoute(
      'POST',
      (id) => `/invoices/${id}/payment`,
      { own: 404, payload: { paidOn: '2027-01-13', updatedAt } },
    ),
    'POST /api/c/:workspace/invoices/:id/cancel': invoiceRoute(
      'POST',
      (id) => `/invoices/${id}/cancel`,
      { own: 404, payload: { updatedAt } },
    ),
    'POST /api/c/:workspace/invoices/:id/copy': invoiceRoute(
      'POST',
      (id) => `/invoices/${id}/copy`,
      { own: 404 },
    ),
    // The reports (T54): what's open and what came in is A's own, and so are the customers they name.
    'GET /api/c/:workspace/reports': async (t) => {
      await invoiceRoute('GET', () => '/reports', { own: 200 })(t);
      const res = await t.request('GET', `/api/c/${t.a.slug}/reports`, {
        cookie: await t.ownerOfA(),
      });
      const { income, customers, openInvoices } = res.json<Reports>();
      const { invoices } = await t.invoicesOf(t.a.id);
      const cancelled = new Set(invoices.map(({ cancelsInvoiceId }) => cancelsInvoiceId));
      const open = invoices.filter(
        ({ id, kind, number, paidOn }) =>
          kind === 'invoice' && number !== null && paidOn === null && !cancelled.has(id),
      );
      const since = income.months[0]?.month ?? '';
      const moved = invoices.filter((one) => (one.paidOn ?? one.repaidOn ?? '') >= since);
      expect(open.length).toBeGreaterThan(0);
      expect(moved.length).toBeGreaterThan(0);
      expect(openInvoices.total.count).toBe(open.length);
      expect(income.total).toBe(moved.reduce((sum, { net }) => sum + (net ?? 0), 0));
      const own = (await t.customersOf(t.a.id)).customers.map(({ id }) => id);
      expect(customers.top.length).toBeGreaterThan(0);
      for (const { id } of customers.top) expect(own).toContain(id);
    },
    'HEAD /api/c/:workspace/reports': invoiceRoute('HEAD', () => '/reports', { own: 200 }),
    'POST /api/c/:workspace/quotes/:id/invoice': async (t) => {
      const before = await t.invoicesOf(t.b.id);
      await quoteRoute('POST', (id) => `/quotes/${id}/invoice`, { own: 404 })(t);
      expect(await t.invoicesOf(t.b.id)).toEqual(before);
    },
  } satisfies Record<string, (t: Sweep) => Promise<void>>);

  // Exporting one customer shares the export's route (T28).
  const exportSweep = companyRouteSweeps['POST /api/c/:workspace/privacy/export'];
  companyRouteSweeps['POST /api/c/:workspace/privacy/export'] = async (t) => {
    await exportSweep?.(t);
    await customerOfB(
      'POST',
      () => '/privacy/export',
      (customer) => ({ scope: 'customer', customerId: customer.id, language: 'en' }),
    )(t);
  };

  /** The only routes a session may use before 2FA is on (SPEC-identity §8). */
  const openBeforeTwoFactor = [
    'GET /api/c/:workspace/session',
    'HEAD /api/c/:workspace/session',
    'DELETE /api/c/:workspace/session',
    'POST /api/c/:workspace/two-factor/setup',
    'POST /api/c/:workspace/two-factor/setup/confirm',
  ];

  /** Non-public routes outside the workspace path, with why they hold no company data. */
  const accountRoutes: Record<string, string> = {
    'POST /api/jobs/daily':
      'The daily job for the whole service: hPanel’s cron with JOBS_TOKEN, no session. It answers step names and counts only (SPEC-privacy §11)',
    'POST /api/jobs/demo-cleanup':
      'Deletes the demo companies whose two hours are over: called as the daily job is. It answers how many (SPEC-website §9.3)',
  };

  let handle: DatabaseHandle;
  let app: FastifyInstance;
  let sweep: Sweep;
  let nextIp = 1;

  beforeAll(async () => {
    await truncateAllTables(testMigrateLogin());
    handle = createDatabase(testAppLogin());
    const at = new Date();
    await seedDemoCompanies(handle.db, at);
    await seedCompanyData(handle, at);
    // The seed has no passwords; the sweep gives everyone the same test one.
    const hash = await hashPassword(password);
    for (const user of await handle.db.select({ id: schema.users.id }).from(schema.users)) {
      await handle.db.insert(schema.accounts).values({
        id: randomUUID(),
        accountId: user.id,
        providerId: 'credential',
        userId: user.id,
        password: hash,
        createdAt: at,
        updatedAt: at,
      });
    }
    app = await buildApp(config, {
      identity: { db: handle.db, mailer: memoryMailer() },
      // As in production, so A's own events are on its security log page too (T24).
      securityLog: { db: handle.db },
      jobs: { exactConnection: handle.exactConnection },
    });
    await app.ready();

    const companyRows = await handle.db.select().from(schema.companies);
    const company = (slug: string): Company => {
      const row = companyRows.find((r) => r.slug === slug);
      if (row === undefined) throw new Error(`no company ${slug}`);
      return { id: row.id, slug: row.slug, name: row.name };
    };
    const b = company(seedB.slug);
    const peopleOfB = await handle.db
      .select({ id: schema.users.id, email: schema.users.email, name: schema.users.name })
      .from(schema.users)
      .innerJoin(schema.memberships, eq(schema.memberships.userId, schema.users.id))
      .where(eq(schema.memberships.companyId, b.id));
    const customersOfB = await handle.db
      .select({ id: schema.customers.id, name: schema.customers.name })
      .from(schema.customers)
      .where(eq(schema.customers.companyId, b.id));
    const notesOfB = await handle.db
      .select({ id: schema.customerNotes.id, body: schema.customerNotes.body })
      .from(schema.customerNotes)
      .where(eq(schema.customerNotes.companyId, b.id));

    const staffOfB = await handle.db
      .select()
      .from(schema.staffProfiles)
      .where(eq(schema.staffProfiles.companyId, b.id));
    const leaveOfB = await handle.db
      .select({ id: schema.leaveRequests.id, type: schema.leaveRequests.type })
      .from(schema.leaveRequests)
      .where(eq(schema.leaveRequests.companyId, b.id));
    const projectsOfB = await handle.db
      .select({ id: schema.projects.id, name: schema.projects.name })
      .from(schema.projects)
      .where(eq(schema.projects.companyId, b.id));
    const tasksOfB = await handle.db
      .select({ id: schema.tasks.id, title: schema.tasks.title })
      .from(schema.tasks)
      .where(eq(schema.tasks.companyId, b.id));
    const commentsOfB = await handle.db
      .select({ id: schema.taskComments.id, body: schema.taskComments.body })
      .from(schema.taskComments)
      .where(eq(schema.taskComments.companyId, b.id));
    const appointmentsOfB = await handle.db
      .select({
        id: schema.appointments.id,
        title: schema.appointments.title,
        place: schema.appointments.place,
      })
      .from(schema.appointments)
      .where(eq(schema.appointments.companyId, b.id));
    const expensesOfB = await handle.db
      .select({
        id: schema.expenses.id,
        supplier: schema.expenses.supplier,
        file: schema.expenses.receiptFile,
      })
      .from(schema.expenses)
      .where(eq(schema.expenses.companyId, b.id));
    const quotesOfB = await handle.db
      .select({
        id: schema.quotes.id,
        number: schema.quotes.number,
        reference: schema.quotes.reference,
      })
      .from(schema.quotes)
      .where(eq(schema.quotes.companyId, b.id));
    const invoicesOfB = await handle.db
      .select({
        id: schema.invoices.id,
        number: schema.invoices.number,
        reference: schema.invoices.reference,
      })
      .from(schema.invoices)
      .where(eq(schema.invoices.companyId, b.id));

    const request: Sweep['request'] = async (method, url, options = {}) => {
      nextIp += 1;
      const remoteAddress = `10.20.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
      const headers: Record<string, string> =
        method === 'GET' || method === 'HEAD'
          ? {}
          : await csrfHeaders(app, config.appOrigin, remoteAddress);
      if (options.cookie !== undefined) {
        headers.cookie = [headers.cookie, options.cookie].filter(Boolean).join('; ');
      }
      if (options.contentType !== undefined) headers['content-type'] = options.contentType;
      return app.inject({
        method,
        url,
        remoteAddress,
        headers,
        ...(options.payload === undefined ? {} : { payload: options.payload }),
      });
    };

    const secrets = new Map<string, string>();
    const cookieOf = (res: LightMyRequestResponse, name: string) =>
      [res.headers['set-cookie'] ?? []]
        .flat()
        .find((c) => c.startsWith(`${name}=`))
        ?.split(';')[0] ?? '';

    sweep = {
      a: company(seedA.slug),
      b,
      request,
      async signIn(workspace, email) {
        const res = await request('POST', `/api/c/${workspace}/session`, {
          payload: { email, password, language: 'en' },
        });
        expect(res.statusCode, `sign-in as ${email} on ${workspace}`).toBe(200);
        const secret = secrets.get(email);
        if (secret === undefined) return cookieOf(res, 'erp_session');
        const second = await request('POST', `/api/c/${workspace}/session/2fa`, {
          cookie: cookieOf(res, 'erp_2fa'),
          payload: { method: 'totp', code: totpCode(secret) },
        });
        expect(second.statusCode, `2FA as ${email} on ${workspace}`).toBe(200);
        return cookieOf(second, 'erp_session');
      },
      async withTwoFactor(email) {
        const known = secrets.get(email);
        if (known !== undefined) return known;
        const [user] = await handle.db
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(eq(schema.users.email, email));
        if (user === undefined) throw new Error(`no person ${email}`);
        const { secret } = await giveTwoFactor(handle.db, config, { id: user.id, email });
        secrets.set(email, secret);
        return secret;
      },
      async expectNoDataOfB(res) {
        for (const value of [
          b.id,
          b.name,
          ...peopleOfB.flatMap((p) => [p.id, p.email, p.name]),
          ...customersOfB.flatMap((c) => [c.id, c.name]),
          // As JSON writes a text with line breaks.
          ...notesOfB.flatMap((n) => [n.id, JSON.stringify(n.body).slice(1, -1)]),
          ...staffOfB.flatMap((s) => [s.id, s.phone ?? s.id, s.position ?? s.id]),
          ...leaveOfB.flatMap((one) => [one.id, one.type]),
          ...projectsOfB.flatMap((project) => [project.id, project.name]),
          ...tasksOfB.flatMap((task) => [task.id, task.title]),
          ...commentsOfB.flatMap((c) => [c.id, JSON.stringify(c.body).slice(1, -1)]),
          ...appointmentsOfB.flatMap((one) => [one.id, one.title, one.place ?? one.id]),
          ...expensesOfB.flatMap((one) => [one.id, one.supplier, one.file ?? one.id]),
          ...[...quotesOfB, ...invoicesOfB].flatMap(({ id, number, reference }) => [
            id,
            number ?? id,
            reference ?? id,
          ]),
        ]) {
          expect(res.body).not.toContain(value);
        }
        await Promise.resolve();
      },
      sessionsOf: (companyId) =>
        handle.db.select().from(schema.sessions).where(eq(schema.sessions.companyId, companyId)),
      async ownerOfA() {
        const email = ownerOf(seedA)?.email ?? '';
        const secret = await sweep.withTwoFactor(email);
        const cookie = await sweep.signIn(sweep.a.slug, email);
        const reauth = await request('POST', `/api/c/${sweep.a.slug}/reauth`, {
          cookie,
          payload: { method: 'totp', code: totpCode(secret) },
        });
        expect(reauth.statusCode).toBe(204);
        return cookie;
      },
      invitationsOf: (companyId) =>
        handle.db
          .select()
          .from(schema.invitations)
          .where(eq(schema.invitations.companyId, companyId))
          .orderBy(schema.invitations.id),
      peopleOfB,
      twoFactorOf: (userId) =>
        handle.db.select().from(schema.twoFactors).where(eq(schema.twoFactors.userId, userId)),
      membershipsOf: (companyId) =>
        handle.db
          .select()
          .from(schema.memberships)
          .where(eq(schema.memberships.companyId, companyId))
          .orderBy(schema.memberships.id),
      async employeeOfA() {
        const email = memberOfA?.email ?? '';
        await sweep.withTwoFactor(email);
        return sweep.signIn(sweep.a.slug, email);
      },
      staffOf: (companyId) =>
        handle.db
          .select()
          .from(schema.staffProfiles)
          .where(eq(schema.staffProfiles.companyId, companyId))
          .orderBy(schema.staffProfiles.userId),
      leaveOf: (companyId) =>
        handle.db
          .select()
          .from(schema.leaveRequests)
          .where(eq(schema.leaveRequests.companyId, companyId))
          .orderBy(schema.leaveRequests.id),
      adjustmentsOf: (companyId) =>
        handle.db
          .select()
          .from(schema.leaveAdjustments)
          .where(eq(schema.leaveAdjustments.companyId, companyId))
          .orderBy(schema.leaveAdjustments.id),
      projectsOf: async (companyId) => ({
        projects: await handle.db
          .select()
          .from(schema.projects)
          .where(eq(schema.projects.companyId, companyId))
          .orderBy(schema.projects.id),
        members: await handle.db
          .select()
          .from(schema.projectMembers)
          .where(eq(schema.projectMembers.companyId, companyId))
          .orderBy(schema.projectMembers.id),
      }),
      tasksOf: (companyId) =>
        handle.db
          .select()
          .from(schema.tasks)
          .where(eq(schema.tasks.companyId, companyId))
          .orderBy(schema.tasks.id),
      commentsOf: (companyId) =>
        handle.db
          .select()
          .from(schema.taskComments)
          .where(eq(schema.taskComments.companyId, companyId))
          .orderBy(schema.taskComments.id),
      appointmentsOf: async (companyId) => ({
        appointments: await handle.db
          .select()
          .from(schema.appointments)
          .where(eq(schema.appointments.companyId, companyId))
          .orderBy(schema.appointments.startsAt),
        people: await handle.db
          .select()
          .from(schema.appointmentPeople)
          .where(eq(schema.appointmentPeople.companyId, companyId))
          .orderBy(schema.appointmentPeople.id),
      }),
      expensesOf: (companyId) =>
        handle.db
          .select()
          .from(schema.expenses)
          .where(eq(schema.expenses.companyId, companyId))
          .orderBy(schema.expenses.id),
      quotesOf: async (companyId) => ({
        quotes: await handle.db
          .select()
          .from(schema.quotes)
          .where(eq(schema.quotes.companyId, companyId))
          .orderBy(schema.quotes.id),
        lines: await handle.db
          .select()
          .from(schema.quoteLines)
          .where(eq(schema.quoteLines.companyId, companyId))
          .orderBy(schema.quoteLines.id),
        counters: await handle.db
          .select()
          .from(schema.documentCounters)
          .where(eq(schema.documentCounters.companyId, companyId))
          .orderBy(schema.documentCounters.id),
      }),
      invoicesOf: async (companyId) => ({
        invoices: await handle.db
          .select()
          .from(schema.invoices)
          .where(eq(schema.invoices.companyId, companyId))
          .orderBy(schema.invoices.id),
        lines: await handle.db
          .select()
          .from(schema.invoiceLines)
          .where(eq(schema.invoiceLines.companyId, companyId))
          .orderBy(schema.invoiceLines.id),
        counters: await handle.db
          .select()
          .from(schema.documentCounters)
          .where(eq(schema.documentCounters.companyId, companyId))
          .orderBy(schema.documentCounters.id),
      }),
      notificationsOf: (companyId) =>
        handle.db
          .select()
          .from(schema.notifications)
          .where(eq(schema.notifications.companyId, companyId))
          .orderBy(schema.notifications.id),
      customersOf: async (companyId) => ({
        customers: await handle.db
          .select()
          .from(schema.customers)
          .where(eq(schema.customers.companyId, companyId))
          .orderBy(schema.customers.createdAt),
        tags: await handle.db
          .select()
          .from(schema.customerTags)
          .where(eq(schema.customerTags.companyId, companyId))
          .orderBy(schema.customerTags.id),
        notes: await handle.db
          .select()
          .from(schema.customerNotes)
          .where(eq(schema.customerNotes.companyId, companyId))
          .orderBy(schema.customerNotes.id),
      }),
      profileOf: async (companyId) => [
        ...(await handle.db
          .select()
          .from(schema.companyProfiles)
          .where(eq(schema.companyProfiles.companyId, companyId))),
        ...(await handle.db
          .select()
          .from(schema.companies)
          .where(eq(schema.companies.id, companyId))),
      ],
    };
    // B gets an invitation to aim at; the seed has none.
    const [inviter] = await handle.db
      .select({ userId: schema.memberships.userId })
      .from(schema.memberships)
      .where(eq(schema.memberships.companyId, b.id))
      .limit(1);
    await handle.db
      .insert(schema.invitations)
      .values(sweepRows.invitations!(b.id, inviter?.userId ?? '', at) as never);
    // B gets security events to aim at (T24): one in B, and one before sign-in, with no company,
    // that names B's person. A's Owner must see neither.
    const personOfB = peopleOfB[0]?.id ?? '';
    // B gets a notification to aim at (T26), about B's person.
    const [membershipOfB] = await sweep.membershipsOf(b.id);
    await handle.db.insert(schema.notifications).values({
      ...(sweepRows.notifications!(
        b.id,
        personOfB,
        at,
      ) as typeof schema.notifications.$inferInsert),
      subjectId: membershipOfB?.id ?? '',
    });
    await handle.db
      .insert(schema.securityEvents)
      .values([
        sweepRows.security_events!(b.id, personOfB, at) as never,
        { ...sweepRows.security_events!(b.id, personOfB, at), companyId: null } as never,
      ]);
  });

  afterAll(async () => {
    await app.close();
    await truncateAllTables(testMigrateLogin());
    await handle.close();
    rmSync(storageDir, { recursive: true, force: true });
  });

  const key = (route: { methods: string[]; url: string }) =>
    `${route.methods.join(',')} ${route.url}`;

  it('sees every route, the identity routes included', () => {
    const urls = app.routeInventory.map((route) => route.url);
    expect(urls).toContain('/api/health');
    expect(urls).toContain('/api/signup');
    expect(urls).toContain('/api/c/:workspace/session');
  });

  it('has a sweep entry for every route under the workspace path', () => {
    const missing = app.routeInventory
      .filter((route) => route.url.startsWith(workspacePrefix))
      .map(key)
      .filter((route) => !(route in companyRouteSweeps));
    expect(missing).toEqual([]);
  });

  it.each(Object.keys(companyRouteSweeps))('%s: company A can’t reach company B', async (route) => {
    await companyRouteSweeps[route]?.(sweep);
  });

  it('opens only the setup routes, and who am I and logout, before 2FA is on', () => {
    const open = app.routeInventory.filter((route) => route.access === 'two-factor-setup').map(key);
    expect(open.sort()).toEqual([...openBeforeTwoFactor].sort());
  });

  it('refuses a session without 2FA on every other route that needs one (ADM-2)', async () => {
    const employee = seedA.people.find((p) => p.role === 'employee' && p !== memberOfA);
    const cookie = await sweep.signIn(sweep.a.slug, employee?.email ?? '');
    // The jobs' routes take no session at all: their own token, or 404 (SPEC-privacy §11).
    const guarded = app.routeInventory.filter(
      (route) => !['public', 'two-factor-setup', 'job'].includes(route.access),
    );
    expect(guarded.length).toBeGreaterThan(0);
    for (const route of guarded) {
      const method = route.methods.find((m) => m !== 'HEAD') as 'GET' | 'POST';
      const url = route.url
        .replace(':workspace', sweep.a.slug)
        .replace(/:[a-zA-Z]+/g, randomUUID());
      const res = await sweep.request(method, url, { cookie, payload: {} });
      expect([key(route), res.statusCode, res.json()]).toMatchObject([
        key(route),
        403,
        { error: { code: 'TWO_FACTOR_REQUIRED' } },
      ]);
    }
  });

  // A demo company (SPEC-website §9, T24d) is an ordinary company, but anyone can have one, and its
  // Owner has no 2FA. So its session is tried on every route: on B's workspace, and in its own with
  // the ID of everything B has.
  it('a demo company’s Owner reaches nothing of company B', { timeout: 120_000 }, async () => {
    const started = await sweep.request('POST', '/api/demo', { payload: { country: 'SE' } });
    expect(started.statusCode).toBe(201);
    const cookie = [started.headers['set-cookie'] ?? []]
      .flat()
      .find((one) => one.startsWith('erp_session='))
      ?.split(';')[0];
    const own = started.json<{ workspace: { slug: string } }>().workspace.slug;
    const stateOfB = async () =>
      Object.fromEntries(
        await Promise.all(
          companyTables
            .filter((table) => table !== schema.sessions)
            .map(async (table) => {
              const id = getTableColumns(table).id as MySqlColumn;
              const rows = await handle.db
                .select()
                .from(table)
                .where(eq(table.companyId, sweep.b.id))
                .orderBy(id);
              return [getTableName(table), rows] as const;
            }),
        ),
      );
    const before = await stateOfB();
    const idsOfB = Object.values(before).map((rows) => String((rows[0] as { id: unknown }).id));

    const guarded = app.routeInventory.filter(
      (route) => route.url.startsWith(workspacePrefix) && route.access !== 'public',
    );
    for (const route of guarded) {
      const method = route.methods.find((m) => m !== 'HEAD') as 'GET' | 'POST' | undefined;
      if (method === undefined) continue;
      const at = (workspace: string, id: string) =>
        route.url.replace(':workspace', workspace).replace(/:[a-zA-Z]+/g, id);
      const theirs = await sweep.request(method, at(sweep.b.slug, idsOfB[0] ?? ''), {
        cookie,
        payload: {},
      });
      expect([key(route), theirs.statusCode]).toEqual([key(route), 401]);
      if (!/:(?!workspace)/.test(route.url)) continue;
      for (const id of idsOfB) {
        const res = await sweep.request(method, at(own, id), { cookie, payload: {} });
        // 403: what a demo can't do at all. 422: a body the route wants more in. Never a success.
        expect([key(route), [403, 404, 422].includes(res.statusCode)]).toEqual([key(route), true]);
        await sweep.expectNoDataOfB(res);
      }
    }
    expect(await stateOfB()).toEqual(before);
  });

  it('puts every other non-public route on the account-level list, with a reason', () => {
    const unexplained = app.routeInventory
      .filter((route) => !route.url.startsWith(workspacePrefix) && route.access !== 'public')
      .map(key)
      .filter((route) => !(route in accountRoutes));
    expect(unexplained).toEqual([]);
  });
});
