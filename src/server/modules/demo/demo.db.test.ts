// The demo company (SPEC-website §9, T24d) through the app, with a test for each abuse case in its
// threat model (§9.4). The TEN-1 sweep in tests/tenancy.db.test.ts includes a demo company too.
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, getTableColumns, getTableName, is } from 'drizzle-orm';
import { MySqlColumn, MySqlTable } from 'drizzle-orm/mysql-core';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { makePng } from '../../../../tests/fixtures/images.ts';
import { makePdf } from '../../../../tests/fixtures/pdfs.ts';
import { csrfHeaders } from '../../../../tests/setup/csrf.ts';
import {
  createIdentityApp,
  testPassword,
  type IdentityApp,
} from '../../../../tests/setup/identity-app.ts';
import { demoLifetimeMs, demoUploads } from '../../../shared/identity/demo.ts';
import { emptyCustomer } from '../../../shared/customers/customer.ts';
import type { SessionInfo } from '../../../shared/identity/session.ts';
import { isDemoWorkspace } from '../../../shared/identity/workspace-address.ts';
import * as schema from '../../db/schema/index.ts';
import { demosAtOnce } from '../identity/demo.ts';
import type { CompanyTable } from '../identity/scope.ts';
import { deleteEndedDemos } from './cleanup.ts';
import { demosPerHour } from './routes.ts';

const minute = 60_000;
const jobsToken = randomBytes(32).toString('base64url');
let t: IdentityApp;
let storageDir: string;

beforeAll(async () => {
  storageDir = await mkdtemp(join(tmpdir(), 'erp-demo-'));
  t = await createIdentityApp({ storageDir, databaseLimits: true, jobs: { jobsToken } });
});
beforeEach(async () => {
  await t.reset();
});
afterAll(async () => {
  await t.close();
  await rm(storageDir, { recursive: true, force: true });
});

interface StartedDemo {
  info: SessionInfo;
  session: string;
  workspace: string;
  companyId: string;
}

const cookieOf = (res: LightMyRequestResponse, name: string) =>
  [res.headers['set-cookie'] ?? []]
    .flat()
    .find((cookie) => cookie.startsWith(`${name}=`))
    ?.split(';')[0] ?? '';

const start = (country: string, options: { ip?: string; cookies?: string[] } = {}) =>
  t.request('POST', '/api/demo', { payload: { country }, ...options });

async function startDemo(country: 'SE' | 'DE' = 'SE'): Promise<StartedDemo> {
  const res = await start(country);
  expect(res.statusCode, res.body).toBe(201);
  const info = res.json<SessionInfo>();
  const workspace = info.workspace.slug;
  const [company] = await t.db
    .select({ id: schema.companies.id })
    .from(schema.companies)
    .where(eq(schema.companies.slug, workspace));
  return { info, session: cookieOf(res, 'erp_session'), workspace, companyId: company?.id ?? '' };
}

const codeOf = (res: LightMyRequestResponse) =>
  res.json<{ error?: { code?: string } }>().error?.code;

/** Demo companies with nothing in them, as good as real ones to the limit. */
const fillers = (count: number) =>
  t.db.insert(schema.companies).values(
    Array.from({ length: count }, (_, i) => ({
      id: randomUUID(),
      slug: `filler-${i}`,
      slugSkeleton: `filler${i}`,
      name: 'Filler',
      country: 'SE' as const,
      isDemo: true,
      createdAt: new Date(t.clock.now),
    })),
  );

describe('POST /api/demo', { timeout: 30_000 }, () => {
  it.each([
    ['SE', 'Nordvik & Lund AB', 'Astrid Lindqvist'],
    ['DE', 'Bergmann Haustechnik GmbH', 'Katrin Bergmann'],
  ] as const)(
    'signs the visitor in as the Owner of a company in %s',
    async (country, name, who) => {
      const { info, session, workspace } = await startDemo(country);
      expect(info).toEqual({
        user: { id: info.user.id, name: who, email: info.user.email },
        role: 'owner',
        workspace: { slug: workspace, name, country },
        twoFactorEnabled: false,
        demoEndsAt: new Date(t.clock.now + demoLifetimeMs).toISOString(),
      });
      expect(isDemoWorkspace(workspace)).toBe(true);
      expect(info.user.email).toMatch(/@demo\.invalid$/);

      const me = await t.request('GET', `/api/c/${workspace}/session`, { cookies: [session] });
      expect(me.json()).toEqual(info);
      const projects = await t.request('GET', `/api/c/${workspace}/projects`, {
        cookies: [session],
      });
      expect(projects.statusCode).toBe(200);
      expect(projects.json<{ total: number }>().total).toBeGreaterThan(0);
    },
  );

  it('sets an ordinary session cookie, and never caches the answer (SES-1)', async () => {
    const res = await start('SE');
    const cookie = [res.headers['set-cookie'] ?? []]
      .flat()
      .find((one) => one.startsWith('erp_session='));
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(res.headers['cache-control']).toBe('no-store');
    // No device cookie: nobody signs in to this company a second time.
    expect(cookieOf(res, 'erp_device')).toBe('');
  });

  it('stores who started it and from where, for tracing abuse (LOG-1)', async () => {
    const res = await start('SE', { ip: '192.0.2.44' });
    const { user } = res.json<SessionInfo>();
    const [event] = await t.stored('demo_started');
    expect(event).toMatchObject({ outcome: 'succeeded', userId: user.id, ip: '192.0.2.44' });
    expect(event?.companyId).toMatch(/^[0-9a-f-]{36}$/);
    expect(t.logText()).not.toContain(user.email);
  });

  it('refuses any other body, and a request without a CSRF token (INP-1, SES-3)', async () => {
    for (const payload of [{}, { country: 'FR' }, { country: 'SE', name: 'My company' }]) {
      expect((await t.request('POST', '/api/demo', { payload })).statusCode).toBe(422);
    }
    const { origin } = await csrfHeaders(t.app, t.config.appOrigin, '10.90.0.1');
    const bare = await t.app.inject({
      method: 'POST',
      url: '/api/demo',
      remoteAddress: '10.90.0.1',
      headers: { origin: origin ?? '' },
      payload: { country: 'SE' },
    });
    expect(bare.statusCode).toBe(403);
    expect(await t.db.$count(schema.companies)).toBe(0);
  });

  it('ends the session the browser had, as any sign-in does (SES-1)', async () => {
    const company = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
    const astrid = await t.addPerson('Astrid', 'astrid@nordvik-lund.example');
    await t.addMember(company, astrid.id, 'owner');
    const own = await t.signIn('nordvik-lund', astrid);
    const res = await start('SE', { cookies: [own] });
    expect(res.statusCode).toBe(201);
    const after = await t.request('GET', '/api/c/nordvik-lund/session', { cookies: [own] });
    expect(after.statusCode).toBe(401);
  });

  it('leaves nothing behind when filling it fails', async () => {
    // A file where the uploads folder should be: the receipts, which come last, can't be saved.
    const blocked = join(storageDir, 'not-a-folder');
    await writeFile(blocked, '');
    const broken = await createIdentityApp({ storageDir: blocked });
    try {
      const res = await broken.request('POST', '/api/demo', { payload: { country: 'SE' } });
      expect(res.statusCode).toBe(500);
      expect(cookieOf(res, 'erp_session')).toBe('');
      expect(await broken.db.$count(schema.companies)).toBe(0);
      expect(await broken.db.$count(schema.users)).toBe(0);
      expect(await broken.stored('demo_started')).toEqual([]);
    } finally {
      await broken.close();
    }
  });
});

describe('starting too many (RATE-1)', { timeout: 60_000 }, () => {
  it(`refuses the 4th from one address in an hour, and lets others go on`, async () => {
    const ip = '192.0.2.50';
    // The start of an hour, so the three starts and the fourth are in the same one.
    t.clock.now = Math.ceil(t.clock.now / (60 * minute)) * 60 * minute;
    for (let n = 0; n < demosPerHour; n += 1) {
      expect((await start('SE', { ip })).statusCode).toBe(201);
    }
    const fourth = await start('SE', { ip });
    expect(fourth.statusCode).toBe(429);
    expect(codeOf(fourth)).toBe('RATE_LIMITED');
    expect(Number(fourth.headers['retry-after'])).toBeGreaterThan(0);
    expect(await t.stored('demo_refused')).toMatchObject([
      { outcome: 'blocked', ip, details: { limit: 'per-hour' }, companyId: null },
    ]);
    expect(await t.db.$count(schema.companies)).toBe(demosPerHour);
    expect((await start('SE', { ip: '192.0.2.51' })).statusCode).toBe(201);
  });

  it('refuses the 51st at once, whoever asks', async () => {
    await fillers(demosAtOnce - 1);
    expect((await start('DE')).statusCode).toBe(201);
    const res = await start('DE');
    expect(res.statusCode).toBe(429);
    expect(codeOf(res)).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBe('600');
    expect(cookieOf(res, 'erp_session')).toBe('');
    expect(await t.stored('demo_refused')).toMatchObject([{ details: { limit: 'at-once' } }]);
    expect(await t.db.$count(schema.companies)).toBe(demosAtOnce);
  });
});

describe('a demo’s session', { timeout: 30_000 }, () => {
  it('works in no other workspace, and no other session works in the demo (SES-1)', async () => {
    const company = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
    const astrid = await t.addPerson('Astrid', 'astrid@nordvik-lund.example');
    await t.addMember(company, astrid.id, 'owner');
    const own = await t.signIn('nordvik-lund', astrid);
    const [demo, other] = [await startDemo('SE'), await startDemo('SE')];
    for (const [workspace, session] of [
      ['nordvik-lund', demo.session],
      [other.workspace, demo.session],
      [demo.workspace, own],
      [demo.workspace, other.session],
    ] as const) {
      for (const path of ['session', 'projects', 'members', 'company']) {
        const res = await t.request('GET', `/api/c/${workspace}/${path}`, { cookies: [session] });
        expect([workspace, path, res.statusCode]).toEqual([workspace, path, 401]);
      }
    }
  });

  it('ends after 15 idle minutes, as every Owner’s does (SES-2)', async () => {
    const { workspace, session } = await startDemo();
    const at = t.clock.now;
    const me = () => t.request('GET', `/api/c/${workspace}/session`, { cookies: [session] });
    t.clock.now = at + 14 * minute;
    expect((await me()).statusCode).toBe(200);
    t.clock.now = at + 30 * minute;
    expect((await me()).statusCode).toBe(401);
  });

  it('ends when the demo does, before anything has deleted it', async () => {
    const { workspace, session } = await startDemo();
    const at = t.clock.now;
    const me = () => t.request('GET', `/api/c/${workspace}/session`, { cookies: [session] });
    for (let used = 10; used < 120; used += 10) {
      t.clock.now = at + used * minute;
      expect((await me()).statusCode).toBe(200);
    }
    t.clock.now = at + demoLifetimeMs;
    expect((await me()).statusCode).toBe(401);
    expect(await t.db.$count(schema.sessions)).toBe(0);
    expect(await t.db.$count(schema.companies)).toBe(1);
    const refusals = await t.stored('session_refused');
    expect(refusals.at(-1)?.details).toMatchObject({ reason: 'expired' });
  });

  it('is the only way in: nobody can sign in with a password', async () => {
    const { workspace, info } = await startDemo();
    for (const password of ['', testPassword]) {
      const res = await t.request('POST', `/api/c/${workspace}/session`, {
        payload: { email: info.user.email, password, language: 'en' },
      });
      expect([401, 422]).toContain(res.statusCode);
      expect(cookieOf(res, 'erp_session')).toBe('');
    }
  });
});

describe('what a demo company can’t do', { timeout: 30_000 }, () => {
  it('refuses every change to the account, every invitation, and what needs a code', async () => {
    const { workspace, session, companyId } = await startDemo();
    const members = await t.db
      .select()
      .from(schema.memberships)
      .where(eq(schema.memberships.companyId, companyId));
    const employee = members.find((member) => member.role === 'employee');
    const other = employee?.id ?? '';
    const [invoice] = await t.db.select({ id: schema.invoices.id }).from(schema.invoices).limit(1);
    const before = await t.db.select().from(schema.users);
    const theirEmail = before.find((person) => person.id === employee?.userId)?.email;
    const attempts: [method: 'POST' | 'PUT', path: string, payload?: object][] = [
      ['POST', 'two-factor/setup'],
      ['POST', 'two-factor/setup/confirm', { code: '123456' }],
      ['POST', 'two-factor/backup-codes'],
      ['POST', 'reauth', { method: 'totp', code: '123456' }],
      ['POST', 'invitations', { email: 'someone@example.com', role: 'employee', language: 'en' }],
      ['POST', `invitations/${randomUUID()}/resend`],
      ['POST', `members/${other}/role`, { role: 'manager' }],
      ['POST', `members/${other}/status`, { status: 'disabled' }],
      ['POST', `members/${other}/two-factor-reset`, { language: 'en' }],
      ['PUT', 'company/bank', { bankgiro: '991-2346' }],
      ['PUT', 'company/country', { country: 'DE' }],
      ['POST', 'privacy/export', { scope: 'company', language: 'en' }],
      ['POST', `privacy/members/${other}/erase`, { email: theirEmail }],
      ['POST', 'privacy/company/delete', { workspace, exported: true }],
      ['POST', `invoices/${invoice?.id ?? ''}/cancel`, { updatedAt: '2027-01-13T09:00:00.000Z' }],
    ];
    for (const [method, path, payload] of attempts) {
      const res = await t.request(method, `/api/c/${workspace}/${path}`, {
        cookies: [session],
        ...(payload === undefined ? {} : { payload }),
      });
      expect([path, res.statusCode, codeOf(res)]).toEqual([path, 403, 'DEMO_COMPANY']);
    }
    const denied = t.events('access_denied').filter((line) => line.includes('demo-company'));
    expect(denied).toHaveLength(attempts.length);
    expect(await t.db.select().from(schema.users)).toEqual(before);
    expect(await t.db.$count(schema.accounts)).toBe(0);
    expect(await t.db.$count(schema.twoFactors)).toBe(0);
    expect(await t.db.$count(schema.invitations)).toBe(0);
    expect(t.mailer.sent).toEqual([]);
  });

  it('sends no email, whoever asks for one', async () => {
    const { info, workspace } = await startDemo();
    const { email } = info.user;
    // Anyone can ask for these, and the address is on the demo's own pages.
    await t.request('POST', '/api/password-reset', { payload: { email, language: 'en' } });
    await t.request('POST', '/api/workspace-reminder', { payload: { email, language: 'en' } });
    for (let n = 0; n < 6; n += 1) {
      await t.request('POST', `/api/c/${workspace}/session`, {
        payload: { email, password: 'wrong', language: 'en' },
      });
    }
    // Another company's Owner invites someone in a demo.
    const company = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
    const astrid = await t.addPerson('Astrid', 'astrid@nordvik-lund.example');
    await t.addMember(company, astrid.id, 'owner');
    const own = await t.signIn('nordvik-lund', astrid);
    await t.request('POST', '/api/c/nordvik-lund/invitations', {
      cookies: [own],
      payload: { email: `new.${email}`, role: 'employee', language: 'en' },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(t.mailer.sent.filter((message) => message.to.endsWith('@demo.invalid'))).toEqual([]);
    expect(t.logText()).toContain('mail: not sent, because it belongs to a demo company');
    expect(t.logText()).not.toContain(email);
  });
});

describe('files in a demo company (RATE-1)', { timeout: 30_000 }, () => {
  it(`takes ${demoUploads.max}, and no more after that`, async () => {
    const { workspace, session } = await startDemo();
    const upload = () =>
      t.request('PUT', `/api/c/${workspace}/company/logo`, {
        cookies: [session],
        body: makePng(),
        contentType: 'image/png',
      });
    for (let n = 0; n < demoUploads.max; n += 1) expect((await upload()).statusCode).toBe(200);
    const res = await upload();
    expect([res.statusCode, codeOf(res)]).toEqual([409, 'DEMO_UPLOADS_FULL']);
    // A new hour doesn't start the count again.
    t.clock.now += 14 * minute;
    expect((await upload()).statusCode).toBe(409);
    expect((await t.stored('rate_limit_exceeded'))[0]?.details).toEqual({ limit: 'demo-uploads' });
  });

  it('takes a receipt of 2 MB at most, where other companies’ may be 5', async () => {
    const { workspace, session, companyId } = await startDemo();
    const [expense] = await t.db
      .select()
      .from(schema.expenses)
      .where(eq(schema.expenses.companyId, companyId))
      .limit(1);
    const url = `/api/c/${workspace}/expenses/${expense?.id ?? ''}/receipt?updatedAt=${
      expense?.updatedAt.toISOString() ?? ''
    }`;
    const upload = (bytes: number) => {
      const empty = makePdf().length;
      return t.request('PUT', url, {
        cookies: [session],
        body: makePdf({ text: 'x'.repeat(bytes - empty) }),
        contentType: 'application/pdf',
      });
    };
    const tooBig = await upload(demoUploads.maxBytes + 1000);
    expect(tooBig.statusCode).toBe(422);
    expect(tooBig.json()).toMatchObject({ error: { fields: { body: 'demo-size' } } });
    // Whatever this expense's status allows, the size is no longer what stands in the way.
    expect((await upload(demoUploads.maxBytes - 1000)).statusCode).not.toBe(422);
  });
});

describe('deleting the demos whose time is over', { timeout: 60_000 }, () => {
  const cleanUp = (headers: Record<string, string> = { authorization: `Bearer ${jobsToken}` }) =>
    t.app.inject({ method: 'POST', url: '/api/jobs/demo-cleanup', headers });
  const companyTables = Object.values(schema as Record<string, unknown>).filter(
    (value): value is CompanyTable =>
      is(value, MySqlTable) &&
      is((getTableColumns(value) as Record<string, unknown>).companyId, MySqlColumn),
  );
  /** How many rows a company has in each table that has any. */
  async function rowsOf(companyId: string): Promise<Record<string, number>> {
    const counts: Record<string, number> = {};
    for (const table of companyTables) {
      const count = await t.db.$count(table, eq(table.companyId, companyId));
      if (count > 0) counts[getTableName(table)] = count;
    }
    return counts;
  }
  const filesOf = (companyId: string) => existsSync(join(storageDir, 'uploads/finance', companyId));

  it('deletes every row and file of one, and leaves younger demos and real companies', async () => {
    const real = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
    const astrid = await t.addPerson('Astrid', 'astrid@nordvik-lund.example');
    await t.addMember(real, astrid.id, 'owner');
    const old = await startDemo('SE');
    const typed = await t.request('POST', `/api/c/${old.workspace}/customers`, {
      cookies: [old.session],
      payload: { ...emptyCustomer('SE'), name: 'Typed by a visitor' },
    });
    expect(typed.statusCode, typed.body).toBe(201);
    t.clock.now += 30 * minute;
    const young = await startDemo('DE');
    const youngRows = await rowsOf(young.companyId);
    expect(Object.keys(await rowsOf(old.companyId)).length).toBeGreaterThan(15);
    expect([filesOf(old.companyId), filesOf(young.companyId)]).toEqual([true, true]);

    t.clock.now += 90 * minute;
    const res = await cleanUp();
    expect([res.statusCode, res.json()]).toEqual([200, { deleted: 1 }]);
    // Its security events stay for 90 days (LOG-4), and nothing else does.
    expect(Object.keys(await rowsOf(old.companyId))).toEqual(['security_events']);
    expect([filesOf(old.companyId), filesOf(young.companyId)]).toEqual([false, true]);
    expect(await rowsOf(young.companyId)).toEqual(youngRows);
    const people = (await t.db.select().from(schema.users)).map((person) => person.email);
    expect(people).toContain('astrid@nordvik-lund.example');
    expect(people).toHaveLength(5);
    const left = (await t.db.select().from(schema.companies)).map((company) => company.id);
    expect(left.sort()).toEqual([real, young.companyId].sort());
    // Nobody can sign up with a demo's address, so none is kept back.
    expect(await t.db.$count(schema.retiredWorkspaces)).toBe(0);
    expect(await t.stored('demo_deleted')).toMatchObject([
      { outcome: 'succeeded', companyId: old.companyId },
    ]);
    expect((await cleanUp()).json()).toEqual({ deleted: 0 });
  });

  it('answers without the token as if the address didn’t exist, and deletes nothing', async () => {
    await fillers(1);
    t.clock.now += demoLifetimeMs;
    const attempts: Record<string, string>[] = [{}, { authorization: 'Bearer wrong' }];
    for (const headers of attempts) {
      const res = await cleanUp(headers);
      expect([res.statusCode, codeOf(res)]).toEqual([404, 'NOT_FOUND']);
    }
    expect(await t.db.$count(schema.companies)).toBe(1);
    expect(await t.stored('job_trigger_refused')).toHaveLength(2);
  });

  it('goes on when one can’t be deleted, and then says it failed', async () => {
    const [gone, errors]: [string[], string[]] = [[], []];
    const cleaning = deleteEndedDemos(
      {
        demos: { ended: () => Promise.resolve(['first', 'second', 'third']) },
        erase: (companyId) =>
          companyId === 'second'
            ? Promise.reject(new Error('no'))
            : Promise.resolve({ leftovers: [] }),
        log: { error: (_details, message) => errors.push(message) },
      },
      new Date(),
      (companyId) => gone.push(companyId),
    );
    await expect(cleaning).rejects.toThrow('no');
    expect(gone).toEqual(['first', 'third']);
    expect(errors).toEqual(['a demo company could not be deleted']);
  });
});
