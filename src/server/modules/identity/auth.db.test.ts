// Better Auth as set up in auth.ts, against the test database (SPEC-identity §3, T19 design):
// sessions belong to one workspace and only to active members (TEN-1), the cookie has every SES-1
// flag, and the client IP comes only from the header our server sets.
import { randomUUID } from 'node:crypto';
import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import { loadConfig } from '../../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import { accounts, companies, memberships, sessions, users } from '../../db/schema/index.ts';
import { loggedError } from '../../logger.ts';
import {
  createAuth,
  inWorkspace,
  sessionCookieName,
  sessionMaxAgeMs,
  twoFactorCookieName,
  type Auth,
} from './auth.ts';
import { hashPassword } from './passwords.ts';

const password = 'violet-harbour-lantern-92';
const clock = new Date();
const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
let handle: DatabaseHandle;
let auth: Auth;
let companyA: string;
let companyB: string;
let member: string;
/** What Better Auth logs: it goes to the app's log, never straight to the console. */
const log = { error: vi.fn<(details: object, message: string) => void>() };

async function addCompany(slug: string): Promise<string> {
  const id = randomUUID();
  await handle.db.insert(companies).values({
    id,
    slug,
    slugSkeleton: slug,
    name: slug,
    country: 'SE',
    createdAt: clock,
  });
  return id;
}

async function addPerson(email: string): Promise<string> {
  const id = randomUUID();
  await handle.db.insert(users).values({
    id,
    name: 'Test Person',
    email,
    emailVerified: true,
    createdAt: clock,
    updatedAt: clock,
  });
  await handle.db.insert(accounts).values({
    id: randomUUID(),
    accountId: id,
    providerId: 'credential',
    userId: id,
    password: await hashPassword(password),
    createdAt: clock,
    updatedAt: clock,
  });
  return id;
}

function headers(extra: Record<string, string> = {}): Headers {
  return new Headers({ 'user-agent': 'vitest', 'x-erp-client-ip': '203.0.113.7', ...extra });
}

async function signIn(companyId: string, email: string, secret = password) {
  return inWorkspace(companyId, async (scope) => {
    try {
      const result = await auth.api.signInEmail({
        body: { email, password: secret },
        headers: headers(),
        returnHeaders: true,
      });
      return { ok: true as const, result, scope };
    } catch (error) {
      return { ok: false as const, error, scope };
    }
  });
}

beforeAll(() => {
  handle = createDatabase(testAppLogin());
  auth = createAuth({ config, db: handle.db, now: () => clock, log });
});

beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
  companyA = await addCompany('company-a');
  companyB = await addCompany('company-b');
  member = await addPerson('member@example.com');
  await handle.db.insert(memberships).values({
    id: randomUUID(),
    companyId: companyA,
    userId: member,
    role: 'employee',
    createdAt: clock,
  });
});

afterAll(async () => {
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

describe('signing in', () => {
  it('creates a session for the workspace, stamped with our clock', async () => {
    const outcome = await signIn(companyA, 'member@example.com');
    expect(outcome.ok).toBe(true);
    const rows = await handle.db.select().from(sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: member,
      companyId: companyA,
      createdAt: clock,
      lastSeenAt: clock,
      expiresAt: new Date(clock.getTime() + sessionMaxAgeMs),
      userAgent: 'vitest',
      ipAddress: '203.0.113.7',
    });
    expect(rows[0]?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('accepts any case of the email', async () => {
    expect((await signIn(companyA, 'Member@Example.com')).ok).toBe(true);
  });

  it('sets the session cookie with every SES-1 flag (test config: no Secure, no __Host-)', async () => {
    const outcome = await signIn(companyA, 'member@example.com');
    if (!outcome.ok) throw new Error('sign-in failed');
    const [cookie] = outcome.result.headers.getSetCookie();
    expect(cookie).toMatch(
      /^erp_session=[^;]+; Max-Age=43200; Path=\/; HttpOnly; SameSite=Strict$/,
    );
  });

  it('uses __Host- and Secure in production', () => {
    const production = { ...config, nodeEnv: 'production' as const };
    expect(sessionCookieName(production)).toBe('__Host-erp_session');
    const options = createAuth({
      config: production,
      db: handle.db,
      now: () => clock,
      log,
    }).options;
    expect(options.advanced?.cookies?.session_token).toEqual({
      name: '__Host-erp_session',
      attributes: { secure: true, httpOnly: true, sameSite: 'strict', path: '/' },
    });
    expect(options.advanced?.useSecureCookies).toBe(false);
    // The pending 2FA step's cookie has the same flags (T20).
    expect(twoFactorCookieName(production)).toBe('__Host-erp_2fa');
    expect(options.advanced?.cookies?.two_factor).toEqual({
      name: '__Host-erp_2fa',
      attributes: { secure: true, httpOnly: true, sameSite: 'strict', path: '/' },
    });
  });

  it('ignores X-Forwarded-For: the IP only comes from our own header', async () => {
    await inWorkspace(companyA, () =>
      auth.api.signInEmail({
        body: { email: 'member@example.com', password },
        headers: new Headers({ 'x-forwarded-for': '198.51.100.99', 'user-agent': 'vitest' }),
      }),
    );
    const [row] = await handle.db.select().from(sessions);
    expect(row?.ipAddress).not.toBe('198.51.100.99');
  });

  it('gives a new session ID at every sign-in (SES-2)', async () => {
    await signIn(companyA, 'member@example.com');
    await signIn(companyA, 'member@example.com');
    const rows = await handle.db.select({ id: sessions.id, token: sessions.token }).from(sessions);
    expect(new Set(rows.map((row) => row.id)).size).toBe(2);
    expect(new Set(rows.map((row) => row.token)).size).toBe(2);
  });
});

describe('Better Auth’s own log lines (LOG-2)', () => {
  it('go to the app’s log, which keeps the session ID out when a lookup fails', async () => {
    const outcome = await signIn(companyA, 'member@example.com');
    if (!outcome.ok) throw new Error('sign-in failed');
    const cookie = outcome.result.headers.getSetCookie()[0]?.split(';')[0] ?? '';
    const [session] = await handle.db.select({ token: sessions.token }).from(sessions);
    const token = session?.token ?? 'none';
    expect(decodeURIComponent(cookie)).toContain(token);

    const gone = createDatabase(testAppLogin());
    await gone.close(); // every query fails from here on
    const printed = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    log.error.mockClear();
    const failing = createAuth({ config, db: gone.db, now: () => clock, log });
    await expect(failing.api.getSession({ headers: headers({ cookie }) })).rejects.toThrow();
    expect(printed).not.toHaveBeenCalled();
    printed.mockRestore();

    const [details, message] = log.error.mock.calls[0] ?? [];
    expect(message).toBe('Better Auth: INTERNAL_SERVER_ERROR');
    const { err } = details as { err: Error };
    expect(err.message).toContain(token); // what the console would have shown
    expect(JSON.stringify(loggedError(err))).not.toContain(token);
  });
});

describe('refusing', () => {
  it('refuses a right password for a workspace the person isn’t a member of', async () => {
    const outcome = await signIn(companyB, 'member@example.com');
    expect(outcome.ok).toBe(false);
    expect(isAPIError(outcome.ok ? undefined : outcome.error)).toBe(true);
    expect(outcome.scope.refusedAsNonMember).toBe(true);
    expect(await handle.db.select().from(sessions)).toEqual([]);
  });

  it('refuses a disabled membership', async () => {
    await handle.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: clock })
      .where(eq(memberships.userId, member));
    const outcome = await signIn(companyA, 'member@example.com');
    expect(outcome.ok).toBe(false);
    expect(outcome.scope.refusedAsNonMember).toBe(true);
    expect(await handle.db.select().from(sessions)).toEqual([]);
  });

  it('refuses a wrong password and an unknown email, without blaming the membership', async () => {
    for (const [email, secret] of [
      ['member@example.com', 'wrong-password-entirely'],
      ['nobody@example.com', password],
    ] as const) {
      const outcome = await signIn(companyA, email, secret);
      expect(outcome.ok).toBe(false);
      expect(outcome.scope.refusedAsNonMember).toBe(false);
      const error = outcome.ok ? undefined : outcome.error;
      expect(isAPIError(error) && error.statusCode).toBe(401);
    }
    expect(await handle.db.select().from(sessions)).toEqual([]);
  });

  it('creates no session outside a workspace sign-in', async () => {
    await expect(
      auth.api.signInEmail({ body: { email: 'member@example.com', password }, headers: headers() }),
    ).rejects.toSatisfy(isAPIError);
    expect(await handle.db.select().from(sessions)).toEqual([]);
  });

  it('has no sign-up through Better Auth', async () => {
    await expect(
      auth.api.signUpEmail({
        body: { email: 'new@example.com', password, name: 'New Person' },
        headers: headers(),
      }),
    ).rejects.toSatisfy(isAPIError);
    expect(await handle.db.select().from(users).where(eq(users.email, 'new@example.com'))).toEqual(
      [],
    );
  });
});

describe('reading the session back', () => {
  it('finds the session from its signed cookie, and nothing from a forged one', async () => {
    const outcome = await signIn(companyA, 'member@example.com');
    if (!outcome.ok) throw new Error('sign-in failed');
    const cookie = outcome.result.headers.getSetCookie()[0]?.split(';')[0] ?? '';
    const found = await auth.api.getSession({ headers: headers({ cookie }) });
    expect(found?.session.companyId).toBe(companyA);
    expect(found?.user.id).toBe(member);

    const [name, value = ''] = cookie.split('=');
    const token = decodeURIComponent(value).split('.')[0] ?? '';
    const forged = await auth.api.getSession({
      headers: headers({ cookie: `${name}=${encodeURIComponent(`${token}.forged-signature`)}` }),
    });
    expect(forged).toBeNull();
    const unsigned = await auth.api.getSession({
      headers: headers({ cookie: `${name}=${token}` }),
    });
    expect(unsigned).toBeNull();
  });
});

describe('the sign-up link’s passwordless session (T20)', () => {
  const start = (userId: string) =>
    inWorkspace(companyA, () =>
      auth.api.startVerifiedSession({ body: { userId }, headers: headers() }),
    );

  it('starts a session for someone without 2FA', async () => {
    await expect(start(member)).resolves.toEqual({ userId: member });
    expect(await handle.db.select().from(sessions)).toHaveLength(1);
  });

  it('refuses anyone with 2FA on, so it can never skip the code', async () => {
    await handle.db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, member));
    const error: unknown = await start(member).catch((caught: unknown) => caught);
    expect(isAPIError(error) && error.statusCode).toBe(401);
    expect(await handle.db.select().from(sessions)).toEqual([]);
  });
});
