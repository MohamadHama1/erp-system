// Members and invitations against the test database (T21, "T21: design and threat model"):
// ADM-1…3 (Owner only, re-authentication, no self-change, the last Owner), AUTH-6's single-use
// links, SES-2 (sessions end on a role change or switch-off), RATE-1 and LOG-1/LOG-2.
import { randomUUID } from 'node:crypto';
import { Writable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { csrfHeaders } from '../../../../tests/setup/csrf.ts';
import { testAppLogin, testMigrateLogin, truncateAllTables } from '../../../../tests/setup/db.ts';
import { totpCode } from '../../../../tests/setup/totp.ts';
import { giveTwoFactor } from '../../../../tests/setup/two-factor.ts';
import type {
  InvitationAccepted,
  InvitationInfo,
  MemberInfo,
  MembersInfo,
  PendingInvitation,
} from '../../../shared/identity/members.ts';
import type { SessionInfo } from '../../../shared/identity/session.ts';
import { buildApp } from '../../app.ts';
import { loadConfig } from '../../config/env.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import {
  accounts,
  companies,
  invitations,
  memberships,
  sessions,
  users,
  type Role,
} from '../../db/schema/index.ts';
import { loggerOptions } from '../../logger.ts';
import { memoryMailer } from '../../mail/mailer.ts';
import { claimInvitation } from './invitations.ts';
import { hashPassword } from './passwords.ts';
import { hashLinkToken } from './tokens.ts';

const config = loadConfig({ NODE_ENV: 'test', APP_ORIGIN: 'https://erp.example.com' });
const password = 'violet-harbour-lantern-92';
// The newcomer's password: another test value, made from the one above.
const newPassword = `${password}-meadow`;
const minute = 60_000;
const day = 24 * 60 * minute;
const logLines: string[] = [];
const mailer = memoryMailer();
let handle: DatabaseHandle;
let app: FastifyInstance;
let clock = Date.now();
let nextIp = 1;
const ids: Record<string, string> = {};
const secrets: Record<string, string> = {};
const astrid = 'astrid@nordvik-lund.example';
const jonas = 'jonas@nordvik-lund.example';
const layla = 'layla@nordvik-lund.example';
const elin = 'elin@sandberg.example';
const newcomer = 'sofia@nordvik-lund.example';

function freshIp(): string {
  nextIp += 1;
  return `10.30.${Math.floor(nextIp / 250)}.${nextIp % 250}`;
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

async function addMember(companyId: string, userId: string, role: Role): Promise<string> {
  const id = randomUUID();
  await handle.db
    .insert(memberships)
    .values({ id, companyId, userId, role, createdAt: new Date(clock) });
  return id;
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
  ids.manager = await addPerson('Jonas Berg', jonas, hash);
  ids.employee = await addPerson('Layla Haddad', layla, hash);
  ids.shared = await addPerson('Elin Sandberg', elin, hash);
  ids.ownerMembership = await addMember(ids.a, ids.owner, 'owner');
  ids.managerMembership = await addMember(ids.a, ids.manager, 'manager');
  ids.employeeMembership = await addMember(ids.a, ids.employee, 'employee');
  ids.sharedInB = await addMember(ids.b, ids.shared, 'owner');
  for (const [key, email] of [
    ['owner', astrid],
    ['manager', jonas],
    ['employee', layla],
    ['shared', elin],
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

async function send(
  method: 'POST' | 'DELETE',
  url: string,
  { cookies = [], payload, ip = freshIp() }: { cookies?: string[]; payload?: object; ip?: string },
): Promise<LightMyRequestResponse> {
  const headers = await csrfHeaders(app, config.appOrigin, ip);
  if (cookies.length > 0) headers.cookie = [headers.cookie, ...cookies].join('; ');
  return app.inject({
    method,
    url,
    remoteAddress: ip,
    headers,
    ...(payload === undefined ? {} : { payload }),
  });
}

const post = (url: string, options: { cookies?: string[]; payload?: object; ip?: string } = {}) =>
  send('POST', url, options);

function get(url: string, cookie?: string) {
  return app.inject({
    method: 'GET',
    url,
    remoteAddress: freshIp(),
    ...(cookie === undefined ? {} : { headers: { cookie } }),
  });
}

/** A full sign-in with password and code: the session cookie. */
async function signedIn(
  who: 'owner' | 'manager' | 'employee' | 'shared',
  email: string,
  workspace = 'nordvik-lund',
) {
  const first = await post(`/api/c/${workspace}/session`, {
    payload: { email, password, language: 'en' },
  });
  expect(first.json()).toEqual({ next: 'two-factor' });
  const step = cookieFrom(first, 'erp_2fa')!;
  const res = await post(`/api/c/${workspace}/session/2fa`, {
    cookies: [step],
    payload: { method: 'totp', code: totpCode(secrets[who]!) },
  });
  expect(res.statusCode).toBe(200);
  return cookieFrom(res, 'erp_session')!;
}

/** Confirms a code again on this session, for the actions that need it (ADM-2). */
async function reauthenticate(session: string, who: 'owner' = 'owner') {
  const res = await post('/api/c/nordvik-lund/reauth', {
    cookies: [session],
    payload: { method: 'totp', code: totpCode(secrets[who]!) },
  });
  expect(res.statusCode).toBe(204);
}

function invite(session: string, email: string, role: Role = 'employee') {
  return post('/api/c/nordvik-lund/invitations', {
    cookies: [session],
    payload: { email, role, language: 'sv' },
  });
}

/** The token in the last invitation email's link. */
function lastInviteToken(): string {
  const message = mailer.sent.at(-1);
  const match = /\/invite#([A-Za-z0-9_-]+)/.exec(message?.text ?? '');
  if (match?.[1] === undefined) throw new Error('no invitation link in the last email');
  return match[1];
}

const lookup = (token: string) => post('/api/invitations/lookup', { payload: { token } });
const accept = (token: string, name = 'Sofia Ek', pass = newPassword) =>
  post('/api/invitations/accept', { payload: { token, name, password: pass } });

const events = (name: string) =>
  logLines.filter((line) => line.includes(`"securityEvent":"${name}"`));
const membershipOf = async (companyId: string, userId: string) =>
  (
    await handle.db
      .select()
      .from(memberships)
      .where(and(eq(memberships.companyId, companyId), eq(memberships.userId, userId)))
  )[0];
const sessionsOf = (userId: string) =>
  handle.db.select().from(sessions).where(eq(sessions.userId, userId));
const userByEmail = async (email: string) =>
  (await handle.db.select().from(users).where(eq(users.email, email)))[0];

describe('who may manage members (ADM-1, ADM-2)', () => {
  const ownerRoutes = (id: string) =>
    [
      ['GET', '/api/c/nordvik-lund/members', undefined],
      [
        'POST',
        '/api/c/nordvik-lund/invitations',
        { email: newcomer, role: 'employee', language: 'en' },
      ],
      ['POST', `/api/c/nordvik-lund/invitations/${id}/resend`, undefined],
      ['DELETE', `/api/c/nordvik-lund/invitations/${id}`, undefined],
      ['POST', `/api/c/nordvik-lund/members/${id}/role`, { role: 'manager' }],
      ['POST', `/api/c/nordvik-lund/members/${id}/status`, { status: 'disabled' }],
    ] as const;

  it('refuses a Manager and an Employee with 403 on every members route, and changes nothing', async () => {
    for (const [who, email] of [
      ['manager', jonas],
      ['employee', layla],
    ] as const) {
      const session = await signedIn(who, email);
      for (const [method, url, payload] of ownerRoutes(ids.employeeMembership!)) {
        const res =
          method === 'GET'
            ? await get(url, session)
            : await send(method, url, {
                cookies: [session],
                ...(payload === undefined ? {} : { payload }),
              });
        expect([who, method, url, res.statusCode]).toEqual([who, method, url, 403]);
      }
    }
    expect(mailer.sent).toHaveLength(0);
    expect(await handle.db.select().from(invitations)).toHaveLength(0);
    expect((await membershipOf(ids.a!, ids.employee!))?.role).toBe('employee');
    expect(events('access_denied').join()).toContain('"permission":"members:manage"');
  });

  it('answers 401 with no session', async () => {
    for (const [method, url, payload] of ownerRoutes(ids.employeeMembership!)) {
      const res =
        method === 'GET'
          ? await get(url)
          : await send(method, url, payload === undefined ? {} : { payload });
      expect([method, url, res.statusCode]).toEqual([method, url, 401]);
    }
  });

  it('shows the Owner every member, with role, status and 2FA', async () => {
    const extra = await addPerson('Omar Nilsson', 'omar@nordvik-lund.example', 'x');
    await addMember(ids.a!, extra, 'employee');
    await handle.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: new Date(clock) })
      .where(eq(memberships.userId, extra));
    const session = await signedIn('owner', astrid);
    const res = await get('/api/c/nordvik-lund/members', session);
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const { members } = res.json<MembersInfo>();
    expect(members.map((m) => [m.email, m.role, m.status, m.twoFactorEnabled])).toEqual(
      expect.arrayContaining([
        [astrid, 'owner', 'active', true],
        [jonas, 'manager', 'active', true],
        [layla, 'employee', 'active', true],
        ['omar@nordvik-lund.example', 'employee', 'disabled', false],
      ]),
    );
    expect(members).toHaveLength(4);
    expect(res.body).not.toContain(elin); // a member of company B only
  });
});

describe('inviting someone (T21)', () => {
  it('emails a single-use link, stores only its hash, and lists the invitation', async () => {
    const session = await signedIn('owner', astrid);
    const res = await invite(session, 'Sofia@Nordvik-Lund.example');
    expect(res.statusCode).toBe(201);
    const sent = res.json<PendingInvitation>();
    expect(sent).toMatchObject({
      email: newcomer,
      role: 'employee',
      invitedBy: 'Astrid Lindqvist',
      expired: false,
    });
    expect(new Date(sent.expiresAt).getTime()).toBe(clock + 7 * day);

    expect(mailer.sent).toHaveLength(1);
    const message = mailer.sent[0]!;
    expect(message.to).toBe(newcomer);
    expect(message.subject).not.toContain('Nordvik'); // nothing typed goes in a header
    expect(message.text).toContain('Nordvik & Lund AB');
    expect(message.text).toContain('Astrid Lindqvist');
    expect(message.text).toContain('https://erp.example.com/invite#');
    const token = lastInviteToken();

    const [row] = await handle.db.select().from(invitations);
    expect(row).toMatchObject({ email: newcomer, tokenHash: hashLinkToken(token), language: 'sv' });
    expect(JSON.stringify(row)).not.toContain(token);

    const list = (await get('/api/c/nordvik-lund/members', session)).json<MembersInfo>();
    expect(list.invitations).toEqual([sent]);
    const logged = events('invitation_sent').join();
    expect(logged).toContain('"email":"s***@nordvik-lund.example"');
    expect(logLines.join()).not.toContain(token);
    expect(logLines.join()).not.toContain(newcomer);
  });

  it('answers an invitation to someone with an account elsewhere like any other', async () => {
    const session = await signedIn('owner', astrid);
    const res = await invite(session, elin);
    expect(res.statusCode).toBe(201);
    expect(mailer.sent).toHaveLength(1);
  });

  it('refuses to invite a member, active or switched off', async () => {
    const session = await signedIn('owner', astrid);
    expect((await invite(session, layla)).json()).toMatchObject({
      error: { code: 'ALREADY_MEMBER' },
    });
    await handle.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: new Date(clock) })
      .where(eq(memberships.userId, ids.employee!));
    const res = await invite(session, layla);
    expect([res.statusCode, res.json()]).toMatchObject([
      409,
      { error: { code: 'ALREADY_MEMBER' } },
    ]);
    expect(mailer.sent).toHaveLength(0);
  });

  it('needs re-authentication to invite an Owner', async () => {
    const session = await signedIn('owner', astrid);
    const refused = await invite(session, newcomer, 'owner');
    expect([refused.statusCode, refused.json()]).toMatchObject([
      403,
      { error: { code: 'REAUTH_REQUIRED' } },
    ]);
    expect(mailer.sent).toHaveLength(0);
    expect(await handle.db.select().from(invitations)).toHaveLength(0);

    await reauthenticate(session);
    expect((await invite(session, newcomer, 'owner')).statusCode).toBe(201);
    clock += 5 * minute;
    expect((await invite(session, 'omar@nordvik-lund.example', 'owner')).statusCode).toBe(403);
  });

  it('revokes an earlier invitation to the same email when a new one is sent', async () => {
    const session = await signedIn('owner', astrid);
    await invite(session, newcomer);
    const first = lastInviteToken();
    await invite(session, newcomer, 'manager');
    const second = lastInviteToken();
    expect((await lookup(first)).statusCode).toBe(410);
    expect((await lookup(second)).json<InvitationInfo>().role).toBe('manager');
    const list = (await get('/api/c/nordvik-lund/members', session)).json<MembersInfo>();
    expect(list.invitations.map((i) => i.role)).toEqual(['manager']);
  });

  it('resends with a new link and 7 more days; the old link stops working', async () => {
    const session = await signedIn('owner', astrid);
    const { id } = (await invite(session, newcomer)).json<PendingInvitation>();
    const first = lastInviteToken();
    clock += 6 * day;
    // The Owner's session would have ended by now: sign in again on the new day.
    const later = await signedIn('owner', astrid);
    const res = await post(`/api/c/nordvik-lund/invitations/${id}/resend`, { cookies: [later] });
    expect(res.statusCode).toBe(200);
    expect(new Date(res.json<PendingInvitation>().expiresAt).getTime()).toBe(clock + 7 * day);
    const second = lastInviteToken();
    expect(second).not.toBe(first);
    expect((await lookup(first)).statusCode).toBe(410);
    expect((await lookup(second)).statusCode).toBe(200);
    expect(events('invitation_resent')).toHaveLength(1);
  });

  it('needs re-authentication to resend an Owner’s invitation', async () => {
    const session = await signedIn('owner', astrid);
    await reauthenticate(session);
    const { id } = (await invite(session, newcomer, 'owner')).json<PendingInvitation>();
    clock += 5 * minute;
    const res = await post(`/api/c/nordvik-lund/invitations/${id}/resend`, { cookies: [session] });
    expect([res.statusCode, res.json()]).toMatchObject([
      403,
      { error: { code: 'REAUTH_REQUIRED' } },
    ]);
    expect(mailer.sent).toHaveLength(1);
  });

  it('revokes an invitation, so its link stops working', async () => {
    const session = await signedIn('owner', astrid);
    const { id } = (await invite(session, newcomer)).json<PendingInvitation>();
    const token = lastInviteToken();
    const res = await send('DELETE', `/api/c/nordvik-lund/invitations/${id}`, {
      cookies: [session],
    });
    expect(res.statusCode).toBe(204);
    expect((await lookup(token)).json()).toMatchObject({ error: { code: 'LINK_INVALID' } });
    const again = await send('DELETE', `/api/c/nordvik-lund/invitations/${id}`, {
      cookies: [session],
    });
    expect(again.statusCode).toBe(404);
    expect(events('invitation_revoked')).toHaveLength(1);
  });

  it('lists an expired invitation as expired, until it’s resent', async () => {
    const session = await signedIn('owner', astrid);
    await invite(session, newcomer);
    clock += 7 * day;
    const later = await signedIn('owner', astrid);
    const [listed] = (await get('/api/c/nordvik-lund/members', later)).json<MembersInfo>()
      .invitations;
    expect(listed?.expired).toBe(true);
  });

  it('sends at most 20 invitations and resends an hour per company (RATE-1)', async () => {
    const session = await signedIn('owner', astrid);
    for (let n = 1; n <= 20; n += 1) {
      expect((await invite(session, `person${n}@example.com`)).statusCode).toBe(201);
    }
    const res = await invite(session, 'person21@example.com');
    expect(res.statusCode).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(mailer.sent).toHaveLength(20);
  });

  it('deletes the company’s invitations used, revoked or expired over 30 days ago', async () => {
    const at = (offset: number) => new Date(clock + offset);
    const old = {
      companyId: ids.a!,
      role: 'employee' as const,
      invitedBy: ids.owner!,
      language: 'en' as const,
      createdAt: at(-60 * day),
    };
    await handle.db.insert(invitations).values([
      {
        ...old,
        id: randomUUID(),
        email: 'a@x.example',
        tokenHash: 'a'.repeat(64),
        expiresAt: at(-53 * day),
        acceptedAt: at(-59 * day),
      },
      {
        ...old,
        id: randomUUID(),
        email: 'b@x.example',
        tokenHash: 'b'.repeat(64),
        expiresAt: at(-31 * day),
      },
      {
        ...old,
        id: randomUUID(),
        email: 'c@x.example',
        tokenHash: 'c'.repeat(64),
        expiresAt: at(-20 * day),
      },
      {
        ...old,
        id: randomUUID(),
        companyId: ids.b!,
        invitedBy: ids.shared!,
        email: 'd@x.example',
        tokenHash: 'd'.repeat(64),
        expiresAt: at(-53 * day),
      },
    ]);
    const session = await signedIn('owner', astrid);
    await invite(session, newcomer);
    const left = (await handle.db.select({ email: invitations.email }).from(invitations)).map(
      (row) => row.email,
    );
    expect(left.sort()).toEqual(['c@x.example', 'd@x.example', newcomer]);
  });
});

describe('opening an invitation link', () => {
  it('shows the company, the role, the email, who sent it, and whether the email has an account', async () => {
    const session = await signedIn('owner', astrid);
    await invite(session, newcomer, 'manager');
    const res = await lookup(lastInviteToken());
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.json<InvitationInfo>()).toEqual({
      company: { slug: 'nordvik-lund', name: 'Nordvik & Lund AB' },
      role: 'manager',
      email: newcomer,
      invitedBy: 'Astrid Lindqvist',
      account: 'new',
    });
    await invite(session, elin);
    expect((await lookup(lastInviteToken())).json<InvitationInfo>().account).toBe('existing');
  });

  it('answers 410 for an unknown or expired link, and never logs the token', async () => {
    const session = await signedIn('owner', astrid);
    await invite(session, newcomer);
    const token = lastInviteToken();
    expect((await lookup('x'.repeat(43))).statusCode).toBe(410);
    clock += 7 * day;
    expect((await lookup(token)).statusCode).toBe(410);
    expect(events('invitation_link_invalid')).toHaveLength(2);
    expect(logLines.join()).not.toContain(token);
  });

  it('takes at most 10 lookups per 15 minutes from one IP (RATE-1)', async () => {
    const ip = freshIp();
    for (let n = 0; n < 10; n += 1) {
      const res = await post('/api/invitations/lookup', { payload: { token: 'x'.repeat(43) }, ip });
      expect(res.statusCode).toBe(410);
    }
    const res = await post('/api/invitations/lookup', { payload: { token: 'x'.repeat(43) }, ip });
    expect(res.statusCode).toBe(429);
  });
});

describe('accepting as a new person', () => {
  async function invited(role: Role = 'employee') {
    const session = await signedIn('owner', astrid);
    await invite(session, newcomer, role);
    return lastInviteToken();
  }

  it('creates the person and the membership, uses up the link and signs them in for 2FA setup', async () => {
    const token = await invited('manager');
    const res = await accept(token);
    expect(res.statusCode).toBe(201);
    expect(res.json<InvitationAccepted>()).toEqual({
      workspace: 'nordvik-lund',
      companyName: 'Nordvik & Lund AB',
    });
    const person = await userByEmail(newcomer);
    expect(person).toMatchObject({
      name: 'Sofia Ek',
      emailVerified: true,
      twoFactorEnabled: false,
    });
    expect(await membershipOf(ids.a!, person!.id)).toMatchObject({
      role: 'manager',
      status: 'active',
    });

    const session = cookieFrom(res, 'erp_session')!;
    const me = await get('/api/c/nordvik-lund/session', session);
    expect(me.json<SessionInfo>()).toMatchObject({ role: 'manager', twoFactorEnabled: false });
    // Until 2FA is on, nothing else answers (AUTH-4).
    expect((await get('/api/c/nordvik-lund/members', session)).statusCode).toBe(403);

    expect((await accept(token)).statusCode).toBe(410);
    expect((await lookup(token)).statusCode).toBe(410);
    expect(events('invitation_accepted')).toHaveLength(1);
    expect(logLines.join()).not.toContain(newPassword);
  });

  it('holds the password to the policy (AUTH-3)', async () => {
    const token = await invited();
    for (const weak of ['short', 'password1234', 'sofia-ek-nordvik-lund']) {
      const res = await accept(token, 'Sofia Ek', weak);
      expect([weak, res.statusCode]).toEqual([weak, 422]);
      expect(res.json<{ error: { fields: Record<string, string> } }>().error.fields).toHaveProperty(
        'body.password',
      );
    }
    expect(await userByEmail(newcomer)).toBeUndefined();
    expect((await lookup(token)).statusCode).toBe(200);
  });

  it('asks to sign in instead if the email has an account by now', async () => {
    const token = await invited();
    await addPerson('Sofia Ek', newcomer, 'x');
    const res = await accept(token);
    expect([res.statusCode, res.json()]).toMatchObject([
      409,
      { error: { code: 'ACCOUNT_EXISTS' } },
    ]);
    expect((await lookup(token)).json<InvitationInfo>().account).toBe('existing');
  });

  it('gives one membership when the link is accepted twice at once', async () => {
    const token = await invited();
    const results = await Promise.all([accept(token), accept(token)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 410]);
    expect(await handle.db.select().from(users).where(eq(users.email, newcomer))).toHaveLength(1);
  });

  it('refuses a revoked link', async () => {
    const session = await signedIn('owner', astrid);
    const { id } = (await invite(session, newcomer)).json<PendingInvitation>();
    const token = lastInviteToken();
    await send('DELETE', `/api/c/nordvik-lund/invitations/${id}`, { cookies: [session] });
    expect((await accept(token)).statusCode).toBe(410);
    expect(await userByEmail(newcomer)).toBeUndefined();
  });
});

describe('accepting with an existing account', () => {
  async function invitedElin(role: Role = 'manager') {
    const session = await signedIn('owner', astrid);
    await invite(session, elin, role);
    return lastInviteToken();
  }

  function signInWith(email: string, invitation: string) {
    return post('/api/c/nordvik-lund/session', {
      payload: { email, password, language: 'en', invitation },
    });
  }

  it('adds the membership only once the code is right', async () => {
    const token = await invitedElin();
    const first = await signInWith(elin, token);
    expect(first.json()).toEqual({ next: 'two-factor' });
    expect(await membershipOf(ids.a!, ids.shared!)).toBeUndefined();
    expect((await lookup(token)).statusCode).toBe(200);

    const res = await post('/api/c/nordvik-lund/session/2fa', {
      cookies: [cookieFrom(first, 'erp_2fa')!],
      payload: { method: 'totp', code: totpCode(secrets.shared!), invitation: token },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json<SessionInfo>()).toMatchObject({
      role: 'manager',
      workspace: { slug: 'nordvik-lund' },
    });
    expect(await membershipOf(ids.a!, ids.shared!)).toMatchObject({
      role: 'manager',
      status: 'active',
    });
    expect((await lookup(token)).statusCode).toBe(410);
    const session = cookieFrom(res, 'erp_session')!;
    expect((await get('/api/c/nordvik-lund/session', session)).statusCode).toBe(200);
    expect(events('invitation_accepted')).toHaveLength(1);
  });

  it('still refuses someone who isn’t a member without an invitation', async () => {
    const res = await post('/api/c/nordvik-lund/session', {
      payload: { email: elin, password, language: 'en' },
    });
    expect([res.statusCode, res.json()]).toMatchObject([
      401,
      { error: { code: 'INVALID_CREDENTIALS' } },
    ]);
  });

  it('gives the generic 401 to another account using the link', async () => {
    await addPerson('Omar Nilsson', 'omar@nordvik-lund.example', await hashPassword(password));
    const token = await invitedElin();
    const res = await signInWith('omar@nordvik-lund.example', token);
    expect([res.statusCode, res.json()]).toMatchObject([
      401,
      { error: { code: 'INVALID_CREDENTIALS' } },
    ]);
    expect((await lookup(token)).statusCode).toBe(200);
  });

  it('answers 410 for a used or unknown link, before checking the password', async () => {
    expect((await signInWith(elin, 'x'.repeat(43))).json()).toMatchObject({
      error: { code: 'LINK_INVALID' },
    });
    const token = await invitedElin();
    clock += 7 * day;
    expect((await signInWith(elin, token)).statusCode).toBe(410);
  });

  it('answers 410 at the code step when the link was revoked meanwhile, and adds nothing', async () => {
    const owner = await signedIn('owner', astrid);
    const { id } = (await invite(owner, elin)).json<PendingInvitation>();
    const token = lastInviteToken();
    const first = await signInWith(elin, token);
    await send('DELETE', `/api/c/nordvik-lund/invitations/${id}`, { cookies: [owner] });
    const res = await post('/api/c/nordvik-lund/session/2fa', {
      cookies: [cookieFrom(first, 'erp_2fa')!],
      payload: { method: 'totp', code: totpCode(secrets.shared!), invitation: token },
    });
    expect(res.statusCode).toBe(410);
    expect(cookieFrom(res, 'erp_session')).toBeUndefined();
    expect(await membershipOf(ids.a!, ids.shared!)).toBeUndefined();
    expect((await sessionsOf(ids.shared!)).filter((s) => s.companyId === ids.a)).toHaveLength(0);
  });

  it('keeps a switched-off member switched off, whatever the link', async () => {
    const token = await invitedElin();
    await addMember(ids.a!, ids.shared!, 'employee');
    await handle.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: new Date(clock) })
      .where(and(eq(memberships.companyId, ids.a!), eq(memberships.userId, ids.shared!)));
    const res = await signInWith(elin, token);
    expect(res.statusCode).toBe(401);
    expect((await membershipOf(ids.a!, ids.shared!))?.status).toBe('disabled');
  });

  it('signs in someone without 2FA straight away, for setup', async () => {
    const id = await addPerson(
      'Omar Nilsson',
      'omar@nordvik-lund.example',
      await hashPassword(password),
    );
    const owner = await signedIn('owner', astrid);
    await invite(owner, 'omar@nordvik-lund.example');
    const res = await signInWith('omar@nordvik-lund.example', lastInviteToken());
    expect(res.statusCode).toBe(200);
    expect(res.json<SessionInfo>()).toMatchObject({ role: 'employee', twoFactorEnabled: false });
    expect((await membershipOf(ids.a!, id))?.role).toBe('employee');
  });
});

describe('changing a role (ADM-2, ADM-3, SES-2)', () => {
  const changeRole = (session: string, membershipId: string, role: Role) =>
    post(`/api/c/nordvik-lund/members/${membershipId}/role`, {
      cookies: [session],
      payload: { role },
    });

  it('needs re-authentication within 5 minutes', async () => {
    const session = await signedIn('owner', astrid);
    const res = await changeRole(session, ids.employeeMembership!, 'manager');
    expect([res.statusCode, res.json()]).toMatchObject([
      403,
      { error: { code: 'REAUTH_REQUIRED' } },
    ]);
    expect((await membershipOf(ids.a!, ids.employee!))?.role).toBe('employee');
  });

  it('changes the role and ends that person’s sessions in this company only', async () => {
    const layla1 = await signedIn('employee', layla);
    await addMember(ids.b!, ids.employee!, 'employee');
    await signedIn('employee', layla, 'bergmann-haustechnik');
    const session = await signedIn('owner', astrid);
    await reauthenticate(session);

    const res = await changeRole(session, ids.employeeMembership!, 'manager');
    expect(res.statusCode).toBe(200);
    expect(res.json<MemberInfo>()).toMatchObject({ email: layla, role: 'manager' });
    expect((await get('/api/c/nordvik-lund/session', layla1)).statusCode).toBe(401);
    const left = await sessionsOf(ids.employee!);
    expect(left.map((s) => s.companyId)).toEqual([ids.b]);
    const logged = events('role_changed').join();
    expect(logged).toContain('"from":"employee"');
    expect(logged).toContain('"to":"manager"');
    expect(logged).toContain(`"memberId":"${ids.employee!}"`);
  });

  it('refuses a change to your own role (ADM-3)', async () => {
    const session = await signedIn('owner', astrid);
    await reauthenticate(session);
    const res = await changeRole(session, ids.ownerMembership!, 'employee');
    expect([res.statusCode, res.json()]).toMatchObject([
      403,
      { error: { code: 'CANNOT_CHANGE_OWN' } },
    ]);
  });

  it('never leaves a company without an Owner when two demote each other at once', async () => {
    const omar = await addPerson(
      'Omar Nilsson',
      'omar@nordvik-lund.example',
      await hashPassword(password),
    );
    const omarMembership = await addMember(ids.a!, omar, 'owner');
    secrets.omar = (
      await giveTwoFactor(handle.db, config, { id: omar, email: 'omar@nordvik-lund.example' })
    ).secret;
    const astridSession = await signedIn('owner', astrid);
    await reauthenticate(astridSession);
    const first = await post('/api/c/nordvik-lund/session', {
      payload: { email: 'omar@nordvik-lund.example', password, language: 'en' },
    });
    const omarSession = cookieFrom(
      await post('/api/c/nordvik-lund/session/2fa', {
        cookies: [cookieFrom(first, 'erp_2fa')!],
        payload: { method: 'totp', code: totpCode(secrets.omar) },
      }),
      'erp_session',
    )!;
    const reauth = await post('/api/c/nordvik-lund/reauth', {
      cookies: [omarSession],
      payload: { method: 'totp', code: totpCode(secrets.omar) },
    });
    expect(reauth.statusCode).toBe(204);

    // Whoever goes first wins; the other is no longer an Owner by the time their change is made,
    // so it's refused (403, or 401 once their session has been ended).
    const results = await Promise.all([
      changeRole(astridSession, omarMembership, 'employee'),
      changeRole(omarSession, ids.ownerMembership!, 'employee'),
    ]);
    const statuses = results.map((r) => r.statusCode).sort();
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect([401, 403]).toContain(statuses.find((status) => status !== 200));
    const owners = await handle.db
      .select()
      .from(memberships)
      .where(and(eq(memberships.companyId, ids.a!), eq(memberships.role, 'owner')));
    expect(owners).toHaveLength(1);
  });

  it('answers 404 for a member of another company (TEN-1)', async () => {
    const session = await signedIn('owner', astrid);
    await reauthenticate(session);
    const res = await changeRole(session, ids.sharedInB!, 'employee');
    expect(res.statusCode).toBe(404);
    expect((await membershipOf(ids.b!, ids.shared!))?.role).toBe('owner');
  });
});

describe('switching an account off and on (ADM-2, SES-2)', () => {
  const setStatus = (session: string, membershipId: string, status: 'active' | 'disabled') =>
    post(`/api/c/nordvik-lund/members/${membershipId}/status`, {
      cookies: [session],
      payload: { status },
    });

  it('needs re-authentication, both ways', async () => {
    const session = await signedIn('owner', astrid);
    expect((await setStatus(session, ids.employeeMembership!, 'disabled')).statusCode).toBe(403);
    await reauthenticate(session);
    expect((await setStatus(session, ids.employeeMembership!, 'disabled')).statusCode).toBe(200);
    clock += 5 * minute;
    const res = await setStatus(session, ids.employeeMembership!, 'active');
    expect([res.statusCode, res.json()]).toMatchObject([
      403,
      { error: { code: 'REAUTH_REQUIRED' } },
    ]);
  });

  it('signs the person out of this company everywhere, and they can’t sign in again until switched on', async () => {
    const theirs = [await signedIn('employee', layla), await signedIn('employee', layla)];
    const session = await signedIn('owner', astrid);
    await reauthenticate(session);
    const res = await setStatus(session, ids.employeeMembership!, 'disabled');
    expect(res.json<MemberInfo>()).toMatchObject({ status: 'disabled' });
    for (const cookie of theirs) {
      expect((await get('/api/c/nordvik-lund/session', cookie)).statusCode).toBe(401);
    }
    expect(await sessionsOf(ids.employee!)).toHaveLength(0);
    const blocked = await post('/api/c/nordvik-lund/session', {
      payload: { email: layla, password, language: 'en' },
    });
    expect(blocked.statusCode).toBe(401);
    expect(events('member_disabled').join()).toContain(`"memberId":"${ids.employee!}"`);

    expect((await setStatus(session, ids.employeeMembership!, 'active')).statusCode).toBe(200);
    expect(await signedIn('employee', layla)).toBeDefined();
    expect(events('member_enabled')).toHaveLength(1);
  });

  it('refuses to switch yourself off (ADM-3)', async () => {
    const session = await signedIn('owner', astrid);
    await reauthenticate(session);
    const self = await setStatus(session, ids.ownerMembership!, 'disabled');
    expect([self.statusCode, self.json()]).toMatchObject([
      403,
      { error: { code: 'CANNOT_CHANGE_OWN' } },
    ]);
  });

  it('lets one Owner switch another off and on again', async () => {
    const omar = await addPerson('Omar Nilsson', 'omar@nordvik-lund.example', 'x');
    const omarMembership = await addMember(ids.a!, omar, 'owner');
    const session = await signedIn('owner', astrid);
    await reauthenticate(session);
    expect((await setStatus(session, omarMembership, 'disabled')).statusCode).toBe(200);
    expect((await setStatus(session, omarMembership, 'active')).json<MemberInfo>()).toMatchObject({
      role: 'owner',
      status: 'active',
    });
  });
});

describe('claiming an invitation (the check under sign-in)', () => {
  // Sign-in checks the link before the claim, so these reach the claim on its own: the last word
  // when a link is revoked or used between that check and the claim.
  async function invitationFor(
    email: string,
    state: Partial<{ acceptedAt: Date; revokedAt: Date; expiresAt: Date }> = {},
  ): Promise<string> {
    const id = randomUUID();
    await handle.db.insert(invitations).values({
      id,
      companyId: ids.a!,
      email,
      role: 'manager',
      tokenHash: hashLinkToken(randomUUID()),
      invitedBy: ids.owner!,
      language: 'en',
      expiresAt: new Date(clock + 7 * day),
      createdAt: new Date(clock),
      acceptedAt: null,
      revokedAt: null,
      ...state,
    });
    return id;
  }

  async function membershipInA(userId: string) {
    const [row] = await handle.db
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.companyId, ids.a!), eq(memberships.userId, userId)));
    return row;
  }

  it('adds the membership with the invitation’s role, once', async () => {
    const id = await invitationFor(elin);
    expect(await claimInvitation(handle.db, id, ids.shared!, new Date(clock))).toBe(true);
    expect(await membershipInA(ids.shared!)).toEqual({ role: 'manager' });
    expect(await claimInvitation(handle.db, id, ids.shared!, new Date(clock))).toBe(false);
  });

  it('refuses an invitation sent to another email', async () => {
    const id = await invitationFor(newcomer);
    expect(await claimInvitation(handle.db, id, ids.shared!, new Date(clock))).toBe(false);
    expect(await membershipInA(ids.shared!)).toBeUndefined();
    const [row] = await handle.db
      .select({ acceptedAt: invitations.acceptedAt })
      .from(invitations)
      .where(eq(invitations.id, id));
    expect(row?.acceptedAt).toBeNull();
  });

  it('refuses an invitation that was revoked, used or has expired', async () => {
    const at = new Date(clock);
    for (const state of [
      { revokedAt: at },
      { acceptedAt: at },
      { expiresAt: new Date(clock - minute) },
    ]) {
      const id = await invitationFor(elin, state);
      expect(await claimInvitation(handle.db, id, ids.shared!, at)).toBe(false);
      expect(await membershipInA(ids.shared!)).toBeUndefined();
    }
  });
});
