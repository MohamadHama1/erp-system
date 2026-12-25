// Appointments in exports, deletions and the nightly job, against the test database (SPEC-calendar
// §9, SPEC-privacy §5 to §7 and §10, T47): what a customer's, a person's and the company's file hold,
// what each deletion leaves behind, and what's gone after two years. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { Appointment } from '../../../shared/calendar/appointment.ts';
import type { Outcome } from '../../../shared/privacy/api.ts';
import { appointmentPeople, appointments, customers } from '../../db/schema/index.ts';
import { deleteExpiredAppointments } from './retention.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;

type Who = 'astrid' | 'johan' | 'layla';
let t: IdentityApp;
let companyId: string;
let owner: string;
const people = {} as Record<Who, Person>;
const memberId = {} as Record<Who, string>;

beforeAll(async () => {
  t = await createIdentityApp();
});
afterAll(async () => {
  await t.close();
});
beforeEach(async () => {
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  for (const [key, name, role] of [
    ['astrid', 'Astrid Lindqvist', 'owner'],
    ['johan', 'Johan Ek', 'manager'],
    ['layla', 'Layla Haddad', 'employee'],
  ] as const) {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    memberId[key] = await t.addMember(companyId, people[key].id, role);
  }
  owner = await t.signIn(workspace, people.astrid);
  await t.reauthenticate(workspace, owner, people.astrid);
});

async function addCustomer(name: string): Promise<string> {
  const id = randomUUID();
  const at = new Date(t.clock.now);
  await t.db.insert(customers).values({
    id,
    companyId,
    kind: 'person',
    name,
    country: 'SE',
    createdAt: at,
    updatedAt: at,
  });
  return id;
}

/** Appointments are made an hour apart, on the clock in UTC, some days from now. */
let hours = 0;
interface Made {
  title: string;
  startsAt: Date;
  endsAt: Date;
  id: string;
}
async function add(
  title: string,
  {
    on,
    by,
    changedBy = by,
    customerId = null,
    place = null,
    notes = null,
  }: {
    on: Who[];
    by: Who;
    changedBy?: Who;
    customerId?: string | null;
    place?: string | null;
    notes?: string | null;
  },
): Promise<Made> {
  hours += 1;
  const id = randomUUID();
  const startsAt = new Date(Date.UTC(2027, 0, 12) + hours * 60 * 60_000);
  const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
  const at = new Date(t.clock.now);
  await t.db.insert(appointments).values({
    id,
    companyId,
    title,
    startsAt,
    endsAt,
    customerId,
    place,
    notes,
    createdBy: people[by].id,
    updatedBy: people[changedBy].id,
    createdAt: at,
    updatedAt: at,
  });
  await t.db.insert(appointmentPeople).values(
    on.map((who) => ({
      id: randomUUID(),
      companyId,
      appointmentId: id,
      userId: people[who].id,
    })),
  );
  return { title, startsAt, endsAt, id };
}

const post = (path: string, payload: object) =>
  t.request('POST', `${api}${path}`, { cookies: [owner], payload });
const get = (path: string) => t.request('GET', `${api}${path}`, { cookies: [owner] });
async function exportOf(payload: object): Promise<LightMyRequestResponse> {
  const res = await post('/privacy/export', { language: 'sv', ...payload });
  expect(res.statusCode).toBe(200);
  return res;
}
const fileOf = (res: LightMyRequestResponse, name: string) =>
  unzip(res.rawPayload).get(name)?.data.toString('utf8') ?? '';
const left = async () =>
  (await t.db.select().from(appointments).orderBy(asc(appointments.startsAt))).map(
    ({ title }) => title,
  );
const written = ({ startsAt, endsAt }: Made) => ({
  startsAt: startsAt.toISOString(),
  endsAt: endsAt.toISOString(),
});
/** What the deletion page says about appointments. */
const planned = (res: LightMyRequestResponse) =>
  res
    .json<{ outcomes: Outcome[] }>()
    .outcomes.filter(({ table }) => table.startsWith('appointment'));

describe('exports', () => {
  it('give the company everything, with formulas defused in the CSV', async () => {
    const customerId = await addCustomer('Ingrid Ståhl');
    const first = await add('=1+1', {
      on: ['johan', 'layla'],
      by: 'johan',
      changedBy: 'astrid',
      customerId,
      place: 'Storgatan 1',
      notes: 'Ring två gånger.\nTa med stege.',
    });
    const second = await add('Möte', { on: ['layla'], by: 'layla' });
    const res = await exportOf({ scope: 'company' });
    const at = new Date(t.clock.now).toISOString();
    expect(JSON.parse(fileOf(res, 'calendar/appointments.json'))).toEqual({
      appointments: [
        {
          id: first.id,
          title: '=1+1',
          ...written(first),
          memberIds: [people.johan.id, people.layla.id].sort(),
          customerId,
          place: 'Storgatan 1',
          notes: 'Ring två gånger.\nTa med stege.',
          createdByMemberId: people.johan.id,
          updatedByMemberId: people.astrid.id,
          createdAt: at,
          updatedAt: at,
        },
        {
          id: second.id,
          title: 'Möte',
          ...written(second),
          memberIds: [people.layla.id],
          customerId: null,
          place: null,
          notes: null,
          createdByMemberId: people.layla.id,
          updatedByMemberId: people.layla.id,
          createdAt: at,
          updatedAt: at,
        },
      ],
    });
    const csv = fileOf(res, 'calendar/appointments.csv');
    expect(csv).toContain(`\r\n${first.id},'=1+1,${first.startsAt.toISOString()},`);
    expect(csv).toContain(`,${customerId},Storgatan 1,"Ring två gånger.\nTa med stege.",`);
    expect(fileOf(res, 'calendar/appointment-people.csv').split('\r\n').length).toBe(1 + 3 + 1);
  });

  it('give a customer the ones with them, without anyone at the company', async () => {
    const customerId = await addCustomer('Ingrid Ståhl');
    const theirs = await add('Besök', {
      on: ['johan'],
      by: 'johan',
      customerId,
      place: 'Hos Ingrid',
      notes: 'Porten är trasig.',
    });
    await add('Någon annans', { on: ['johan'], by: 'johan' });
    const file = fileOf(
      await exportOf({ scope: 'customer', customerId }),
      'calendar/appointments.json',
    );
    const at = new Date(t.clock.now).toISOString();
    expect(JSON.parse(file)).toEqual({
      appointments: [
        {
          title: 'Besök',
          ...written(theirs),
          place: 'Hos Ingrid',
          notes: 'Porten är trasig.',
          createdAt: at,
          updatedAt: at,
        },
      ],
    });
    for (const secret of [people.johan.id, memberId.johan, 'Johan']) {
      expect(file).not.toContain(secret);
    }
  });

  it('give a person the ones they’re on, made or changed, without the notes', async () => {
    const notes = 'Om någon annan';
    await add('Med på', { on: ['layla', 'johan'], by: 'johan', notes });
    await add('Skapade', { on: ['johan'], by: 'layla', changedBy: 'johan', notes });
    await add('Ändrade', { on: ['johan'], by: 'johan', changedBy: 'layla', notes });
    await add('Inget med henne', { on: ['johan'], by: 'johan', notes });
    const file = fileOf(
      await exportOf({ scope: 'member', memberId: memberId.layla }),
      'calendar/appointments.json',
    );
    const { appointments: theirs } = JSON.parse(file) as {
      appointments: { title: string; on: boolean; created: boolean; changed: boolean }[];
    };
    expect(theirs.map(({ title, on, created, changed }) => [title, on, created, changed])).toEqual([
      ['Med på', true, false, false],
      ['Skapade', false, true, false],
      ['Ändrade', false, false, true],
    ]);
    expect(Object.keys(theirs[0] ?? {}).sort()).toEqual([
      'changed',
      'created',
      'createdAt',
      'endsAt',
      'on',
      'place',
      'startsAt',
      'title',
      'updatedAt',
    ]);
    for (const secret of ['Om någon annan', people.johan.id, 'Johan']) {
      expect(file).not.toContain(secret);
    }
  });
});

describe('deletions', () => {
  it('of a customer take the appointments with them, as many as the page says', async () => {
    const customerId = await addCustomer('Ingrid Ståhl');
    await add('Besök', { on: ['johan', 'layla'], by: 'johan', customerId });
    await add('Uppföljning', { on: ['layla'], by: 'johan', customerId });
    await add('Möte', { on: ['layla'], by: 'johan' });
    const erasure = `/privacy/customers/${customerId}`;
    expect(planned(await get(`${erasure}/erasure`))).toEqual([
      { table: 'appointments', action: 'deleted', rows: 2 },
    ]);
    const res = await post(`${erasure}/erase`, { name: 'Ingrid Ståhl' });
    expect(res.statusCode, res.body).toBe(200);
    expect(await left()).toEqual(['Möte']);
    expect(await t.db.$count(appointmentPeople)).toBe(1);
  });

  it('of a person take them off, and what was only theirs', async () => {
    await add('Bara hennes', { on: ['layla'], by: 'layla' });
    await add('Bara hennes, av Johan', { on: ['layla'], by: 'johan' });
    const shared = await add('Bådas', { on: ['layla', 'johan'], by: 'layla' });
    await add('Johans', { on: ['johan'], by: 'johan', changedBy: 'layla' });
    await add('Inget med henne', { on: ['johan'], by: 'johan' });
    const erasure = `/privacy/members/${memberId.layla}`;
    expect(planned(await get(`${erasure}/erasure`))).toEqual([
      { table: 'appointments', action: 'deleted', rows: 2 },
      { table: 'appointment_people', action: 'deleted', rows: 3 },
      { table: 'appointments', action: 'anonymised', rows: 2 },
    ]);
    const res = await post(`${erasure}/erase`, { email: people.layla.email });
    expect(res.statusCode, res.body).toBe(200);
    expect(await left()).toEqual(['Bådas', 'Johans', 'Inget med henne']);
    expect((await get(`/appointments/${shared.id}`)).json<Appointment>()).toMatchObject({
      people: [{ name: 'Johan Ek' }],
      createdBy: null,
      updatedBy: null,
    });
    expect(
      await t.db.$count(appointmentPeople, eq(appointmentPeople.userId, people.layla.id)),
    ).toBe(0);
  });

  it('say nothing of appointments for someone without any', async () => {
    await add('Johans', { on: ['johan'], by: 'johan' });
    expect(planned(await get(`/privacy/members/${memberId.layla}/erasure`))).toEqual([]);
  });

  it('of the company take them all', async () => {
    await add('Besök', { on: ['johan'], by: 'johan', customerId: await addCustomer('Ingrid') });
    const res = await post('/privacy/company/delete', { workspace, exported: true });
    expect(res.statusCode, res.body).toBe(204);
    expect([await left(), await t.db.$count(appointmentPeople)]).toEqual([[], 0]);
  });
});

describe('the nightly job', () => {
  it('deletes what ended more than two years ago, with who was on it', async () => {
    const now = new Date('2029-01-13T02:00:00Z');
    const old = await add('Gammal', { on: ['johan', 'layla'], by: 'johan' });
    const kept = await add('Två år på dagen', { on: ['johan'], by: 'johan' });
    const end = (one: Made, endsAt: string) =>
      t.db
        .update(appointments)
        .set({ endsAt: new Date(endsAt) })
        .where(eq(appointments.id, one.id));
    await end(old, '2027-01-13T01:59:59Z');
    await end(kept, '2027-01-13T02:00:00Z');
    expect(await deleteExpiredAppointments(t.db, now)).toBe(1);
    expect([await left(), await t.db.$count(appointmentPeople)]).toEqual([['Två år på dagen'], 1]);
  });
});
