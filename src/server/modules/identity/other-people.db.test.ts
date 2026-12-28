// What one person does must not touch the rows of someone else who is signing in at that moment.
// The database locks every row a statement passes over, not only the ones it changes. Two people
// who lock each other's rows are a deadlock: the database stops one of them, whose right code or
// password was then refused (found in CI on 2026-12-28).
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { MySqlTable } from 'drizzle-orm/mysql-core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testAppLogin } from '../../../../tests/setup/db.ts';
import {
  createIdentityApp,
  testPassword,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { whileInUse, type InUse } from '../../../../tests/setup/in-use.ts';
import { createDatabase, type DatabaseHandle } from '../../db/client.ts';
import {
  accounts,
  invitations,
  knownDevices,
  loginThrottles,
  memberships,
  ownerCountries,
  passwordResetTokens,
  sessions,
  signupRequests,
  twoFactors,
  users,
  verifications,
} from '../../db/schema/index.ts';
import { createInvitation } from './invitations.ts';
import { resetMemberTwoFactor } from './members.ts';
import { issueResetLink, resetPassword } from './password-reset.ts';
import { identityPersonalData } from './personal-data.ts';
import { forCompany } from './scope.ts';
import { createStepCleanup } from './sign-in-steps.ts';
import { startSignup } from './signup.ts';
import { createLoginThrottle, forgetAfterMs, throttleKeyFor } from './throttle.ts';

const minute = 60_000;
const day = 24 * 60 * minute;
const throttleKey = Buffer.alloc(32, 7);

let handle: DatabaseHandle;
let t: IdentityApp;
let companyA: string;
let companyB: string;
let astrid: Person;
let elin: Person;
let elinMembership: string;
let greta: Person;
let now: Date;
let gretasRows: InUse[];

const from = (ms: number) => new Date(now.getTime() + ms);
const hash = () => randomUUID().replaceAll('-', '').padEnd(64, '0');

beforeAll(async () => {
  handle = createDatabase(testAppLogin());
  t = await createIdentityApp();
});
beforeEach(async () => {
  await t.reset();
  now = new Date(t.clock.now);
  companyA = await t.addCompany('nordvik-lund', 'Nordvik & Lund AB');
  companyB = await t.addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH', 'DE');
  astrid = await t.addPerson('Astrid Lindqvist', 'astrid@nordvik-lund.example');
  elin = await t.addPerson('Elin Sandberg', 'elin@nordvik-lund.example');
  greta = await t.addPerson('Greta Bergmann', 'greta@bergmann-haustechnik.example');
  await t.addMember(companyA, astrid.id, 'owner');
  elinMembership = await t.addMember(companyA, elin.id, 'employee');
  await t.addMember(companyB, greta.id, 'owner');
  gretasRows = await gretaIsHere();
  await oldRows();
});
afterAll(async () => {
  await t.close();
  await handle.close();
});

/** Everything identity keeps of Greta, in the other company: all of it live, and in use. */
async function gretaIsHere(): Promise<InUse[]> {
  const at = { createdAt: now, updatedAt: now };
  const seen = { createdAt: now, lastSeenAt: now };
  const step = { id: randomUUID(), identifier: `2fa-${hash().slice(0, 20)}`, value: greta.id };
  const tries = { id: randomUUID(), identifier: `2fa-attempts-${step.identifier}`, value: '0' };
  const rows = {
    session: { id: randomUUID(), token: hash(), userId: greta.id, companyId: companyB },
    link: { id: randomUUID(), userId: greta.id, tokenHash: hash() },
    device: { id: randomUUID(), userId: greta.id, tokenHash: hash() },
    country: { id: randomUUID(), userId: greta.id, country: 'DE' },
    signup: { id: randomUUID(), email: 'someone-new@example.com', tokenHash: hash() },
    invitation: { id: randomUUID(), companyId: companyB, email: 'x@example.com' },
    throttle: throttleKeyFor(throttleKey, greta.email),
  };
  const expiresAt = from(10 * minute);
  await t.db.insert(sessions).values({ ...rows.session, ...at, lastSeenAt: now, expiresAt });
  await t.db.insert(verifications).values([
    { ...step, ...at, expiresAt },
    { ...tries, ...at, expiresAt },
  ]);
  await t.db.insert(passwordResetTokens).values({ ...rows.link, createdAt: now, expiresAt });
  await t.db.insert(knownDevices).values({ ...rows.device, ...seen });
  await t.db.insert(ownerCountries).values({ ...rows.country, ...seen });
  await t.db.insert(loginThrottles).values({ key: rows.throttle, failures: 1, lastFailureAt: now });
  await t.db.insert(signupRequests).values(signupRow(rows.signup, expiresAt));
  await t.db.insert(invitations).values({
    ...rows.invitation,
    role: 'employee',
    tokenHash: hash(),
    language: 'de',
    invitedBy: greta.id,
    createdAt: now,
    expiresAt,
  });
  const idOf = async (table: MySqlTable, name: string): Promise<InUse[]> => {
    const columns = table as unknown as { id: typeof accounts.id; userId: typeof accounts.userId };
    const found = await t.db
      .select({ id: columns.id })
      .from(table)
      .where(eq(columns.userId, greta.id));
    return found.map((row) => [name, 'id', row.id]);
  };
  return [
    ['users', 'id', greta.id],
    ...(await idOf(accounts, 'accounts')),
    ...(await idOf(twoFactors, 'two_factors')),
    ...(await idOf(memberships, 'memberships')),
    ['sessions', 'id', rows.session.id],
    ['verifications', 'id', step.id],
    ['verifications', 'id', tries.id],
    ['password_reset_tokens', 'id', rows.link.id],
    ['known_devices', 'id', rows.device.id],
    ['owner_countries', 'id', rows.country.id],
    ['login_throttles', 'key', rows.throttle],
    ['signup_requests', 'id', rows.signup.id],
    ['invitations', 'id', rows.invitation.id],
  ];
}

function signupRow(row: { id: string; email: string; tokenHash: string }, expiresAt: Date) {
  return {
    ...row,
    companyName: 'Neu GmbH',
    slug: `neu-${row.id.slice(0, 8)}`,
    country: 'DE' as const,
    ownerName: 'Someone New',
    passwordHash: 'x',
    language: 'de' as const,
    createdAt: now,
    expiresAt,
  };
}

/** A sign-in of Elin's that never got its code. */
const oldStep = () =>
  t.db.insert(verifications).values({
    id: randomUUID(),
    identifier: '2fa-old',
    value: elin.id,
    createdAt: from(-40 * day),
    updatedAt: from(-40 * day),
    expiresAt: from(-40 * day),
  });

/** Rows past their time, so each cleanup has something to delete. */
async function oldRows() {
  const at = { createdAt: from(-60 * day), expiresAt: from(-40 * day) };
  await oldStep();
  await t.db
    .insert(loginThrottles)
    .values({ key: 'old', failures: 1, lastFailureAt: from(-forgetAfterMs - minute) });
  await t.db.insert(passwordResetTokens).values({
    id: randomUUID(),
    userId: astrid.id,
    tokenHash: hash(),
    createdAt: at.createdAt,
    expiresAt: at.expiresAt,
  });
  await t.db
    .insert(signupRequests)
    .values(
      signupRow({ id: randomUUID(), email: 'old@example.com', tokenHash: hash() }, at.expiresAt),
    );
  await t.db.insert(invitations).values({
    id: randomUUID(),
    companyId: companyA,
    email: 'old@example.com',
    role: 'employee',
    tokenHash: hash(),
    language: 'sv',
    invitedBy: astrid.id,
    createdAt: at.createdAt,
    expiresAt: at.expiresAt,
  });
}

const whileGretaIsHere = <T>(work: () => Promise<T>) => whileInUse(handle, gretasRows, work);

/** Elin's own sign-in, waiting for its code. */
const elinsStep = async () => {
  const at = { createdAt: now, updatedAt: now, expiresAt: from(10 * minute) };
  await t.db
    .insert(verifications)
    .values({ id: randomUUID(), identifier: `2fa-${hash().slice(0, 20)}`, value: elin.id, ...at });
};
const stepsOf = (person: Person) => t.db.$count(verifications, eq(verifications.value, person.id));

describe('clearing expired sign-in steps', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('happens once a minute at most, and leaves live ones', async () => {
    const old = () => t.db.$count(verifications, eq(verifications.identifier, '2fa-old'));
    const clear = createStepCleanup(t.db);
    await clear();
    expect([await old(), await stepsOf(greta)]).toEqual([0, 1]);
    await oldStep();
    await clear();
    expect(await old()).toBe(1);
    const later = Date.now() + minute;
    vi.spyOn(Date, 'now').mockReturnValue(later);
    await clear();
    expect(await old()).toBe(0);
  });
});

describe('while someone else signs in', () => {
  it('a password and a code are taken without waiting for them', async () => {
    // An app that has just started: its first code clears the old steps, then once a minute.
    const started = await createIdentityApp();
    try {
      const layla = await started.addPerson('Layla Haddad', 'layla@nordvik-lund.example');
      await started.addMember(companyA, layla.id, 'employee');
      await whileGretaIsHere(() => started.signIn('nordvik-lund', layla));
      expect(await t.db.$count(verifications, eq(verifications.identifier, '2fa-old'))).toBe(0);
    } finally {
      await started.close();
    }
  });

  it('the slowdown forgets old counts without waiting for theirs', async () => {
    const throttle = createLoginThrottle(t.db, throttleKey, () => now);
    await whileGretaIsHere(async () => {
      for (let n = 0; n < 50; n += 1) {
        await throttle.begin(elin.email);
        await throttle.reset(elin.email);
      }
    });
    const left = await t.db.select({ key: loginThrottles.key }).from(loginThrottles);
    expect(left).toEqual([{ key: throttleKeyFor(throttleKey, greta.email) }]);
  });

  it('a password is reset, which ends that person’s own waiting sign-ins', async () => {
    await elinsStep();
    await elinsStep();
    const token = await issueResetLink(t.db, elin.id, now);
    const done = await whileGretaIsHere(() =>
      resetPassword(t.db, { token, password: testPassword }, now),
    );
    expect(done.ok).toBe(true);
    expect([await stepsOf(elin), await stepsOf(greta)]).toEqual([0, 1]);
  });

  it('a reset link is made, and the expired ones go', async () => {
    await whileGretaIsHere(() => issueResetLink(t.db, elin.id, now));
    const left = await t.db.select({ of: passwordResetTokens.userId }).from(passwordResetTokens);
    expect(left.map((row) => row.of).sort()).toEqual([elin.id, greta.id].sort());
  });

  it('a member’s 2FA is reset, which ends that person’s own waiting sign-ins', async () => {
    await elinsStep();
    const input = { actorUserId: astrid.id, membershipId: elinMembership };
    const done = await whileGretaIsHere(() => resetMemberTwoFactor(t.db, companyA, input, now));
    expect(done.ok).toBe(true);
    expect([await stepsOf(elin), await stepsOf(greta)]).toEqual([0, 1]);
  });

  it('a person is deleted', async () => {
    const { handler, erasureTransaction } = identityPersonalData({ db: t.db, throttleKey });
    await whileGretaIsHere(() =>
      erasureTransaction(companyA, now, (ctx) =>
        handler.erasePerson(ctx, { kind: 'member', userId: elin.id }),
      ),
    );
    expect(await t.db.$count(users)).toBe(2);
    expect([await stepsOf(elin), await stepsOf(greta)]).toEqual([0, 1]);
  });

  it('a company is deleted, with everyone in it', async () => {
    await elinsStep();
    const { handler, erasureTransaction } = identityPersonalData({ db: t.db, throttleKey });
    await whileGretaIsHere(() =>
      erasureTransaction(companyA, now, (ctx) => handler.eraseCompany(ctx)),
    );
    expect(await t.db.$count(users)).toBe(1);
    expect([await stepsOf(elin), await stepsOf(greta)]).toEqual([0, 1]);
  });

  it('someone signs up, and the expired requests go', async () => {
    const input = {
      email: 'new@example.com',
      password: testPassword,
      name: 'Maja Ljung',
      companyName: 'Ljungby Måleri AB',
      workspace: 'ljungby',
      country: 'SE' as const,
      language: 'sv' as const,
    };
    const deps = { db: t.db, appOrigin: t.config.appOrigin, deliver: () => undefined };
    const done = await whileGretaIsHere(() => startSignup(deps, input as never, now));
    expect(done).toEqual({ ok: true, outcome: 'requested' });
    const left = await t.db.select({ email: signupRequests.email }).from(signupRequests);
    expect(left.map((row) => row.email).sort()).toEqual([
      'new@example.com',
      'someone-new@example.com',
    ]);
  });

  it('someone is invited, and the company’s old invitations go', async () => {
    const input = {
      email: 'layla@example.com',
      role: 'employee' as const,
      language: 'sv' as const,
      invitedBy: { id: astrid.id, name: 'Astrid Lindqvist' },
    };
    const done = await whileGretaIsHere(() =>
      createInvitation(forCompany(t.db, companyA), t.db, input, now),
    );
    expect(done.ok).toBe(true);
    const left = await t.db.select({ email: invitations.email }).from(invitations);
    expect(left.map((row) => row.email).sort()).toEqual(['layla@example.com', 'x@example.com']);
  });
});
