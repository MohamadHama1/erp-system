// An Owner resetting a member's lost 2FA, against the test database (SPEC-identity "T23: design and
// threat model"): a code first (ADM-2), never their own (ADM-3), only members of this company alone
// (the owner's decision), the key and backup codes gone, every session and waiting sign-in ended
// (SES-2), the person emailed, and the reset logged (LOG-1, LOG-2).
import { and, eq, like } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createIdentityApp,
  testPassword,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { totpCode } from '../../../../tests/setup/totp.ts';
import type { MemberInfo } from '../../../shared/identity/members.ts';
import type { SessionInfo } from '../../../shared/identity/session.ts';
import { memberships, sessions, twoFactors, users, verifications } from '../../db/schema/index.ts';
import { resetMemberTwoFactor } from './members.ts';

const workspace = 'nordvik-lund';
const minute = 60_000;
let t: IdentityApp;
const ids: Record<string, string> = {};
let astrid: Person;
let omar: Person;
let johan: Person;
let layla: Person;
let elin: Person;

beforeAll(async () => {
  t = await createIdentityApp();
});

beforeEach(async () => {
  await t.reset();
  ids.a = await t.addCompany(workspace, 'Nordvik & Lund AB');
  ids.b = await t.addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH');
  astrid = await t.addPerson('Astrid Lindqvist', 'astrid@nordvik-lund.example');
  omar = await t.addPerson('Omar Said', 'omar@nordvik-lund.example');
  johan = await t.addPerson('Johan Ek', 'johan@nordvik-lund.example');
  layla = await t.addPerson('Layla Haddad', 'layla@nordvik-lund.example');
  elin = await t.addPerson('Elin Sandberg', 'elin@sandberg.example');
  ids.astrid = await t.addMember(ids.a, astrid.id, 'owner');
  ids.omar = await t.addMember(ids.a, omar.id, 'owner');
  ids.johan = await t.addMember(ids.a, johan.id, 'manager');
  ids.layla = await t.addMember(ids.a, layla.id, 'employee');
  // Elin is in both companies.
  ids.elin = await t.addMember(ids.a, elin.id, 'employee');
  ids.elinInB = await t.addMember(ids.b, elin.id, 'owner');
});

afterAll(async () => {
  await t.close();
});

/** Astrid, signed in with a code and confirmed again: ready to reset someone's 2FA. */
async function ownerReady(person: Person = astrid): Promise<string> {
  const session = await t.signIn(workspace, person);
  await t.reauthenticate(workspace, session, person);
  return session;
}

const resetOf = (session: string, membershipId: string, payload: object = { language: 'sv' }) =>
  t.request('POST', `/api/c/${workspace}/members/${membershipId}/two-factor-reset`, {
    cookies: [session],
    payload,
  });

const codeOf = (res: LightMyRequestResponse) =>
  res.json<{ error?: { code?: string } }>().error?.code;

async function twoFactorOf(person: Person) {
  const [row] = await t.db
    .select({ on: users.twoFactorEnabled })
    .from(users)
    .where(eq(users.id, person.id));
  const keys = await t.db.select().from(twoFactors).where(eq(twoFactors.userId, person.id));
  return { on: row?.on, keys: keys.length };
}

const sessionsOf = (person: Person) =>
  t.db.select().from(sessions).where(eq(sessions.userId, person.id));

describe('an Owner resets a member’s 2FA', () => {
  it('removes the key and backup codes, and answers the member with 2FA off', async () => {
    const session = await ownerReady();
    const res = await resetOf(session, ids.layla!);
    expect(res.statusCode).toBe(200);
    expect(res.json<MemberInfo>()).toMatchObject({
      id: ids.layla,
      userId: layla.id,
      role: 'employee',
      status: 'active',
      twoFactorEnabled: false,
    });
    expect(await twoFactorOf(layla)).toEqual({ on: false, keys: 0 });
    // Nobody else's 2FA changes.
    for (const person of [astrid, omar, johan, elin]) {
      expect(await twoFactorOf(person)).toEqual({ on: true, keys: 1 });
    }
  });

  it('ends every session of the person, and nobody else’s (SES-2)', async () => {
    await t.signIn(workspace, layla);
    await t.signIn(workspace, layla);
    await t.signIn(workspace, johan);
    const session = await ownerReady();
    expect(await sessionsOf(layla)).toHaveLength(2);
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    expect(await sessionsOf(layla)).toEqual([]);
    expect(await sessionsOf(johan)).toHaveLength(1);
    expect(await sessionsOf(astrid)).toHaveLength(1);
  });

  it('ends a sign-in that was waiting for its code', async () => {
    const first = await t.request('POST', `/api/c/${workspace}/session`, {
      payload: { email: layla.email, password: testPassword, language: 'en' },
    });
    const step = [first.headers['set-cookie'] ?? []]
      .flat()
      .find((c) => c.startsWith('erp_2fa='))
      ?.split(';')[0];
    expect(step).toBeDefined();
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    const code = await t.request('POST', `/api/c/${workspace}/session/2fa`, {
      cookies: [step!],
      payload: { method: 'totp', code: totpCode(layla.secret!) },
    });
    expect([code.statusCode, codeOf(code)]).toEqual([401, 'TWO_FACTOR_EXPIRED']);
    const waiting = await t.db
      .select()
      .from(verifications)
      .where(and(like(verifications.identifier, '2fa-%'), eq(verifications.value, layla.id)));
    expect(waiting).toEqual([]);
  });

  it('leaves another person’s waiting sign-in alone', async () => {
    await t.request('POST', `/api/c/${workspace}/session`, {
      payload: { email: johan.email, password: testPassword, language: 'en' },
    });
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    const waiting = await t.db
      .select()
      .from(verifications)
      .where(and(like(verifications.identifier, '2fa-%'), eq(verifications.value, johan.id)));
    expect(waiting).toHaveLength(1);
  });

  it('lets the person sign in with their password and set 2FA up again', async () => {
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    const signIn = await t.request('POST', `/api/c/${workspace}/session`, {
      payload: { email: layla.email, password: testPassword, language: 'en' },
    });
    expect(signIn.statusCode).toBe(200);
    expect(signIn.json<SessionInfo>().twoFactorEnabled).toBe(false);
    const cookie = [signIn.headers['set-cookie'] ?? []]
      .flat()
      .find((c) => c.startsWith('erp_session='))
      ?.split(';')[0];
    // Until it's set up again, only the setup routes answer.
    const members = await t.request('GET', `/api/c/${workspace}/members`, { cookies: [cookie!] });
    expect([members.statusCode, codeOf(members)]).toEqual([403, 'TWO_FACTOR_REQUIRED']);
    const setup = await t.request('POST', `/api/c/${workspace}/two-factor/setup`, {
      cookies: [cookie!],
      payload: {},
    });
    expect(setup.statusCode).toBe(200);
  });

  it('emails the person in the language sent, saying who reset it', async () => {
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    // Emails go after the answer.
    await vi.waitFor(() => expect(t.mailer.sent).toHaveLength(1));
    const [email] = t.mailer.sent;
    expect(email?.to).toBe(layla.email);
    expect(email?.subject).toBe('Din inloggning i två steg till ERP System har återställts');
    expect(email?.text).toContain('Astrid Lindqvist');
    expect(email?.text).toContain('Nordvik & Lund AB');
    expect(email?.text).toContain('https://erp.example.com/login/reset');
  });

  it('logs the reset with who did it, to whom and where, but no email address', async () => {
    await t.signIn(workspace, layla);
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    const [event] = t.events('two_factor_reset');
    expect(JSON.parse(event ?? '{}')).toMatchObject({
      outcome: 'succeeded',
      userId: astrid.id,
      companyId: ids.a,
      memberId: layla.id,
      sessionsEnded: 1,
    });
    expect(event).not.toContain(layla.email);
  });

  it('lets one Owner reset another Owner’s 2FA', async () => {
    const session = await ownerReady();
    expect((await resetOf(session, ids.omar!)).statusCode).toBe(200);
    expect(await twoFactorOf(omar)).toEqual({ on: false, keys: 0 });
  });

  it('works for a member who is switched off', async () => {
    await t.db
      .update(memberships)
      .set({ status: 'disabled' })
      .where(eq(memberships.id, ids.layla!));
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    expect(await twoFactorOf(layla)).toEqual({ on: false, keys: 0 });
  });
});

describe('what the reset refuses', () => {
  it('needs a code from the last 5 minutes (ADM-2)', async () => {
    const fresh = await t.signIn(workspace, astrid);
    const res = await resetOf(fresh, ids.layla!);
    expect([res.statusCode, codeOf(res)]).toEqual([403, 'REAUTH_REQUIRED']);
    const session = await ownerReady();
    t.clock.now += 5 * minute;
    const late = await resetOf(session, ids.layla!);
    expect([late.statusCode, codeOf(late)]).toEqual([403, 'REAUTH_REQUIRED']);
    expect(await twoFactorOf(layla)).toEqual({ on: true, keys: 1 });
    expect(t.mailer.sent).toEqual([]);
  });

  it('refuses the Owner’s own 2FA: they make new backup codes themselves (ADM-3)', async () => {
    const session = await ownerReady();
    const res = await resetOf(session, ids.astrid!);
    expect([res.statusCode, codeOf(res)]).toEqual([403, 'CANNOT_CHANGE_OWN']);
    expect(await twoFactorOf(astrid)).toEqual({ on: true, keys: 1 });
  });

  it('refuses an account that also opens another company (the owner’s decision)', async () => {
    const session = await ownerReady();
    const res = await resetOf(session, ids.elin!);
    expect([res.statusCode, codeOf(res)]).toEqual([409, 'OTHER_WORKSPACES']);
    expect(res.body).not.toContain('Bergmann');
    expect(await twoFactorOf(elin)).toEqual({ on: true, keys: 1 });
    expect(t.mailer.sent).toEqual([]);
  });

  it('refuses a member whose 2FA is already off', async () => {
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!)).statusCode).toBe(200);
    const again = await resetOf(session, ids.layla!);
    expect([again.statusCode, codeOf(again)]).toEqual([409, 'TWO_FACTOR_OFF']);
  });

  it('answers 404 for an unknown member and another company’s (TEN-1)', async () => {
    const session = await ownerReady();
    for (const id of ['00000000-0000-4000-8000-000000000000', ids.elinInB!]) {
      expect((await resetOf(session, id)).statusCode).toBe(404);
    }
    expect(await twoFactorOf(elin)).toEqual({ on: true, keys: 1 });
  });

  it.each([
    ['no language', {}],
    ['an unknown language', { language: 'fr' }],
    ['an extra field', { language: 'en', userId: 'x' }],
  ])('refuses %s with 422 (INP-1)', async (_label, payload) => {
    const session = await ownerReady();
    expect((await resetOf(session, ids.layla!, payload)).statusCode).toBe(422);
    expect(await twoFactorOf(layla)).toEqual({ on: true, keys: 1 });
  });

  it('refuses someone who is no longer an active Owner with 2FA by the time it runs', async () => {
    const asManager = await resetMemberTwoFactor(
      t.db,
      ids.a!,
      { actorUserId: johan.id, membershipId: ids.layla! },
      new Date(t.clock.now),
    );
    expect(asManager).toEqual({ ok: false, reason: 'not-owner' });
    await t.db.update(users).set({ twoFactorEnabled: false }).where(eq(users.id, astrid.id));
    const withoutTwoFactor = await resetMemberTwoFactor(
      t.db,
      ids.a!,
      { actorUserId: astrid.id, membershipId: ids.layla! },
      new Date(t.clock.now),
    );
    expect(withoutTwoFactor).toEqual({ ok: false, reason: 'not-owner' });
    expect(await twoFactorOf(layla)).toEqual({ on: true, keys: 1 });
  });

  it('lets only one of two Owners resetting each other at once win', async () => {
    const [astridSession, omarSession] = [await ownerReady(astrid), await ownerReady(omar)];
    const results = await Promise.all([
      resetOf(astridSession, ids.omar!),
      resetOf(omarSession, ids.astrid!),
    ]);
    const statuses = results.map((res) => res.statusCode).sort();
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    // The loser was signed out by the winner's reset, or refused under the lock.
    expect([401, 403]).toContain(statuses.find((status) => status !== 200));
    const off = [await twoFactorOf(astrid), await twoFactorOf(omar)].filter((s) => !s.on);
    expect(off).toHaveLength(1);
  });
});
