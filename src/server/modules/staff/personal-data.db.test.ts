// Exporting and deleting people's work details against the test database (SPEC-staff §10,
// SPEC-privacy §5 and §6, T34): what the files hold, that a person's own export has no colleague in
// it, what happens to the profiles of the people they were the manager of, and the demo data.
// Everyone here is made up.
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import type { StaffList, StaffProfile, StaffProfileSave } from '../../../shared/staff/profile.ts';
import { companies, staffProfiles } from '../../db/schema/index.ts';
import { contactsInCompany } from '../identity/members.ts';
import { forCompany } from '../identity/scope.ts';
import { demoCompanies, seedDemoCompanies } from '../identity/seed.ts';
import { demoProfiles, seedDemoProfiles } from './seed.ts';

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

  it('says so when a person has nothing saved yet', async () => {
    const res = await exportOf({ scope: 'member', memberId: member.omar });
    expect(JSON.parse(fileOf(res, 'staff/profile.json'))).toEqual({ profile: null, managerOf: 0 });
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

  it('the company takes everyone’s with it, and leaves the other company’s', async () => {
    await save('layla', { managerId: member.johan });
    const at = new Date(t.clock.now);
    await seedDemoCompanies(t.db, at);
    const [bergmann] = await t.db
      .select()
      .from(companies)
      .where(eq(companies.slug, 'bergmann-haustechnik'));
    const scope = forCompany(t.db, bergmann?.id ?? '');
    const contacts = (ids: readonly string[]) => contactsInCompany(scope, t.db, ids);
    expect(await seedDemoProfiles(scope, contacts, 'bergmann-haustechnik', at)).toBe(4);
    const res = await t.request('POST', `${api}/privacy/company/delete`, {
      cookies: [owner],
      payload: { workspace, exported: true },
    });
    expect(res.statusCode, res.body).toBe(204);
    const left = await t.db.select().from(staffProfiles);
    expect(left.map((row) => row.companyId)).toEqual(left.map(() => bergmann?.id));
    expect(left).toHaveLength(4);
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
