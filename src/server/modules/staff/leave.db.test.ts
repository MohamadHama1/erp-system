// Leave requests and sick leave against the test database (SPEC-staff §4 to §6, §8, §9, §11, §14,
// T35): who decides whose (ADM-1), every change of status, allowed and refused, two people at once,
// what the bell says, what a colleague learns, and what the raw row and the logs hold (DB-3, LOG-2).
// The cross-company half is tests/tenancy.db.test.ts, export and deletion are in
// personal-data.db.test.ts, and retention is in src/server/jobs/. Everyone here is made up.
// It's always Monday 11 January 2027, ten in the morning in Stockholm.
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { and, eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import type { NotificationPage } from '../../../shared/notifications/types.ts';
import type {
  LeaveFormContext,
  LeaveDetail,
  LeavePage,
  LeaveSend,
  LeaveStatus,
} from '../../../shared/staff/leave.ts';
import {
  companies,
  companyProfiles,
  leaveRequests,
  memberships,
  notifications,
  sessions,
  staffProfiles,
  users,
} from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;
const now = Date.parse('2027-01-11T09:00:00.000Z');
const hour = 60 * 60_000;

/** Two Owners, two Managers and three Employees: Layla and Elin are Johan's team, Omar is Sara's. */
const cast = {
  astrid: ['Astrid Lindqvist', 'owner', null],
  bo: ['Bo Lindqvist', 'owner', null],
  johan: ['Johan Ek', 'manager', 'astrid'],
  sara: ['Sara Holm', 'manager', null],
  layla: ['Layla Haddad', 'employee', 'johan'],
  elin: ['Elin Sandberg', 'employee', 'johan'],
  omar: ['Omar Haddadi', 'employee', 'sara'],
} as const satisfies Record<string, readonly [string, SessionRole, string | null]>;
type Who = keyof typeof cast;
const everyone = Object.keys(cast) as Who[];

let t: IdentityApp;
let companyId: string;
const people = {} as Record<Who, Person>;
/** Membership IDs, which the routes use for people. */
const member = {} as Record<Who, string>;
const session = {} as Record<Who, string>;

/** Moves every session to the day these tests are set on. */
async function sessionsNow(at = now): Promise<void> {
  await t.db.update(sessions).set({
    createdAt: new Date(at - 60_000),
    lastSeenAt: new Date(at - 60_000),
    expiresAt: new Date(at + 8 * hour),
  });
}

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
  t.clock.now = now;
  await sessionsNow();
  await t.db.delete(notifications);
  await t.db.delete(leaveRequests);
  await t.db.delete(staffProfiles);
  await t.db.delete(companyProfiles);
  await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.id, companyId));
  for (const who of everyone) {
    const [, role, manager] = cast[who];
    await setMember(who, { role, status: 'active' });
    await setProfile(who, { managerUserId: manager === null ? null : people[manager].id });
  }
});

/** Changes a membership as the database has it, without ending the person's session. */
async function setMember(
  who: Who,
  change: { role?: SessionRole; status?: 'active' | 'disabled' },
): Promise<void> {
  await t.db.update(memberships).set(change).where(eq(memberships.id, member[who]));
}
async function setProfile(
  who: Who,
  change: Partial<typeof staffProfiles.$inferInsert>,
): Promise<void> {
  const mine = eq(staffProfiles.userId, people[who].id);
  if ((await t.db.$count(staffProfiles, mine)) > 0) {
    await t.db.update(staffProfiles).set(change).where(mine);
    return;
  }
  const at = new Date(now);
  await t.db.insert(staffProfiles).values({
    id: randomUUID(),
    companyId,
    userId: people[who].id,
    createdAt: at,
    updatedAt: at,
    ...change,
  });
}

const get = (path: string, who: Who) =>
  t.request('GET', `${api}/leave${path}`, { cookies: [session[who]] });
const post = (path: string, who: Who, payload: object) =>
  t.request('POST', `${api}/leave${path}`, { cookies: [session[who]], payload });

/** A week of work, Monday to Friday, four weeks from now. */
const week = {
  type: 'vacation',
  firstDay: '2027-02-08',
  firstPart: 'morning',
  lastDay: '2027-02-12',
  lastPart: 'afternoon',
  comment: null,
} as const satisfies LeaveSend;
const on = (firstDay: string, lastDay = firstDay) => ({ ...week, firstDay, lastDay });
const sick = (firstDay = '2027-01-11', lastDay = '2027-01-13') =>
  ({ type: 'sick', firstDay, lastDay }) as const;

async function send(who: Who, body: LeaveSend = week): Promise<LeaveDetail> {
  const res = await post('', who, body);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<LeaveDetail>();
}
async function changed(res: LightMyRequestResponse | Promise<LightMyRequestResponse>) {
  const answer = await res;
  expect(answer.statusCode, answer.body).toBe(200);
  return answer.json<LeaveDetail>();
}
const approve = (id: string, by: Who) => post(`/${id}/decision`, by, { decision: 'approved' });
const reject = (id: string, by: Who, note: string | null = null) =>
  post(`/${id}/decision`, by, { decision: 'rejected', note });
const cancel = (id: string, by: Who, status: LeaveStatus) => post(`/${id}/cancel`, by, { status });
const moveLastDay = (id: string, by: Who, from: string, to: string) =>
  post(`/${id}/last-day`, by, { from, to });
async function one(id: string, by: Who): Promise<LeaveDetail> {
  return changed(get(`/${id}`, by));
}
async function list(query: string, by: Who): Promise<LeavePage> {
  const res = await get(query, by);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<LeavePage>();
}
const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
async function rowOf(id: string) {
  const [row] = await t.db.select().from(leaveRequests).where(eq(leaveRequests.id, id));
  if (row === undefined) throw new Error('no such leave');
  return row;
}
/** Who was told what about a leave, with what's stored about it. */
async function told(type?: string) {
  const rows = await t.db.select().from(notifications);
  return rows
    .filter((row) => type === undefined || row.type === type)
    .map((row) => ({
      who: everyone.find((who) => people[who].id === row.userId),
      type: row.type,
      params: row.params,
      subjectId: row.subjectId,
    }));
}
const toldWho = async (type: string) => (await told(type)).map((row) => row.who).sort();

describe('asking for leave', () => {
  it('waits for the person’s manager, who is told', async () => {
    const leave = await send('layla', { ...week, comment: ' Skiing\r\nwith the kids ' });
    expect(leave).toEqual({
      id: leave.id,
      person: { id: member.layla, name: 'Layla Haddad' },
      mine: true,
      type: 'vacation',
      status: 'pending',
      firstDay: '2027-02-08',
      firstPart: 'morning',
      lastDay: '2027-02-12',
      lastPart: 'afternoon',
      halfDays: 10,
      comment: 'Skiing\nwith the kids',
      decisionNote: null,
      createdAt: new Date(now).toISOString(),
      changed: null,
      actions: ['cancel'],
      onVacation: 0,
      // 25 days a year, and none of them used yet.
      afterwards: [{ year: { start: '2026-04-01', end: '2027-03-31' }, left: 40, waiting: 0 }],
      alsoAway: null,
    });
    expect(await told()).toEqual([
      { who: 'johan', type: 'leave.sent', params: {}, subjectId: leave.id },
    ]);
    const seen = await one(leave.id, 'johan');
    expect(seen).toMatchObject({ mine: false, comment: leave.comment, actions: ['decide'] });
    expect(await rowOf(leave.id)).toMatchObject({ companyId, deleteOn: '2029-04-01' });
  });

  it('goes to every Owner while there’s no manager who can decide', async () => {
    await send('sara'); // a Manager without a manager of their own
    expect(await toldWho('leave.sent')).toEqual(['astrid', 'bo']);

    await t.db.delete(notifications);
    await setMember('johan', { status: 'disabled' });
    await send('layla');
    expect(await toldWho('leave.sent')).toEqual(['astrid', 'bo']);

    await t.db.delete(notifications);
    await setMember('astrid', { status: 'disabled' });
    await send('elin');
    expect(await toldWho('leave.sent')).toEqual(['bo']);
  });

  it('goes to a Manager’s own manager, who is an Owner', async () => {
    await send('johan');
    expect(await toldWho('leave.sent')).toEqual(['astrid']);
  });

  it('is approved at once for an Owner, with nobody to tell', async () => {
    const leave = await send('astrid');
    expect(leave).toMatchObject({ status: 'approved', changed: null, actions: ['cancel'] });
    expect(await told()).toEqual([]);
  });

  it.each([
    ['the last day before the first', on('2027-02-12', '2027-02-08'), 'lastDay', 'before-first'],
    ['only a weekend', on('2027-02-13', '2027-02-14'), 'firstDay', 'no-working-day'],
    ['a day before the job started', on('2026-08-31', '2026-09-04'), 'firstDay', 'before-start'],
    ['past the next leave year', on('2028-03-27', '2028-04-03'), 'lastDay', 'too-late'],
    ['500 years', on('2027-02-08', '2527-02-08'), 'lastDay', 'too-late'],
  ])('is refused for %s, and nothing is saved', async (_, body, field, code) => {
    await setProfile('layla', { startDate: '2026-09-01' });
    const res = await post('', 'layla', body);
    expect([res.statusCode, errorOf(res).fields]).toEqual([422, { [`body.${field}`]: code }]);
    expect(await t.db.$count(leaveRequests)).toBe(0);
    expect(await told()).toEqual([]);
  });

  it.each([
    ['someone else’s name', { ...week, userId: 'x' }],
    ['a status', { ...week, status: 'approved' }],
    ['a comment over 300 characters', { ...week, comment: 'a'.repeat(301) }],
    ['a reason for being ill', { ...sick(), reason: 'Flu' }],
    ['a comment on being ill', { ...sick(), comment: 'Flu' }],
  ])('is refused with %s', async (_, body) => {
    const res = await post('', 'layla', body);
    expect(res.statusCode).toBe(422);
    expect(res.body).not.toContain('Flu');
    expect(await t.db.$count(leaveRequests)).toBe(0);
  });

  it('is refused on days that already have leave waiting or approved', async () => {
    const first = await send('layla');
    for (const days of [
      on('2027-02-08'),
      on('2027-02-12', '2027-02-15'),
      on('2027-02-01', '2027-02-19'),
    ]) {
      const res = await post('', 'layla', days);
      expect([res.statusCode, errorOf(res).code]).toEqual([409, 'LEAVE_OVERLAPS']);
    }
    await changed(approve(first.id, 'johan'));
    expect((await post('', 'layla', week)).statusCode).toBe(409);
    // A colleague's leave is nobody else's, and a cancelled one is out of the way.
    await send('elin');
    await changed(cancel(first.id, 'layla', 'approved'));
    await send('layla');
  });

  it('fits a morning and an afternoon on the same day', async () => {
    await send('layla', { ...on('2027-02-08'), lastPart: 'morning' });
    expect((await post('', 'layla', on('2027-02-08'))).statusCode).toBe(409);
    const afternoon = await send('layla', { ...on('2027-02-08'), firstPart: 'afternoon' });
    expect(afternoon.halfDays).toBe(1);
  });

  it('gives the form the company’s day, state and country, their first day and who decides', async () => {
    await setProfile('layla', { startDate: '2024-03-01' });
    const swedish = await get('/new', 'layla');
    expect(swedish.headers['cache-control']).toBe('no-store');
    // The balances and the sick leave in it are tested in balance.db.test.ts.
    const { balances, sick, ...context } = swedish.json<LeaveFormContext>();
    expect([balances.length > 0, sick]).toEqual([true, []]);
    expect(context).toEqual({
      country: 'SE',
      state: null,
      municipalDays: [],
      startDate: '2024-03-01',
      today: '2027-01-11',
      manager: 'Johan Ek',
    });
    // Nobody in particular while it's up to the Owners: no manager, or one who can't decide.
    const managerNow = async (who: Who) =>
      (await get('/new', who)).json<LeaveFormContext>().manager;
    expect(await managerNow('johan')).toBe('Astrid Lindqvist');
    expect(await managerNow('sara')).toBeNull();
    expect(await managerNow('astrid')).toBeNull();
    await setMember('johan', { status: 'disabled' });
    expect(await managerNow('layla')).toBeNull();
  });

  it('counts with the holidays of a German company’s own state', async () => {
    await t.db.update(companies).set({ country: 'DE' }).where(eq(companies.id, companyId));
    // Fronleichnam 2027 is Thursday 27 May: a holiday in Nordrhein-Westfalen, not in Berlin.
    const days = on('2027-05-24', '2027-05-28');
    const unknown = await send('layla', days);
    const at = new Date(now);
    await t.db.insert(companyProfiles).values({
      id: randomUUID(),
      companyId,
      paymentTermsDays: 30,
      quoteNumbering: 'Q-{NNNN}',
      invoiceNumbering: '{YYYY}-{NNNN}',
      smallBusinessExempt: false,
      fSkatt: false,
      directors: [],
      state: 'NW',
      createdAt: at,
      updatedAt: at,
    });
    expect((await one(unknown.id, 'layla')).halfDays).toBe(unknown.halfDays - 2);
    expect((await get('/new', 'layla')).json<LeaveFormContext>().state).toBe('NW');
    expect((await rowOf(unknown.id)).deleteOn).toBe('2030-01-01');
  });
});

describe('deciding', () => {
  /** 200: decides it. 403: sees it, but it isn't theirs to decide. 404: it isn't there for them. */
  it.each([
    ['layla', { astrid: 200, bo: 200, johan: 200, sara: 404, layla: 403, elin: 403, omar: 403 }],
    ['omar', { astrid: 200, bo: 200, johan: 404, sara: 200, layla: 403, elin: 403, omar: 403 }],
    ['johan', { astrid: 200, bo: 200, johan: 403, sara: 404, layla: 403, elin: 403, omar: 403 }],
    ['sara', { astrid: 200, bo: 200, johan: 404, sara: 403, layla: 403, elin: 403, omar: 403 }],
  ] as const)('%s’s request, by everyone', async (who, expected) => {
    const answers: Partial<Record<Who, number>> = {};
    for (const by of everyone) {
      const leave = await send(who);
      const res = await approve(leave.id, by);
      answers[by] = res.statusCode;
      const { status } = await rowOf(leave.id);
      expect([by, status]).toEqual([by, res.statusCode === 200 ? 'approved' : 'pending']);
      await t.db.delete(leaveRequests);
    }
    expect(answers).toEqual(expected);
  });

  it('is never an Owner’s for another Owner’s leave, even one sent before they became one', async () => {
    const leave = await send('sara');
    await setMember('sara', { role: 'owner' });
    expect((await approve(leave.id, 'astrid')).statusCode).toBe(403);
    expect((await approve(leave.id, 'sara')).statusCode).toBe(403);
    // It doesn't wait on anyone's list either. Sara cancels it, and sends one that needs nobody.
    expect((await list('?view=team&status=pending', 'astrid')).total).toBe(0);
    await changed(cancel(leave.id, 'sara', 'pending'));
    expect((await send('sara')).status).toBe('approved');
  });

  it('approves: the person is told, and sees who and when', async () => {
    const leave = await send('layla');
    await t.db.delete(notifications);
    t.clock.now += 60_000;
    const approved = await changed(approve(leave.id, 'johan'));
    const at = new Date(t.clock.now).toISOString();
    expect(approved).toMatchObject({
      status: 'approved',
      changed: { by: 'Johan Ek', at },
      decisionNote: null,
      actions: ['cancel'],
    });
    expect(await told()).toEqual([
      { who: 'layla', type: 'leave.approved', params: {}, subjectId: leave.id },
    ]);
    expect((await one(leave.id, 'layla')).changed).toEqual({ by: 'Johan Ek', at });
  });

  it('rejects with a note only the person, their manager and the Owners read', async () => {
    const leave = await send('layla');
    await t.db.delete(notifications);
    const note = 'Stocktaking that week. The one after works.';
    const rejected = await changed(reject(leave.id, 'johan', note));
    expect(rejected).toMatchObject({ status: 'rejected', decisionNote: note, actions: [] });
    expect(await told()).toEqual([
      { who: 'layla', type: 'leave.rejected', params: {}, subjectId: leave.id },
    ]);
    expect((await one(leave.id, 'layla')).decisionNote).toBe(note);
    expect((await get(`/${leave.id}`, 'elin')).statusCode).toBe(404);
    expect((await get(`/${leave.id}`, 'sara')).statusCode).toBe(404);
  });

  it('happens once: a decided or cancelled request can’t be decided again', async () => {
    const leave = await send('layla');
    await changed(reject(leave.id, 'johan'));
    const again = await approve(leave.id, 'astrid');
    expect([again.statusCode, errorOf(again).code]).toEqual([409, 'CHANGED_MEANWHILE']);
    const other = await send('layla');
    await changed(cancel(other.id, 'layla', 'pending'));
    expect((await approve(other.id, 'johan')).statusCode).toBe(409);
    expect((await rowOf(other.id)).status).toBe('cancelled');
  });

  it('follows the person to a new manager, at once', async () => {
    const leave = await send('layla');
    await setProfile('layla', { managerUserId: people.sara.id });
    expect((await get(`/${leave.id}`, 'johan')).statusCode).toBe(404);
    expect((await approve(leave.id, 'johan')).statusCode).toBe(404);
    expect((await list('?view=team', 'johan')).total).toBe(0);
    await changed(approve(leave.id, 'sara'));
  });

  it('ends when the manager or the person changes role', async () => {
    const leave = await send('layla');
    await setMember('johan', { role: 'employee' });
    expect((await approve(leave.id, 'johan')).statusCode).toBe(403);
    expect((await get(`/${leave.id}`, 'johan')).statusCode).toBe(404);
    await setMember('johan', { role: 'manager' });
    // Layla is Johan's equal now: only an Owner decides for a Manager.
    await setMember('layla', { role: 'manager' });
    expect((await approve(leave.id, 'johan')).statusCode).toBe(404);
    await changed(approve(leave.id, 'bo'));
  });

  it('shows who else is away then: names and days, within reach, never why', async () => {
    const elin = await send('elin', on('2027-02-10', '2027-02-17'));
    await changed(approve(elin.id, 'johan'));
    // Ill on the vacation: still one absence.
    t.clock.now = Date.parse('2027-02-11T09:00:00.000Z');
    await sessionsNow(t.clock.now);
    await send('elin', sick('2027-02-11', '2027-02-18'));
    t.clock.now = now;
    await sessionsNow();
    const omar = await send('omar', on('2027-02-12'));
    await changed(approve(omar.id, 'sara'));
    await send('astrid', { ...on('2027-02-08'), lastPart: 'morning' });
    await send('bo', on('2027-02-09')); // the Owner who looks is left out
    const waiting = await send('layla', { ...week, firstPart: 'afternoon' });

    const elinAway = {
      name: 'Elin Sandberg',
      firstDay: '2027-02-10',
      firstPart: 'morning',
      lastDay: '2027-02-18',
      lastPart: 'afternoon',
    };
    // Johan's team only: Omar is Sara's.
    expect((await one(waiting.id, 'johan')).alsoAway).toEqual({ people: [elinAway], total: 1 });
    const forBo = await one(waiting.id, 'bo');
    expect(forBo.alsoAway?.people.map((person) => person.name)).toEqual([
      // Astrid is only away that morning, before Layla leaves.
      'Elin Sandberg',
      'Omar Haddadi',
    ]);
    expect(JSON.stringify(forBo.alsoAway)).not.toMatch(/sick|vacation|type/);
    // The person doesn't get it, and neither does anyone once it's decided.
    expect((await one(waiting.id, 'layla')).alsoAway).toBeNull();
    expect((await changed(approve(waiting.id, 'johan'))).alsoAway).toBeNull();
  });

  it('counts nobody as away before their leave is approved, or when it’s off', async () => {
    const off = await send('elin', on('2027-02-08'));
    await changed(reject(off.id, 'johan'));
    const taken = await send('elin', on('2027-02-09'));
    await changed(cancel(taken.id, 'elin', 'pending'));
    await send('elin', on('2027-02-10'));
    const waiting = await send('layla');
    expect((await one(waiting.id, 'johan')).alsoAway).toEqual({ people: [], total: 0 });
  });
});

describe('cancelling', () => {
  /** An approved leave of Layla's that starts on this day. */
  async function approved(firstDay: IsoDate): Promise<string> {
    const leave = await send('layla', on(firstDay, '2027-02-12'));
    await changed(approve(leave.id, 'johan'));
    await t.db.delete(notifications);
    return leave.id;
  }

  it('takes back a waiting request, and nobody is told', async () => {
    const leave = await send('layla');
    await t.db.delete(notifications);
    // The approver rejects it instead.
    expect((await cancel(leave.id, 'johan', 'pending')).statusCode).toBe(403);
    const after = await changed(cancel(leave.id, 'layla', 'pending'));
    expect(after).toMatchObject({ status: 'cancelled', actions: [] });
    expect(after.changed?.by).toBe('Layla Haddad');
    expect(await told()).toEqual([]);
    // It stays there for both of them.
    expect((await one(leave.id, 'johan')).status).toBe('cancelled');
  });

  it('is the person’s until it starts, and their approver hears of it', async () => {
    const tomorrow = await approved('2027-01-12');
    await changed(cancel(tomorrow, 'layla', 'approved'));
    expect(await told()).toEqual([
      { who: 'johan', type: 'leave.cancelled', params: { whose: 'theirs' }, subjectId: tomorrow },
    ]);
    for (const day of ['2027-01-11', '2027-01-04'] as const) {
      const started = await approved(day);
      expect((await one(started, 'layla')).actions).toEqual([]);
      expect((await cancel(started, 'layla', 'approved')).statusCode).toBe(403);
      expect((await rowOf(started)).status).toBe('approved');
      await t.db.delete(leaveRequests);
    }
  });

  it('is the approver’s any time, and the person hears of it', async () => {
    const started = await approved('2027-01-04');
    await changed(cancel(started, 'johan', 'approved'));
    expect(await told()).toEqual([
      { who: 'layla', type: 'leave.cancelled', params: { whose: 'yours' }, subjectId: started },
    ]);
  });

  it('is an Owner’s any time for their own, and never another Owner’s', async () => {
    const leave = await send('astrid', on('2027-01-04', '2027-01-08'));
    expect((await one(leave.id, 'bo')).actions).toEqual([]);
    expect((await cancel(leave.id, 'bo', 'approved')).statusCode).toBe(403);
    await changed(cancel(leave.id, 'astrid', 'approved'));
    expect(await told()).toEqual([]);
  });

  it('is refused when the status isn’t the one they saw', async () => {
    const leave = await send('layla');
    await changed(approve(leave.id, 'johan'));
    const res = await cancel(leave.id, 'layla', 'pending');
    expect([res.statusCode, errorOf(res).code]).toEqual([409, 'CHANGED_MEANWHILE']);
    for (const status of ['rejected', 'cancelled'] as const) {
      expect((await cancel(leave.id, 'layla', status)).statusCode).toBe(422);
    }
    expect((await rowOf(leave.id)).status).toBe('approved');
  });
});

describe('being ill', () => {
  it('is recorded at once, and the approver is told the same as for any other leave', async () => {
    const leave = await send('layla', sick());
    expect(leave).toMatchObject({
      type: 'sick',
      status: 'approved',
      firstPart: 'morning',
      lastPart: 'afternoon',
      halfDays: 6,
      comment: null,
      changed: null,
      actions: ['move-last-day'],
    });
    const vacation = await send('layla');
    const stored = await t.db.select().from(notifications);
    expect(stored).toHaveLength(2);
    // What's stored about the two differs in the IDs, and in nothing else.
    const shapes = stored.map(({ id, subjectId, ...rest }) => {
      expect([leave.id, vacation.id]).toContain(subjectId);
      expect(id).not.toBe(subjectId);
      return rest;
    });
    expect(shapes[0]).toEqual(shapes[1]);
    expect(await one(leave.id, 'johan')).toMatchObject({
      type: 'sick',
      actions: ['move-last-day', 'cancel'],
    });
  });

  it.each([
    ['14 days ago', '2026-12-28', 201],
    ['15 days ago', '2026-12-27', 422],
    ['tomorrow', '2027-01-12', 201],
    ['the day after tomorrow', '2027-01-13', 422],
  ])('is reported from %s: %s → %i', async (_, firstDay, status) => {
    expect((await post('', 'layla', sick(firstDay, '2027-01-15'))).statusCode).toBe(status);
  });

  it('goes by the day it is in Stockholm, not in UTC', async () => {
    t.clock.now = Date.parse('2027-01-11T23:30:00.000Z'); // half past midnight on the 12th there
    await sessionsNow(t.clock.now);
    expect((await get('/new', 'layla')).json<LeaveFormContext>().today).toBe('2027-01-12');
    await send('layla', sick('2027-01-13', '2027-01-13'));
  });

  it('can fall on vacation, and those days go back', async () => {
    const vacation = await send('layla', on('2027-01-11', '2027-01-22'));
    await changed(approve(vacation.id, 'johan'));
    const other = await send('layla', { ...on('2027-01-25'), type: 'unpaid' });
    await changed(approve(other.id, 'johan'));
    // Wednesday to Monday two weeks later: eight working days of vacation, one unpaid, one of work.
    const ill = await send('layla', sick('2027-01-12', '2027-01-26'));
    expect(ill).toMatchObject({ halfDays: 22, onVacation: 18 });
    expect((await one(ill.id, 'johan')).onVacation).toBe(18);
    expect((await one(vacation.id, 'layla')).onVacation).toBe(0);
    // Vacation that isn't approved, or was cancelled, has no days to give back.
    await changed(cancel(vacation.id, 'johan', 'approved'));
    expect((await one(ill.id, 'layla')).onVacation).toBe(0);
  });

  it('isn’t reported twice for the same days', async () => {
    await send('layla', sick());
    const res = await post('', 'layla', sick('2027-01-12', '2027-01-15'));
    expect([res.statusCode, errorOf(res).code]).toEqual([409, 'LEAVE_OVERLAPS']);
  });

  it.each(['layla', 'johan', 'astrid'] as const)('has its last day moved by %s', async (by) => {
    const leave = await send('layla', sick());
    t.clock.now += 60_000;
    const later = await changed(moveLastDay(leave.id, by, '2027-01-13', '2027-01-20'));
    expect(later).toMatchObject({ lastDay: '2027-01-20', halfDays: 16, status: 'approved' });
    expect(later.changed).toEqual({ by: cast[by][0], at: new Date(t.clock.now).toISOString() });
    // Back at work after one day.
    const earlier = await changed(moveLastDay(leave.id, by, '2027-01-20', '2027-01-11'));
    expect(earlier.halfDays).toBe(2);
  });

  it('is kept two years after the leave year its new last day is in', async () => {
    const leave = await send('layla', sick());
    expect((await rowOf(leave.id)).deleteOn).toBe('2029-04-01');
    await changed(moveLastDay(leave.id, 'layla', '2027-01-13', '2027-04-02'));
    expect((await rowOf(leave.id)).deleteOn).toBe('2030-04-01');
  });

  it('keeps its last day when the move doesn’t work', async () => {
    const leave = await send('layla', sick());
    const refused = async (by: Who, from: string, to: string) => {
      const res = await moveLastDay(leave.id, by, from, to);
      const { code, fields } = errorOf(res);
      return [res.statusCode, fields?.['body.to'] ?? fields?.['body.lastDay'] ?? code];
    };
    expect(await refused('layla', '2027-01-13', '2027-01-10')).toEqual([422, 'before-first']);
    expect(await refused('layla', '2027-01-13', '2028-04-01')).toEqual([422, 'too-late']);
    // Someone else had moved it first.
    expect(await refused('johan', '2027-01-15', '2027-01-14')).toEqual([409, 'CHANGED_MEANWHILE']);
    expect(await refused('sara', '2027-01-13', '2027-01-14')).toEqual([404, 'NOT_FOUND']);
    expect(await refused('elin', '2027-01-13', '2027-01-14')).toEqual([404, 'NOT_FOUND']);
    expect((await rowOf(leave.id)).lastDay).toBe('2027-01-13');

    // Into the next time they were ill.
    t.clock.now = Date.parse('2027-01-18T09:00:00.000Z');
    await sessionsNow(t.clock.now);
    await send('layla', sick('2027-01-18', '2027-01-19'));
    expect(await refused('layla', '2027-01-13', '2027-01-18')).toEqual([409, 'LEAVE_OVERLAPS']);
    await changed(moveLastDay(leave.id, 'layla', '2027-01-13', '2027-01-15'));
  });

  it('is the only leave whose last day moves', async () => {
    const leave = await send('layla');
    await changed(approve(leave.id, 'johan'));
    for (const by of ['layla', 'johan'] as const) {
      const res = await moveLastDay(leave.id, by, '2027-02-12', '2027-02-11');
      expect(res.statusCode).toBe(403);
    }
    const ill = await send('layla', sick());
    await changed(cancel(ill.id, 'johan', 'approved'));
    expect((await moveLastDay(ill.id, 'layla', '2027-01-13', '2027-01-14')).statusCode).toBe(409);
  });
});

describe('two people at once', () => {
  it('lets one of two overlapping requests in', async () => {
    const answers = await Promise.all([
      post('', 'layla', week),
      post('', 'layla', on('2027-02-12', '2027-02-16')),
      post('', 'layla', on('2027-02-01', '2027-02-08')),
    ]);
    expect(answers.map((res) => res.statusCode).filter((status) => status === 409).length).toBe(
      (await t.db.$count(leaveRequests)) === 2 ? 1 : 2,
    );
    const rows = await t.db.select().from(leaveRequests).orderBy(leaveRequests.firstDay);
    for (const [index, row] of rows.entries()) {
      const next = rows[index + 1];
      if (next !== undefined) expect(row.lastDay < next.firstDay).toBe(true);
    }
  });

  it('either approves a request or lets it be cancelled, never both', async () => {
    for (let round = 0; round < 5; round += 1) {
      const leave = await send('layla');
      const [approval, cancellation] = await Promise.all([
        approve(leave.id, 'johan'),
        cancel(leave.id, 'layla', 'pending'),
      ]);
      expect([approval.statusCode, cancellation.statusCode].sort()).toEqual([200, 409]);
      expect((await rowOf(leave.id)).status).toBe(
        approval.statusCode === 200 ? 'approved' : 'cancelled',
      );
      await t.db.delete(leaveRequests);
    }
  });

  it('waits for a deletion, then finds the person gone', async () => {
    const vera = await t.addPerson('Vera Falk', `vera-${randomUUID()}@nordvik-lund.example`);
    const id = await t.addMember(companyId, vera.id, 'employee');
    // Signed in on the real clock, then moved to the tests' own day like everyone else.
    t.clock.now = Date.now();
    const cookie = await t.signIn(workspace, vera);
    t.clock.now = now;
    await sessionsNow();
    const { running } = await t.db.transaction(async (tx) => {
      // As `privacy` deletes a person: the company's row first, then what's theirs.
      await tx.select().from(companies).where(eq(companies.id, companyId)).for('update');
      const running = t.request('POST', `${api}/leave`, { cookies: [cookie], payload: week });
      await wait(250); // it's past the session check, and waits for the company
      await tx.delete(memberships).where(eq(memberships.id, id));
      await tx.delete(users).where(eq(users.id, vera.id));
      return { running };
    });
    expect((await running).statusCode).toBe(404);
    expect(await t.db.$count(leaveRequests)).toBe(0);
  });
});

describe('a company that moves to the other country (SPEC-company §7)', () => {
  it('keeps leave as long as the new country’s leave year says (§10)', async () => {
    const ids = [
      (await send('layla', on('2026-02-02'))).id,
      (await send('layla', on('2027-02-08'))).id,
      (await send('omar', on('2027-05-03'))).id,
    ];
    const deletedOn = () => Promise.all(ids.map(async (id) => (await rowOf(id)).deleteOn));
    // Sweden's leave years end with March, and Germany's with December.
    const swedish = ['2028-04-01', '2029-04-01', '2030-04-01'];
    expect(await deletedOn()).toEqual(swedish);
    // The same leave in a company that stays where it is.
    const other = {
      ...(await rowOf(ids[0] ?? '')),
      id: randomUUID(),
      companyId: await t.addCompany('ljungby-maleri', 'Ljungby Måleri AB'),
    };
    await t.db.insert(leaveRequests).values(other);

    await t.reauthenticate(workspace, session.astrid, people.astrid);
    const moveTo = async (country: 'SE' | 'DE') => {
      const res = await t.request('PUT', `${api}/company/country`, {
        cookies: [session.astrid],
        payload: { country },
      });
      expect(res.statusCode, res.body).toBe(200);
    };
    await moveTo('DE');
    expect(await deletedOn()).toEqual(['2029-01-01', '2030-01-01', '2030-01-01']);
    expect((await rowOf(other.id)).deleteOn).toBe(swedish[0]);
    await moveTo('SE');
    expect(await deletedOn()).toEqual(swedish);
  });
});

describe('who sees what (§6)', () => {
  it('is the person, their manager and the Owners. For a colleague it isn’t there', async () => {
    const all = {
      vacation: await send('layla'),
      special: await send('layla', { ...on('2027-02-15'), type: 'special', comment: 'Moving' }),
      unpaid: await send('layla', { ...on('2027-02-16'), type: 'unpaid' }),
      sick: await send('layla', sick()),
    };
    for (const [type, { id }] of Object.entries(all)) {
      for (const by of ['layla', 'johan', 'astrid', 'bo'] as const) {
        const res = await get(`/${id}`, by);
        expect([by, res.statusCode, res.headers['cache-control']]).toEqual([by, 200, 'no-store']);
        expect(res.json<LeaveDetail>().type).toBe(type);
      }
      for (const by of ['elin', 'omar', 'sara'] as const) {
        const res = await get(`/${id}`, by);
        const missing = await get(`/${randomUUID()}`, by);
        expect([by, res.statusCode]).toEqual([by, 404]);
        // The same as for one that doesn't exist, apart from the request's own ID.
        const withoutId = (one: LightMyRequestResponse) =>
          one.body.replace(/"requestId":"[^"]+"/, '');
        expect(withoutId(res)).toBe(withoutId(missing));
      }
    }
  });

  it('lists their own, and for approvers the leave of those they decide for', async () => {
    for (const who of everyone) await send(who);
    const listed = async (query: string, by: Who) =>
      (await list(query, by)).items.map((item) => item.person.name).sort();
    const names = (...who: Who[]) => who.map((one) => cast[one][0]).sort();
    for (const who of everyone) expect(await listed('', who)).toEqual(names(who));
    expect(await listed('?view=team', 'johan')).toEqual(names('layla', 'elin'));
    expect(await listed('?view=team', 'sara')).toEqual(names('omar'));
    expect(await listed('?view=team', 'astrid')).toEqual(
      names('bo', 'johan', 'sara', 'layla', 'elin', 'omar'),
    );
    expect(await listed('?view=team&status=approved', 'astrid')).toEqual(names('bo'));
    expect(await listed(`?view=team&person=${member.omar}`, 'astrid')).toEqual(names('omar'));
    // Someone else's team, asked for by name, is as empty as someone who doesn't exist.
    expect(await listed(`?view=team&person=${member.omar}`, 'johan')).toEqual([]);
    expect(await listed(`?view=team&person=${randomUUID()}`, 'johan')).toEqual([]);
  });

  it('refuses the team’s list to an Employee, and logs it', async () => {
    const before = t.events('access_denied').length;
    const res = await get('?view=team', 'layla');
    expect([res.statusCode, errorOf(res).code]).toEqual([403, 'FORBIDDEN']);
    expect(t.events('access_denied')).toHaveLength(before + 1);
    expect(t.events('access_denied').at(-1)).toContain('leave:approve');
  });

  it('comes 20 at a time: what waits soonest first, the rest latest first', async () => {
    // Eleven working days in June, a morning and an afternoon each.
    const days = [1, 2, 3, 4, 7, 8, 9, 10, 11, 14, 15].map(
      (day) => `2027-06-${String(day).padStart(2, '0')}`,
    );
    for (const day of days) {
      await send('layla', { ...on(day), lastPart: 'morning' });
      await send('layla', { ...on(day), firstPart: 'afternoon' });
    }
    const daysOf = ({ items }: LeavePage) => items.map((item) => item.firstDay);
    const twice = days.flatMap((day) => [day, day]);

    const waiting = '?view=team&status=pending';
    const [soonest, last] = [
      await list(waiting, 'johan'),
      await list(`${waiting}&page=2`, 'johan'),
    ];
    expect([soonest.total, soonest.page, last.total, last.page]).toEqual([22, 1, 22, 2]);
    expect([daysOf(soonest), daysOf(last)]).toEqual([twice.slice(0, 20), twice.slice(20)]);

    const pages = [await list('', 'layla'), await list('?page=2', 'layla')];
    expect(pages.flatMap(daysOf)).toEqual([...twice].reverse());
    // Nothing is on both pages.
    const ids = pages.flatMap(({ items }) => items.map((item) => item.id));
    expect(new Set(ids).size).toBe(22);
    expect(await list('?page=3', 'layla')).toEqual({ items: [], total: 22, page: 3 });
  });

  it('takes no other page, view or person than there is', async () => {
    for (const query of ['?page=0', '?page=x', '?view=all', '?status=late', '?person=layla']) {
      expect([query, (await get(query, 'layla')).statusCode]).toEqual([query, 422]);
    }
  });

  it('names people as they’re called now, and “a former member” for someone deleted', async () => {
    const leave = await send('layla');
    await changed(approve(leave.id, 'johan'));
    await t.db.update(users).set({ name: 'Johan Ekman' }).where(eq(users.id, people.johan.id));
    expect((await one(leave.id, 'layla')).changed?.by).toBe('Johan Ekman');
    await t.db.update(users).set({ name: 'Johan Ek' }).where(eq(users.id, people.johan.id));
    await t.db
      .update(leaveRequests)
      .set({ decidedBy: null }) // as deleting Johan leaves it
      .where(eq(leaveRequests.id, leave.id));
    expect((await one(leave.id, 'layla')).changed).toMatchObject({ by: null });
  });
});

describe('the bell', () => {
  const bell = async (who: Who) => {
    const res = await t.request('GET', `${api}/notifications`, { cookies: [session[who]] });
    return res.json<NotificationPage>().items;
  };

  it('opens the leave for whoever may see it, and says who, never what', async () => {
    // Not today, whose date is also when they were told.
    const ill = await send('layla', sick('2027-01-12', '2027-01-13'));
    const [line] = await bell('johan');
    expect(line).toMatchObject({
      type: 'leave.sent',
      params: {},
      actor: { name: 'Layla Haddad' },
      subject: { label: 'Layla Haddad', path: `/staff/leave/${ill.id}` },
    });
    expect(JSON.stringify(line)).not.toMatch(/sick|2027-01-1[23]/);
  });

  it('says it’s no longer available once it’s someone else’s to see', async () => {
    const leave = await send('layla');
    await setProfile('layla', { managerUserId: people.sara.id });
    expect((await bell('johan'))[0]).toMatchObject({ subject: 'gone', params: {}, actor: null });
    await changed(approve(leave.id, 'sara'));
    expect((await bell('layla'))[0]).toMatchObject({
      type: 'leave.approved',
      subject: { path: `/staff/leave/${leave.id}` },
    });
  });
});

describe('what’s stored and logged', () => {
  it('has the type, the comment and the note as ciphertext, every type as long as the next', async () => {
    const special = await send('layla', { ...week, type: 'special', comment: 'Hemlig kommentar' });
    await changed(reject(special.id, 'johan', 'Hemlig anteckning'));
    await send('layla');
    await send('layla', { ...on('2027-02-16'), type: 'unpaid' });
    await send('layla', sick());
    const rows = await t.db.select().from(leaveRequests);
    expect(new Set(rows.map((row) => row.type.length)).size).toBe(1);
    expect(new Set(rows.map((row) => row.type)).size).toBe(4);
    const raw = JSON.stringify(rows);
    expect(raw).not.toMatch(/Hemlig|sick|vacation|special|unpaid/);
    for (const row of rows) expect(row.type).toMatch(/^v1:/);
    const rejected = rows.find((row) => row.id === special.id);
    expect(rejected?.comment).toMatch(/^v1:/);
    expect(rejected?.decisionNote).toMatch(/^v1:/);
  });

  it('doesn’t open a type moved from someone else’s leave', async () => {
    const ill = await send('elin', sick());
    const leave = await send('layla');
    const { type } = await rowOf(ill.id);
    await t.db.update(leaveRequests).set({ type }).where(eq(leaveRequests.id, leave.id));
    const res = await get(`/${leave.id}`, 'layla');
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toMatch(/sick/);
  });

  it('says nothing about anyone’s leave in the logs or the errors (LOG-2)', async () => {
    const start = t.logText().length;
    const ill = await send('layla', sick());
    await changed(moveLastDay(ill.id, 'johan', '2027-01-13', '2027-01-14'));
    const leave = await send('layla', { ...week, type: 'special', comment: 'Hemlig kommentar' });
    await changed(reject(leave.id, 'johan', 'Hemlig anteckning'));
    const refused = [
      await post('', 'layla', { ...sick(), comment: 'Hemlig sjukdom' }),
      await post('', 'layla', sick('2027-01-12', '2027-01-13')),
      await post('', 'layla', { ...week, comment: 'Hemlig'.repeat(100) }),
    ];
    const text = t.logText().slice(start) + refused.map((res) => res.body).join('\n');
    expect(refused.map((res) => res.statusCode)).toEqual([422, 409, 422]);
    expect(text).toContain('/leave');
    expect(text).not.toMatch(/Hemlig|sick|vacation|special|2027-01-1[1-4]|2027-02-0/);
  });

  it('takes no change from another site, without the CSRF token (SES-3)', async () => {
    const leave = await send('layla');
    for (const [url, payload, who] of [
      [`${api}/leave`, on('2027-03-01'), 'layla'],
      [`${api}/leave/${leave.id}/decision`, { decision: 'approved' }, 'johan'],
      [`${api}/leave/${leave.id}/cancel`, { status: 'pending' }, 'layla'],
      [`${api}/leave/${leave.id}/last-day`, { from: '2027-02-12', to: '2027-02-11' }, 'layla'],
    ] as const) {
      const res = await t.app.inject({
        method: 'POST',
        url,
        payload,
        headers: { cookie: session[who], origin: 'https://elsewhere.example' },
      });
      expect([url, res.statusCode]).toEqual([url, 403]);
    }
    const mine = and(
      eq(leaveRequests.userId, people.layla.id),
      eq(leaveRequests.status, 'pending'),
    );
    expect(await t.db.$count(leaveRequests, mine)).toBe(1);
  });
});
