// The leave balance against the test database (SPEC-staff §4, §6, §7, §9, §11, §14, T36): what's left
// after each kind of leave, who sees it (ADM-1), the leave years, an Owner's adjustment, two Owners
// at once, what's told before a vacation is approved, and town-only holidays. The sums themselves
// are checked by hand in src/shared/staff/balance.test.ts, and the cross-company half is
// tests/tenancy.db.test.ts. Everyone here is made up.
// It's always Monday 11 January 2027, ten in the morning in Stockholm.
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
import { yearNumber, type StaffMember } from '../../../shared/staff/balance.ts';
import type { LeaveDetail, LeaveFormContext, LeaveSend } from '../../../shared/staff/leave.ts';
import {
  companies,
  companyProfiles,
  leaveAdjustments,
  leaveRequests,
  memberships,
  sessions,
  staffProfiles,
  users,
} from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;
const now = Date.parse('2027-01-11T09:00:00.000Z');
const hour = 60 * 60_000;

/** Layla is Johan's team, Omar is Sara's. */
const cast = {
  astrid: ['Astrid Lindqvist', 'owner', null],
  bo: ['Bo Lindqvist', 'owner', null],
  johan: ['Johan Ek', 'manager', 'astrid'],
  sara: ['Sara Holm', 'manager', 'astrid'],
  layla: ['Layla Haddad', 'employee', 'johan'],
  omar: ['Omar Haddadi', 'employee', 'sara'],
} as const satisfies Record<string, readonly [string, SessionRole, string | null]>;
type Who = keyof typeof cast;
const everyone = Object.keys(cast) as Who[];

let t: IdentityApp;
let companyId: string;
const people = {} as Record<Who, Person>;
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
  t.clock.now = now;
  await t.db.update(sessions).set({
    createdAt: new Date(now - 60_000),
    lastSeenAt: new Date(now - 60_000),
    expiresAt: new Date(now + 8 * hour),
  });
  for (const table of [leaveRequests, leaveAdjustments, staffProfiles, companyProfiles]) {
    await t.db.delete(table);
  }
  await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.id, companyId));
  const at = new Date(now);
  await t.db.insert(staffProfiles).values(
    everyone.map((who) => {
      const manager = cast[who][2];
      return {
        id: randomUUID(),
        companyId,
        userId: people[who].id,
        managerUserId: manager === null ? null : people[manager].id,
        createdAt: at,
        updatedAt: at,
      };
    }),
  );
});

const setProfile = (who: Who, change: Partial<typeof staffProfiles.$inferInsert>) =>
  t.db.update(staffProfiles).set(change).where(eq(staffProfiles.userId, people[who].id));

/** Moves the company to Germany, to a state and with the town-only days it switched on. */
async function inGermany(
  settings: Pick<typeof companyProfiles.$inferInsert, 'state' | 'municipalDays'> = {},
): Promise<void> {
  await t.db.update(companies).set({ country: 'DE' }).where(eq(companies.id, companyId));
  const at = new Date(now);
  await t.db.insert(companyProfiles).values({
    id: randomUUID(),
    companyId,
    paymentTermsDays: 30,
    quoteNumbering: 'Q-{0001}',
    invoiceNumbering: 'I-{0001}',
    smallBusinessExempt: false,
    fSkatt: false,
    directors: [],
    createdAt: at,
    updatedAt: at,
    ...settings,
  });
}

const read = (who: Who, by: Who, query = '') =>
  t.request('GET', `${api}/staff/${member[who]}${query}`, { cookies: [session[by]] });
const adjust = (who: Who, body: object, by: Who = 'astrid') =>
  t.request('PUT', `${api}/staff/${member[who]}/adjustment`, {
    cookies: [session[by]],
    payload: body,
  });

async function ok<T>(answer: LightMyRequestResponse | Promise<LightMyRequestResponse>): Promise<T> {
  const res = await answer;
  expect([200, 201], res.body).toContain(res.statusCode);
  return res.json<T>();
}
const balanceOf = async (who: Who, by: Who = who, query = '') =>
  (await ok<StaffMember>(read(who, by, query))).balance;
const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;

const vacation = (firstDay: string, lastDay: string): LeaveSend => ({
  type: 'vacation',
  firstDay,
  firstPart: 'morning',
  lastDay,
  lastPart: 'afternoon',
  comment: null,
});
const send = (who: Who, body: LeaveSend) =>
  ok<LeaveDetail>(t.request('POST', `${api}/leave`, { cookies: [session[who]], payload: body }));
const act = (id: string, path: string, by: Who, payload: object) =>
  ok<LeaveDetail>(
    t.request('POST', `${api}/leave/${id}/${path}`, { cookies: [session[by]], payload }),
  );
const approve = (id: string, by: Who = 'johan') =>
  act(id, 'decision', by, { decision: 'approved' });
const leaveOf = (id: string, by: Who) =>
  ok<LeaveDetail>(t.request('GET', `${api}/leave/${id}`, { cookies: [session[by]] }));
const formOf = (who: Who) =>
  ok<LeaveFormContext>(t.request('GET', `${api}/leave/new`, { cookies: [session[who]] }));
const adjustments = () => t.db.select().from(leaveAdjustments);

/** Two weeks from today: ten working days, twenty halves. */
const twoWeeks = vacation('2027-01-11', '2027-01-22');

describe('the balance', () => {
  it('starts with the country’s least leave, for the leave year it is now', async () => {
    const res = await read('layla', 'layla');
    expect(res.headers['cache-control']).toBe('no-store');
    const { balance, name } = await ok<StaffMember>(res);
    expect(name).toBe('Layla Haddad');
    expect(balance).toEqual({
      year: { start: '2026-04-01', end: '2027-03-31' },
      entitled: 50,
      adjustment: 0,
      approved: 0,
      pending: 0,
      left: 50,
      leftBefore: 50,
      years: [2024, 2025, 2026, 2027].map((year) => ({
        start: `${year}-04-01`,
        end: `${year + 1}-03-31`,
      })),
    });
  });

  it('changes when a vacation is approved, and back when it’s cancelled', async () => {
    const { id } = await send('layla', twoWeeks);
    expect(await balanceOf('layla')).toMatchObject({ approved: 0, pending: 20, left: 50 });
    await approve(id);
    expect(await balanceOf('layla')).toMatchObject({ approved: 20, pending: 0, left: 30 });
    await act(id, 'cancel', 'johan', { status: 'approved' });
    expect(await balanceOf('layla')).toMatchObject({ approved: 0, pending: 0, left: 50 });
  });

  it('counts nobody else’s leave, on the page and on the form', async () => {
    await approve((await send('omar', twoWeeks)).id, 'sara');
    await send('johan', vacation('2027-02-01', '2027-02-05'));
    await send('omar', { type: 'sick', firstDay: '2027-01-11', lastDay: '2027-01-12' });
    expect(await balanceOf('omar')).toMatchObject({ approved: 16, left: 34 });
    expect(await balanceOf('layla')).toMatchObject({ approved: 0, pending: 0, left: 50 });
    const form = await formOf('layla');
    expect(form.balances.map(({ left, pending }) => [left, pending])).toEqual(
      form.balances.map(() => [50, 0]),
    );
    expect(form.sick).toEqual([]);
  });

  it('doesn’t change with special or unpaid leave, or when a vacation is rejected', async () => {
    for (const type of ['special', 'unpaid'] as const) {
      const other = { ...vacation('2027-02-01', '2027-02-05'), type } as LeaveSend;
      const { id } = await send('layla', other);
      expect((await approve(id)).status).toBe('approved');
      await act(id, 'cancel', 'johan', { status: 'approved' });
      const again = await send('layla', other);
      await approve(again.id);
      expect(await balanceOf('layla')).toMatchObject({ approved: 0, pending: 0, left: 50 });
      await t.db.delete(leaveRequests);
    }
    const { id } = await send('layla', twoWeeks);
    await act(id, 'decision', 'johan', { decision: 'rejected', note: null });
    expect(await balanceOf('layla')).toMatchObject({ approved: 0, pending: 0, left: 50 });
  });

  it('gives back the days someone was ill on vacation, for as long as the report stands', async () => {
    await approve((await send('layla', twoWeeks)).id);
    const ill = await send('layla', {
      type: 'sick',
      firstDay: '2027-01-11',
      lastDay: '2027-01-13',
    });
    expect(await balanceOf('layla')).toMatchObject({ approved: 14, left: 36 });
    await act(ill.id, 'last-day', 'layla', { from: '2027-01-13', to: '2027-01-12' });
    expect(await balanceOf('layla')).toMatchObject({ approved: 16, left: 34 });
    // Without the certificate German law asks for, the approver cancels the report.
    await act(ill.id, 'cancel', 'johan', { status: 'approved' });
    expect(await balanceOf('layla')).toMatchObject({ approved: 20, left: 30 });
  });

  it('gives less in the year the job starts, and leaves out the years before it', async () => {
    await setProfile('layla', { startDate: '2026-09-01', leaveHalfDays: 56 });
    const first = await balanceOf('layla');
    expect(first).toMatchObject({ entitled: 10, left: 10, leftBefore: null });
    expect(first.years.map(yearNumber)).toEqual([2026, 2027]);
    expect(await balanceOf('layla', 'layla', '?year=2027')).toMatchObject({
      entitled: 56,
      leftBefore: 10,
    });
  });

  it('shows another leave year, with what was left before it', async () => {
    // Across the end of March 2027: Good Friday and Easter Monday are off, so 6 days and 7.
    await approve((await send('layla', vacation('2027-03-22', '2027-04-09'))).id);
    expect(await balanceOf('layla')).toMatchObject({ approved: 12, left: 38 });
    expect(await balanceOf('layla', 'johan', '?year=2027')).toMatchObject({
      year: { start: '2027-04-01', end: '2028-03-31' },
      approved: 14,
      left: 36,
      leftBefore: 38,
    });
    // The leave of the year before the oldest one isn't kept any more.
    expect((await balanceOf('layla', 'layla', '?year=2024')).leftBefore).toBeNull();
  });

  it.each([
    ['?year=2023', 'no-such-year'],
    ['?year=2028', 'no-such-year'],
    ['?year=0001', 'no-such-year'],
    ['?year=27', 'invalid_format'],
    ['?year=2026&year=2027', 'invalid_type'],
  ])('refuses %s', async (query, code) => {
    const res = await read('layla', 'layla', query);
    expect(res.statusCode).toBe(422);
    expect(errorOf(res).fields).toEqual({ 'querystring.year': code });
  });

  it('is only for the person, their manager and the Owners, and isn’t in the list', async () => {
    const seen: Partial<Record<Who, number>> = {};
    for (const by of everyone) seen[by] = (await read('layla', by)).statusCode;
    expect(seen).toEqual({ astrid: 200, bo: 200, johan: 200, layla: 200, sara: 404, omar: 404 });
    // Out of reach, a year that isn't there gives nothing away either.
    expect((await read('layla', 'omar', '?year=2019')).statusCode).toBe(404);
    const list = await t.request('GET', `${api}/staff`, { cookies: [session.astrid] });
    expect(list.body).not.toContain('balance');
  });
});

describe('town-only holidays', () => {
  // Fronleichnam 2027 is Thursday 27 May: in some of Sachsen's towns, and everywhere in NRW.
  const days = vacation('2027-05-24', '2027-05-28');

  it('count once the company has switched them on', async () => {
    await inGermany({ state: 'SN' });
    await approve((await send('layla', days)).id);
    // Monday 24 May isn't a holiday in 2027: Whit Monday is 17 May.
    expect(await balanceOf('layla')).toMatchObject({ approved: 10, left: 30 });
    await t.db.update(companyProfiles).set({ municipalDays: ['corpus-christi'] });
    expect(await balanceOf('layla')).toMatchObject({ approved: 8, left: 32 });
    expect(await formOf('layla')).toMatchObject({
      state: 'SN',
      municipalDays: ['corpus-christi'],
    });
  });

  it('count for nothing in a state that doesn’t have them', async () => {
    await inGermany({ state: 'BE', municipalDays: ['corpus-christi'] });
    await approve((await send('layla', days)).id);
    expect(await balanceOf('layla')).toMatchObject({ approved: 10 });
  });
});

describe('the adjustment', () => {
  it('is an Owner’s, for anyone and themselves', async () => {
    const saved = await ok<StaffMember>(adjust('layla', { year: 2026, from: 0, to: 6 }));
    expect(saved).toMatchObject({
      id: member.layla,
      balance: { year: { start: '2026-04-01' }, adjustment: 6, left: 56 },
    });
    expect(await balanceOf('layla')).toMatchObject({ adjustment: 6, left: 56 });
    // Only that person and that year.
    expect(await balanceOf('omar')).toMatchObject({ adjustment: 0 });
    expect(await balanceOf('layla', 'layla', '?year=2027')).toMatchObject({
      adjustment: 0,
      leftBefore: 56,
    });
    expect((await adjust('astrid', { year: 2026, from: 0, to: -4 })).statusCode).toBe(200);
    expect(await balanceOf('astrid')).toMatchObject({ adjustment: -4, left: 46 });
  });

  it('is changed in place, and gone when it’s set to nothing', async () => {
    await ok(adjust('layla', { year: 2026, from: 0, to: 6 }));
    await ok(adjust('layla', { year: 2027, from: 0, to: 1 }));
    await ok(adjust('layla', { year: 2026, from: 6, to: -5 }));
    const rows = await adjustments();
    expect(rows.map(({ yearStart, halfDays }) => [yearStart, halfDays]).sort()).toEqual([
      ['2026-04-01', -5],
      ['2027-04-01', 1],
    ]);
    const { balance } = await ok<StaffMember>(adjust('layla', { year: 2026, from: -5, to: 0 }));
    expect(balance).toMatchObject({ adjustment: 0, left: 50 });
    expect(await adjustments()).toHaveLength(1);
  });

  it('is refused for Managers and Employees, their own too', async () => {
    for (const [who, by] of [
      ['layla', 'johan'],
      ['johan', 'johan'],
      ['layla', 'layla'],
      ['omar', 'layla'],
    ] as const) {
      expect((await adjust(who, { year: 2026, from: 0, to: 6 }, by)).statusCode).toBe(403);
    }
    expect(await adjustments()).toEqual([]);
  });

  it.each([
    ['too much', { to: 121 }, { 'body.to': 'too_big' }],
    ['too little', { to: -121 }, { 'body.to': 'too_small' }],
    ['a part of a half day', { to: 1.5 }, { 'body.to': 'invalid_type' }],
    ['a number in words', { to: '6' }, { 'body.to': 'invalid_type' }],
    ['a leave year that isn’t kept', { year: 2023 }, { 'body.year': 'no-such-year' }],
    ['a leave year too far ahead', { year: 2028 }, { 'body.year': 'no-such-year' }],
    ['one more field', { userId: 'x' }, { body: 'unrecognized_keys' }],
  ])('refuses %s, and saves nothing', async (_, wrong, fields) => {
    const res = await adjust('layla', { year: 2026, from: 0, to: 6, ...wrong });
    expect(res.statusCode).toBe(422);
    expect(errorOf(res).fields).toEqual(fields);
    expect(await adjustments()).toEqual([]);
  });

  it('is refused for a leave year before the job started', async () => {
    await setProfile('layla', { startDate: '2026-09-01' });
    const res = await adjust('layla', { year: 2025, from: 0, to: 6 });
    expect(errorOf(res).fields).toEqual({ 'body.year': 'no-such-year' });
  });

  it('is 404 for someone who isn’t there', async () => {
    const res = await t.request('PUT', `${api}/staff/${randomUUID()}/adjustment`, {
      cookies: [session.astrid],
      payload: { year: 2026, from: 0, to: 6 },
    });
    expect(res.statusCode).toBe(404);
  });

  it('is 409 when it has changed since, and the first one stays', async () => {
    await ok(adjust('layla', { year: 2026, from: 0, to: 6 }));
    const res = await adjust('layla', { year: 2026, from: 0, to: 2 }, 'bo');
    expect(res.statusCode).toBe(409);
    expect(errorOf(res).code).toBe('CHANGED_MEANWHILE');
    expect(await balanceOf('layla')).toMatchObject({ adjustment: 6 });
  });

  it('takes turns when two Owners save at once', async () => {
    const both = await Promise.all([
      adjust('layla', { year: 2026, from: 0, to: 6 }, 'astrid'),
      adjust('layla', { year: 2026, from: 0, to: 2 }, 'bo'),
    ]);
    expect(both.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    expect(await adjustments()).toHaveLength(1);
  });

  it('waits for a deletion, then finds the person gone', async () => {
    const vera = await t.addPerson('Vera Falk', `vera-${randomUUID()}@nordvik-lund.example`);
    const id = await t.addMember(companyId, vera.id, 'employee');
    const { running } = await t.db.transaction(async (tx) => {
      // As `privacy` deletes a person: the company's row first, then what's theirs.
      await tx.select().from(companies).where(eq(companies.id, companyId)).for('update');
      const running = t.request('PUT', `${api}/staff/${id}/adjustment`, {
        cookies: [session.astrid],
        payload: { year: 2026, from: 0, to: 6 },
      });
      await wait(250); // it's past the session check, and waits for the company
      await tx.delete(memberships).where(eq(memberships.id, id));
      await tx.delete(users).where(eq(users.id, vera.id));
      return { running };
    });
    expect((await running).statusCode).toBe(404);
    expect(await adjustments()).toEqual([]);
  });

  it('is in the security log by the name of its field, without the number (LOG-1, LOG-2)', async () => {
    const events = await t.storedDuring('staff_profile_updated', async () => {
      await ok(adjust('layla', { year: 2026, from: 0, to: 113 }));
      // Saved as it was: nothing happened.
      await ok(adjust('layla', { year: 2026, from: 113, to: 113 }));
    });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).toContain('leaveAdjustment');
    expect(JSON.stringify(events)).toContain(people.layla.id);
    expect(JSON.stringify(events[0]?.details)).not.toContain('113');
  });

  it('belongs to its own leave year, so another country’s doesn’t use it', async () => {
    await ok(adjust('layla', { year: 2026, from: 0, to: 6 }));
    await inGermany();
    expect(await balanceOf('layla', 'layla', '?year=2026')).toMatchObject({
      year: { start: '2026-01-01' },
      adjustment: 0,
    });
  });
});

describe('before a vacation is approved (§4)', () => {
  it('the form has every balance, and the sick leave that gives days back', async () => {
    await approve((await send('layla', twoWeeks)).id);
    await send('layla', { type: 'sick', firstDay: '2027-01-11', lastDay: '2027-01-11' });
    const form = await formOf('layla');
    expect(form.balances.map((one) => [yearNumber(one.year), one.left])).toEqual([
      [2024, 50],
      [2025, 50],
      [2026, 32],
      [2027, 50],
    ]);
    expect(form.sick).toEqual([
      {
        firstDay: '2027-01-11',
        firstPart: 'morning',
        lastDay: '2027-01-11',
        lastPart: 'afternoon',
      },
    ]);
  });

  it('the person and the approver see what’s left after it, also when it’s too little', async () => {
    await setProfile('layla', { startDate: '2026-10-01' }); // 5 days this leave year
    const waiting = await send('layla', vacation('2027-02-01', '2027-02-02'));
    const { id } = await send('layla', twoWeeks);
    const expected = [{ year: { start: '2026-04-01', end: '2027-03-31' }, left: -10, waiting: 4 }];
    for (const by of ['layla', 'johan', 'astrid'] as const) {
      expect((await leaveOf(id, by)).afterwards).toEqual(expected);
    }
    // Not enough is a warning: it can still be approved. Then the balance itself says so.
    expect((await approve(id)).afterwards).toBeNull();
    expect((await balanceOf('layla')).left).toBe(-10);
    expect((await leaveOf(waiting.id, 'johan')).afterwards).toMatchObject([
      { left: -14, waiting: 0 },
    ]);
  });

  it('says nothing about other types of leave', async () => {
    const special = await send('layla', {
      ...vacation('2027-02-01', '2027-02-02'),
      type: 'special',
    } as LeaveSend);
    expect(special.afterwards).toBeNull();
  });
});
