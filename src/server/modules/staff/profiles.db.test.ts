// Employee profiles against the test database (SPEC-staff §3, §6, §11, §14, T34): who sees whose
// profile, also after someone changes manager or role (ADM-1), what each role may change, who can be
// whose manager, the country's least leave, two people saving at once, a deletion meanwhile, and
// what the security log says about it (LOG-1, LOG-2). The cross-company half is
// tests/tenancy.db.test.ts, and export and deletion are in personal-data.db.test.ts. Everyone here
// is made up.
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { StaffMember } from '../../../shared/staff/balance.ts';
import type { StaffList, StaffProfile, StaffProfileSave } from '../../../shared/staff/profile.ts';
import { companies, memberships, staffProfiles, users } from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const base = `/api/c/${workspace}/staff`;

/** Two Owners, two Managers and three Employees: Layla and Elin are Johan's team, Omar isn't. */
const cast = {
  astrid: ['Astrid Lindqvist', 'owner'],
  bo: ['Bo Lindqvist', 'owner'],
  johan: ['Johan Ek', 'manager'],
  sara: ['Sara Holm', 'manager'],
  layla: ['Layla Haddad', 'employee'],
  elin: ['Elin Sandberg', 'employee'],
  omar: ['Omar Haddadi', 'employee'],
} as const satisfies Record<string, readonly [string, SessionRole]>;
type Who = keyof typeof cast;
const everyone = Object.keys(cast) as Who[];

let t: IdentityApp;
let companyId: string;
const people = {} as Record<Who, Person>;
/** Membership IDs, which the routes use. */
const member = {} as Record<Who, string>;
const session = {} as Record<Who, string>;

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  for (const who of everyone) {
    const [name, role] = cast[who];
    people[who] = await t.addPerson(name, `${who}@nordvik-lund.example`);
    member[who] = await t.addMember(companyId, people[who].id, role);
    session[who] = await t.signIn(workspace, people[who]);
  }
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.db.delete(staffProfiles);
  for (const who of everyone) await setMember(who, { role: cast[who][1], status: 'active' });
  await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.id, companyId));
  t.clock.now = Date.now();
});

/** Changes a membership as the database has it, without ending the person's session. */
async function setMember(
  who: Who,
  change: { role?: SessionRole; status?: 'active' | 'disabled' },
): Promise<void> {
  await t.db.update(memberships).set(change).where(eq(memberships.id, member[who]));
}

const as = (who: Who) => ({ cookies: [session[who]] });
const get = (path: string, who: Who) => t.request('GET', `${base}${path}`, as(who));
const put = (who: Who, body: object, by: Who = 'astrid') =>
  t.request('PUT', `${base}/${member[who]}`, { ...as(by), payload: body });
const putPhone = (by: Who, body: object) =>
  t.request('PUT', `${base}/me/phone`, { ...as(by), payload: body });

/** The least a save needs in Sweden. */
const bare: StaffProfileSave = {
  phone: null,
  position: null,
  startDate: null,
  leaveHalfDays: 50,
  managerId: null,
  updatedAt: null,
};
const full = (managerId: string | null = null): StaffProfileSave => ({
  phone: '070-174 06 05',
  position: 'Målare',
  startDate: '2024-03-01',
  leaveHalfDays: 55,
  managerId,
  updatedAt: null,
});

async function save(who: Who, body: StaffProfileSave, by: Who = 'astrid'): Promise<StaffProfile> {
  const res = await put(who, body, by);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<StaffProfile>();
}
/** Layla and Elin report to Johan; Omar to Sara; the Managers to Astrid. */
async function setTeams(): Promise<void> {
  await save('layla', full(member.johan));
  await save('elin', { ...bare, managerId: member.johan });
  await save('omar', { ...bare, managerId: member.sara });
  await save('johan', { ...bare, managerId: member.astrid });
  await save('sara', { ...bare, managerId: member.astrid });
}
async function listed(by: Who): Promise<string[]> {
  const res = await get('', by);
  expect(res.statusCode, res.body).toBe(200);
  return res
    .json<StaffList>()
    .people.map((person) => person.name)
    .sort();
}
/** One profile, without the balance that comes with it (balance.db.test.ts). */
async function one(who: Who, by: Who): Promise<StaffProfile> {
  const res = await get(`/${member[who]}`, by);
  expect(res.statusCode, res.body).toBe(200);
  const { balance, ...profile } = res.json<StaffMember>();
  expect(balance.years).toContainEqual(balance.year);
  return profile;
}
const names = (...who: Who[]) => who.map((key) => cast[key][0]).sort();
const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;

describe('a profile', () => {
  it('exists for everyone, with the country’s least leave until it’s filled in', async () => {
    const res = await get('', 'astrid');
    expect(res.headers['cache-control']).toBe('no-store');
    const { people: all } = res.json<StaffList>();
    expect(all.map((person) => person.name).sort()).toEqual(names(...everyone));
    expect(all.find((person) => person.id === member.layla)).toEqual({
      id: member.layla,
      userId: people.layla.id,
      name: 'Layla Haddad',
      email: 'layla@nordvik-lund.example',
      role: 'employee',
      status: 'active',
      phone: null,
      position: null,
      startDate: null,
      leaveHalfDays: 50,
      manager: null,
      updatedAt: null,
    });
    // Reading made no rows.
    expect(await t.db.$count(staffProfiles)).toBe(0);
  });

  it('keeps every field, and gives it back', async () => {
    const saved = await save('layla', full(member.johan));
    expect(saved).toMatchObject({
      phone: '070-174 06 05',
      position: 'Målare',
      startDate: '2024-03-01',
      leaveHalfDays: 55,
      manager: { id: member.johan, name: 'Johan Ek' },
    });
    expect(saved.updatedAt).not.toBeNull();
    expect(await one('layla', 'astrid')).toEqual(saved);
    const read = await get(`/${member.layla}`, 'astrid');
    expect(read.headers['cache-control']).toBe('no-store');
    // And clears them again.
    const cleared = await save('layla', { ...bare, updatedAt: saved.updatedAt });
    expect(cleared).toMatchObject({
      phone: null,
      position: null,
      startDate: null,
      leaveHalfDays: 50,
      manager: null,
    });
  });

  it('holds nothing but the fields in the spec (DB-5)', async () => {
    for (const extra of [
      { reason: 'flu' },
      { name: 'Someone else' },
      { role: 'owner' },
      { userId: people.omar.id },
    ]) {
      const res = await put('layla', { ...bare, ...extra });
      expect([res.statusCode, errorOf(res).code]).toEqual([422, 'VALIDATION_FAILED']);
    }
    expect(await t.db.$count(staffProfiles)).toBe(0);
  });

  it('answers 422 with each field’s code, and saves nothing', async () => {
    const res = await put('layla', {
      ...bare,
      phone: 'ring mig',
      position: 'x'.repeat(101),
      startDate: '2026-02-30',
      leaveHalfDays: 121,
      managerId: 'johan',
    });
    expect([res.statusCode, errorOf(res).fields]).toEqual([
      422,
      {
        'body.phone': 'format',
        'body.position': 'too_big',
        'body.startDate': 'invalid_format',
        'body.leaveHalfDays': 'too_big',
        'body.managerId': 'invalid_format',
      },
    ]);
    expect(await t.db.$count(staffProfiles)).toBe(0);
  });

  it('stores script and SQL as plain text', async () => {
    const position = `<img src=x onerror=alert(1)>' OR 1=1 --`;
    expect(await save('layla', { ...bare, position })).toMatchObject({ position });
    expect(await one('layla', 'layla')).toMatchObject({ position });
  });
});

describe('who sees whose profile (ADM-1, §6)', () => {
  beforeEach(setTeams);

  it('is everyone for an Owner, the team and themselves for a Manager, and themselves for an Employee', async () => {
    expect(await listed('astrid')).toEqual(names(...everyone));
    expect(await listed('johan')).toEqual(names('johan', 'layla', 'elin'));
    expect(await listed('sara')).toEqual(names('sara', 'omar'));
    expect(await listed('layla')).toEqual(names('layla'));
  });

  it('answers 404 for every profile out of reach, as for one that doesn’t exist', async () => {
    const reach: Record<string, readonly Who[]> = {
      astrid: everyone,
      johan: ['johan', 'layla', 'elin'],
      layla: ['layla'],
      omar: ['omar'],
    };
    for (const [by, visible] of Object.entries(reach)) {
      for (const who of everyone) {
        const res = await get(`/${member[who]}`, by as Who);
        expect([by, who, res.statusCode]).toEqual([by, who, visible.includes(who) ? 200 : 404]);
      }
      const missing = await get(`/${randomUUID()}`, by as Who);
      expect([missing.statusCode, errorOf(missing).code]).toEqual([404, 'NOT_FOUND']);
    }
    const colleague = await get(`/${member.elin}`, 'layla');
    expect(errorOf(colleague).code).toBe('NOT_FOUND');
    expect(colleague.body).not.toContain('Elin');
    expect((await get('/not-an-id', 'astrid')).statusCode).toBe(422);
  });

  it('follows the person to their new manager', async () => {
    const { updatedAt } = await one('layla', 'astrid');
    await save('layla', { ...full(member.sara), updatedAt });
    expect(await listed('johan')).toEqual(names('johan', 'elin'));
    expect(await listed('sara')).toEqual(names('sara', 'omar', 'layla'));
    expect((await get(`/${member.layla}`, 'johan')).statusCode).toBe(404);
    expect((await one('layla', 'sara')).manager?.name).toBe('Sara Holm');
  });

  it('ends when the person is promoted: their former manager is now their equal', async () => {
    await setMember('layla', { role: 'manager' });
    expect(await listed('johan')).toEqual(names('johan', 'elin'));
    expect((await get(`/${member.layla}`, 'johan')).statusCode).toBe(404);
    expect((await one('layla', 'astrid')).manager).toBeNull();
    // An Owner can still be their manager.
    const { updatedAt } = await one('layla', 'astrid');
    const saved = await save('layla', { ...full(member.bo), updatedAt });
    expect(saved.manager?.name).toBe('Bo Lindqvist');
  });

  it('ends when the manager stops being one: they see only themselves', async () => {
    await setMember('johan', { role: 'employee' });
    expect(await listed('johan')).toEqual(names('johan'));
    expect((await get(`/${member.layla}`, 'johan')).statusCode).toBe(404);
    expect((await one('layla', 'layla')).manager).toBeNull();
    expect((await one('layla', 'astrid')).manager).toBeNull();
  });

  it('shows no manager while the one they had is switched off', async () => {
    await setMember('johan', { status: 'disabled' });
    expect((await one('layla', 'layla')).manager).toBeNull();
    await setMember('johan', { status: 'active' });
    expect((await one('layla', 'layla')).manager?.name).toBe('Johan Ek');
  });

  it('refuses a session of a switched-off person', async () => {
    const vera = await t.addPerson('Vera Falk', 'vera@nordvik-lund.example');
    const id = await t.addMember(companyId, vera.id, 'employee');
    const cookie = await t.signIn(workspace, vera);
    await t.db.update(memberships).set({ status: 'disabled' }).where(eq(memberships.id, id));
    expect((await t.request('GET', base, { cookies: [cookie] })).statusCode).toBe(401);
    await t.db.delete(memberships).where(eq(memberships.id, id));
    await t.db.delete(users).where(eq(users.id, vera.id));
  });
});

describe('who can be whose manager (§3)', () => {
  it.each([
    ['layla', 'johan', true],
    ['layla', 'astrid', true],
    ['layla', 'omar', false],
    ['layla', 'layla', false],
    ['johan', 'astrid', true],
    ['johan', 'sara', false],
    ['johan', 'johan', false],
    ['bo', 'astrid', false],
    ['bo', 'johan', false],
    ['bo', 'bo', false],
  ] as const)('%s’s manager can be %s: %s', async (who, manager, may) => {
    const res = await put(who, { ...bare, managerId: member[manager] });
    if (may) {
      expect(res.statusCode).toBe(200);
      expect(res.json<StaffProfile>().manager?.name).toBe(cast[manager][0]);
    } else {
      expect([res.statusCode, errorOf(res).fields]).toEqual([
        422,
        { 'body.managerId': 'not-a-manager' },
      ]);
      expect(await t.db.$count(staffProfiles)).toBe(0);
    }
  });

  it('isn’t someone switched off, unknown, or from another company', async () => {
    await setMember('johan', { status: 'disabled' });
    const other = await t.addCompany(`other-${randomUUID().slice(0, 8)}`, 'Bergmann GmbH', 'DE');
    const lukas = await t.addPerson('Lukas Weber', `lukas-${randomUUID()}@bergmann.example`);
    const elsewhere = await t.addMember(other, lukas.id, 'owner');
    for (const managerId of [member.johan, randomUUID(), elsewhere]) {
      const res = await put('layla', { ...bare, managerId });
      expect([res.statusCode, errorOf(res).fields]).toEqual([
        422,
        { 'body.managerId': 'not-a-manager' },
      ]);
      expect(res.body).not.toContain('Lukas');
    }
    expect(await t.db.$count(staffProfiles)).toBe(0);
  });
});

describe('leave days a year (§3)', () => {
  it('are never fewer than the law gives', async () => {
    const res = await put('layla', { ...bare, leaveHalfDays: 49 });
    expect([res.statusCode, errorOf(res).fields]).toEqual([
      422,
      { 'body.leaveHalfDays': 'below-minimum' },
    ]);
    expect(await save('layla', { ...bare, leaveHalfDays: 51 })).toMatchObject({
      leaveHalfDays: 51,
    });
    expect((await put('elin', { ...bare, leaveHalfDays: 120 })).statusCode).toBe(200);
  });

  it('start at 20 in Germany', async () => {
    await t.db.update(companies).set({ country: 'DE' }).where(eq(companies.id, companyId));
    expect((await one('layla', 'layla')).leaveHalfDays).toBe(40);
    expect((await put('layla', { ...bare, leaveHalfDays: 39 })).statusCode).toBe(422);
    expect((await put('layla', { ...bare, leaveHalfDays: 40 })).statusCode).toBe(200);
  });

  it('follow the country: the minimum is kept as the minimum, and a lower number is lifted to it', async () => {
    // Saving nothing keeps nothing.
    await save('layla', bare);
    expect(await t.db.$count(staffProfiles)).toBe(0);
    await save('layla', { ...bare, position: 'Målare' });
    const [row] = await t.db.select().from(staffProfiles);
    expect(row?.leaveHalfDays).toBeNull();
    await t.db.update(companies).set({ country: 'DE' }).where(eq(companies.id, companyId));
    expect((await one('layla', 'astrid')).leaveHalfDays).toBe(40);
    // 22 days, fine in Germany, then the company turns out to be Swedish.
    const { updatedAt } = await one('layla', 'astrid');
    await save('layla', { ...bare, leaveHalfDays: 44, updatedAt });
    await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.id, companyId));
    expect((await one('layla', 'layla')).leaveHalfDays).toBe(50);
  });
});

describe('who changes what (ADM-1, SES-3)', () => {
  it('leaves profiles to Owners: a Manager can’t change their team’s, nor anyone their own', async () => {
    await setTeams();
    const before = await t.db.select().from(staffProfiles).orderBy(staffProfiles.id);
    const attempts = [
      await put('layla', { ...bare, leaveHalfDays: 120 }, 'johan'),
      await put('johan', { ...bare, leaveHalfDays: 120 }, 'johan'),
      await put('layla', { ...bare, leaveHalfDays: 120 }, 'layla'),
      await put('layla', { ...bare, managerId: null }, 'layla'),
    ];
    expect(attempts.map((res) => [res.statusCode, errorOf(res).code])).toEqual(
      attempts.map(() => [403, 'FORBIDDEN']),
    );
    expect(await t.db.select().from(staffProfiles).orderBy(staffProfiles.id)).toEqual(before);
  });

  it.each(['astrid', 'johan', 'layla'] as const)(
    'lets %s change their own phone number, and only that',
    async (who) => {
      const res = await putPhone(who, { phone: '+46 70 174 06 05' });
      expect([res.statusCode, res.headers['cache-control']]).toEqual([200, 'no-store']);
      expect(res.json<StaffProfile>()).toMatchObject({
        id: member[who],
        phone: '+46 70 174 06 05',
      });
      for (const extra of [{ leaveHalfDays: 120 }, { managerId: null }, { id: member.omar }]) {
        expect((await putPhone(who, { phone: null, ...extra })).statusCode).toBe(422);
      }
      expect((await putPhone(who, { phone: 'nope' })).statusCode).toBe(422);
      expect((await one(who, who)).phone).toBe('+46 70 174 06 05');
      expect(await t.db.$count(staffProfiles)).toBe(1);
    },
  );

  it('keeps the rest of the profile when someone changes or removes their number', async () => {
    const saved = await save('layla', full(member.johan));
    t.clock.now += 1000;
    const res = await putPhone('layla', { phone: '' });
    const { updatedAt, ...rest } = res.json<StaffProfile>();
    expect({ ...rest, updatedAt: saved.updatedAt }).toEqual({ ...saved, phone: null });
    expect(updatedAt).not.toBe(saved.updatedAt);
  });

  it('refuses a change sent from another site, without the CSRF token', async () => {
    for (const [url, payload, who] of [
      [`${base}/${member.layla}`, bare, 'astrid'],
      [`${base}/me/phone`, { phone: '070-174 06 05' }, 'layla'],
    ] as const) {
      const res = await t.app.inject({
        method: 'PUT',
        url,
        payload,
        headers: { cookie: session[who], origin: 'https://elsewhere.example' },
      });
      expect([url, res.statusCode]).toEqual([url, 403]);
    }
    expect(await t.db.$count(staffProfiles)).toBe(0);
  });
});

describe('two people at once', () => {
  it('refuses the save that started from an older version, and keeps the first', async () => {
    const first = await save('layla', full());
    const answers = [
      // Someone who opened the empty profile, and someone who opened it before the last save.
      await put('layla', { ...bare, position: 'Snickare' }, 'bo'),
      await put('layla', { ...bare, position: 'Snickare', updatedAt: '2026-01-01T00:00:00.000Z' }),
    ];
    expect(answers.map((res) => [res.statusCode, errorOf(res).code])).toEqual([
      [409, 'CHANGED_MEANWHILE'],
      [409, 'CHANGED_MEANWHILE'],
    ]);
    expect(await one('layla', 'astrid')).toEqual(first);
  });

  it('notices a phone number the person changed meanwhile', async () => {
    const opened = await save('layla', full());
    await putPhone('layla', { phone: '040-628 04 12' });
    const res = await put('layla', { ...full(), updatedAt: opened.updatedAt });
    expect(res.statusCode).toBe(409);
    expect((await one('layla', 'astrid')).phone).toBe('040-628 04 12');
  });

  it('makes one profile when two first saves arrive together', async () => {
    const answers = await Promise.all([
      put('layla', { ...bare, position: 'Målare' }, 'astrid'),
      put('layla', { ...bare, position: 'Snickare' }, 'bo'),
      putPhone('layla', { phone: '070-174 06 05' }),
    ]);
    expect(answers[2].statusCode).toBe(200);
    // At most one Owner started from the version that was there; the rest are told.
    const owners = answers.slice(0, 2).map((res) => res.statusCode);
    expect(owners.filter((status) => status === 200).length).toBeLessThanOrEqual(1);
    expect(owners.every((status) => status === 200 || status === 409)).toBe(true);
    expect(await t.db.$count(staffProfiles)).toBe(1);
    expect((await one('layla', 'layla')).phone).toBe('070-174 06 05');
  });

  it.each(['their profile', 'their own phone number', 'them as someone’s manager'] as const)(
    'waits for a deletion, then finds the person gone: saving %s',
    async (what) => {
      const vera = await t.addPerson('Vera Falk', `vera-${randomUUID()}@nordvik-lund.example`);
      const id = await t.addMember(companyId, vera.id, 'manager');
      const cookie = await t.signIn(workspace, vera);
      const { running } = await t.db.transaction(async (tx) => {
        // As `privacy` deletes a person: the company's row first, then what's theirs.
        await tx.select().from(companies).where(eq(companies.id, companyId)).for('update');
        const running = {
          'their profile': () =>
            t.request('PUT', `${base}/${id}`, { ...as('astrid'), payload: bare }),
          'their own phone number': () =>
            t.request('PUT', `${base}/me/phone`, {
              cookies: [cookie],
              payload: { phone: '070-174 06 05' },
            }),
          'them as someone’s manager': () => put('layla', { ...bare, managerId: id }),
        }[what]();
        await wait(250); // it's past the session check, and waits for the company
        await tx.delete(memberships).where(eq(memberships.id, id));
        await tx.delete(users).where(eq(users.id, vera.id));
        return { running };
      });
      const res = await running;
      expect(res.statusCode).toBe(what === 'them as someone’s manager' ? 422 : 404);
      expect(await t.db.$count(staffProfiles)).toBe(0);
    },
  );
});

describe('the logs (LOG-1, LOG-2)', () => {
  it('say who changed whose profile and which fields, never the values', async () => {
    const events = await t.storedDuring('staff_profile_updated', async () => {
      const { updatedAt } = await save('layla', full(member.johan));
      // The log is read in order of time, so the two can't share a moment.
      t.clock.now += 1000;
      await save('layla', { ...full(member.johan), leaveHalfDays: 60, updatedAt });
    });
    expect(events.map((event) => event.targetUserId)).toEqual([people.layla.id, people.layla.id]);
    const [first, second] = events;
    expect(first).toMatchObject({
      outcome: 'succeeded',
      companyId,
      userId: people.astrid.id,
      details: { fields: 'phone,position,startDate,leaveDays,manager' },
    });
    expect(second?.details).toEqual({ fields: 'leaveDays' });
    const text = t.logText();
    for (const value of ['070-174 06 05', 'Målare', '2024-03-01'])
      expect(text).not.toContain(value);
  });

  it('say nothing when nothing changed, and the version stays', async () => {
    const saved = await save('layla', full());
    const before = t.events('staff_profile_updated').length;
    t.clock.now += 1000;
    expect(await save('layla', { ...full(), updatedAt: saved.updatedAt })).toEqual(saved);
    expect(t.events('staff_profile_updated')).toHaveLength(before);
  });
});
