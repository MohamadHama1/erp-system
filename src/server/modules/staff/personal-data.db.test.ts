// Exporting and deleting people's work details and leave against the test database (SPEC-staff §10,
// SPEC-privacy §5 and §6, T34 to T36): what the files hold, that a person's own export has no
// colleague in it, what happens to the profiles of the people they were the manager of and to the
// leave they decided, and the demo data. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { overlaps } from '../../../shared/staff/day-count.ts';
import type { StaffList, StaffProfile, StaffProfileSave } from '../../../shared/staff/profile.ts';
import { leaveProblem, type LeaveType } from '../../../shared/staff/leave.ts';
import {
  companies,
  leaveAdjustments,
  leaveRequests,
  staffProfiles,
} from '../../db/schema/index.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { contactsInCompany } from '../identity/members.ts';
import { forCompany } from '../identity/scope.ts';
import { demoCompanies, seedDemoCompanies } from '../identity/seed.ts';
import { leaveFields } from './leave-fields.ts';
import {
  demoAdjustments,
  demoLeave,
  demoProfiles,
  demoSpan,
  seedDemoAdjustments,
  seedDemoLeave,
  seedDemoProfiles,
} from './seed.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;
type Who = 'astrid' | 'johan' | 'layla' | 'omar';

let t: IdentityApp;
let companyId: string;
let owner: string;
const people = {} as Record<Who, Person>;
const member = {} as Record<Who, string>;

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
    ['omar', 'Omar Haddadi', 'employee'],
  ] as const) {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    member[key] = await t.addMember(companyId, people[key].id, role);
  }
  owner = await t.signIn(workspace, people.astrid);
  await t.reauthenticate(workspace, owner, people.astrid);
});

async function save(who: Who, details: Partial<StaffProfileSave>): Promise<StaffProfile> {
  t.clock.now += 1000;
  const res = await t.request('PUT', `${api}/staff/${member[who]}`, {
    cookies: [owner],
    payload: {
      phone: null,
      position: null,
      startDate: null,
      leaveHalfDays: 50,
      managerId: null,
      updatedAt: null,
      ...details,
    },
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json<StaffProfile>();
}
/** Someone's leave from Monday 4 to Friday 8 January 2027, as the store writes it. */
async function addLeave(
  who: Who,
  type: LeaveType,
  {
    comment,
    note,
    by,
    ...rest
  }: Partial<typeof leaveRequests.$inferInsert> & {
    comment?: string;
    note?: string;
    by?: Who;
  } = {},
): Promise<string> {
  const fields = leaveFields(createFieldCipher(t.config.dataKey));
  const id = randomUUID();
  const at = { id, companyId };
  t.clock.now += 1000;
  const now = new Date(t.clock.now);
  await t.db.insert(leaveRequests).values({
    id,
    companyId,
    userId: people[who].id,
    type: fields.sealType(at, type),
    firstDay: '2027-01-04',
    firstPart: 'afternoon',
    lastDay: '2027-01-08',
    lastPart: 'afternoon',
    comment: fields.sealText(at, 'comment', comment ?? null),
    decisionNote: fields.sealText(at, 'decision_note', note ?? null),
    status: 'approved',
    decidedBy: by === undefined ? null : people[by].id,
    decidedAt: by === undefined ? null : now,
    deleteOn: '2029-04-01',
    createdAt: now,
    updatedAt: now,
    ...rest,
  });
  return id;
}
/** What an Owner added to someone's leave for one leave year, in half days. */
async function addAdjustment(who: Who, yearStart: IsoDate, halfDays: number): Promise<Date> {
  t.clock.now += 1000;
  const updatedAt = new Date(t.clock.now);
  await t.db.insert(leaveAdjustments).values({
    id: randomUUID(),
    companyId,
    userId: people[who].id,
    yearStart,
    halfDays,
    updatedAt,
  });
  return updatedAt;
}
const leaveRow = async (id: string) => {
  const [row] = await t.db.select().from(leaveRequests).where(eq(leaveRequests.id, id));
  return row;
};
const exportOf = (payload: object) =>
  t.request('POST', `${api}/privacy/export`, {
    cookies: [owner],
    payload: { language: 'sv', ...payload },
  });
const fileOf = (res: LightMyRequestResponse, name: string) =>
  unzip(res.rawPayload).get(name)?.data.toString('utf8') ?? '';

describe('exporting', () => {
  it('gives the company everyone’s work details, as JSON and as a safe CSV', async () => {
    const johan = await save('johan', { position: '=1+1', managerId: member.astrid });
    const layla = await save('layla', {
      phone: '+46 70 174 06 05',
      position: 'Målare, lack',
      startDate: '2024-03-01',
      leaveHalfDays: 55,
      managerId: member.johan,
    });
    const res = await exportOf({ scope: 'company' });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(fileOf(res, 'staff/profiles.json'))).toEqual({
      profiles: [
        {
          memberId: people.johan.id,
          phone: null,
          position: '=1+1',
          startDate: null,
          leaveDays: 25,
          managerMemberId: people.astrid.id,
          createdAt: johan.updatedAt,
          updatedAt: johan.updatedAt,
        },
        {
          memberId: people.layla.id,
          phone: '+46 70 174 06 05',
          position: 'Målare, lack',
          startDate: '2024-03-01',
          leaveDays: 27.5,
          managerMemberId: people.johan.id,
          createdAt: layla.updatedAt,
          updatedAt: layla.updatedAt,
        },
      ],
    });
    const at = [johan.updatedAt, layla.updatedAt];
    // A spreadsheet reads neither the position nor the phone number as a formula.
    expect(fileOf(res, 'staff/profiles.csv')).toBe(
      '\uFEFFmember_id,phone,position,start_date,leave_days,manager_member_id,created_at,updated_at\r\n' +
        `${people.johan.id},,'=1+1,,25,${people.astrid.id},${at[0] ?? ''},${at[0] ?? ''}\r\n` +
        `${people.layla.id},'+46 70 174 06 05,"Målare, lack",2024-03-01,27.5,${people.johan.id},${at[1] ?? ''},${at[1] ?? ''}\r\n`,
    );
    // The IDs are the ones the members' file explains.
    expect(fileOf(res, 'identity/members.csv')).toContain(people.layla.id);
  });

  it('gives a person their own, and how many people they manage, not who', async () => {
    await save('johan', { phone: '070-174 06 32', managerId: member.astrid });
    await save('layla', { position: 'Lackerare', managerId: member.johan });
    await save('omar', { managerId: member.johan });
    const res = await exportOf({ scope: 'member', memberId: member.johan });
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(fileOf(res, 'staff/profile.json'))).toMatchObject({
      profile: { phone: '070-174 06 32', leaveDays: 25, managerMemberId: people.astrid.id },
      managerOf: 2,
    });
    for (const { data } of unzip(res.rawPayload).values()) {
      const text = data.toString('utf8');
      for (const theirs of ['Lackerare', people.layla.id, people.omar.id]) {
        expect(text).not.toContain(theirs);
      }
    }
  });

  it('gives the company everyone’s leave opened, as JSON and as a safe CSV', async () => {
    const later = await addLeave('layla', 'vacation', {
      firstDay: '2027-02-08',
      firstPart: 'morning',
      lastDay: '2027-02-12',
      status: 'rejected',
      comment: '=HYPERLINK("https://example.com")',
      note: 'Take the week after,\nplease',
      by: 'johan',
    });
    const ill = await addLeave('omar', 'sick');
    const res = await exportOf({ scope: 'company' });
    const [first, second] = [await leaveRow(ill), await leaveRow(later)];
    expect(JSON.parse(fileOf(res, 'staff/leave.json'))).toEqual({
      leave: [
        {
          memberId: people.omar.id,
          type: 'sick',
          status: 'approved',
          firstDay: '2027-01-04',
          firstPart: 'afternoon',
          lastDay: '2027-01-08',
          lastPart: 'afternoon',
          // Monday from midday, and Wednesday 6 January is Epiphany.
          workingDays: 3.5,
          comment: null,
          decisionNote: null,
          changedByMemberId: null,
          changedAt: null,
          createdAt: first?.createdAt.toISOString(),
        },
        {
          memberId: people.layla.id,
          type: 'vacation',
          status: 'rejected',
          firstDay: '2027-02-08',
          firstPart: 'morning',
          lastDay: '2027-02-12',
          lastPart: 'afternoon',
          workingDays: 5,
          comment: '=HYPERLINK("https://example.com")',
          decisionNote: 'Take the week after,\nplease',
          changedByMemberId: people.johan.id,
          changedAt: second?.decidedAt?.toISOString(),
          createdAt: second?.createdAt.toISOString(),
        },
      ],
    });
    const csv = fileOf(res, 'staff/leave.csv');
    expect(csv).toContain(`${people.omar.id},sick,approved,2027-01-04,afternoon,2027-01-08`);
    // A spreadsheet doesn't read the comment as a formula.
    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"")"`);
    expect(fileOf(res, 'README.txt')).toContain('staff/leave.json');
  });

  it('gives a person their own leave, and nothing of the leave they decided', async () => {
    await addLeave('johan', 'special', { comment: 'Flytt', by: 'astrid' });
    await addLeave('layla', 'sick', { by: 'johan' });
    await addLeave('omar', 'unpaid', { comment: 'Resa', by: 'johan' });
    const res = await exportOf({ scope: 'member', memberId: member.johan });
    const { leave } = JSON.parse(fileOf(res, 'staff/leave.json')) as { leave: object[] };
    expect(leave).toEqual([
      expect.objectContaining({
        memberId: people.johan.id,
        type: 'special',
        comment: 'Flytt',
        changedByMemberId: people.astrid.id,
      }),
    ]);
    for (const { data } of unzip(res.rawPayload).values()) {
      expect(data.toString('utf8')).not.toMatch(/Resa|sick/);
    }
  });

  it('gives the days added to a leave year: everyone’s to the company, their own to a person', async () => {
    const layla = await addAdjustment('layla', '2026-04-01', 7);
    const omar = await addAdjustment('omar', '2026-04-01', -4);
    const company = await exportOf({ scope: 'company' });
    const { adjustments } = JSON.parse(fileOf(company, 'staff/leave-adjustments.json')) as {
      adjustments: { memberId: string }[];
    };
    expect(adjustments).toHaveLength(2);
    expect(adjustments).toContainEqual({
      memberId: people.omar.id,
      yearStart: '2026-04-01',
      days: -2,
      updatedAt: omar.toISOString(),
    });
    const csv = fileOf(company, 'staff/leave-adjustments.csv');
    expect(csv).toContain('member_id,year_start,days,updated_at');
    expect(csv).toContain(`${people.layla.id},2026-04-01,3.5,${layla.toISOString()}`);

    const own = await exportOf({ scope: 'member', memberId: member.layla });
    expect(JSON.parse(fileOf(own, 'staff/leave-adjustments.json'))).toEqual({
      adjustments: [
        {
          memberId: people.layla.id,
          yearStart: '2026-04-01',
          days: 3.5,
          updatedAt: layla.toISOString(),
        },
      ],
    });
  });

  it('says so when a person has nothing saved yet', async () => {
    const res = await exportOf({ scope: 'member', memberId: member.omar });
    expect(JSON.parse(fileOf(res, 'staff/profile.json'))).toEqual({ profile: null, managerOf: 0 });
    expect(JSON.parse(fileOf(res, 'staff/leave.json'))).toEqual({ leave: [] });
    expect(JSON.parse(fileOf(res, 'staff/leave-adjustments.json'))).toEqual({ adjustments: [] });
  });
});

describe('deleting', () => {
  it('a person takes their work details, and their team needs a manager', async () => {
    await save('johan', { position: 'Projektledare', managerId: member.astrid });
    await save('layla', { position: 'Målare', managerId: member.johan });
    await save('omar', { managerId: member.astrid });
    const outcomes = [
      { table: 'staff_profiles', action: 'deleted', rows: 1 },
      { table: 'staff_profiles', action: 'anonymised', rows: 1 },
    ];
    const shown = await t.request('GET', `${api}/privacy/members/${member.johan}/erasure`, {
      cookies: [owner],
    });
    const { outcomes: planned } = shown.json<{ outcomes: { table: string }[] }>();
    expect(planned.filter((one) => one.table === 'staff_profiles')).toEqual(outcomes);

    const res = await t.request('POST', `${api}/privacy/members/${member.johan}/erase`, {
      cookies: [owner],
      payload: { email: people.johan.email },
    });
    expect(res.statusCode, res.body).toBe(200);
    const left = await t.db.select().from(staffProfiles).orderBy(staffProfiles.createdAt);
    expect(left.map((row) => [row.userId, row.position, row.managerUserId])).toEqual([
      [people.layla.id, 'Målare', null],
      [people.omar.id, null, people.astrid.id],
    ]);
    const list = await t.request('GET', `${api}/staff`, { cookies: [owner] });
    const { people: shownPeople } = list.json<StaffList>();
    expect(shownPeople.map((one) => one.name).sort()).toEqual([
      'Astrid Lindqvist',
      'Layla Haddad',
      'Omar Haddadi',
    ]);
    expect(shownPeople.find((one) => one.id === member.layla)?.manager).toBeNull();
  });

  it('a person takes their leave, and what they decided stays without their name', async () => {
    await save('layla', { managerId: member.johan });
    const own = await addLeave('johan', 'vacation', { by: 'johan' });
    const decided = await addLeave('layla', 'vacation', { by: 'johan', comment: 'Fjällen' });
    const other = await addLeave('omar', 'sick', { by: 'astrid' });
    const outcomes = [
      { table: 'leave_requests', action: 'deleted', rows: 1 },
      { table: 'leave_requests', action: 'anonymised', rows: 1 },
    ];
    const shown = await t.request('GET', `${api}/privacy/members/${member.johan}/erasure`, {
      cookies: [owner],
    });
    const { outcomes: planned } = shown.json<{ outcomes: { table: string }[] }>();
    expect(planned.filter((one) => one.table === 'leave_requests')).toEqual(outcomes);

    const before = [await leaveRow(decided), await leaveRow(other)];
    const res = await t.request('POST', `${api}/privacy/members/${member.johan}/erase`, {
      cookies: [owner],
      payload: { email: people.johan.email },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await leaveRow(own)).toBeUndefined();
    // Nothing else about the two changes, and the comment still opens.
    expect([await leaveRow(decided), await leaveRow(other)]).toEqual([
      { ...before[0], decidedBy: null },
      before[1],
    ]);
    const layla = await t.signIn(workspace, people.layla);
    const seen = await t.request('GET', `${api}/leave/${decided}`, { cookies: [layla] });
    expect(seen.json()).toMatchObject({ comment: 'Fjällen', changed: { by: null } });
  });

  it('a person takes the days added to their leave, and nobody else’s', async () => {
    await addAdjustment('johan', '2026-04-01', 6);
    await addAdjustment('johan', '2027-04-01', 2);
    await addAdjustment('layla', '2026-04-01', 4);
    const shown = await t.request('GET', `${api}/privacy/members/${member.johan}/erasure`, {
      cookies: [owner],
    });
    expect(shown.json<{ outcomes: object[] }>().outcomes).toContainEqual({
      table: 'leave_adjustments',
      action: 'deleted',
      rows: 2,
    });
    const res = await t.request('POST', `${api}/privacy/members/${member.johan}/erase`, {
      cookies: [owner],
      payload: { email: people.johan.email },
    });
    expect(res.statusCode, res.body).toBe(200);
    const left = await t.db.select().from(leaveAdjustments);
    expect(left.map((row) => row.userId)).toEqual([people.layla.id]);
  });

  it('the company takes everyone’s with it, and leaves the other company’s', async () => {
    await save('layla', { managerId: member.johan });
    await addLeave('layla', 'sick', { by: 'johan' });
    await addAdjustment('layla', '2026-04-01', 4);
    const at = new Date(t.clock.now);
    await seedDemoCompanies(t.db, at);
    const [bergmann] = await t.db
      .select()
      .from(companies)
      .where(eq(companies.slug, 'bergmann-haustechnik'));
    const scope = forCompany(t.db, bergmann?.id ?? '');
    const contacts = (ids: readonly string[]) => contactsInCompany(scope, t.db, ids);
    expect(await seedDemoProfiles(scope, contacts, 'bergmann-haustechnik', at)).toBe(4);
    const cipher = createFieldCipher(t.config.dataKey);
    const theirs = await seedDemoLeave(scope, cipher, contacts, 'bergmann-haustechnik', at);
    expect(theirs).toBe(demoLeave['bergmann-haustechnik']?.length);
    // Safe to run again.
    expect(await seedDemoLeave(scope, cipher, contacts, 'bergmann-haustechnik', at)).toBe(0);
    expect(await seedDemoAdjustments(scope, contacts, 'bergmann-haustechnik', at)).toBe(1);
    expect(await seedDemoAdjustments(scope, contacts, 'bergmann-haustechnik', at)).toBe(0);
    const res = await t.request('POST', `${api}/privacy/company/delete`, {
      cookies: [owner],
      payload: { workspace, exported: true },
    });
    expect(res.statusCode, res.body).toBe(204);
    const left = await t.db.select().from(staffProfiles);
    expect(left.map((row) => row.companyId)).toEqual(left.map(() => bergmann?.id));
    expect(left).toHaveLength(4);
    const leaveLeft = await t.db.select().from(leaveRequests);
    expect(leaveLeft.map((row) => row.companyId)).toEqual(leaveLeft.map(() => bergmann?.id));
    expect(leaveLeft).toHaveLength(theirs);
    const adjustmentsLeft = await t.db.select().from(leaveAdjustments);
    expect(adjustmentsLeft.map((row) => row.companyId)).toEqual([bergmann?.id]);
  });
});

describe('the demo leave', () => {
  it('has work in it on whatever day it’s seeded, and never overlaps the person’s own', () => {
    // Every day of 2027, and the years 24 to 26 December are Tuesday to Thursday or Friday to Sunday.
    const days = Array.from({ length: 365 }, (_, day) =>
      new Date(Date.UTC(2027, 0, 1 + day)).toISOString().slice(0, 10),
    ).concat(['2030-12-02', '2030-12-10', '2032-12-01', '2032-12-10']) as IsoDate[];
    for (const today of days) {
      for (const { slug, country } of demoCompanies) {
        const seeded = (demoLeave[slug] ?? []).map((leave) => ({
          leave,
          span: demoSpan(leave, today),
        }));
        for (const [index, { leave, span }] of seeded.entries()) {
          const { type, who } = leave;
          const context = { country, state: null, municipalDays: [], startDate: null };
          // Sick leave was reported on its first day, as the rules want.
          const problem =
            type === 'sick'
              ? leaveProblem({ type, ...span }, { ...context, today: span.firstDay })
              : leaveProblem({ type, ...span, comment: null }, { ...context, today });
          expect([today, who, problem]).toEqual([today, who, undefined]);
          const clash = seeded
            .slice(index + 1)
            .some((other) => other.leave.who === who && overlaps(other.span, span));
          expect([today, who, clash]).toEqual([today, who, false]);
        }
      }
    }
  });

  it('is by people who are there, with some waiting, some coming and someone ill', () => {
    for (const { slug, people: demoPeople } of demoCompanies) {
      const leave = demoLeave[slug] ?? [];
      const emails = demoPeople.map((one) => one.email);
      for (const { who } of leave) expect(emails).toContain(who);
      expect(leave.some((one) => one.status === 'pending')).toBe(true);
      expect(leave.some((one) => one.status === 'approved' && one.week > 0)).toBe(true);
      expect(leave.some((one) => one.type === 'sick')).toBe(true);
    }
  });
});

describe('the demo adjustments', () => {
  it('are for people who are there, in both companies', () => {
    for (const { slug, people: demoPeople } of demoCompanies) {
      const emails = demoPeople.map((one) => one.email);
      const adjusted = Object.keys(demoAdjustments[slug] ?? {});
      expect(adjusted.length).toBeGreaterThan(0);
      for (const email of adjusted) expect(emails).toContain(email);
    }
  });
});

describe('the demo work details', () => {
  it('cover every demo person, with a manager for everyone but the Owner', async () => {
    for (const { slug, people: demoPeople } of demoCompanies) {
      const profiles = demoProfiles[slug] ?? {};
      expect(Object.keys(profiles).sort()).toEqual(demoPeople.map((one) => one.email).sort());
      for (const { email, role } of demoPeople) {
        expect([email, profiles[email]?.manager !== undefined]).toEqual([email, role !== 'owner']);
      }
    }
    await t.reset();
    const at = new Date(t.clock.now);
    await seedDemoCompanies(t.db, at);
    for (const { id, slug } of await t.db.select().from(companies)) {
      const scope = forCompany(t.db, id);
      const contacts = (ids: readonly string[]) => contactsInCompany(scope, t.db, ids);
      expect(await seedDemoProfiles(scope, contacts, slug, at)).toBe(4);
      // Again changes nothing.
      expect(await seedDemoProfiles(scope, contacts, slug, at)).toBe(0);
      expect(await scope.count(staffProfiles)).toBe(4);
    }
  });
});
