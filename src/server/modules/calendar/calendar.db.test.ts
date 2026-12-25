// Appointments against the test database (SPEC-calendar §3 to §9, §11, §14, T47): who may change one,
// for every role and everyone who can be on it (ADM-1), the fields' 422s (INP-1), times on both clock
// changes, the two warnings and saving anyway, two people at once, what a week shows and marks, what
// colleagues see of who is away, who hears what, and no title in the logs (LOG-2). The cross-company
// half is tests/tenancy.db.test.ts, and export and deletion are in personal-data.db.test.ts. Everyone
// here is made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type {
  Appointment,
  AppointmentInput,
  CalendarAppointment,
  CalendarDays,
  CalendarPeople,
  Conflicts,
} from '../../../shared/calendar/appointment.ts';
import { addDays } from '../../../shared/days.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import type { NotificationPage } from '../../../shared/notifications/types.ts';
import type { DayPart } from '../../../shared/staff/day-count.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import {
  appointmentPeople,
  appointments,
  companies,
  companyProfiles,
  customers,
  leaveRequests,
  memberships,
  notifications,
  sessions,
  staffProfiles,
} from '../../db/schema/index.ts';
import { leaveFields } from '../staff/leave-fields.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;
/** A Wednesday, 10:00 in Stockholm. That week starts on Monday the 11th. */
const now = Date.parse('2027-01-13T09:00:00.000Z');
const hour = 60 * 60_000;

/** Layla and Elin are Johan's team, Omar is Sara's. */
const cast = {
  astrid: ['Astrid Lindqvist', 'owner', null],
  johan: ['Johan Ek', 'manager', null],
  sara: ['Sara Holm', 'manager', null],
  layla: ['Layla Haddad', 'employee', 'johan'],
  elin: ['Elin Sandberg', 'employee', 'johan'],
  omar: ['Omar Öst', 'employee', 'sara'],
} as const satisfies Record<string, readonly [string, SessionRole, 'johan' | 'sara' | null]>;
type Who = keyof typeof cast;
const everyone = Object.keys(cast) as Who[];

let t: IdentityApp;
let companyId: string;
const people = {} as Record<Who, Person>;
/** Their memberships' IDs, which name people in the API. */
const member = {} as Record<Who, string>;
const session = {} as Record<Who, string>;

/** Moves the clock, and every session with it, so nobody is signed out for being idle. */
async function sessionsNow(at = now): Promise<void> {
  t.clock.now = at;
  await t.db.update(sessions).set({
    createdAt: new Date(at - 60_000),
    lastSeenAt: new Date(at - 60_000),
    expiresAt: new Date(at + 8 * hour),
  });
}

const setMember = (who: Who, change: { role?: SessionRole; status?: 'active' | 'disabled' }) =>
  t.db.update(memberships).set(change).where(eq(memberships.id, member[who]));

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
  const at = new Date(now);
  for (const who of everyone) {
    const manager = cast[who][2];
    await t.db.insert(staffProfiles).values({
      id: randomUUID(),
      companyId,
      userId: people[who].id,
      managerUserId: manager === null ? null : people[manager].id,
      createdAt: at,
      updatedAt: at,
    });
  }
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await sessionsNow();
  await t.db.delete(notifications);
  await t.db.delete(appointmentPeople);
  await t.db.delete(appointments);
  await t.db.delete(leaveRequests);
  await t.db.delete(customers);
  await t.db.delete(companyProfiles);
  await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.id, companyId));
  for (const who of everyone) await setMember(who, { role: cast[who][1], status: 'active' });
});

const get = (path: string, who: Who = 'johan') =>
  t.request('GET', `${api}${path}`, { cookies: [session[who]] });
const post = (payload: object, who: Who = 'johan') =>
  t.request('POST', `${api}/appointments`, { cookies: [session[who]], payload });
const put = (id: string, payload: object, who: Who = 'johan') =>
  t.request('PUT', `${api}/appointments/${id}`, { cookies: [session[who]], payload });
const remove = (id: string, who: Who = 'johan') =>
  t.request('DELETE', `${api}/appointments/${id}`, { cookies: [session[who]] });

const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string>; details?: Conflicts } }>()
    .error;
const refusal = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).code];
const refusedField = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).fields];

const ids = (...who: Who[]) => who.map((one) => member[one]);
/** Service visit for Layla, on Thursday from 14:00 to 15:00. */
const visit = (change: Partial<AppointmentInput> = {}): AppointmentInput => ({
  title: 'Servicebesök',
  from: '2027-01-14T14:00',
  to: '2027-01-14T15:00',
  personIds: ids('layla'),
  customerId: null,
  place: null,
  notes: null,
  ...change,
});

async function add(change: Partial<AppointmentInput> = {}, who: Who = 'johan') {
  const res = await post(visit({ despiteConflicts: true, ...change }), who);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Appointment>();
}
async function read(id: string, who: Who = 'johan'): Promise<Appointment> {
  const res = await get(`/appointments/${id}`, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Appointment>();
}
/** An appointment as the form sends it back: what it holds, and the version it started from. */
const saveOf = (one: Appointment, change: Partial<AppointmentInput> = {}) => ({
  title: one.title,
  from: one.from,
  to: one.to,
  personIds: one.people.map(({ id }) => id),
  customerId: one.customer?.id ?? null,
  place: one.place,
  notes: one.notes,
  updatedAt: one.updatedAt,
  ...change,
});
async function save(one: Appointment, change: Partial<AppointmentInput> = {}, who: Who = 'johan') {
  const res = await put(one.id, saveOf(one, change), who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Appointment>();
}
async function days(query: string, who: Who = 'johan'): Promise<CalendarDays> {
  const res = await get(`/calendar?${query}`, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<CalendarDays>();
}
const thisWeek = 'from=2027-01-11&to=2027-01-17';

async function customer(name: string, archived = false): Promise<string> {
  const id = randomUUID();
  const at = new Date(t.clock.now);
  await t.db.insert(customers).values({
    id,
    companyId,
    kind: 'company',
    name,
    country: 'SE',
    createdAt: at,
    updatedAt: at,
    archivedAt: archived ? at : null,
  });
  return id;
}

/** Leave straight into the database, of any type and state. */
async function leave(
  who: Who,
  [firstDay, lastDay]: readonly [IsoDate, IsoDate],
  {
    type = 'vacation',
    status = 'approved',
    parts: [firstPart, lastPart] = ['morning', 'afternoon'],
  }: {
    type?: 'vacation' | 'special' | 'unpaid' | 'sick';
    status?: 'pending' | 'approved' | 'rejected' | 'cancelled';
    parts?: readonly [DayPart, DayPart];
  } = {},
): Promise<void> {
  const id = randomUUID();
  const at = new Date(t.clock.now);
  const fields = leaveFields(createFieldCipher(t.config.dataKey));
  await t.db.insert(leaveRequests).values({
    id,
    companyId,
    userId: people[who].id,
    type: fields.sealType({ id, companyId }, type),
    firstDay,
    firstPart,
    lastDay,
    lastPart,
    status,
    deleteOn: addDays(lastDay, 1000),
    createdAt: at,
    updatedAt: at,
  });
}
/** Who was told what, with everything that's stored about it. */
async function told() {
  const rows = await t.db.select().from(notifications);
  return rows
    .map(({ userId, type, subjectKind, subjectId, actorUserId, count, params }) => ({
      who: everyone.find((who) => people[who].id === userId),
      type,
      about: subjectKind === 'day' ? subjectId : subjectKind,
      by: everyone.find((who) => people[who].id === actorUserId),
      count,
      params,
    }))
    .sort((a, b) => `${a.who} ${a.type}`.localeCompare(`${b.who} ${b.type}`));
}
const heard = async () => (await told()).map(({ who, type }) => `${who}: ${type}`);

describe('adding and reading an appointment (§3)', () => {
  it('keeps every field, and gives it back with names and times at the company', async () => {
    const customerId = await customer('Bageriet Sju');
    const res = await post(
      visit({
        personIds: ids('layla', 'omar'),
        customerId,
        place: 'Storgatan 1',
        notes: 'Ta med stege.\nRing två gånger.',
      }),
    );
    expect(res.statusCode, res.body).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const created = res.json<Appointment>();
    expect({ ...created, people: created.people.map(({ name }) => name).sort() }).toEqual({
      id: created.id,
      title: 'Servicebesök',
      from: '2027-01-14T14:00',
      to: '2027-01-14T15:00',
      minutes: 60,
      timeZone: 'Europe/Stockholm',
      people: ['Layla Haddad', 'Omar Öst'],
      customer: { id: customerId, name: 'Bageriet Sju', archived: false },
      place: 'Storgatan 1',
      notes: 'Ta med stege.\nRing två gånger.',
      conflicts: { items: [], more: 0 },
      createdBy: 'Johan Ek',
      updatedBy: 'Johan Ek',
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      canChange: true,
    });
    expect(await read(created.id)).toEqual(created);
    const [row] = await t.db.select().from(appointments);
    expect([row?.startsAt, row?.endsAt]).toEqual([
      new Date('2027-01-14T13:00:00Z'),
      new Date('2027-01-14T14:00:00Z'),
    ]);
  });

  it('takes who made it from the session: a body naming someone is refused', async () => {
    for (const extra of [
      { createdBy: people.astrid.id },
      { updatedBy: people.astrid.id },
      { companyId },
      { startsAt: '2027-01-14T13:00:00.000Z' },
    ]) {
      const res = await post({ ...visit(), ...extra });
      expect([Object.keys(extra), res.statusCode]).toEqual([Object.keys(extra), 422]);
    }
    expect(await t.db.$count(appointments)).toBe(0);
  });

  it('stores script and SQL as plain text', async () => {
    const title = `<img src=x onerror=alert(1)>' OR 1=1 --`;
    const notes = `=1+1\n'); DROP TABLE appointments; --`;
    const { id } = await add({ title, notes, place: '@SUM(A1)' });
    expect(await read(id)).toMatchObject({ title, notes, place: '@SUM(A1)' });
  });

  it('answers 404 for one that doesn’t exist, on every route', async () => {
    const id = randomUUID();
    const answers = [
      await get(`/appointments/${id}`),
      await put(id, { ...visit(), updatedAt: new Date().toISOString() }),
      await remove(id),
    ];
    expect(answers.map(refusal)).toEqual(answers.map(() => [404, 'NOT_FOUND']));
    expect((await get('/appointments/not-an-id')).statusCode).toBe(422);
  });

  it('needs the CSRF token for every change (SES-3)', async () => {
    const { id } = await add();
    for (const [method, path] of [
      ['POST', '/appointments'],
      ['PUT', `/appointments/${id}`],
      ['DELETE', `/appointments/${id}`],
    ] as const) {
      const res = await t.app.inject({
        method,
        url: `${api}${path}`,
        headers: { cookie: session.johan, origin: 'https://evil.example' },
        payload: visit(),
      });
      expect([method, res.statusCode]).toEqual([method, 403]);
    }
    expect(await t.db.$count(appointments)).toBe(1);
  });
});

describe('who and whom it can be with (§3)', () => {
  it('is nobody who is switched off or unknown, and no archived customer', async () => {
    await setMember('omar', { status: 'disabled' });
    const archived = await customer('Gamla kunden', true);
    const person = [422, { 'body.personIds': 'cannot_be_chosen' }];
    const whom = [422, { 'body.customerId': 'cannot_be_chosen' }];
    expect(refusedField(await post(visit({ personIds: ids('layla', 'omar') })))).toEqual(person);
    expect(refusedField(await post(visit({ personIds: [randomUUID()] })))).toEqual(person);
    // An account's ID names nobody here.
    expect(refusedField(await post(visit({ personIds: [people.layla.id] })))).toEqual(person);
    expect(refusedField(await post(visit({ customerId: archived })))).toEqual(whom);
    expect(refusedField(await post(visit({ customerId: randomUUID() })))).toEqual(whom);
    expect(await t.db.$count(appointments)).toBe(0);
  });

  it('can stay whoever it already was', async () => {
    const customerId = await customer('Bageriet Sju');
    const one = await add({ personIds: ids('layla', 'omar'), customerId });
    await setMember('omar', { status: 'disabled' });
    await t.db.update(customers).set({ archivedAt: new Date(now) });
    const saved = await save(await read(one.id), { title: 'Årsservice' });
    expect(saved.customer).toEqual({ id: customerId, name: 'Bageriet Sju', archived: true });
    expect(saved.people.map(({ name, active }) => [name, active]).sort()).toEqual([
      ['Layla Haddad', true],
      ['Omar Öst', false],
    ]);
  });
});

describe('times (§5)', () => {
  it.each([
    ['a skipped hour', { from: '2027-03-28T02:30', to: '2027-03-28T04:00' }, 'from', 'skipped'],
    ['to a skipped hour', { from: '2027-03-28T01:00', to: '2027-03-28T02:30' }, 'to', 'skipped'],
    ['the end first', { from: '2027-01-14T15:00', to: '2027-01-14T14:00' }, 'to', 'too_short'],
    ['15 days', { from: '2027-01-14T15:00', to: '2027-01-29T15:00' }, 'to', 'too_long'],
    ['three years ago', { from: '2024-01-14T15:00', to: '2024-01-14T16:00' }, 'from', 'too_early'],
    ['in 40 years', { from: '2067-01-14T15:00', to: '2067-01-14T16:00' }, 'to', 'too_late'],
    ['no time', { from: '2027-02-30T15:00' }, 'from', 'format'],
  ])('refuses %s', async (_, change, field, reason) => {
    const one = await add();
    const expected = [422, { [`body.${field}`]: reason }];
    expect(refusedField(await post(visit(change)))).toEqual(expected);
    expect(refusedField(await put(one.id, saveOf(one, change)))).toEqual(expected);
    expect(await read(one.id)).toEqual(one);
  });

  it.each([
    ['shorter in spring', '2027-03-27T22:00', '2027-03-28T06:00', 7],
    ['longer in autumn', '2027-10-30T22:00', '2027-10-31T06:00', 9],
    ['as long as it looks', '2027-06-15T22:00', '2027-06-16T06:00', 8],
  ])('says how long a night is: %s', async (_, from, to, hours) => {
    const one = await add({ from, to });
    expect([one.from, one.to, one.minutes]).toEqual([from, to, hours * 60]);
  });

  it('stays at the same time when the company moves to the other country', async () => {
    const one = await add({ from: '2027-06-15T09:00', to: '2027-06-15T10:00' });
    await t.db.update(companies).set({ country: 'DE' });
    expect(await read(one.id)).toMatchObject({
      from: '2027-06-15T09:00',
      to: '2027-06-15T10:00',
      timeZone: 'Europe/Berlin',
    });
  });

  it('still saves one from long ago whose time stays', async () => {
    const one = await add({ from: '2025-01-14T14:00', to: '2025-01-14T15:00' });
    await sessionsNow(now + 30 * 24 * hour);
    expect(await save(one, { notes: 'Klart.' })).toMatchObject({ notes: 'Klart.' });
    const moved = await put(one.id, saveOf(await read(one.id), { from: '2025-01-14T13:00' }));
    expect(refusedField(moved)).toEqual([422, { 'body.from': 'too_early' }]);
  });
});

describe('who changes what (ADM-1, §4)', () => {
  /** What someone gets for adding, moving and deleting an appointment with these people on it. */
  async function triesAll(who: Who, on: Who[]): Promise<number[]> {
    const added = await post(visit({ personIds: ids(...on), despiteConflicts: true }), who);
    const one = await add({ personIds: ids(...on) }, 'astrid');
    const change = { from: '2027-01-15T09:00', to: '2027-01-15T10:00', despiteConflicts: true };
    const saved = await put(one.id, saveOf(one, change), who);
    if (saved.statusCode !== 200) expect(await read(one.id)).toEqual(one);
    const removed = await remove(one.id, who);
    expect(await t.db.$count(appointments, eq(appointments.id, one.id))).toBe(
      removed.statusCode === 204 ? 0 : 1,
    );
    return [added.statusCode, saved.statusCode, removed.statusCode];
  }
  const may = [201, 200, 204];
  const mayNot = [403, 403, 403];

  it.each<[Who, Who[], number[]]>([
    ['astrid', ['astrid'], may],
    ['astrid', ['layla', 'johan'], may],
    ['johan', ['johan'], may],
    ['johan', ['omar'], may],
    ['johan', ['astrid', 'sara'], may],
    ['layla', ['layla'], may],
    ['layla', ['layla', 'elin'], mayNot],
    ['layla', ['elin'], mayNot],
    ['layla', ['johan'], mayNot],
  ])('%s, for %j', async (who, on, expected) => {
    expect(await triesAll(who, on)).toEqual(expected);
  });

  it('lets an Employee neither take over a visit nor put someone on theirs', async () => {
    const shared = await add({ personIds: ids('layla', 'elin') });
    const takesOver = await put(shared.id, saveOf(shared, { personIds: ids('layla') }), 'layla');
    expect(refusal(takesOver)).toEqual([403, 'FORBIDDEN']);
    const own = await add(
      { personIds: ids('layla'), from: '2027-01-15T09:00', to: '2027-01-15T10:00' },
      'layla',
    );
    for (const personIds of [ids('layla', 'elin'), ids('elin')]) {
      expect(refusal(await put(own.id, saveOf(own, { personIds }), 'layla'))[0]).toBe(403);
    }
    expect([await read(shared.id), await read(own.id)]).toEqual([shared, own]);
  });

  it('shows everyone everything, and says whether they may change it', async () => {
    const one = await add({ personIds: ids('layla', 'elin') });
    const own = await add({ personIds: ids('layla') });
    const may = async (id: string) =>
      Promise.all(everyone.map(async (who) => [who, (await read(id, who)).canChange]));
    const managers = { astrid: true, johan: true, sara: true };
    const nobodyElse = { layla: false, elin: false, omar: false };
    expect(Object.fromEntries(await may(one.id))).toEqual({ ...managers, ...nobodyElse });
    expect(Object.fromEntries(await may(own.id))).toEqual({
      ...managers,
      ...nobodyElse,
      layla: true,
    });
  });

  it('goes by the role someone has now, and logs a refusal', async () => {
    const one = await add({ personIds: ids('omar') });
    await setMember('johan', { role: 'employee' });
    const refused = await t.storedDuring('access_denied', async () => {
      expect(refusal(await remove(one.id))).toEqual([403, 'FORBIDDEN']);
    });
    expect(refused).toMatchObject([
      { userId: people.johan.id, companyId, details: { reason: 'appointment-not-theirs' } },
    ]);
  });
});

describe('two people at once', () => {
  it('saves the first change, and tells the second about it', async () => {
    const one = await add();
    const [a, b] = await Promise.all([
      put(one.id, saveOf(one, { title: 'A' })),
      put(one.id, saveOf(one, { title: 'B' }), 'astrid'),
    ]);
    expect([a.statusCode, b.statusCode].sort()).toEqual([200, 409]);
    const [won, lost] = a.statusCode === 200 ? [a, b] : [b, a];
    expect(refusal(lost)).toEqual([409, 'CHANGED_MEANWHILE']);
    expect(await read(one.id)).toMatchObject({ title: won.json<Appointment>().title });
  });
});

describe('warnings (§6)', () => {
  const clash = (res: LightMyRequestResponse) => {
    expect(refusal(res), res.body).toEqual([409, 'CONFLICTS']);
    return errorOf(res).details;
  };

  it('says who has something else then, once, and saves it anyway', async () => {
    const other = await add({
      title: 'Leverans',
      from: '2027-01-14T14:30',
      to: '2027-01-14T16:00',
    });
    const body = visit({ personIds: ids('layla', 'omar') });
    expect(clash(await post(body))).toEqual({
      items: [
        {
          kind: 'appointment',
          person: { id: member.layla, name: 'Layla Haddad' },
          appointment: {
            id: other.id,
            title: 'Leverans',
            from: '2027-01-14T14:30',
            to: '2027-01-14T16:00',
          },
        },
      ],
      more: 0,
    });
    expect(await t.db.$count(appointments)).toBe(1);
    expect((await post({ ...body, despiteConflicts: true })).statusCode).toBe(201);
  });

  it.each([
    ['ends when it starts', '2027-01-14T13:00', '2027-01-14T14:00', 201],
    ['starts when it ends', '2027-01-14T15:00', '2027-01-14T16:00', 201],
    ['ends a minute into it', '2027-01-14T13:00', '2027-01-14T14:01', 409],
    ['is around all of it', '2027-01-14T08:00', '2027-01-14T18:00', 409],
    ['started 13 days before', '2027-01-02T08:00', '2027-01-14T14:30', 409],
  ])('for another that %s', async (_, from, to, expected) => {
    await add({ from, to });
    expect((await post(visit())).statusCode).toBe(expected);
  });

  it('doesn’t count what other people have', async () => {
    await add({ personIds: ids('elin', 'omar') });
    expect((await post(visit())).statusCode).toBe(201);
  });

  it.each([
    ['all day', ['morning', 'afternoon'], '14:00', '15:00', true],
    ['the morning, for an afternoon', ['morning', 'morning'], '14:00', '15:00', false],
    ['the morning, until midday', ['morning', 'morning'], '09:00', '12:00', true],
    ['the afternoon, until midday', ['afternoon', 'afternoon'], '09:00', '12:00', false],
    ['the afternoon, past midday', ['afternoon', 'afternoon'], '09:00', '12:05', true],
  ] as const)('says who is on leave: %s', async (_, parts, from, to, expected) => {
    await leave('layla', ['2027-01-14', '2027-01-14'], { parts });
    const res = await post(visit({ from: `2027-01-14T${from}`, to: `2027-01-14T${to}` }));
    expect(res.statusCode === 409).toBe(expected);
    if (expected) {
      expect(clash(res)).toMatchObject({
        items: [{ kind: 'absent', person: { name: 'Layla Haddad' }, firstDay: '2027-01-14' }],
      });
    }
  });

  it('says both at once, only the days in the way, and never why someone is away', async () => {
    await leave('layla', ['2027-01-04', '2027-01-29'], { type: 'sick' });
    await add();
    const res = await post(visit());
    expect(clash(res)?.items.map(({ kind }) => kind)).toEqual(['absent', 'appointment']);
    expect(res.body).toContain('"firstDay":"2027-01-14"');
    expect(res.body).toContain('"lastDay":"2027-01-14"');
    for (const secret of ['sick', 'vacation', '2027-01-04', '2027-01-29']) {
      expect(res.body).not.toContain(secret);
    }
  });

  it.each(['pending', 'rejected', 'cancelled'] as const)(
    'doesn’t mention leave that’s %s',
    async (status) => {
      await leave('layla', ['2027-01-14', '2027-01-14'], { status });
      const one = await post(visit());
      expect(one.statusCode).toBe(201);
      expect(one.json<Appointment>().conflicts.items).toEqual([]);
    },
  );

  it('asks again only about a new time and new people', async () => {
    await add({ title: 'Leverans' });
    await add({ title: 'Möte', personIds: ids('omar') });
    const one = await add();
    // Known already: a typo, a place, and taking nobody new.
    const saved = await save(one, { title: 'Årsservice', place: 'Storgatan 2' });
    expect(saved.conflicts.items).toHaveLength(1);
    expect(
      clash(await put(one.id, saveOf(saved, { personIds: ids('layla', 'omar') })))?.items,
    ).toMatchObject([{ person: { name: 'Omar Öst' } }]);
    expect(
      clash(await put(one.id, saveOf(saved, { to: '2027-01-14T15:30' })))?.items,
    ).toMatchObject([{ person: { name: 'Layla Haddad' } }]);
    // It isn't in its own way.
    await t.db.delete(notifications);
    const moved = await save(saved, { from: '2027-01-15T14:00', to: '2027-01-15T15:00' });
    await save(moved, { to: '2027-01-15T15:30' });
  });

  it('lists the first twenty, and says how many more there are', async () => {
    for (let minute = 0; minute < 23; minute += 1) {
      await add({ from: `2027-01-14T14:${10 + minute}`, to: '2027-01-14T14:50' });
    }
    const details = clash(await post(visit()));
    expect([details?.items.length, details?.more]).toEqual([20, 3]);
  });

  it('is looked for only once the person is found: an unknown one is a 422', async () => {
    await add();
    const res = await post(visit({ personIds: [member.layla, randomUUID()] }));
    expect(refusedField(res)).toEqual([422, { 'body.personIds': 'cannot_be_chosen' }]);
    expect(res.body).not.toContain('Servicebesök');
  });
});

describe('the days on screen (§7)', () => {
  const titles = (shown: CalendarDays) => shown.appointments?.map(({ title }) => title);

  it('has what touches them, by when it starts', async () => {
    await add({ title: 'Natten till måndag', from: '2027-01-10T22:00', to: '2027-01-11T06:00' });
    await add({ title: 'Söndag kväll', from: '2027-01-10T20:00', to: '2027-01-11T00:00' });
    await add({ title: 'Lång resa', from: '2027-01-02T08:00', to: '2027-01-12T08:00' });
    await add({ title: 'Fredag', from: '2027-01-15T08:00', to: '2027-01-15T09:00' });
    await add({
      title: 'Natten till nästa måndag',
      from: '2027-01-17T23:00',
      to: '2027-01-18T02:00',
    });
    await add({ title: 'Nästa måndag', from: '2027-01-18T00:00', to: '2027-01-18T02:00' });
    const week = await days(`${thisWeek}&who=all`);
    expect(titles(week)).toEqual([
      'Lång resa',
      'Natten till måndag',
      'Fredag',
      'Natten till nästa måndag',
    ]);
    expect([week.today, week.timeZone]).toEqual(['2027-01-13', 'Europe/Stockholm']);
    expect(titles(await days('from=2027-01-12&to=2027-01-12&who=all'))).toEqual(['Lång resa']);
  });

  it('is the asker’s own unless they ask for someone else or everyone', async () => {
    await add({ title: 'Laylas' });
    await add({ title: 'Bådas', personIds: ids('layla', 'johan') });
    await add({ title: 'Omars', personIds: ids('omar') });
    expect(titles(await days(thisWeek))).toEqual(['Bådas']);
    expect(titles(await days(thisWeek, 'layla'))?.sort()).toEqual(['Bådas', 'Laylas']);
    expect(titles(await days(`${thisWeek}&who=${member.omar}`, 'layla'))).toEqual(['Omars']);
    expect(titles(await days(`${thisWeek}&who=all`, 'elin'))).toHaveLength(3);
    const nobody = await get(`/calendar?${thisWeek}&who=${randomUUID()}`);
    expect(refusedField(nobody)).toEqual([422, { 'querystring.who': 'cannot_be_chosen' }]);
  });

  it('shows one as the list needs it: no notes', async () => {
    const customerId = await customer('Bageriet Sju');
    const one = await add({ customerId, place: 'Storgatan 1', notes: 'Hemligt' });
    const res = await get(`/calendar?${thisWeek}&who=all`, 'elin');
    expect(res.json<CalendarDays>().appointments).toEqual<CalendarAppointment[]>([
      {
        id: one.id,
        title: 'Servicebesök',
        from: '2027-01-14T14:00',
        to: '2027-01-14T15:00',
        place: 'Storgatan 1',
        customer: { id: customerId, name: 'Bageriet Sju' },
        people: [
          {
            id: member.layla,
            name: 'Layla Haddad',
            active: true,
            doubleBooked: false,
            absent: false,
          },
        ],
      },
    ]);
    expect(res.body).not.toContain('Hemligt');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('marks who is double-booked, whatever the view leaves out', async () => {
    await add({ title: 'A', personIds: ids('layla', 'omar') });
    await add({
      title: 'B',
      personIds: ids('omar'),
      from: '2027-01-14T14:30',
      to: '2027-01-14T16:00',
    });
    await add({
      title: 'C',
      personIds: ids('layla'),
      from: '2027-01-14T15:00',
      to: '2027-01-14T16:00',
    });
    const marked = (shown: CalendarDays) =>
      shown.appointments?.flatMap(({ title, people: on }) =>
        on.filter((one) => one.doubleBooked).map(({ name }) => `${title} ${name}`),
      );
    expect(marked(await days(`${thisWeek}&who=all`))).toEqual(['A Omar Öst', 'B Omar Öst']);
    // Layla's own list has A but not B, which is what Omar has at the same time.
    expect(marked(await days(thisWeek, 'layla'))).toEqual(['A Omar Öst']);
  });

  it('marks a clash that is outside the days on screen', async () => {
    await add({ title: 'Natt', from: '2027-01-17T22:00', to: '2027-01-18T06:00' });
    await add({ title: 'Tidig', from: '2027-01-18T05:00', to: '2027-01-18T07:00' });
    await leave('layla', ['2027-01-18', '2027-01-18']);
    const { appointments: shown, absences } = await days(`${thisWeek}&who=all`);
    expect(
      shown?.map(({ title, people: on }) => [title, on[0]?.doubleBooked, on[0]?.absent]),
    ).toEqual([['Natt', true, true]]);
    expect(absences).toEqual([]);
  });

  it('has the public holidays of the company’s country and state', async () => {
    const epiphany = 'from=2027-01-06&to=2027-01-06';
    expect((await days(epiphany)).holidays).toEqual([
      { date: '2027-01-06', name: 'Trettondedag jul' },
    ]);
    await t.db.update(companies).set({ country: 'DE' });
    expect((await days(epiphany)).holidays).toEqual([]);
    const at = new Date(now);
    await t.db.insert(companyProfiles).values({
      id: randomUUID(),
      companyId,
      paymentTermsDays: 30,
      quoteNumbering: 'Q-{YYYY}-{NNNN}',
      invoiceNumbering: '{YYYY}-{NNNN}',
      smallBusinessExempt: false,
      fSkatt: false,
      directors: [],
      state: 'BY',
      createdAt: at,
      updatedAt: at,
    });
    expect((await days(epiphany)).holidays).toEqual([
      { date: '2027-01-06', name: 'Heilige Drei Könige' },
    ]);
    // Over New Year, both years' days.
    expect((await days('from=2026-12-28&to=2027-01-03')).holidays).toEqual([
      { date: '2027-01-01', name: 'Neujahr' },
    ]);
  });

  it.each([
    ['eight days', 'from=2027-01-11&to=2027-01-18'],
    ['a year', 'from=2027-01-01&to=2027-12-31'],
    ['no days', ''],
    ['a name', `${thisWeek}&who=Layla`],
    ['a search', `${thisWeek}&q=Hemligt`],
  ])('refuses %s', async (_, query) => {
    expect((await get(`/calendar?${query}`)).statusCode).toBe(422);
  });

  it('says when there’s too much to show, instead of leaving some out', async () => {
    const at = new Date(now);
    const many = Array.from({ length: 501 }, (_, i) => ({
      id: randomUUID(),
      companyId,
      title: `Nr ${i}`,
      startsAt: new Date(now + i * 60_000),
      endsAt: new Date(now + i * 60_000 + 5 * 60_000),
      createdAt: at,
      updatedAt: at,
    }));
    await t.db.insert(appointments).values(many);
    await t.db.insert(appointmentPeople).values(
      many.map(({ id }, i) => ({
        id: randomUUID(),
        companyId,
        appointmentId: id,
        userId: people[i === 0 ? 'layla' : 'omar'].id,
      })),
    );
    expect((await days(`${thisWeek}&who=all`)).appointments).toBeNull();
    expect((await days(thisWeek, 'omar')).appointments).toHaveLength(500);
    expect((await days(thisWeek, 'layla')).appointments).toHaveLength(1);
  });

  it('names everyone, and says which one the asker is', async () => {
    await setMember('omar', { status: 'disabled' });
    const res = await get('/calendar/people', 'layla');
    const { people: all, you } = res.json<CalendarPeople>();
    expect(you).toBe(member.layla);
    expect(all).toHaveLength(everyone.length);
    expect(all).toContainEqual({ id: member.omar, name: 'Omar Öst', active: false });
    for (const secret of ['example', 'owner', 'employee', people.omar.id]) {
      expect(res.body).not.toContain(secret);
    }
  });
});

describe('who is away (§8)', () => {
  const lastWeek = 'from=2027-01-04&to=2027-01-10';
  const names = (shown: CalendarDays) => shown.absences.map(({ person }) => person.name).sort();

  it('shows approved leave from this week on to everyone, of any type and never which', async () => {
    await leave('layla', ['2027-01-14', '2027-01-20'], { type: 'sick' });
    await leave('omar', ['2027-01-12', '2027-01-12'], { parts: ['afternoon', 'afternoon'] });
    await leave('elin', ['2027-01-12', '2027-01-15'], { status: 'pending' });
    for (const who of everyone) {
      const res = await get(`/calendar?${thisWeek}&who=all`, who);
      expect(res.json<CalendarDays>().absences).toEqual([
        {
          person: { id: member.omar, name: 'Omar Öst' },
          firstDay: '2027-01-12',
          firstPart: 'afternoon',
          lastDay: '2027-01-12',
          lastPart: 'afternoon',
        },
        {
          // Cut to the week: it goes on, which isn't said.
          person: { id: member.layla, name: 'Layla Haddad' },
          firstDay: '2027-01-14',
          firstPart: 'morning',
          lastDay: '2027-01-17',
          lastPart: 'afternoon',
        },
      ]);
      for (const secret of ['sick', 'vacation', 'pending', '2027-01-20']) {
        expect([who, res.body.includes(secret)]).toEqual([who, false]);
      }
    }
  });

  it('shows earlier weeks only to the person, their manager and the Owners', async () => {
    await leave('layla', ['2027-01-07', '2027-01-08']);
    await add({ from: '2027-01-07T09:00', to: '2027-01-07T10:00' });
    const seen: Partial<Record<Who, [string[], boolean | undefined]>> = {};
    for (const who of everyone) {
      const shown = await days(`${lastWeek}&who=all`, who);
      seen[who] = [names(shown), shown.appointments?.[0]?.people[0]?.absent];
    }
    const yes = [['Layla Haddad'], true];
    const no = [[], false];
    expect(seen).toEqual({ astrid: yes, johan: yes, layla: yes, sara: no, elin: no, omar: no });
  });

  it('keeps an earlier week out of the warning and the page as well', async () => {
    await leave('layla', ['2027-01-07', '2027-01-08']);
    const past = { from: '2027-01-07T09:00', to: '2027-01-07T10:00' };
    expect((await post(visit(past), 'johan')).statusCode).toBe(409);
    const res = await post(visit(past), 'sara');
    expect(res.statusCode).toBe(201);
    const { id } = res.json<Appointment>();
    expect((await read(id, 'sara')).conflicts.items).toEqual([]);
    expect((await read(id, 'johan')).conflicts.items).toHaveLength(1);
  });

  it('shows leave over that Monday from Monday on', async () => {
    await leave('layla', ['2027-01-07', '2027-01-12']);
    const over = 'from=2027-01-08&to=2027-01-14&who=all';
    const spans = async (who: Who) =>
      (await days(over, who)).absences.map(({ firstDay, lastDay }) => [firstDay, lastDay]);
    expect(await spans('omar')).toEqual([['2027-01-11', '2027-01-12']]);
    expect(await spans('johan')).toEqual([['2027-01-08', '2027-01-12']]);
  });

  it('is about whoever the view is about', async () => {
    await leave('layla', ['2027-01-14', '2027-01-14']);
    await leave('omar', ['2027-01-14', '2027-01-14']);
    await add({ personIds: ids('layla', 'omar') });
    const own = await days(thisWeek, 'layla');
    expect(names(own)).toEqual(['Layla Haddad']);
    // Still marked on the appointment they share.
    expect(own.appointments?.[0]?.people.map(({ absent }) => absent)).toEqual([true, true]);
    expect(names(await days(`${thisWeek}&who=${member.omar}`, 'layla'))).toEqual(['Omar Öst']);
  });

  it('leaves out someone who no longer works there', async () => {
    await leave('omar', ['2027-01-14', '2027-01-14']);
    await setMember('omar', { status: 'disabled' });
    expect(names(await days(`${thisWeek}&who=all`))).toEqual([]);
  });
});

describe('who hears about it (§9)', () => {
  it('is whoever is put on one, but not by themselves', async () => {
    await add({ personIds: ids('johan', 'layla', 'omar') });
    await add({ personIds: ids('elin') }, 'elin');
    expect(await told()).toEqual(
      ['layla', 'omar'].map((who) => ({
        who,
        type: 'appointment.added',
        about: 'appointment',
        by: 'johan',
        count: 1,
        params: {},
      })),
    );
  });

  it('is everyone on it, and whoever made it, when its time or place changes', async () => {
    const one = await add({ personIds: ids('layla', 'omar') });
    await t.db.delete(notifications);
    const renamed = await save(one, { title: 'Årsservice', notes: 'Stege' }, 'sara');
    expect(await heard()).toEqual([]);
    const moved = await save(renamed, { to: '2027-01-14T15:30' }, 'sara');
    const all = ['johan', 'layla', 'omar'].map((who) => `${who}: appointment.changed`);
    expect(await heard()).toEqual(all);
    await t.db.delete(notifications);
    await save(moved, { place: 'Storgatan 2' }, 'sara');
    expect(await heard()).toEqual(all);
  });

  it('is told about the change that matters most to them', async () => {
    const one = await add({ personIds: ids('layla', 'omar') });
    await t.db.delete(notifications);
    await save(one, {
      personIds: ids('omar', 'elin'),
      from: '2027-01-15T09:00',
      to: '2027-01-15T10:00',
    });
    expect(await told()).toMatchObject([
      { who: 'elin', type: 'appointment.added' },
      // The day it was on, not the one it moved to.
      {
        who: 'layla',
        type: 'appointment.removed',
        about: '2027-01-14',
        params: { how: 'taken_off' },
      },
      { who: 'omar', type: 'appointment.changed' },
    ]);
  });

  it('is everyone when it’s deleted, with the day and no title', async () => {
    const one = await add({ title: 'Hemligt besök', personIds: ids('layla', 'omar') });
    await t.db.delete(notifications);
    expect((await remove(one.id, 'astrid')).statusCode).toBe(204);
    expect((await told()).map(({ who, about, by, params }) => [who, about, by, params])).toEqual(
      ['johan', 'layla', 'omar'].map((who) => [who, '2027-01-14', 'astrid', { how: 'deleted' }]),
    );
    const res = await get('/notifications', 'layla');
    expect(res.json<NotificationPage>().items).toMatchObject([
      {
        type: 'appointment.removed',
        actor: { name: 'Astrid Lindqvist' },
        subject: { label: '2027-01-14', path: '/calendar?day=2027-01-14' },
      },
    ]);
    expect(res.body).not.toContain('Hemligt');
  });

  it('is nobody for one that’s over, unless it’s moved to a time that isn’t', async () => {
    const past = { from: '2027-01-13T08:00', to: '2027-01-13T10:00' }; // ended this minute
    const one = await add({ ...past, personIds: ids('layla') });
    const saved = await save(one, { place: 'Storgatan 2', personIds: ids('layla', 'omar') });
    const other = await add({ ...past, personIds: ids('elin') });
    expect((await remove(other.id)).statusCode).toBe(204);
    expect(await heard()).toEqual([]);
    await save(saved, { from: '2027-01-15T09:00', to: '2027-01-15T10:00' });
    expect(await heard()).toEqual(['layla: appointment.changed', 'omar: appointment.changed']);
  });

  it('is nobody for a warning or a refusal', async () => {
    const one = await add();
    await t.db.delete(notifications);
    await post(visit({ personIds: ids('layla', 'omar') }));
    await put(one.id, saveOf(one, { to: '2027-01-14T13:00' }));
    await remove(one.id, 'omar');
    expect(await heard()).toEqual([]);
  });

  it('leads to the appointment by its title now', async () => {
    const one = await add({ title: 'Bestlla' });
    await save(one, { title: 'Beställa' });
    const { items } = (await get('/notifications', 'layla')).json<NotificationPage>();
    expect(items).toMatchObject([
      {
        type: 'appointment.added',
        actor: { name: 'Johan Ek' },
        subject: { label: 'Beställa', path: `/calendar/${one.id}` },
      },
    ]);
  });

  it('is one line for twenty moves back and forth (§14)', async () => {
    let one = await add();
    for (let i = 0; i < 20; i += 1) {
      one = await save(one, { to: `2027-01-14T15:${i % 2 === 0 ? '30' : '00'}` });
    }
    expect((await told()).filter(({ type }) => type === 'appointment.changed')).toMatchObject([
      { who: 'layla', count: 20 },
    ]);
  });
});

describe('the logs (LOG-2)', () => {
  it('never hold a title, a place or a note', async () => {
    const secret = { title: 'Hemligt besök', place: 'Hemliga gatan 1', notes: 'Hemlig kod' };
    const one = await add(secret);
    await post(visit({ ...secret, despiteConflicts: false })); // a 409 naming it
    await post(visit({ ...secret, title: '' })); // a 422
    await put(one.id, saveOf(one, { title: 'Hemligare besök' }), 'omar'); // a 403
    await save(one, { title: 'Hemligare besök' });
    await days(`${thisWeek}&who=all`);
    await get('/notifications', 'layla');
    await remove(one.id);
    expect(t.logText()).toContain('/appointments');
    expect(t.logText().toLowerCase()).not.toContain('hemlig');
    expect(JSON.stringify(await t.stored('access_denied')).toLowerCase()).not.toContain('hemlig');
  });
});
