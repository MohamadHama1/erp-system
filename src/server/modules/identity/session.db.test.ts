// Sign-in, the session guard, logout and the workspace step against the test database (T19):
// AUTH-1, AUTH-5, SES-1, SES-2, SES-3, TEN-1 (sessions), RATE-1 (per IP) and LOG-1/LOG-2.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Writable } from 'node:stream';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csrfHeaders } from '../../../../tests/setup/csrf.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import type { SessionInfo } from '../../../shared/identity/session.ts';
import { buildApp } from '../../app.ts';
import { loadConfig } from '../../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import {
  accounts,
  companies,
  loginThrottles,
  memberships,
  sessions,
  users,
  type Role,
} from '../../db/schema/index.ts';
import { loggerOptions } from '../../logger.ts';
import { memoryMailer } from '../../mail/mailer.ts';
import { hashPassword } from './passwords.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
const password = 'violet-harbour-lantern-92';
const minute = 60_000;
const hour = 60 * minute;
const logLines: string[] = [];
const mailer = memoryMailer();
let handle: DatabaseHandle;
let app: FastifyInstance;
let clock = Date.now();
let nextIp = 1;
const ids: Record<string, string> = {};

/** Each test signs in from its own address, so the per-IP limits don't run into each other. */
function freshIp(): string {
  nextIp += 1;
  return `10.19.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
}

async function addCompany(slug: string, name: string): Promise<string> {
  const id = randomUUID();
  await handle.db
    .insert(companies)
    .values({ id, slug, slugSkeleton: slug, name, country: 'SE', createdAt: new Date(clock) });
  return id;
}

async function addPerson(name: string, email: string, passwordHash: string): Promise<string> {
  const id = randomUUID();
  const at = new Date(clock);
  await handle.db
    .insert(users)
    .values({ id, name, email, emailVerified: true, createdAt: at, updatedAt: at });
  await handle.db.insert(accounts).values({
    id: randomUUID(),
    accountId: id,
    providerId: 'credential',
    userId: id,
    password: passwordHash,
    createdAt: at,
    updatedAt: at,
  });
  return id;
}

async function addMember(companyId: string, userId: string, role: Role): Promise<void> {
  await handle.db
    .insert(memberships)
    .values({ id: randomUUID(), companyId, userId, role, createdAt: new Date(clock) });
}

beforeAll(async () => {
  handle = createDatabase(testAppLogin());
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString('utf8'));
      callback();
    },
  });
  app = await buildApp(config, {
    logger: { ...loggerOptions('info'), stream },
    identity: { db: handle.db, mailer, now: () => new Date(clock) },
    // As in production: every security event is stored too (T24).
    securityLog: { db: handle.db, now: () => new Date(clock) },
  });
  await app.ready();
});

beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
  clock = Date.now();
  logLines.length = 0;
  mailer.sent.length = 0;
  const hash = await hashPassword(password);
  ids.a = await addCompany('nordvik-lund', 'Nordvik & Lund AB');
  ids.b = await addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH');
  ids.owner = await addPerson('Astrid Lindqvist', 'astrid@nordvik-lund.example', hash);
  ids.employee = await addPerson('Layla Haddad', 'layla@nordvik-lund.example', hash);
  ids.outsider = await addPerson('Katrin Bergmann', 'katrin@bergmann.example', hash);
  ids.shared = await addPerson('Elin Sandberg', 'elin@sandberg.example', hash);
  await addMember(ids.a, ids.owner, 'owner');
  await addMember(ids.a, ids.employee, 'employee');
  await addMember(ids.b, ids.outsider, 'owner');
  await addMember(ids.a, ids.shared, 'employee');
});

afterAll(async () => {
  await app.close();
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

/** The CSRF headers plus, when given, the session cookie: what the browser sends on a write. */
async function writeHeaders(sessionCookie?: string): Promise<Record<string, string>> {
  const headers = await csrfHeaders(app, config.appOrigin, freshIp());
  if (sessionCookie !== undefined) headers.cookie = `${headers.cookie}; ${sessionCookie}`;
  return headers;
}

async function signIn(
  workspace: string,
  email: string,
  {
    secret = password,
    ip = freshIp(),
    cookie,
  }: { secret?: string; ip?: string; cookie?: string } = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url: `/api/c/${workspace}/session`,
    remoteAddress: ip,
    headers: await writeHeaders(cookie),
    payload: { email, password: secret, language: 'en' },
  });
}

/** The `name=value` part of the session cookie a response set. */
function sessionCookie(res: LightMyRequestResponse): string {
  const setCookie = [res.headers['set-cookie'] ?? []].flat();
  const cookie = setCookie.find((header) => header.startsWith('erp_session='));
  if (cookie === undefined) throw new Error('no session cookie');
  return cookie.split(';')[0] ?? '';
}

async function signedInAs(workspace: string, email: string): Promise<string> {
  const res = await signIn(workspace, email);
  expect(res.statusCode).toBe(200);
  return sessionCookie(res);
}

function whoAmI(workspace: string, cookie?: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'GET',
    url: `/api/c/${workspace}/session`,
    remoteAddress: freshIp(),
    ...(cookie === undefined ? {} : { headers: { cookie } }),
  });
}

async function logout(workspace: string, cookie: string): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'DELETE',
    url: `/api/c/${workspace}/session`,
    remoteAddress: freshIp(),
    headers: await writeHeaders(cookie),
  });
}

const sessionRows = () => handle.db.select().from(sessions);
const events = (name: string) =>
  logLines.filter((line) => line.includes(`"securityEvent":"${name}"`));

describe('signing in', () => {
  it('signs a member in to their workspace with a session cookie (SES-1)', async () => {
    const res = await signIn('nordvik-lund', 'Layla@Nordvik-Lund.example');
    expect(res.statusCode).toBe(200);
    expect(res.json<SessionInfo>()).toEqual({
      user: { id: ids.employee, name: 'Layla Haddad', email: 'layla@nordvik-lund.example' },
      role: 'employee',
      workspace: { slug: 'nordvik-lund', name: 'Nordvik & Lund AB', country: 'SE' },
      twoFactorEnabled: false,
    });
    expect(res.headers['cache-control']).toBe('no-store');
    const setCookie = [res.headers['set-cookie'] ?? []]
      .flat()
      .find((c) => c.startsWith('erp_session='));
    expect(setCookie).toMatch(
      /^erp_session=[^;]+; Max-Age=43200; Path=\/; HttpOnly; SameSite=Strict$/,
    );
    expect(await sessionRows()).toMatchObject([{ userId: ids.employee, companyId: ids.a }]);
    expect(res.body).not.toContain((await sessionRows())[0]?.token);
    expect(events('login_succeeded')).toHaveLength(1);
  });

  it('answers a wrong password, an unknown email and a non-member the same (AUTH-5)', async () => {
    const answers = [
      await signIn('nordvik-lund', 'layla@nordvik-lund.example', { secret: 'not-the-password-1' }),
      await signIn('nordvik-lund', 'nobody@nordvik-lund.example'),
      await signIn('nordvik-lund', 'katrin@bergmann.example'), // right password, wrong workspace
    ];
    const shape = (res: LightMyRequestResponse) => {
      const { error } = res.json<{ error: Record<string, unknown> }>();
      return {
        status: res.statusCode,
        error: { ...error, requestId: undefined },
        sessionCookie: [res.headers['set-cookie'] ?? []]
          .flat()
          .some((c) => c.startsWith('erp_session')),
      };
    };
    expect(shape(answers[0]!)).toEqual({
      status: 401,
      error: {
        code: 'INVALID_CREDENTIALS',
        message: expect.any(String) as string,
        requestId: undefined,
      },
      sessionCookie: false,
    });
    expect(answers.map(shape)).toEqual([
      shape(answers[0]!),
      shape(answers[0]!),
      shape(answers[0]!),
    ]);
    expect(await sessionRows()).toEqual([]);
    const failed = events('login_failed');
    expect(failed.map((line) => (JSON.parse(line) as { reason: string }).reason)).toEqual([
      'credentials',
      'credentials',
      'not-a-member',
    ]);
    expect(failed.join('')).toContain('k***@bergmann.example');
  });

  it('takes about as long for an unknown email and a non-member as for a wrong password (AUTH-5)', async () => {
    // Each path checks a password with Argon2id, about 30 ms here. A path that skipped it (as a
    // library update could) would answer an unknown email in a few ms. The bounds are wide so
    // the test isn't flaky; they still catch the missing hash.
    const timed = async (email: string, secret: string) => {
      const at = performance.now();
      const res = await signIn('nordvik-lund', email, { secret });
      expect(res.statusCode).toBe(401);
      return performance.now() - at;
    };
    const median = (times: number[]) => [...times].sort((a, b) => a - b)[2] ?? 0;
    await timed('warm-up@nordvik-lund.example', 'not-the-password-1');
    const known = ['layla', 'astrid', 'elin', 'layla', 'astrid'];
    const emails = { layla: 'layla@nordvik-lund.example', astrid: 'astrid@nordvik-lund.example' };
    const times = {
      wrongPassword: [] as number[],
      unknown: [] as number[],
      nonMember: [] as number[],
    };
    for (const [i, name] of known.entries()) {
      const email = name === 'elin' ? 'elin@sandberg.example' : emails[name as 'layla' | 'astrid'];
      times.wrongPassword.push(await timed(email, 'not-the-password-1'));
      times.unknown.push(await timed(`nobody${i}@nordvik-lund.example`, 'not-the-password-1'));
      times.nonMember.push(await timed('katrin@bergmann.example', password));
    }
    const base = median(times.wrongPassword);
    for (const kind of ['unknown', 'nonMember'] as const) {
      const ratio = median(times[kind]) / base;
      expect(
        ratio,
        `${kind}: ${median(times[kind]).toFixed(1)} ms vs ${base.toFixed(1)} ms`,
      ).toBeGreaterThan(0.5);
      expect(ratio, kind).toBeLessThan(2);
    }
  });

  it('answers 404 for an unknown workspace', async () => {
    const res = await signIn('no-such-company', 'layla@nordvik-lund.example');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'WORKSPACE_NOT_FOUND' } });
  });

  it('needs the CSRF token and the app’s Origin (SES-3)', async () => {
    const payload = { email: 'layla@nordvik-lund.example', password, language: 'en' };
    const noToken = await app.inject({
      method: 'POST',
      url: '/api/c/nordvik-lund/session',
      headers: { origin: config.appOrigin },
      payload,
    });
    const otherSite = await app.inject({
      method: 'POST',
      url: '/api/c/nordvik-lund/session',
      headers: { ...(await writeHeaders()), origin: 'https://evil.example' },
      payload,
    });
    expect([noToken.statusCode, otherSite.statusCode]).toEqual([403, 403]);
    expect(await sessionRows()).toEqual([]);
  });

  it('allows 10 tries per 15 minutes from one IP, then 429 (RATE-1)', async () => {
    const ip = freshIp();
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const res = await signIn('nordvik-lund', `guess${attempt}@example.com`, { ip });
      expect(res.statusCode).toBe(401);
    }
    const eleventh = await signIn('nordvik-lund', 'layla@nordvik-lund.example', { ip });
    expect(eleventh.statusCode).toBe(429);
    expect(eleventh.headers['retry-after']).toBeDefined();
  });

  it('gives a new session at every sign-in, and ends the browser’s previous one', async () => {
    // Someone else signs in to their own company in the same browser (one workspace per browser).
    const first = await signedInAs('nordvik-lund', 'elin@sandberg.example');
    const second = sessionCookie(
      await signIn('bergmann-haustechnik', 'katrin@bergmann.example', { cookie: first }),
    );
    expect(second).not.toBe(first);
    expect(await sessionRows()).toMatchObject([{ userId: ids.outsider, companyId: ids.b }]);
    expect((await whoAmI('nordvik-lund', first)).statusCode).toBe(401);
    expect((await whoAmI('bergmann-haustechnik', second)).statusCode).toBe(200);
  });

  it('keeps the previous session when the new sign-in fails', async () => {
    const first = await signedInAs('nordvik-lund', 'elin@sandberg.example');
    const res = await signIn('bergmann-haustechnik', 'katrin@bergmann.example', {
      cookie: first,
      secret: 'not-the-password-1',
    });
    expect(res.statusCode).toBe(401);
    expect((await whoAmI('nordvik-lund', first)).statusCode).toBe(200);
  });

  it('never logs the password or the session token (LOG-2)', async () => {
    await signedInAs('nordvik-lund', 'layla@nordvik-lund.example');
    await signIn('nordvik-lund', 'layla@nordvik-lund.example', { secret: 'not-the-password-1' });
    const [row] = await sessionRows();
    const logs = logLines.join('');
    expect(logs).not.toContain(password);
    expect(logs).not.toContain('not-the-password-1');
    expect(logs).not.toContain(row?.token);
    expect(logs).not.toContain('layla@nordvik-lund.example');
  });
});

describe('the account slowdown (RATE-1)', () => {
  /** A wrong password for `email`, each from its own IP, so only the per-email count applies. */
  async function fail(email: string): Promise<LightMyRequestResponse> {
    return signIn('nordvik-lund', email, { secret: 'not-the-password-1' });
  }

  it('slows one email down after 5 failures, and emails the account’s owner once', async () => {
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect((await fail('layla@nordvik-lund.example')).statusCode).toBe(401);
    }
    expect(mailer.sent).toEqual([]);
    expect((await fail('layla@nordvik-lund.example')).statusCode).toBe(401);
    expect(mailer.sent.map((m) => m.to)).toEqual(['layla@nordvik-lund.example']);
    expect(mailer.sent[0]?.text).toContain('Layla Haddad');

    // Even the right password waits now.
    const blocked = await signIn('nordvik-lund', 'layla@nordvik-lund.example');
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBe('30');
    expect(events('login_throttled')).toHaveLength(1);
    expect(await sessionRows()).toEqual([]);

    // A slowdown, not a lockout: after the wait, the right password works and the count restarts.
    clock += 30_000;
    expect((await signIn('nordvik-lund', 'layla@nordvik-lund.example')).statusCode).toBe(200);
    expect((await fail('layla@nordvik-lund.example')).statusCode).toBe(401);
    expect((await signIn('nordvik-lund', 'layla@nordvik-lund.example')).statusCode).toBe(200);
    expect(mailer.sent).toHaveLength(1);
  });

  it('counts tries made at the same moment, so a burst from many addresses can’t slip past', async () => {
    const burst = await Promise.all(
      Array.from({ length: 8 }, () => fail('layla@nordvik-lund.example')),
    );
    const codes = burst.map((res) => res.statusCode).sort((a, b) => a - b);
    expect(codes).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
    expect(mailer.sent.map((m) => m.to)).toEqual(['layla@nordvik-lund.example']);
  });

  it('doubles each wait, up to 15 minutes', async () => {
    for (let attempt = 1; attempt <= 5; attempt += 1) await fail('layla@nordvik-lund.example');
    const waits: string[] = [];
    for (let round = 0; round < 7; round += 1) {
      const blocked = await fail('layla@nordvik-lund.example');
      expect(blocked.statusCode).toBe(429);
      waits.push(String(blocked.headers['retry-after']));
      clock += Number(blocked.headers['retry-after']) * 1000;
      expect((await fail('layla@nordvik-lund.example')).statusCode).toBe(401);
    }
    expect(waits).toEqual(['30', '60', '120', '240', '480', '900', '900']);
  });

  it('slows an unknown email down the same way, without sending anything (AUTH-5)', async () => {
    const shape = (res: LightMyRequestResponse) => [res.statusCode, res.headers['retry-after']];
    const known: unknown[] = [];
    const unknown: unknown[] = [];
    for (let attempt = 1; attempt <= 6; attempt += 1) {
      known.push(shape(await fail('layla@nordvik-lund.example')));
      unknown.push(shape(await fail('nobody@nordvik-lund.example')));
    }
    expect(unknown).toEqual(known);
    expect(mailer.sent.map((m) => m.to)).toEqual(['layla@nordvik-lund.example']);
  });

  it('forgets failures after 24 hours', async () => {
    for (let attempt = 1; attempt <= 4; attempt += 1) await fail('layla@nordvik-lund.example');
    clock += 24 * hour;
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      expect((await fail('layla@nordvik-lund.example')).statusCode).toBe(401);
    }
    expect((await signIn('nordvik-lund', 'layla@nordvik-lund.example')).statusCode).toBe(200);
  });

  it('doesn’t store the email itself', async () => {
    await fail('layla@nordvik-lund.example');
    const rows = await handle.db.select().from(loginThrottles);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain('layla');
  });
});

describe('the session guard', () => {
  it('answers who is signed in, and 401 without a session', async () => {
    const cookie = await signedInAs('nordvik-lund', 'astrid@nordvik-lund.example');
    const res = await whoAmI('nordvik-lund', cookie);
    expect(res.statusCode).toBe(200);
    expect(res.json<SessionInfo>()).toMatchObject({ role: 'owner', user: { id: ids.owner } });
    expect((await whoAmI('nordvik-lund')).statusCode).toBe(401);
  });

  it('refuses a forged cookie and clears it', async () => {
    const cookie = await signedInAs('nordvik-lund', 'astrid@nordvik-lund.example');
    const [token] = decodeURIComponent(cookie.split('=')[1] ?? '').split('.');
    const forged = `erp_session=${encodeURIComponent(`${token}.c2lnbmF0dXJl`)}`;
    const res = await whoAmI('nordvik-lund', forged);
    expect(res.statusCode).toBe(401);
    expect([res.headers['set-cookie'] ?? []].flat().join()).toMatch(/erp_session=;.*Max-Age=0/);
    expect(events('session_refused').join('')).toContain('"reason":"no-session"');
  });

  it('refuses a session in another workspace, without ending it (TEN-1)', async () => {
    const cookie = await signedInAs('nordvik-lund', 'elin@sandberg.example');
    const res = await whoAmI('bergmann-haustechnik', cookie);
    expect(res.statusCode).toBe(401);
    expect(res.body).not.toContain('Bergmann');
    expect([res.headers['set-cookie'] ?? []].flat()).toEqual([]);
    expect(events('session_refused').join('')).toContain('"reason":"other-workspace"');
    expect((await whoAmI('nordvik-lund', cookie)).statusCode).toBe(200);
  });

  it.each([
    ['employee', 'layla@nordvik-lund.example', 30],
    ['owner', 'astrid@nordvik-lund.example', 15],
  ] as const)('ends an idle %s session after %i minutes (SES-2)', async (_role, email, idle) => {
    const cookie = await signedInAs('nordvik-lund', email);
    clock += (idle - 1) * minute;
    expect((await whoAmI('nordvik-lund', cookie)).statusCode).toBe(200);
    clock += idle * minute;
    const res = await whoAmI('nordvik-lund', cookie);
    expect(res.statusCode).toBe(401);
    expect(await sessionRows()).toEqual([]);
    expect(events('session_refused').join('')).toContain('"reason":"idle"');
  });

  it.each([
    ['employee', 'layla@nordvik-lund.example', 12],
    ['owner', 'astrid@nordvik-lund.example', 8],
  ] as const)('ends an active %s session after %i hours (SES-2)', async (_role, email, hours) => {
    const cookie = await signedInAs('nordvik-lund', email);
    const end = clock + hours * hour;
    while (clock + 10 * minute < end) {
      clock += 10 * minute;
      expect((await whoAmI('nordvik-lund', cookie)).statusCode).toBe(200);
    }
    clock = end;
    expect((await whoAmI('nordvik-lund', cookie)).statusCode).toBe(401);
    expect(await sessionRows()).toEqual([]);
  });

  it('writes lastSeenAt at most once a minute', async () => {
    const cookie = await signedInAs('nordvik-lund', 'layla@nordvik-lund.example');
    const start = clock;
    clock += 30_000;
    await whoAmI('nordvik-lund', cookie);
    expect((await sessionRows())[0]?.lastSeenAt.getTime()).toBe(start);
    clock += 30_000;
    await whoAmI('nordvik-lund', cookie);
    expect((await sessionRows())[0]?.lastSeenAt.getTime()).toBe(clock);
  });

  it('ends the session once the membership is disabled', async () => {
    const cookie = await signedInAs('nordvik-lund', 'layla@nordvik-lund.example');
    await handle.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: new Date(clock) })
      .where(eq(memberships.userId, ids.employee ?? ''));
    expect((await whoAmI('nordvik-lund', cookie)).statusCode).toBe(401);
    expect(await sessionRows()).toEqual([]);
    expect(events('session_refused').join('')).toContain('"reason":"membership"');
  });
});

describe('logging out', () => {
  it('deletes the session on the server and clears the cookie (SES-2)', async () => {
    const cookie = await signedInAs('nordvik-lund', 'layla@nordvik-lund.example');
    const res = await logout('nordvik-lund', cookie);
    expect(res.statusCode).toBe(204);
    expect([res.headers['set-cookie'] ?? []].flat().join()).toMatch(/erp_session=;.*Max-Age=0/);
    expect(await sessionRows()).toEqual([]);
    expect((await whoAmI('nordvik-lund', cookie)).statusCode).toBe(401);
    expect(events('logout')).toHaveLength(1);
  });

  it('needs the CSRF token (SES-3)', async () => {
    const cookie = await signedInAs('nordvik-lund', 'layla@nordvik-lund.example');
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/c/nordvik-lund/session',
      headers: { origin: config.appOrigin, cookie },
    });
    expect(res.statusCode).toBe(403);
    expect(await sessionRows()).toHaveLength(1);
  });
});

describe('every non-public route needs a session (AUTH-1)', () => {
  /** `METHOD /path` for each route in SPEC-platform §5.2's table of public routes. */
  function listedPublicRoutes(): Set<string> {
    const spec = readFileSync(
      new URL('../../../../spec/SPEC-platform.md', import.meta.url),
      'utf8',
    );
    const section = spec.slice(
      spec.indexOf('**The public routes (AUTH-1).**'),
      spec.indexOf('### 5.3'),
    );
    const listed = new Set<string>();
    for (const row of section.split('\n').filter((line) => line.startsWith('| `'))) {
      const firstCell = row.split('|')[1] ?? '';
      for (const [, route] of firstCell.matchAll(/`([A-Z]+ \/[^`]*)`/g)) listed.add(route ?? '');
    }
    return listed;
  }

  it('has exactly the public routes SPEC-platform §5.2 lists', () => {
    const listed = listedPublicRoutes();
    expect(listed.size).toBeGreaterThan(10);
    const publicRoutes = new Set(
      app.routeInventory
        .filter((route) => route.access === 'public')
        .flatMap((route) =>
          route.methods.filter((m) => m !== 'HEAD').map((m) => `${m} ${route.url}`),
        ),
    );
    // Every public route the app has is on the list...
    expect([...publicRoutes].filter((route) => !listed.has(route))).toEqual([]);
    // ...and every API route on the list exists. The page routes exist only once the client is built.
    const listedApi = [...listed].filter((route) => route.includes(' /api/'));
    expect(listedApi.filter((route) => !publicRoutes.has(route))).toEqual([]);
  });

  it('answers 401 without one', async () => {
    const privateRoutes = app.routeInventory.filter((route) => route.access !== 'public');
    expect(privateRoutes.length).toBeGreaterThan(0);
    for (const route of privateRoutes) {
      for (const method of route.methods.filter((m) => m !== 'HEAD')) {
        const res = await app.inject({
          method: method as 'GET',
          url: route.url.replace(':workspace', 'nordvik-lund'),
          // There are more routes than one address may ask for in a minute (RATE-1).
          remoteAddress: freshIp(),
          headers: method === 'GET' ? {} : await writeHeaders(),
        });
        expect(res.statusCode, `${method} ${route.url}`).toBe(401);
      }
    }
  });
});

describe('step 1: the workspace', () => {
  it('answers a workspace’s name, and 404 for an unknown address', async () => {
    const found = await app.inject({
      method: 'GET',
      url: '/api/c/nordvik-lund',
      remoteAddress: freshIp(),
    });
    expect(found.statusCode).toBe(200);
    expect(found.json()).toEqual({ slug: 'nordvik-lund', name: 'Nordvik & Lund AB' });
    const missing = await app.inject({
      method: 'GET',
      url: '/api/c/no-such-company',
      remoteAddress: freshIp(),
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toMatchObject({ error: { code: 'WORKSPACE_NOT_FOUND' } });
  });

  it('allows 30 lookups a minute from one IP (RATE-1)', async () => {
    const ip = freshIp();
    for (let lookup = 1; lookup <= 30; lookup += 1) {
      const res = await app.inject({
        method: 'GET',
        url: `/api/c/guess-${lookup}`,
        remoteAddress: ip,
      });
      expect(res.statusCode).toBe(404);
    }
    const res = await app.inject({ method: 'GET', url: '/api/c/nordvik-lund', remoteAddress: ip });
    expect(res.statusCode).toBe(429);
  });
});

describe('“Forgot your workspace?”', () => {
  async function remind(email: string, ip = freshIp()): Promise<LightMyRequestResponse> {
    return app.inject({
      method: 'POST',
      url: '/api/workspace-reminder',
      remoteAddress: ip,
      headers: await writeHeaders(),
      payload: { email, language: 'sv' },
    });
  }

  it('emails the person’s workspace, with its sign-in link', async () => {
    const res = await remind('Elin@Sandberg.example');
    expect(res.statusCode).toBe(202);
    expect(mailer.sent).toHaveLength(1);
    const [email] = mailer.sent;
    expect(email?.to).toBe('elin@sandberg.example');
    expect(email?.subject).toBe('Dina arbetsytor i ERP System');
    expect(email?.text).toContain(
      'Nordvik & Lund AB\nhttps://erp.example.com/c/nordvik-lund/login',
    );
    expect(email?.text).not.toContain('Bergmann');
  });

  it('sends nothing for a switched-off membership, and answers the same', async () => {
    const known = await remind('elin@sandberg.example');
    mailer.sent.length = 0;
    await handle.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: new Date(clock) })
      .where(eq(memberships.userId, ids.shared ?? ''));
    const res = await remind('elin@sandberg.example');
    expect([res.statusCode, res.body]).toEqual([known.statusCode, known.body]);
    expect(mailer.sent).toEqual([]);
  });

  it('answers an unknown email the same, and sends nothing (AUTH-5)', async () => {
    const known = await remind('elin@sandberg.example');
    const unknown = await remind('nobody@sandberg.example');
    expect([unknown.statusCode, unknown.body]).toEqual([known.statusCode, known.body]);
    expect(mailer.sent.map((m) => m.to)).toEqual(['elin@sandberg.example']);
    expect(logLines.join('')).not.toContain('nobody@sandberg.example');
    // LOG-1: both are logged, with the email masked.
    const requested = logLines.filter((l) =>
      l.includes('"securityEvent":"workspace_reminder_requested"'),
    );
    expect(requested).toHaveLength(2);
    expect(requested[1]).toContain('"email":"n***@sandberg.example"');
  });

  it('allows 3 an hour per email, from any IP, then 429 (RATE-1)', async () => {
    for (let request = 1; request <= 3; request += 1) {
      expect((await remind('nobody@sandberg.example')).statusCode).toBe(202);
    }
    const fourth = await remind('nobody@sandberg.example');
    expect(fourth.statusCode).toBe(429);
    expect(Number(fourth.headers['retry-after'])).toBeGreaterThan(0);
    expect((await remind('someone-else@sandberg.example')).statusCode).toBe(202);
    clock += hour;
    expect((await remind('nobody@sandberg.example')).statusCode).toBe(202);
  });

  it('allows 10 an hour from one IP (RATE-1)', async () => {
    const ip = freshIp();
    for (let request = 1; request <= 10; request += 1) {
      expect((await remind(`person${request}@example.com`, ip)).statusCode).toBe(202);
    }
    expect((await remind('elin@sandberg.example', ip)).statusCode).toBe(429);
    expect(mailer.sent).toEqual([]);
  });
});
