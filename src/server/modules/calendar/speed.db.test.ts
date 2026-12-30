// The calendar with 20,000 appointments (SPEC-calendar §7 and §15, T48 and T49): 50 people over 50 weeks, and
// as many in another company, so the time includes keeping them apart. A week for everyone and for one
// person answers within 300 ms, 95 times out of 100, through the real routes, for an Owner and for an
// Employee. So do a day, a day of the staff, a week with more than the calendar shows, and asking
// whether three people are free. What comes back is checked against what was made. All made up.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import {
  maxShown,
  type AppointmentInput,
  type CalendarDays,
  type CalendarPeople,
} from '../../../shared/calendar/appointment.ts';
import { mondayOf } from '../../../shared/calendar/week.ts';
import { addDays } from '../../../shared/days.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { momentAt } from '../../../shared/time-zone.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { appointmentPeople, appointments, leaveRequests } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';
import { leaveFields } from '../staff/leave-fields.ts';

const perCompany = 20_000;
const perWeek = 400;
const weeks = perCompany / perWeek;
const peopleCount = 50;
const budgetMs = 300;
const runs = 20;
// Runs that all stay just within the budget take longer than Vitest's 5 s, so the budget decides.
vi.setConfig({ testTimeout: 30_000 });

const thisWeek = mondayOf(todayAt('SE', new Date()));
/** Most of them are over by now, as in a calendar that's been in use for a while. */
const firstWeek = addDays(thisWeek, -40 * 7);
/** After the others: a week with one more than the calendar shows. */
const crowdedWeek = addDays(firstWeek, weeks * 7);

interface Made {
  readonly day: IsoDate;
  /** Minutes after midnight. */
  readonly from: number;
  readonly to: number;
  /** Which of the 50. */
  readonly on: readonly number[];
}

let t: IdentityApp;
let made: Made[];
/** What the third of them is called in an address. */
let third: string;
let sessions: Record<'owner' | 'employee', string>;

/** One to three people, Monday to Friday, between 07:00 and 20:30, on steps that share nothing. */
function makeOne(week: IsoDate, i: number): Made {
  const from = 7 * 60 + ((i * 7) % 45) * 15;
  const people = Array.from({ length: 1 + (i % 3) }, (_, n) => (i * 11 + n * 17) % peopleCount);
  return {
    day: addDays(week, i % 5),
    from,
    to: from + 30 + ((i * 5) % 7) * 20,
    on: [...new Set(people)],
  };
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Fills a company, and gives everyone ten short absences over the year, one in ten of them now. */
async function fill(companyId: string, people: readonly Person[]): Promise<Made[]> {
  const at = new Date();
  const person = (i: number) => {
    const found = people[i % people.length];
    if (found === undefined) throw new Error('nobody was made');
    return found.id;
  };
  const moment = (day: IsoDate, minutes: number) => {
    const found = momentAt('Europe/Stockholm', `${day}T${clock(minutes)}`);
    if (found === undefined) throw new Error(`${day} has no ${clock(minutes)}`);
    return found;
  };
  const all = [
    ...Array.from({ length: perCompany }, (_, i) =>
      makeOne(addDays(firstWeek, Math.floor(i / perWeek) * 7), i),
    ),
    ...Array.from({ length: maxShown + 1 }, (_, i) => makeOne(crowdedWeek, i)),
  ];
  const rows = all.map(({ day, from, to }, i): typeof appointments.$inferInsert => ({
    id: randomUUID(),
    companyId,
    title: `Service visit ${i}`,
    startsAt: moment(day, from),
    endsAt: moment(day, to),
    place: `Storgatan ${i}, Lund`,
    notes: `Made up, number ${i}. `.repeat(10),
    createdBy: person(i),
    updatedBy: person(i),
    createdAt: at,
    updatedAt: at,
  }));
  const on = all.flatMap((one, i): (typeof appointmentPeople.$inferInsert)[] =>
    one.on.map((who) => ({
      id: randomUUID(),
      companyId,
      appointmentId: rows[i]?.id ?? '',
      userId: person(who),
    })),
  );
  const fields = leaveFields(createFieldCipher(t.config.dataKey));
  const leave = people.flatMap((one, i) =>
    Array.from({ length: 10 }, (_, n): typeof leaveRequests.$inferInsert => {
      const id = randomUUID();
      const firstDay = addDays(firstWeek, ((i + n * 5) % weeks) * 7 + 1);
      return {
        id,
        companyId,
        userId: one.id,
        type: fields.sealType({ id, companyId }, 'vacation'),
        firstDay,
        firstPart: 'morning',
        lastDay: addDays(firstDay, 2),
        lastPart: 'afternoon',
        status: 'approved',
        deleteOn: addDays(firstDay, 1000),
        createdAt: at,
        updatedAt: at,
      };
    }),
  );
  for (let start = 0; start < rows.length; start += 1000) {
    await t.db.insert(appointments).values(rows.slice(start, start + 1000));
  }
  for (let start = 0; start < on.length; start += 2000) {
    await t.db.insert(appointmentPeople).values(on.slice(start, start + 2000));
  }
  await t.db.insert(leaveRequests).values(leave);
  return all;
}

const get = (path: string, session: string) =>
  t.request('GET', `/api/c/nordvik-lund/calendar${path}`, { cookies: [session] });

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  const companies = [];
  for (const [slug, name] of [
    ['nordvik-lund', 'Nordvik & Lund AB'],
    ['bergmann-haustechnik', 'Bergmann Haustechnik GmbH'],
  ] as const) {
    const companyId = await t.addCompany(slug, name);
    const people: Person[] = [];
    for (let i = 0; i < peopleCount; i += 1) {
      const person = await t.addPerson(`Person ${i}`, `person${i}@${slug}.example`);
      await t.addMember(companyId, person.id, i === 0 ? 'owner' : 'employee');
      people.push(person);
    }
    companies.push({ people, made: await fill(companyId, people) });
  }
  const [first] = companies;
  const [owner, employee] = first?.people ?? [];
  if (first === undefined || owner === undefined || employee === undefined) {
    throw new Error('no company was made');
  }
  made = first.made;
  sessions = {
    owner: await t.signIn('nordvik-lund', owner),
    employee: await t.signIn('nordvik-lund', employee),
  };
  const { people } = (await get('/people', sessions.owner)).json<CalendarPeople>();
  third = people.find(({ name }) => name === 'Person 2')?.id ?? '';
}, 90_000);

afterAll(async () => {
  await t.close();
});

/** The time that 95 of 100 answers stay within, over `runs` requests one after another. */
async function p95(ask: () => Promise<{ statusCode: number }>, status = 200): Promise<number> {
  await ask(); // the first one also opens connections
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const res = await ask();
    times.push(performance.now() - start);
    expect(res.statusCode).toBe(status);
  }
  times.sort((a, b) => a - b);
  return times[Math.ceil(runs * 0.95) - 1] ?? Infinity;
}

const within = (first: IsoDate, last: IsoDate) =>
  made.filter(({ day }) => day >= first && day <= last);

/** How many times someone on one of these has something else then, worked out the slow way. */
const doubleBooked = (shown: readonly Made[], among: readonly Made[]) =>
  shown
    .flatMap((one) => one.on.map((who) => ({ one, who })))
    .filter(({ one, who }) =>
      among.some(
        (other) =>
          other !== one &&
          other.on.includes(who) &&
          other.day === one.day &&
          other.from < one.to &&
          one.from < other.to,
      ),
    ).length;

describe.each(['owner', 'employee'] as const)('the calendar for an %s', (role) => {
  const last = addDays(thisWeek, 6);
  const wednesday = addDays(thisWeek, 2);

  it.each<[string, IsoDate, IsoDate, () => string, (one: Made) => boolean]>([
    ['a week for everyone', thisWeek, last, () => 'all', () => true],
    ['the first week of the 50', firstWeek, addDays(firstWeek, 6), () => 'all', () => true],
    ['a week for one person', thisWeek, last, () => third, ({ on }) => on.includes(2)],
    ['a day for everyone', wednesday, wednesday, () => 'all', () => true],
  ])('%s within 300 ms (p95)', async (name, from, to, who, shows) => {
    const ask = () => get(`?from=${from}&to=${to}&who=${who()}`, sessions[role]);
    const found = (await ask()).json<CalendarDays>().appointments ?? [];
    const everyones = within(from, to);
    const expected = everyones.filter(shows);
    expect(expected.length).toBeGreaterThan(0);
    expect(found).toHaveLength(expected.length);
    const marked = found.flatMap(({ people }) => people).filter((one) => one.doubleBooked);
    expect(marked).toHaveLength(doubleBooked(expected, everyones));
    expect(marked.length).toBeGreaterThan(0);

    const time = await p95(ask);
    expect(time, `${name}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('a day of the staff, which asks for the day and for who has a column, within 300 ms (p95)', async () => {
    const ask = () =>
      Promise.all([
        get(`?from=${wednesday}&to=${wednesday}&who=all`, sessions[role]),
        get('/people', sessions[role]),
      ]);
    const [day, who] = await ask();
    const { appointments: found, absences } = day.json<CalendarDays>();
    const { people } = who.json<CalendarPeople>();
    expect(people).toHaveLength(peopleCount);
    // Everything on that day has a column to be in, and so does everyone who's absent.
    const ids = new Set(people.map(({ id }) => id));
    expect(found).toHaveLength(within(wednesday, wednesday).length);
    for (const { people: on } of found ?? []) {
      expect(on.length).toBeGreaterThan(0);
      expect(on.every(({ id }) => ids.has(id))).toBe(true);
    }
    expect(absences.length).toBeGreaterThan(0);
    expect(absences.every(({ person }) => ids.has(person.id))).toBe(true);

    const time = await p95(async () => {
      const [first, second] = await ask();
      return { statusCode: Math.max(first.statusCode, second.statusCode) };
    });
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('a week with more than it shows, within 300 ms (p95)', async () => {
    const ask = () =>
      get(`?from=${crowdedWeek}&to=${addDays(crowdedWeek, 6)}&who=all`, sessions[role]);
    expect((await ask()).json<CalendarDays>().appointments).toBeNull();
    const time = await p95(ask);
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });
});

it('whether three people are free, within 300 ms (p95)', async () => {
  const day = addDays(thisWeek, 2);
  const { people } = (await get('/people', sessions.owner)).json<CalendarPeople>();
  const time = await p95(
    () =>
      t.request('POST', '/api/c/nordvik-lund/appointments', {
        cookies: [sessions.owner],
        payload: {
          title: 'Weekly meeting',
          from: `${day}T07:00`,
          to: `${day}T20:00`,
          personIds: people.slice(0, 3).map(({ id }) => id),
          customerId: null,
          place: null,
          notes: null,
        } satisfies AppointmentInput,
      }),
    // They aren't, so nothing is saved, and it's the same question each time.
    409,
  );
  expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
});
