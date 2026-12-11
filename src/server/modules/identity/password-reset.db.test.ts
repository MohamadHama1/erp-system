// Password reset against the test database (T22, "T22: design and threat model"): AUTH-3 (the new
// password), AUTH-5 (one answer for every email), AUTH-6 (32-byte hashed links, 30 minutes, single
// use, a new request cancels older links, every session ends, a notification), SES-2, RATE-1 and
// LOG-1/LOG-2.
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { csrfHeaders } from '../../../../tests/setup/csrf.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import { totpCode } from '../../../../tests/setup/totp.ts';
import { giveTwoFactor } from '../../../../tests/setup/two-factor.ts';
import type { PasswordResetDone } from '../../../shared/identity/password-reset.ts';
import { buildApp } from '../../app.ts';
import { loadConfig } from '../../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import {
  accounts,
  companies,
  memberships,
  passwordResetTokens,
  sessions,
  users,
  verifications,
  type Role,
} from '../../db/schema/index.ts';
import { loggerOptions } from '../../logger.ts';
import { memoryMailer } from '../../mail/mailer.ts';
import { issueResetLink } from './password-reset.ts';
import { hashPassword, verifyPassword } from './passwords.ts';
import { hashLinkToken } from './tokens.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
const password = 'violet-harbour-lantern-92';
// The new passwords: other test values, made from the one above.
const newPassword = `${password}-meadow`;
const otherNewPassword = `${password}-orchard`;
const minute = 60_000;
const logLines: string[] = [];
const mailer = memoryMailer();
let handle: DatabaseHandle;
let app: FastifyInstance;
let clock = Date.now();
let nextIp = 1;
const ids: Record<string, string> = {};
const secrets: Record<string, string> = {};
const astrid = 'astrid@nordvik-lund.example';
const elin = 'elin@sandberg.example';
const unknown = 'nobody@nordvik-lund.example';

/** Each request comes from its own address, so the per-IP limits don't run into each other. */
function freshIp(): string {
  nextIp += 1;
  return `10.22.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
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
  ids.owner = await addPerson('Astrid Lindqvist', astrid, hash);
  ids.elin = await addPerson('Elin Sandberg', elin, hash);
  await addMember(ids.a, ids.owner, 'owner');
  // Elin works for both companies, so a reset ends her sessions in both.
  await addMember(ids.a, ids.elin, 'employee');
  await addMember(ids.b, ids.elin, 'manager');
  for (const [key, email] of [
    ['owner', astrid],
    ['elin', elin],
  ] as const) {
    secrets[key] = (await giveTwoFactor(handle.db, config, { id: ids[key]!, email })).secret;
  }
});

afterAll(async () => {
  await app.close();
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

/** The `name=value` part of a cookie a response set, or undefined. */
function cookieFrom(res: LightMyRequestResponse, name: string): string | undefined {
  const header = [res.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith(`${name}=`));
  return header?.split(';')[0];
}

async function post(
  url: string,
  { cookies = [], payload, ip = freshIp() }: { cookies?: string[]; payload?: object; ip?: string },
): Promise<LightMyRequestResponse> {
  const headers = await csrfHeaders(app, config.appOrigin, ip);
  if (cookies.length > 0) headers.cookie = [headers.cookie, ...cookies].join('; ');
  return app.inject({ method: 'POST', url, remoteAddress: ip, headers, payload });
}

const requestReset = (email: string, { language = 'en', ip = freshIp() } = {}) =>
  post('/api/password-reset', { payload: { email, language }, ip });
const lookup = (token: string, ip = freshIp()) =>
  post('/api/password-reset/lookup', { payload: { token }, ip });
const complete = (token: string, secret = newPassword, language = 'en', ip = freshIp()) =>
  post('/api/password-reset/complete', { payload: { token, password: secret, language }, ip });

/** The link is made after the answer, so its email arrives a moment later. */
async function emailsArrive(count: number): Promise<void> {
  await vi.waitFor(() => expect(mailer.sent).toHaveLength(count));
}

/** The token in a reset email's link. */
function tokenIn(index = -1): string {
  const match = /\/password-reset#([A-Za-z0-9_-]+)$/m.exec(mailer.sent.at(index)?.text ?? '');
  if (match?.[1] === undefined) throw new Error('no reset link in that email');
  return match[1];
}

/** Asks for a link for this email and waits for it: its token. */
async function resetLinkFor(email: string): Promise<string> {
  const before = mailer.sent.length;
  expect((await requestReset(email)).statusCode).toBe(202);
  await emailsArrive(before + 1);
  return tokenIn();
}

const signInStep = (workspace: string, email: string, secret: string) =>
  post(`/api/c/${workspace}/session`, { payload: { email, password: secret, language: 'en' } });

/** A full sign-in with password and code: the session cookie. */
async function signedIn(who: 'owner' | 'elin', email: string, workspace = 'nordvik-lund') {
  const first = await signInStep(workspace, email, password);
  expect(first.json()).toEqual({ next: 'two-factor' });
  const res = await post(`/api/c/${workspace}/session/2fa`, {
    cookies: [cookieFrom(first, 'erp_2fa')!],
    payload: { method: 'totp', code: totpCode(secrets[who]!) },
  });
  expect(res.statusCode).toBe(200);
  return cookieFrom(res, 'erp_session')!;
}

const whoAmI = (workspace: string, cookie: string) =>
  app.inject({
    method: 'GET',
    url: `/api/c/${workspace}/session`,
    remoteAddress: freshIp(),
    headers: { cookie },
  });

const events = (name: string) =>
  logLines.filter((line) => line.includes(`"securityEvent":"${name}"`));
const resetRows = () => handle.db.select().from(passwordResetTokens);
const storedHash = async (userId: string) =>
  (
    await handle.db
      .select({ password: accounts.password })
      .from(accounts)
      .where(eq(accounts.userId, userId))
  )[0]?.password ?? '';

describe('asking for a link (AUTH-5, AUTH-6)', () => {
  it('answers the same for every email, and only an account gets a link', async () => {
    const forUnknown = await requestReset(unknown);
    const forElin = await requestReset(elin, { language: 'sv' });
    expect(forUnknown.statusCode).toBe(202);
    expect(forElin.statusCode).toBe(202);
    expect(forElin.body).toBe(forUnknown.body);
    expect(forElin.json()).toEqual({ status: 'check-email' });
    expect(cookieFrom(forElin, 'erp_session')).toBeUndefined();

    await emailsArrive(1);
    const [email] = mailer.sent;
    expect(email?.to).toBe(elin);
    expect(email?.subject).toBe('Återställ ditt lösenord till ERP System');
    expect(email?.text).toContain('Elin Sandberg');
    const token = tokenIn();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/); // 32 random bytes

    // Only the hash is stored, and the link works for 30 minutes.
    const [row] = await resetRows();
    expect(row).toMatchObject({ userId: ids.elin, tokenHash: hashLinkToken(token) });
    expect(row?.expiresAt.getTime()).toBe(clock + 30 * minute);
    expect(JSON.stringify(await resetRows())).not.toContain(token);
  });

  it('takes the email however it’s typed', async () => {
    await requestReset('  Elin@Sandberg.EXAMPLE ');
    await emailsArrive(1);
    expect(mailer.sent[0]?.to).toBe(elin);
  });

  it('a new request cancels the older link', async () => {
    const first = await resetLinkFor(elin);
    const second = await resetLinkFor(elin);
    expect((await lookup(first)).statusCode).toBe(410);
    expect((await lookup(second)).statusCode).toBe(200);
    expect(await resetRows()).toHaveLength(1);
  });

  it('two requests at the same moment leave one working link', async () => {
    const answers = await Promise.all([requestReset(elin), requestReset(elin)]);
    expect(answers.map((res) => res.statusCode)).toEqual([202, 202]);
    await emailsArrive(2);
    const found = await Promise.all([lookup(tokenIn(0)), lookup(tokenIn(1))]);
    expect(found.map((res) => res.statusCode).sort()).toEqual([200, 410]);
    expect(await resetRows()).toHaveLength(1);
  });

  it('making links for one person at the same moment works every time, and leaves one', async () => {
    // Straight to the function, so the five transactions really overlap: without the lock on the
    // person's row, their deletes and inserts deadlock and some fail.
    const made = await Promise.allSettled(
      Array.from({ length: 5 }, () => issueResetLink(handle.db, ids.elin!, new Date(clock))),
    );
    expect(made.map((result) => result.status)).toEqual(Array(5).fill('fulfilled'));
    expect(await resetRows()).toHaveLength(1);
  });

  it('clears away expired links when a new one is made', async () => {
    await resetLinkFor(astrid);
    clock += 31 * minute;
    await resetLinkFor(elin);
    expect((await resetRows()).map((row) => row.userId)).toEqual([ids.elin]);
  });

  it('allows 3 requests an hour per email, for unknown emails too (RATE-1)', async () => {
    for (const email of [elin, unknown]) {
      for (let i = 0; i < 3; i += 1) expect((await requestReset(email)).statusCode).toBe(202);
      const fourth = await requestReset(email);
      expect(fourth.statusCode).toBe(429);
      expect(Number(fourth.headers['retry-after'])).toBeGreaterThan(0);
    }
    expect((await requestReset(astrid)).statusCode).toBe(202);
    expect(events('rate_limit_exceeded').join()).toContain('"scope":"password-reset-email"');
    await emailsArrive(4); // Elin's three and Astrid's one
  });

  it('allows 10 requests an hour per IP (RATE-1)', async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) {
      expect((await requestReset(`person${i}@example.com`, { ip })).statusCode).toBe(202);
    }
    expect((await requestReset('person10@example.com', { ip })).statusCode).toBe(429);
  });

  it.each([
    ['no email', { language: 'en' }],
    ['not an email', { email: 'elin', language: 'en' }],
    ['an unknown language', { email: elin, language: 'fr' }],
    ['an extra field', { email: elin, language: 'en', workspace: 'nordvik-lund' }],
  ])('refuses %s with 422 (INP-1)', async (_case, payload) => {
    const res = await post('/api/password-reset', { payload });
    expect(res.statusCode).toBe(422);
  });

  it('logs the request with a masked email (LOG-1, LOG-2)', async () => {
    await requestReset(elin);
    await requestReset(unknown);
    const lines = events('password_reset_requested').join();
    expect(lines).toContain('e***@sandberg.example');
    expect(lines).toContain('n***@nordvik-lund.example');
    expect(lines).not.toContain(elin);
  });
});

describe('the link (AUTH-6)', () => {
  it('shows whose password it changes, and isn’t cached', async () => {
    const res = await lookup(await resetLinkFor(elin));
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ email: elin });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('refuses a token that was never sent', async () => {
    for (const res of [await lookup('x'.repeat(43)), await complete('x'.repeat(43))]) {
      expect(res.statusCode).toBe(410);
      expect(res.json()).toMatchObject({ error: { code: 'LINK_INVALID' } });
    }
    expect(events('password_reset_link_invalid')).toHaveLength(2);
  });

  it('works for 30 minutes, and not after', async () => {
    const token = await resetLinkFor(elin);
    clock += 30 * minute - 1;
    expect((await lookup(token)).statusCode).toBe(200);
    clock += 1;
    expect((await lookup(token)).statusCode).toBe(410);
    expect((await complete(token)).statusCode).toBe(410);
    expect(await verifyPassword(await storedHash(ids.elin!), password)).toBe(true);
  });

  it('allows 10 lookups and 10 changes per 15 minutes per IP (RATE-1)', async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i += 1) expect((await lookup('x'.repeat(43), ip)).statusCode).toBe(410);
    expect((await lookup('x'.repeat(43), ip)).statusCode).toBe(429);
    for (let i = 0; i < 10; i += 1) {
      expect((await complete('x'.repeat(43), newPassword, 'en', ip)).statusCode).toBe(410);
    }
    expect((await complete('x'.repeat(43), newPassword, 'en', ip)).statusCode).toBe(429);
  });
});

describe('setting the new password (AUTH-2, AUTH-3, AUTH-6, SES-2)', () => {
  it('changes the password, and the next sign-in still asks for the code', async () => {
    const res = await complete(await resetLinkFor(elin));
    expect(res.statusCode).toBe(200);
    expect(cookieFrom(res, 'erp_session')).toBeUndefined(); // nobody is signed in by a reset
    expect(res.json<PasswordResetDone>()).toEqual({
      workspaces: [
        { slug: 'bergmann-haustechnik', name: 'Bergmann Haustechnik GmbH' },
        { slug: 'nordvik-lund', name: 'Nordvik & Lund AB' },
      ],
    });

    expect(await storedHash(ids.elin!)).toMatch(/^\$argon2id\$/);
    expect((await signInStep('nordvik-lund', elin, password)).statusCode).toBe(401);
    expect((await signInStep('nordvik-lund', elin, newPassword)).json()).toEqual({
      next: 'two-factor',
    });
  });

  it('lists only the workspaces where the person is still active', async () => {
    await handle.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: new Date(clock) })
      .where(and(eq(memberships.companyId, ids.a!), eq(memberships.userId, ids.elin!)));
    const res = await complete(await resetLinkFor(elin));
    expect(res.json<PasswordResetDone>().workspaces).toEqual([
      { slug: 'bergmann-haustechnik', name: 'Bergmann Haustechnik GmbH' },
    ]);
  });

  it('ends every session of the person, in every workspace, and nobody else’s', async () => {
    const inA = await signedIn('elin', elin, 'nordvik-lund');
    const inB = await signedIn('elin', elin, 'bergmann-haustechnik');
    const astridSession = await signedIn('owner', astrid);
    expect((await whoAmI('nordvik-lund', inA)).statusCode).toBe(200);

    await complete(await resetLinkFor(elin));
    expect((await whoAmI('nordvik-lund', inA)).statusCode).toBe(401);
    expect((await whoAmI('bergmann-haustechnik', inB)).statusCode).toBe(401);
    expect(await handle.db.select().from(sessions).where(eq(sessions.userId, ids.elin!))).toEqual(
      [],
    );
    expect((await whoAmI('nordvik-lund', astridSession)).statusCode).toBe(200);
    expect(events('password_reset_completed').join()).toContain('"sessionsEnded":2');
  });

  it('ends a sign-in that was waiting for its code', async () => {
    const step = cookieFrom(await signInStep('nordvik-lund', elin, password), 'erp_2fa')!;
    await complete(await resetLinkFor(elin));
    const res = await post('/api/c/nordvik-lund/session/2fa', {
      cookies: [step],
      payload: { method: 'totp', code: totpCode(secrets.elin!) },
    });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ error: { code: 'TWO_FACTOR_EXPIRED' } });
    expect(cookieFrom(res, 'erp_session')).toBeUndefined();
  });

  it('works once', async () => {
    const token = await resetLinkFor(elin);
    expect((await complete(token)).statusCode).toBe(200);
    expect((await complete(token, otherNewPassword)).statusCode).toBe(410);
    expect((await lookup(token)).statusCode).toBe(410);
    expect(await verifyPassword(await storedHash(ids.elin!), newPassword)).toBe(true);
    expect(await resetRows()).toEqual([]);
  });

  it('used in two tabs at once, changes the password once', async () => {
    const token = await resetLinkFor(elin);
    const results = await Promise.all([complete(token), complete(token, otherNewPassword)]);
    expect(results.map((res) => res.statusCode).sort()).toEqual([200, 410]);
    const stored = await storedHash(ids.elin!);
    const matches = await Promise.all(
      [newPassword, otherNewPassword].map((secret) => verifyPassword(stored, secret)),
    );
    expect(matches.filter(Boolean)).toHaveLength(1);
    expect(mailer.sent.filter((m) => m.subject.includes('changed'))).toHaveLength(1);
  });

  it('deletes the person’s other links too', async () => {
    const token = await resetLinkFor(elin);
    // A second link for the same person can only exist if a request raced this one; add it directly.
    const other = 'y'.repeat(43);
    await handle.db.insert(passwordResetTokens).values({
      id: randomUUID(),
      userId: ids.elin!,
      tokenHash: hashLinkToken(other),
      expiresAt: new Date(clock + 30 * minute),
      createdAt: new Date(clock),
    });
    expect((await complete(token)).statusCode).toBe(200);
    expect((await lookup(other)).statusCode).toBe(410);
  });

  it.each([
    ['too short', 'short-pass', 'too-short'],
    ['on the breached list', 'password1234', 'breached'],
    ['built from the person’s name', 'sandberg-harbour-lantern', 'personal'],
  ])('refuses a password %s, and the link still works', async (_case, secret, problem) => {
    const token = await resetLinkFor(elin);
    const res = await complete(token, secret);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ error: { fields: { 'body.password': problem } } });
    expect((await complete(token)).statusCode).toBe(200);
  });

  it('emails the person that the password changed, in the page’s language', async () => {
    await complete(await resetLinkFor(elin), newPassword, 'de');
    await emailsArrive(2);
    const notice = mailer.sent[1];
    expect(notice?.to).toBe(elin);
    expect(notice?.subject).toBe('Ihr Passwort für ERP System wurde geändert');
    expect(notice?.text).toContain('Elin Sandberg');
    expect(notice?.text).toContain('https://erp.example.com/login/reset');
  });

  it('clears the login slowdown for that email', async () => {
    for (let i = 0; i < 5; i += 1) {
      expect((await signInStep('nordvik-lund', elin, `wrong-${i}`)).statusCode).toBe(401);
    }
    expect((await signInStep('nordvik-lund', elin, password)).statusCode).toBe(429);
    await complete(await resetLinkFor(elin));
    expect((await signInStep('nordvik-lund', elin, newPassword)).json()).toEqual({
      next: 'two-factor',
    });
  });

  it('refuses a body with an extra field or no language (INP-1)', async () => {
    const token = await resetLinkFor(elin);
    for (const payload of [
      { token, password: newPassword, language: 'en', email: astrid },
      { token, password: newPassword },
    ]) {
      expect((await post('/api/password-reset/complete', { payload })).statusCode).toBe(422);
    }
    expect((await lookup(token)).statusCode).toBe(200);
  });

  it('logs the change, and never the token or the password (LOG-1, LOG-2)', async () => {
    const token = await resetLinkFor(elin);
    await complete(token);
    const [completed] = events('password_reset_completed');
    expect(completed).toContain(`"userId":"${ids.elin}"`);
    expect(completed).toContain('"outcome":"succeeded"');
    const all = logLines.join();
    expect(all).not.toContain(token);
    expect(all).not.toContain(newPassword);
    expect(all).not.toContain(elin);
  });

  it('leaves the 2FA step rows of other people alone', async () => {
    await signInStep('nordvik-lund', astrid, password);
    const before = await handle.db.select().from(verifications);
    await complete(await resetLinkFor(elin));
    expect(await handle.db.select().from(verifications)).toEqual(before);
  });
});
