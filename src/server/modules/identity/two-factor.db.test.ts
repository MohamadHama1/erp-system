// Two-factor authentication against the test database (T20, "T20: design and threat model"):
// AUTH-4 and ADM-2 (2FA before anything else, re-authentication), SES-1 (the 2FA cookie), RATE-1
// (codes per IP and per session, the plugin's lockout), LOG-1/LOG-2 and DB-3 (nothing in plain text).
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csrfHeaders } from '../../../../tests/setup/csrf.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import { secretFromUri, totpCode } from '../../../../tests/setup/totp.ts';
import { giveTwoFactor } from '../../../../tests/setup/two-factor.ts';
import type {
  BackupCodesInfo,
  SessionInfo,
  TwoFactorSetupInfo,
} from '../../../shared/identity/session.ts';
import { buildApp } from '../../app.ts';
import { loadConfig } from '../../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import {
  accounts,
  companies,
  memberships,
  sessions,
  twoFactors,
  users,
  verifications,
  type Role,
} from '../../db/schema/index.ts';
import { loggerOptions } from '../../logger.ts';
import { memoryMailer } from '../../mail/mailer.ts';
import { deriveKey } from '../../security/keys.ts';
import { authSecret } from './auth.ts';
import { createBackupCodeCipher } from './backup-codes.ts';
import { hashPassword } from './passwords.ts';
import { createTwoFactorSetup } from './two-factor.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
const password = 'violet-harbour-lantern-92';
const minute = 60_000;
const logLines: string[] = [];
let handle: DatabaseHandle;
let app: FastifyInstance;
let clock = Date.now();
let nextIp = 1;
const ids: Record<string, string> = {};
const astrid = 'astrid@nordvik-lund.example';
const layla = 'layla@nordvik-lund.example';
const elin = 'elin@sandberg.example';

function freshIp(): string {
  nextIp += 1;
  return `10.20.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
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
    identity: { db: handle.db, mailer: memoryMailer(), now: () => new Date(clock) },
    // As in production: every security event is stored too (T24).
    securityLog: { db: handle.db, now: () => new Date(clock) },
  });
  await app.ready();
});

beforeEach(async () => {
  await truncateAllTables(testMigrateLogin());
  clock = Date.now();
  logLines.length = 0;
  const hash = await hashPassword(password);
  ids.a = await addCompany('nordvik-lund', 'Nordvik & Lund AB');
  ids.b = await addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH');
  ids.owner = await addPerson('Astrid Lindqvist', astrid, hash);
  ids.employee = await addPerson('Layla Haddad', layla, hash);
  ids.shared = await addPerson('Elin Sandberg', elin, hash);
  await addMember(ids.a, ids.owner, 'owner');
  await addMember(ids.a, ids.employee, 'employee');
  await addMember(ids.a, ids.shared, 'employee');
});

afterAll(async () => {
  await app.close();
  await truncateAllTables(testMigrateLogin());
  await handle.close();
});

async function writeHeaders(cookies: string[] = [], ip = freshIp()) {
  const headers = await csrfHeaders(app, config.appOrigin, ip);
  if (cookies.length > 0) headers.cookie = [headers.cookie, ...cookies].join('; ');
  return headers;
}

/** The `name=value` part of a cookie a response set, or undefined. */
function cookieFrom(res: LightMyRequestResponse, name: string): string | undefined {
  const header = [res.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith(`${name}=`));
  return header?.split(';')[0];
}

function setCookieHeader(res: LightMyRequestResponse, name: string): string | undefined {
  return [res.headers['set-cookie'] ?? []].flat().find((c) => c.startsWith(`${name}=`));
}

async function post(
  url: string,
  { cookies = [], payload, ip = freshIp() }: { cookies?: string[]; payload?: object; ip?: string },
): Promise<LightMyRequestResponse> {
  return app.inject({
    method: 'POST',
    url,
    remoteAddress: ip,
    headers: await writeHeaders(cookies, ip),
    ...(payload === undefined ? {} : { payload }),
  });
}

function signIn(workspace: string, email: string, cookies: string[] = []) {
  return post(`/api/c/${workspace}/session`, {
    cookies,
    payload: { email, password, language: 'en' },
  });
}

/** The password step for someone with 2FA on: the 2FA cookie it set. */
async function stepCookieFor(workspace: string, email: string, cookies: string[] = []) {
  const res = await signIn(workspace, email, cookies);
  expect(res.json()).toEqual({ next: 'two-factor' });
  const step = cookieFrom(res, 'erp_2fa');
  if (step === undefined) throw new Error('no 2FA cookie');
  return step;
}

function sendCode(
  workspace: string,
  step: string | undefined,
  code: string,
  { method = 'totp', cookies = [], ip }: { method?: string; cookies?: string[]; ip?: string } = {},
) {
  return post(`/api/c/${workspace}/session/2fa`, {
    cookies: [...(step === undefined ? [] : [step]), ...cookies],
    payload: { method, code },
    ...(ip === undefined ? {} : { ip }),
  });
}

/** A full sign-in for someone with 2FA on: their session cookie. */
async function signedInWithCode(workspace: string, email: string, secret: string) {
  const res = await sendCode(workspace, await stepCookieFor(workspace, email), totpCode(secret));
  expect(res.statusCode).toBe(200);
  const session = cookieFrom(res, 'erp_session');
  if (session === undefined) throw new Error('no session cookie');
  return session;
}

/** A sign-in for someone without 2FA: a session that reaches only the setup routes. */
async function setupSession(workspace: string, email: string): Promise<string> {
  const res = await signIn(workspace, email);
  expect(res.json<SessionInfo>().twoFactorEnabled).toBe(false);
  const session = cookieFrom(res, 'erp_session');
  if (session === undefined) throw new Error('no session cookie');
  return session;
}

function whoAmI(workspace: string, cookie: string) {
  return app.inject({
    method: 'GET',
    url: `/api/c/${workspace}/session`,
    remoteAddress: freshIp(),
    headers: { cookie },
  });
}

const events = (name: string) =>
  logLines.filter((line) => line.includes(`"securityEvent":"${name}"`));
const twoFactorRow = async (userId: string) =>
  (await handle.db.select().from(twoFactors).where(eq(twoFactors.userId, userId)))[0];
const sessionRows = () => handle.db.select().from(sessions);

describe('setting 2FA up, at first sign-in (AUTH-4)', () => {
  it('lets a session without 2FA reach only who-am-I, logout and setup', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    expect((await whoAmI('nordvik-lund', session)).json<SessionInfo>()).toMatchObject({
      role: 'owner',
      twoFactorEnabled: false,
    });
    for (const url of ['reauth', 'two-factor/backup-codes']) {
      const res = await post(`/api/c/nordvik-lund/${url}`, {
        cookies: [session],
        payload: { method: 'totp', code: '123456' },
      });
      expect([url, res.statusCode, res.json()]).toMatchObject([
        url,
        403,
        { error: { code: 'TWO_FACTOR_REQUIRED' } },
      ]);
    }
    expect(events('session_refused').join()).toContain('"reason":"two-factor-required"');
  });

  it('gives a key an authenticator app can read, as a QR code and as text', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const res = await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { uri, secret } = res.json<TwoFactorSetupInfo>();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(uri).toBe(
      `otpauth://totp/ERP%20System:astrid%40nordvik-lund.example?secret=${secret}` +
        '&issuer=ERP%20System&algorithm=SHA1&digits=6&period=30',
    );
    expect(secretFromUri(uri)).toBe(secret);
    const row = await twoFactorRow(ids.owner!);
    expect(row).toMatchObject({ verified: false });
    expect(row?.secret).not.toContain(secret);
    expect(row?.secret).not.toContain(Buffer.from(secret).toString('base64'));
  });

  it('turns 2FA on with the first code, replaces the session and gives 10 backup codes once', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const { secret } = (
      await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] })
    ).json<TwoFactorSetupInfo>();
    const res = await post('/api/c/nordvik-lund/two-factor/setup/confirm', {
      cookies: [session],
      payload: { code: totpCode(secret) },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { backupCodes } = res.json<BackupCodesInfo>();
    expect(backupCodes).toHaveLength(10);
    for (const code of backupCodes) expect(code).toMatch(/^[a-z0-9]{5}-[a-z0-9]{5}$/);

    // A new session ID at the change of privilege; the old one has ended.
    const next = cookieFrom(res, 'erp_session');
    expect(next).toBeDefined();
    expect(next).not.toBe(session);
    expect((await whoAmI('nordvik-lund', session)).statusCode).toBe(401);
    expect((await whoAmI('nordvik-lund', next!)).json<SessionInfo>().twoFactorEnabled).toBe(true);
    expect(await sessionRows()).toHaveLength(1);

    const row = await twoFactorRow(ids.owner!);
    expect(row?.verified).toBe(true);
    for (const code of backupCodes) expect(row?.backupCodes).not.toContain(code);
    const [user] = await handle.db.select().from(users).where(eq(users.id, ids.owner!));
    expect(user?.twoFactorEnabled).toBe(true);
    expect(events('two_factor_enabled')).toHaveLength(1);

    // Now the rest of the app answers; the backup codes are never sent again.
    const reauth = await post('/api/c/nordvik-lund/reauth', {
      cookies: [next!],
      payload: { method: 'totp', code: totpCode(secret) },
    });
    expect(reauth.statusCode).toBe(204);
  });

  it('accepts a code typed with a space in the middle', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const { secret } = (
      await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] })
    ).json<TwoFactorSetupInfo>();
    const code = totpCode(secret);
    const res = await post('/api/c/nordvik-lund/two-factor/setup/confirm', {
      cookies: [session],
      payload: { code: `${code.slice(0, 3)} ${code.slice(3)}` },
    });
    expect(res.statusCode).toBe(200);
  });

  it('refuses a wrong first code with 422 and leaves 2FA off', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const { secret } = (
      await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] })
    ).json<TwoFactorSetupInfo>();
    const wrong = totpCode(secret, Date.now() + 10 * minute);
    const res = await post('/api/c/nordvik-lund/two-factor/setup/confirm', {
      cookies: [session],
      payload: { code: wrong },
    });
    expect([res.statusCode, res.json()]).toMatchObject([422, { error: { code: 'INVALID_CODE' } }]);
    expect((await whoAmI('nordvik-lund', session)).json<SessionInfo>().twoFactorEnabled).toBe(
      false,
    );
    expect(events('two_factor_failed')).toHaveLength(1);
  });

  it('refuses a code that isn’t 6 digits before checking it (INP-1)', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    for (const code of ['12345', '1234567', 'abcdef', '']) {
      const res = await post('/api/c/nordvik-lund/two-factor/setup/confirm', {
        cookies: [session],
        payload: { code },
      });
      expect([code, res.statusCode]).toEqual([code, 422]);
    }
  });

  it('replaces a key that wasn’t confirmed when setup starts again', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const first = (
      await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] })
    ).json<TwoFactorSetupInfo>();
    const second = (
      await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] })
    ).json<TwoFactorSetupInfo>();
    expect(second.secret).not.toBe(first.secret);
    const confirm = (code: string) =>
      post('/api/c/nordvik-lund/two-factor/setup/confirm', {
        cookies: [session],
        payload: { code },
      });
    expect((await confirm(totpCode(first.secret))).statusCode).toBe(422);
    expect((await confirm(totpCode(second.secret))).statusCode).toBe(200);
  });

  it('handles two setups started at the same moment', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const both = await Promise.all([
      post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] }),
      post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] }),
    ]);
    expect(both.map((res) => res.statusCode)).toEqual([200, 200]);
    expect(await handle.db.select().from(twoFactors)).toHaveLength(1);
  });

  it('keeps a key the first code is turning on, between the plugin’s two writes', async () => {
    // The plugin turns 2FA on for the person first, and marks the key confirmed a moment later. A
    // setup started in between (another tab) must not swap the key that was just confirmed.
    const setup = createTwoFactorSetup(
      handle.db,
      authSecret(config),
      createBackupCodeCipher(deriveKey(config.cookieSecret, 'backup-codes')),
    );
    const person = { id: ids.owner!, email: astrid };
    expect((await setup.start(person)).status).toBe('started');
    const confirmed = await twoFactorRow(ids.owner!);
    await handle.db.update(users).set({ twoFactorEnabled: true }).where(eq(users.id, ids.owner!));

    expect(await setup.start(person)).toEqual({ status: 'already-on' });
    expect((await twoFactorRow(ids.owner!))?.secret).toBe(confirmed?.secret);
  });

  it('refuses setup, and confirming, once 2FA is on (409)', async () => {
    const { secret } = await giveTwoFactor(handle.db, config, { id: ids.owner!, email: astrid });
    const session = await signedInWithCode('nordvik-lund', astrid, secret);
    const setup = await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] });
    expect([setup.statusCode, setup.json()]).toMatchObject([
      409,
      { error: { code: 'TWO_FACTOR_ALREADY_ON' } },
    ]);
    const confirm = await post('/api/c/nordvik-lund/two-factor/setup/confirm', {
      cookies: [session],
      payload: { code: totpCode(secret) },
    });
    expect(confirm.statusCode).toBe(409);
    expect((await twoFactorRow(ids.owner!))?.verified).toBe(true);
  });

  it('refuses a code before setup has started (409)', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const res = await post('/api/c/nordvik-lund/two-factor/setup/confirm', {
      cookies: [session],
      payload: { code: '123456' },
    });
    expect([res.statusCode, res.json()]).toMatchObject([
      409,
      { error: { code: 'TWO_FACTOR_SETUP_NOT_STARTED' } },
    ]);
  });
});

describe('signing in with 2FA on', () => {
  let secret: string;
  let backupCodes: string[];

  beforeEach(async () => {
    ({ secret, backupCodes } = await giveTwoFactor(handle.db, config, {
      id: ids.owner!,
      email: astrid,
    }));
  });

  it('answers the password with a pending step: only the 2FA cookie, no session (SES-1)', async () => {
    const res = await signIn('nordvik-lund', astrid);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ next: 'two-factor' });
    expect(res.headers['cache-control']).toBe('no-store');
    expect(setCookieHeader(res, 'erp_2fa')).toMatch(
      /^erp_2fa=[^;]+; Max-Age=600; Path=\/; HttpOnly; SameSite=Strict$/,
    );
    expect(cookieFrom(res, 'erp_session')).toBeUndefined();
    expect(await sessionRows()).toEqual([]);
    expect(events('two_factor_challenged')).toHaveLength(1);
    expect(events('login_succeeded')).toHaveLength(0);
  });

  it('starts the session with the right code, and ends the pending step', async () => {
    const step = await stepCookieFor('nordvik-lund', astrid);
    const res = await sendCode('nordvik-lund', step, totpCode(secret));
    expect(res.statusCode).toBe(200);
    expect(res.json<SessionInfo>()).toMatchObject({
      user: { id: ids.owner, email: astrid },
      role: 'owner',
      twoFactorEnabled: true,
    });
    expect(setCookieHeader(res, 'erp_session')).toMatch(/HttpOnly; SameSite=Strict$/);
    expect(setCookieHeader(res, 'erp_2fa')).toMatch(/^erp_2fa=; Max-Age=0/);
    expect(await sessionRows()).toMatchObject([{ userId: ids.owner, companyId: ids.a }]);
    expect(events('login_succeeded').join()).toContain('"method":"totp"');

    // The step can't be used a second time.
    const again = await sendCode('nordvik-lund', step, totpCode(secret));
    expect(again.json()).toMatchObject({ error: { code: 'TWO_FACTOR_EXPIRED' } });
  });

  it('takes a backup code instead, once, however it’s typed', async () => {
    const [first, second] = backupCodes;
    const typed = first!.replace('-', ' ').toUpperCase();
    const res = await sendCode('nordvik-lund', await stepCookieFor('nordvik-lund', astrid), typed, {
      method: 'backup-code',
    });
    expect(res.statusCode).toBe(200);
    expect(events('login_succeeded').join()).toContain('"method":"backup-code"');

    const reused = await sendCode(
      'nordvik-lund',
      await stepCookieFor('nordvik-lund', astrid),
      first!,
      { method: 'backup-code' },
    );
    expect([reused.statusCode, reused.json()]).toMatchObject([
      401,
      { error: { code: 'INVALID_CODE' } },
    ]);
    const other = await sendCode(
      'nordvik-lund',
      await stepCookieFor('nordvik-lund', astrid),
      second!,
      { method: 'backup-code' },
    );
    expect(other.statusCode).toBe(200);
  });

  it('refuses a wrong code with 401, and ends the step after 5 wrong codes', async () => {
    const step = await stepCookieFor('nordvik-lund', astrid);
    const wrong = totpCode(secret, Date.now() + 10 * minute);
    for (let i = 0; i < 5; i += 1) {
      const res = await sendCode('nordvik-lund', step, wrong);
      expect([res.statusCode, res.json()]).toMatchObject([
        401,
        { error: { code: 'INVALID_CODE' } },
      ]);
    }
    const sixth = await sendCode('nordvik-lund', step, totpCode(secret));
    expect([sixth.statusCode, sixth.json()]).toMatchObject([
      401,
      { error: { code: 'TWO_FACTOR_EXPIRED' } },
    ]);
    expect(await sessionRows()).toEqual([]);
    expect(events('two_factor_failed')).toHaveLength(6);
  });

  it('ends the step without its cookie, and after 10 minutes', async () => {
    const missing = await sendCode('nordvik-lund', undefined, totpCode(secret));
    expect([missing.statusCode, missing.json()]).toMatchObject([
      401,
      { error: { code: 'TWO_FACTOR_EXPIRED' } },
    ]);

    const step = await stepCookieFor('nordvik-lund', astrid);
    await handle.db.update(verifications).set({ expiresAt: new Date(Date.now() - 1000) });
    const late = await sendCode('nordvik-lund', step, totpCode(secret));
    expect(late.json()).toMatchObject({ error: { code: 'TWO_FACTOR_EXPIRED' } });
    expect(await sessionRows()).toEqual([]);
  });

  it('never treats the 2FA cookie as a session', async () => {
    const step = await stepCookieFor('nordvik-lund', astrid);
    const value = step.slice('erp_2fa='.length);
    for (const cookie of [step, `erp_session=${value}`]) {
      expect((await whoAmI('nordvik-lund', cookie)).statusCode).toBe(401);
    }
  });

  it('locks 2FA for 15 minutes after 10 wrong codes in a row, even for the right code', async () => {
    const wrong = totpCode(secret, Date.now() + 10 * minute);
    for (let round = 0; round < 2; round += 1) {
      const step = await stepCookieFor('nordvik-lund', astrid);
      for (let i = 0; i < 5; i += 1) await sendCode('nordvik-lund', step, wrong);
    }
    const step = await stepCookieFor('nordvik-lund', astrid);
    const locked = await sendCode('nordvik-lund', step, totpCode(secret));
    expect([locked.statusCode, locked.json()]).toMatchObject([
      429,
      { error: { code: 'TWO_FACTOR_LOCKED' } },
    ]);
    const retryAfter = Number(locked.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(14 * 60);
    expect(retryAfter).toBeLessThanOrEqual(15 * 60);
    expect(events('two_factor_locked')).toHaveLength(1);
    expect(await sessionRows()).toEqual([]);

    // Once the lock has passed, the right code works again.
    await handle.db
      .update(twoFactors)
      .set({ lockedUntil: new Date(Date.now() - 1000) })
      .where(eq(twoFactors.userId, ids.owner!));
    const after = await sendCode('nordvik-lund', step, totpCode(secret));
    expect(after.statusCode).toBe(200);
  });

  it('keeps the browser’s previous session until the code is right, then ends it', async () => {
    const first = await signedInWithCode('nordvik-lund', astrid, secret);
    const step = await stepCookieFor('nordvik-lund', astrid, [first]);
    expect((await whoAmI('nordvik-lund', first)).statusCode).toBe(200);
    const res = await sendCode('nordvik-lund', step, totpCode(secret), { cookies: [first] });
    expect(res.statusCode).toBe(200);
    expect((await whoAmI('nordvik-lund', first)).statusCode).toBe(401);
    expect(await sessionRows()).toHaveLength(1);
  });

  it('checks the code against the person signing in, not the browser’s current session', async () => {
    const laylas = await giveTwoFactor(handle.db, config, { id: ids.employee!, email: layla });
    const current = await signedInWithCode('nordvik-lund', layla, laylas.secret);
    const step = await stepCookieFor('nordvik-lund', astrid, [current]);
    const res = await sendCode('nordvik-lund', step, totpCode(secret), { cookies: [current] });
    expect(res.statusCode).toBe(200);
    expect(res.json<SessionInfo>().user.id).toBe(ids.owner);
    expect(await sessionRows()).toMatchObject([{ userId: ids.owner }]);
  });

  it('refuses a step started in one workspace when its code is sent to another (TEN-1)', async () => {
    const elins = await giveTwoFactor(handle.db, config, { id: ids.shared!, email: elin });
    const step = await stepCookieFor('nordvik-lund', elin);
    const res = await sendCode('bergmann-haustechnik', step, totpCode(elins.secret));
    expect([res.statusCode, res.json()]).toMatchObject([
      401,
      { error: { code: 'TWO_FACTOR_EXPIRED' } },
    ]);
    expect(res.body).not.toContain('Bergmann');
    expect(cookieFrom(res, 'erp_session')).toBeUndefined();
    expect(await sessionRows()).toEqual([]);
  });

  it('ends the step for someone removed from the workspace between password and code', async () => {
    const step = await stepCookieFor('nordvik-lund', astrid);
    await handle.db
      .update(memberships)
      .set({ status: 'disabled' })
      .where(and(eq(memberships.userId, ids.owner!), eq(memberships.companyId, ids.a!)));
    const res = await sendCode('nordvik-lund', step, totpCode(secret));
    expect([res.statusCode, res.json()]).toMatchObject([
      401,
      { error: { code: 'TWO_FACTOR_EXPIRED' } },
    ]);
    expect(await sessionRows()).toEqual([]);
  });

  it('allows 10 codes per 15 minutes from one address (RATE-1)', async () => {
    const ip = freshIp();
    const step = await stepCookieFor('nordvik-lund', astrid);
    const wrong = totpCode(secret, Date.now() + 10 * minute);
    const codes = [];
    for (let i = 0; i < 11; i += 1) {
      codes.push((await sendCode('nordvik-lund', step, wrong, { ip })).statusCode);
    }
    expect(codes.at(-1)).toBe(429);
    expect(codes.slice(0, 10)).not.toContain(429);
  });
});

describe('re-authentication and new backup codes (ADM-2)', () => {
  let secret: string;
  let backupCodes: string[];
  let session: string;

  beforeEach(async () => {
    ({ secret, backupCodes } = await giveTwoFactor(handle.db, config, {
      id: ids.owner!,
      email: astrid,
    }));
    session = await signedInWithCode('nordvik-lund', astrid, secret);
  });

  const newCodes = (cookie = session) =>
    post('/api/c/nordvik-lund/two-factor/backup-codes', { cookies: [cookie] });
  const reauth = (method: string, code: string, cookie = session, ip?: string) =>
    post('/api/c/nordvik-lund/reauth', {
      cookies: [cookie],
      payload: { method, code },
      ...(ip === undefined ? {} : { ip }),
    });

  it('gives new backup codes only within 5 minutes of a confirmed code', async () => {
    const before = await newCodes();
    expect([before.statusCode, before.json()]).toMatchObject([
      403,
      { error: { code: 'REAUTH_REQUIRED' } },
    ]);
    expect(events('reauth_required')).toHaveLength(1);

    const wrong = await reauth('totp', totpCode(secret, Date.now() + 10 * minute));
    expect([wrong.statusCode, wrong.json()]).toMatchObject([
      422,
      { error: { code: 'INVALID_CODE' } },
    ]);
    expect(events('reauth_failed')).toHaveLength(1);
    expect((await newCodes()).statusCode).toBe(403);

    expect((await reauth('totp', totpCode(secret))).statusCode).toBe(204);
    expect(events('reauthenticated')).toHaveLength(1);
    const res = await newCodes();
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const fresh = res.json<BackupCodesInfo>().backupCodes;
    expect(fresh).toHaveLength(10);
    expect(fresh.some((code) => backupCodes.includes(code))).toBe(false);
    expect(events('backup_codes_regenerated')).toHaveLength(1);

    // The old set no longer signs in; the new one does.
    const old = await sendCode(
      'nordvik-lund',
      await stepCookieFor('nordvik-lund', astrid),
      backupCodes[0]!,
      { method: 'backup-code' },
    );
    expect(old.statusCode).toBe(401);
    const current = await sendCode(
      'nordvik-lund',
      await stepCookieFor('nordvik-lund', astrid),
      fresh[0]!,
      { method: 'backup-code' },
    );
    expect(current.statusCode).toBe(200);

    clock += 5 * minute;
    expect((await newCodes()).statusCode).toBe(403);
  });

  it('takes a backup code for re-authentication, and uses it up', async () => {
    expect((await reauth('backup-code', backupCodes[0]!)).statusCode).toBe(204);
    expect((await reauth('backup-code', backupCodes[0]!)).statusCode).toBe(422);
  });

  it('re-authenticates only the session that confirmed the code', async () => {
    const other = await signedInWithCode('nordvik-lund', astrid, secret);
    expect((await reauth('totp', totpCode(secret), other)).statusCode).toBe(204);
    expect((await newCodes(other)).statusCode).toBe(200);
  });

  it('allows 10 tries per 15 minutes per session, from any address (RATE-1)', async () => {
    const wrong = totpCode(secret, Date.now() + 10 * minute);
    const codes = [];
    for (let i = 0; i < 11; i += 1) codes.push((await reauth('totp', wrong)).statusCode);
    expect(codes.slice(0, 10)).toEqual(Array.from({ length: 10 }, () => 422));
    expect(codes[10]).toBe(429);
  });
});

describe('keys and codes stay secret (LOG-2, DB-3)', () => {
  it('never writes a code, key or backup code to the logs', async () => {
    const session = await setupSession('nordvik-lund', astrid);
    const { secret } = (
      await post('/api/c/nordvik-lund/two-factor/setup', { cookies: [session] })
    ).json<TwoFactorSetupInfo>();
    const confirmCode = totpCode(secret);
    const { backupCodes } = (
      await post('/api/c/nordvik-lund/two-factor/setup/confirm', {
        cookies: [session],
        payload: { code: confirmCode },
      })
    ).json<BackupCodesInfo>();
    const step = await stepCookieFor('nordvik-lund', astrid);
    await sendCode('nordvik-lund', step, backupCodes[0]!, { method: 'backup-code' });

    const logs = logLines.join('\n');
    expect(logs).toContain('two_factor_enabled');
    for (const value of [secret, confirmCode, ...backupCodes, step.split('=')[1]!]) {
      expect(logs).not.toContain(value);
    }
  });

  it('keeps the key and backup codes encrypted in the database', async () => {
    const { secret, backupCodes } = await giveTwoFactor(handle.db, config, {
      id: ids.owner!,
      email: astrid,
    });
    const row = await twoFactorRow(ids.owner!);
    const stored = JSON.stringify(row);
    expect(stored).not.toContain(secret);
    for (const code of backupCodes) expect(stored).not.toContain(code);
    expect(row?.backupCodes).toMatch(/^v1\./);
  });
});
