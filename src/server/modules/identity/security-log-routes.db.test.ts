// The Owner's security log route (SPEC-identity §11, "T24: design", part 2): their company's events,
// newest first, 50 at a time, filtered by person, event and time, each showing only its allowed
// details. Who may read it is the ADM sweep's job (tests/access.db.test.ts), and that another
// company's events never show is the TEN-1 sweep's (tests/tenancy.db.test.ts).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { SecurityLogPage } from '../../../shared/identity/security-log.ts';
import { securityEvents } from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const url = `/api/c/${workspace}/security-log`;

let t: IdentityApp;
let a: string;
let b: string;
let owner: Person;
let employee: Person;
let session: string;

beforeAll(async () => {
  t = await createIdentityApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.reset();
  a = await t.addCompany(workspace, 'Nordvik & Lund AB');
  b = await t.addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH');
  owner = await t.addPerson('Astrid Lindqvist', 'astrid@nordvik-lund.example');
  employee = await t.addPerson('Layla Haddad', 'layla@nordvik-lund.example');
  await t.addMember(a, owner.id, 'owner');
  await t.addMember(a, employee.id, 'employee');
  session = await t.signIn(workspace, owner);
});

type Row = typeof securityEvents.$inferInsert;

/** Stores an event as the app would, `minutesAgo` before the app's clock. */
async function addEvent(row: Partial<Row> & Pick<Row, 'event'>, minutesAgo = 1): Promise<string> {
  const id = row.id ?? randomUUID();
  await t.db.insert(securityEvents).values({
    outcome: 'succeeded',
    companyId: a,
    userId: null,
    targetUserId: null,
    ip: '203.0.113.7',
    userAgent: 'Firefox',
    requestId: randomUUID(),
    method: 'POST',
    path: '/api/c/nordvik-lund/members',
    details: {},
    ...row,
    id,
    createdAt: row.createdAt ?? new Date(t.clock.now - minutesAgo * 60_000),
  });
  return id;
}

async function read(query = '') {
  const res = await t.request('GET', `${url}${query}`, { cookies: [session] });
  return { res, page: res.statusCode === 200 ? res.json<SecurityLogPage>() : undefined };
}

describe('the security log page’s events', () => {
  it('lists the company’s events, newest first, with names', async () => {
    const older = await addEvent(
      {
        event: 'role_changed',
        userId: owner.id,
        targetUserId: employee.id,
        details: { from: 'employee', to: 'manager' },
      },
      10,
    );
    const newer = await addEvent({ event: 'member_disabled', userId: owner.id }, 5);

    const { res, page } = await read('?event=role_changed');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(page?.events).toEqual([
      {
        id: older,
        at: new Date(t.clock.now - 10 * 60_000).toISOString(),
        event: 'role_changed',
        outcome: 'succeeded',
        actor: { id: owner.id, name: 'Astrid Lindqvist' },
        subject: { id: employee.id, name: 'Layla Haddad' },
        ip: '203.0.113.7',
        userAgent: 'Firefox',
        details: { from: 'employee', to: 'manager' },
      },
    ]);
    const all = (await read()).page?.events.map((event) => event.id) ?? [];
    expect(all.indexOf(newer)).toBeLessThan(all.indexOf(older));
  });

  it('includes the events the app stored, such as this sign-in', async () => {
    const { page } = await read('?event=login_succeeded');
    expect(page?.events).toHaveLength(1);
    expect(page?.events[0]?.actor).toEqual({ id: owner.id, name: 'Astrid Lindqvist' });
  });

  it('shows only the details each event allows: never why a sign-in failed', async () => {
    await addEvent({
      event: 'login_failed',
      outcome: 'failed',
      details: { email: 'l***@nordvik-lund.example', reason: 'other-workspace', failures: 3 },
    });
    await addEvent({ event: 'logout', userId: owner.id, details: { reason: 'expired' } });
    const failed = (await read('?event=login_failed')).page?.events[0];
    expect(failed?.details).toEqual({ email: 'l***@nordvik-lund.example' });
    const logout = (await read('?event=logout')).page?.events[0];
    expect(logout?.details).toEqual({});
  });

  it('leaves out other companies’ events and events before sign-in', async () => {
    await addEvent({ event: 'role_changed', companyId: b, userId: owner.id });
    await addEvent({ event: 'role_changed', companyId: null, userId: owner.id });
    expect((await read('?event=role_changed')).page?.events).toEqual([]);
  });

  it('names nobody who isn’t in the company', async () => {
    const stranger = randomUUID();
    await addEvent({ event: 'role_changed', userId: owner.id, targetUserId: stranger });
    const event = (await read('?event=role_changed')).page?.events[0];
    expect(event?.subject).toEqual({ id: stranger, name: null });
  });
});

describe('the filters', () => {
  it('finds a person whether they acted or the event was about them', async () => {
    const acted = await addEvent({ event: 'logout', userId: employee.id }, 3);
    const about = await addEvent(
      { event: 'role_changed', userId: owner.id, targetUserId: employee.id },
      2,
    );
    await addEvent({ event: 'logout', userId: owner.id }, 1);
    const ids = (await read(`?person=${employee.id}`)).page?.events.map((event) => event.id);
    expect(ids).toEqual([about, acted]);
  });

  it('keeps the time window: from included, to left out', async () => {
    const at = (minutes: number) => new Date(Date.UTC(2026, 11, 1, 12, minutes));
    await addEvent({ event: 'logout', createdAt: at(0) });
    const start = await addEvent({ event: 'logout', createdAt: at(10) });
    const inside = await addEvent({ event: 'logout', createdAt: at(15) });
    await addEvent({ event: 'logout', createdAt: at(20) });
    const query = `?event=logout&from=${at(10).toISOString()}&to=${at(20).toISOString()}`;
    expect((await read(query)).page?.events.map((event) => event.id)).toEqual([inside, start]);
  });
});

describe('paging', () => {
  it('pages through every event once, 50 at a time, even when some share a time', async () => {
    const same = new Date(t.clock.now - 60_000);
    const rows = Array.from({ length: 120 }, (_, n) => ({
      id: randomUUID(),
      createdAt: n % 3 === 0 ? same : new Date(t.clock.now - (n + 2) * 60_000),
    }));
    for (const row of rows) await addEvent({ event: 'access_denied', ...row });

    const seen: string[] = [];
    const sizes: number[] = [];
    let before: string | null = '';
    while (before !== null) {
      const query: string = `?event=access_denied${before === '' ? '' : `&before=${before}`}`;
      const { page } = await read(query);
      sizes.push(page?.events.length ?? 0);
      seen.push(...(page?.events.map((event) => event.id) ?? []));
      before = page?.next ?? null;
    }
    expect(sizes).toEqual([50, 50, 20]);
    const expected = [...rows]
      .sort((x, y) => y.createdAt.getTime() - x.createdAt.getTime() || (y.id < x.id ? -1 : 1))
      .map((row) => row.id);
    expect(seen).toEqual(expected);
  });

  it('says there’s nothing older when the last page is exactly full', async () => {
    for (let n = 0; n < 50; n += 1) await addEvent({ event: 'access_denied' }, n + 1);
    const { page } = await read('?event=access_denied');
    expect([page?.events.length, page?.next]).toEqual([50, null]);
  });
});

describe('what the route refuses', () => {
  it.each([
    ['an event that doesn’t exist', '?event=made_up'],
    ['a person who isn’t an ID', '?person=astrid'],
    ['a time that isn’t ISO 8601', '?from=yesterday'],
    ['a made-up cursor', '?before=abc'],
    ['an unknown filter', '?company=bergmann-haustechnik'],
  ])('refuses %s', async (_, query) => {
    const { res } = await read(query);
    expect(res.statusCode).toBe(422);
  });
});
