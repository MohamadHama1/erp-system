// Notifications against the test database (SPEC-notifications §10, T26): notify() inside the
// caller's transaction, skipping the actor and anyone not an active member, grouping, the 500 cap
// and the 90 days; the routes for every role, each person's own only (TEN-1), INP-1's 422s; the
// passive count that never keeps a session alive (SES-2); labels resolved with an access check,
// so a deleted item or a role change leaves no name in the answer; and identity's "joined" event.
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
  testPassword,
} from '../../../../tests/setup/identity-app.ts';
import type {
  NotificationItem,
  NotificationPage,
  UnreadCount,
} from '../../../shared/notifications/types.ts';
import { memberships, notifications, sessions, type Role } from '../../db/schema/index.ts';
import { forCompany } from '../identity/scope.ts';
import { maxNotificationsPerPerson, notify } from './notify.ts';
import { deleteExpiredNotifications, notificationRetentionMs } from './retention.ts';

const workspace = 'nordvik-lund';
const other = 'bergmann-haustechnik';
const minute = 60_000;
const day = 24 * 60 * minute;
const base = `/api/c/${workspace}/notifications`;

let t: IdentityApp;
let companyA: string;
let companyB: string;
const people = {} as Record<'astrid' | 'johan' | 'layla' | 'oskar' | 'greta', Person>;
const membershipOf = {} as Record<keyof typeof people, string>;

beforeAll(async () => {
  t = await createIdentityApp();
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.reset();
  companyA = await t.addCompany(workspace, 'Nordvik & Lund AB');
  companyB = await t.addCompany(other, 'Bergmann Haustechnik GmbH');
  const add = async (
    key: keyof typeof people,
    name: string,
    email: string,
    company: string,
    role: Role,
  ) => {
    people[key] = await t.addPerson(name, email);
    membershipOf[key] = await t.addMember(company, people[key].id, role);
  };
  await add('astrid', 'Astrid Lindqvist', 'astrid@nordvik-lund.example', companyA, 'owner');
  await add('johan', 'Johan Ek', 'johan@nordvik-lund.example', companyA, 'manager');
  await add('layla', 'Layla Haddad', 'layla@nordvik-lund.example', companyA, 'employee');
  await add('oskar', 'Oskar Nyberg', 'oskar@nordvik-lund.example', companyA, 'employee');
  await add('greta', 'Greta Bergmann', 'greta@bergmann-haustechnik.example', companyB, 'owner');
});

const at = () => new Date(t.clock.now);

/** "Oskar joined as Employee", to `recipients`, through company A's scope. */
function joined(recipients: string[], actor: string | null = people.oskar.id, subject?: string) {
  return notify(
    forCompany(t.db, companyA),
    {
      recipients,
      type: 'member.joined',
      subject: { kind: 'member', id: subject ?? membershipOf.oskar },
      actorUserId: actor,
      params: { role: 'employee' },
    },
    at(),
  );
}

async function rowsOf(userId: string) {
  return t.db.select().from(notifications).where(eq(notifications.userId, userId));
}

async function get<T>(
  path: string,
  session: string,
): Promise<{ res: LightMyRequestResponse; body: T }> {
  const res = await t.request('GET', path, { cookies: [session] });
  return { res, body: res.json<T>() };
}

describe('notify()', () => {
  it('stores one row per active recipient, with the company from the scope', async () => {
    await joined([people.astrid.id]);
    const [row] = await rowsOf(people.astrid.id);
    expect(row).toMatchObject({
      companyId: companyA,
      type: 'member.joined',
      subjectKind: 'member',
      subjectId: membershipOf.oskar,
      actorUserId: people.oskar.id,
      count: 1,
      params: { role: 'employee' },
      readAt: null,
    });
    expect(row?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it('never tells the actor about their own action', async () => {
    await joined([people.oskar.id, people.astrid.id]);
    expect(await rowsOf(people.oskar.id)).toEqual([]);
    expect(await rowsOf(people.astrid.id)).toHaveLength(1);
  });

  it('skips anyone switched off, and anyone outside the company', async () => {
    await t.db
      .update(memberships)
      .set({ status: 'disabled', disabledAt: at() })
      .where(eq(memberships.id, membershipOf.johan));
    await joined([people.johan.id, people.greta.id, randomUUID(), people.astrid.id]);
    expect(await rowsOf(people.johan.id)).toEqual([]);
    expect(await rowsOf(people.greta.id)).toEqual([]);
    expect(await t.db.select().from(notifications)).toHaveLength(1);
  });

  it('leaves nothing when the transaction it ran in rolls back', async () => {
    await expect(
      forCompany(t.db, companyA).transaction(async (tx) => {
        await notify(
          tx,
          {
            recipients: [people.astrid.id],
            type: 'member.joined',
            subject: { kind: 'member', id: membershipOf.oskar },
            actorUserId: people.oskar.id,
            params: { role: 'employee' },
          },
          at(),
        );
        throw new Error('the action failed');
      }),
    ).rejects.toThrow('the action failed');
    expect(await t.db.select().from(notifications)).toEqual([]);
  });

  it('refuses params the type’s schema doesn’t allow, and the wrong kind of item', async () => {
    const scope = forCompany(t.db, companyA);
    const send = (params: object, kind = 'member') =>
      notify(
        scope,
        {
          recipients: [people.astrid.id],
          type: 'member.joined',
          subject: { kind: kind as 'member', id: membershipOf.oskar },
          actorUserId: null,
          params: params as { role: 'employee' },
        },
        at(),
      );
    await expect(send({ role: 'boss' })).rejects.toThrow();
    await expect(send({ role: 'employee', name: 'Oskar Nyberg' })).rejects.toThrow();
    await expect(send({ role: 'employee' }, 'task')).rejects.toThrow(/is about a member/);
    expect(await t.db.select().from(notifications)).toEqual([]);
  });

  it('groups repeats about the same item while unread: one line, counted, moved to the top', async () => {
    for (let i = 0; i < 10; i += 1) {
      t.clock.now += minute;
      await joined([people.astrid.id], i === 9 ? people.layla.id : people.oskar.id);
    }
    const rows = await rowsOf(people.astrid.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ count: 10, actorUserId: people.layla.id });
    expect(rows[0]?.updatedAt.getTime()).toBe(t.clock.now);
    expect(rows[0]?.createdAt.getTime()).toBe(t.clock.now - 9 * minute);

    // Once read, the next one starts a new line.
    await t.db.update(notifications).set({ readAt: at() });
    await joined([people.astrid.id]);
    expect((await rowsOf(people.astrid.id)).map((row) => row.count).sort()).toEqual([1, 10]);
  });

  it('keeps at most 500 per person: the oldest read one goes first, then the oldest unread', async () => {
    const start = t.clock.now;
    await t.db.insert(notifications).values(
      Array.from({ length: maxNotificationsPerPerson }, (_, i) => ({
        id: randomUUID(),
        companyId: companyA,
        userId: people.astrid.id,
        type: 'member.joined',
        subjectKind: 'member',
        subjectId: randomUUID(),
        actorUserId: people.oskar.id,
        count: 1,
        params: { role: 'employee' },
        createdAt: new Date(start - (1000 - i) * minute),
        updatedAt: new Date(start - (1000 - i) * minute),
        // The 11th oldest is read; the rest aren't.
        readAt: i === 10 ? new Date(start) : null,
      })),
    );
    const before = await rowsOf(people.astrid.id);
    const readOne = before.find((row) => row.readAt !== null);
    const oldest = before.reduce((a, b) => (a.updatedAt < b.updatedAt ? a : b));

    await joined([people.astrid.id]);
    let after = await rowsOf(people.astrid.id);
    expect(after).toHaveLength(maxNotificationsPerPerson);
    expect(after.some((row) => row.id === readOne?.id)).toBe(false);
    expect(after.some((row) => row.id === oldest.id)).toBe(true);

    // No read ones left: the oldest unread goes.
    await joined([people.astrid.id], people.oskar.id, randomUUID());
    after = await rowsOf(people.astrid.id);
    expect(after).toHaveLength(maxNotificationsPerPerson);
    expect(after.some((row) => row.id === oldest.id)).toBe(false);
  });
});

describe('the 90 days', () => {
  it('deletes notifications 90 days after their last update, read or not, in every company', async () => {
    const old = new Date(t.clock.now - notificationRetentionMs - minute);
    const recent = new Date(t.clock.now - notificationRetentionMs + minute);
    const row = (userId: string, companyId: string, when: Date, read: boolean) => ({
      id: randomUUID(),
      companyId,
      userId,
      type: 'member.joined',
      subjectKind: 'member',
      subjectId: randomUUID(),
      actorUserId: null,
      count: 1,
      params: { role: 'employee' },
      createdAt: when,
      updatedAt: when,
      readAt: read ? when : null,
    });
    await t.db
      .insert(notifications)
      .values([
        row(people.astrid.id, companyA, old, false),
        row(people.layla.id, companyA, old, true),
        row(people.greta.id, companyB, old, false),
        row(people.astrid.id, companyA, recent, false),
      ]);
    await deleteExpiredNotifications(t.db, at());
    const left = await t.db.select().from(notifications);
    expect(left.map((r) => r.updatedAt.getTime())).toEqual([recent.getTime()]);
  });

  it('runs in identity’s clean-up', async () => {
    const { buildApp } = await import('../../app.ts');
    const old = new Date(Date.now() - notificationRetentionMs - day);
    await t.db.insert(notifications).values({
      id: randomUUID(),
      companyId: companyA,
      userId: people.astrid.id,
      type: 'member.joined',
      subjectKind: 'member',
      subjectId: randomUUID(),
      actorUserId: null,
      count: 1,
      params: { role: 'employee' },
      createdAt: old,
      updatedAt: old,
      readAt: null,
    });
    const app = await buildApp(t.config, {
      identity: { db: t.db, mailer: t.mailer, cleanupEveryMs: day },
    });
    await app.ready(); // the clean-up runs once when the app is ready
    await app.close();
    expect(await t.db.select().from(notifications)).toEqual([]);
  });
});

describe('the routes', () => {
  const roles = { owner: 'astrid', manager: 'johan', employee: 'layla' } as const;

  for (const [role, key] of Object.entries(roles)) {
    it(`give a ${role} their own notifications, and mark one or all as read`, async () => {
      const session = await t.signIn(workspace, people[key]);
      const me = people[key].id;
      await joined([me], people.oskar.id);
      await joined([me], people.oskar.id, randomUUID());
      await joined([people.astrid.id === me ? people.johan.id : people.astrid.id]);

      const count = await get<UnreadCount>(`${base}/count`, session);
      expect([count.res.statusCode, count.body]).toEqual([200, { unread: 2 }]);
      expect(count.res.headers['cache-control']).toBe('no-store');

      const list = await get<NotificationPage>(base, session);
      expect(list.res.statusCode).toBe(200);
      expect(list.res.headers['cache-control']).toBe('no-store');
      expect(list.body.items).toHaveLength(2);
      expect(list.body.next).toBeNull();

      const [first] = list.body.items;
      const one = await t.request('POST', `${base}/${first?.id ?? ''}/read`, {
        cookies: [session],
      });
      expect(one.statusCode).toBe(204);
      // Marking it again changes nothing.
      const again = await t.request('POST', `${base}/${first?.id ?? ''}/read`, {
        cookies: [session],
      });
      expect(again.statusCode).toBe(204);
      expect((await get<UnreadCount>(`${base}/count`, session)).body).toEqual({ unread: 1 });

      const all = await t.request('POST', `${base}/read-all`, { cookies: [session] });
      expect(all.statusCode).toBe(204);
      expect((await get<UnreadCount>(`${base}/count`, session)).body).toEqual({ unread: 0 });
      const read = await get<NotificationPage>(base, session);
      expect(read.body.items.map((item) => item.read)).toEqual([true, true]);
      // Someone else's stayed unread.
      const others = await t.db
        .select()
        .from(notifications)
        .where(and(eq(notifications.companyId, companyA)));
      expect(others.filter((row) => row.userId !== me && row.readAt === null)).toHaveLength(1);
    });
  }

  it('answer 404 for another person’s notification, and another company’s', async () => {
    const session = await t.signIn(workspace, people.layla);
    await joined([people.astrid.id]);
    const [astrids] = await rowsOf(people.astrid.id);
    await notify(
      forCompany(t.db, companyB),
      {
        recipients: [people.greta.id],
        type: 'member.joined',
        subject: { kind: 'member', id: membershipOf.greta },
        actorUserId: null,
        params: { role: 'owner' },
      },
      at(),
    );
    const [gretas] = await rowsOf(people.greta.id);
    for (const id of [astrids?.id, gretas?.id, randomUUID()]) {
      const res = await t.request('POST', `${base}/${id ?? ''}/read`, { cookies: [session] });
      expect([id, res.statusCode]).toEqual([id, 404]);
    }
    expect((await rowsOf(people.astrid.id))[0]?.readAt).toBeNull();
    expect((await rowsOf(people.greta.id))[0]?.readAt).toBeNull();
    // Mark all marks only Layla's own.
    await t.request('POST', `${base}/read-all`, { cookies: [session] });
    expect((await rowsOf(people.astrid.id))[0]?.readAt).toBeNull();
  });

  it('answer 422 for a malformed ID or cursor, and a body where none belongs (INP-1)', async () => {
    const session = await t.signIn(workspace, people.layla);
    const cases: [string, string, object | undefined][] = [
      ['POST', `${base}/not-a-uuid/read`, undefined],
      ['GET', `${base}?before=yesterday`, undefined],
      ['GET', `${base}?before=1.2.3`, undefined],
      ['GET', `${base}?page=2`, undefined],
      ['POST', `${base}/read-all`, { all: true }],
      ['POST', `${base}/${randomUUID()}/read`, { read: true }],
    ];
    for (const [method, url, payload] of cases) {
      const res = await t.request(method as 'GET' | 'POST', url, {
        cookies: [session],
        ...(payload === undefined ? {} : { payload }),
      });
      expect([url, res.statusCode]).toEqual([url, 422]);
    }
  });

  it('answer 401 without a session, and for another company’s workspace', async () => {
    for (const url of [`${base}/count`, base]) {
      expect((await t.request('GET', url)).statusCode).toBe(401);
    }
    const session = await t.signIn(workspace, people.layla);
    const res = await t.request('GET', `/api/c/${other}/notifications/count`, {
      cookies: [session],
    });
    expect(res.statusCode).toBe(401);
  });

  it('page through 20 at a time, newest first', async () => {
    const session = await t.signIn(workspace, people.astrid);
    for (let i = 0; i < 25; i += 1) {
      t.clock.now += 1000;
      await joined([people.astrid.id], people.oskar.id, randomUUID());
    }
    const first = await get<NotificationPage>(base, session);
    expect(first.body.items).toHaveLength(20);
    const times = first.body.items.map((item) => Date.parse(item.at));
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(first.body.next).not.toBeNull();
    const second = await get<NotificationPage>(
      `${base}?before=${encodeURIComponent(first.body.next ?? '')}`,
      session,
    );
    expect(second.body.items).toHaveLength(5);
    expect(second.body.next).toBeNull();
    const ids = new Set([...first.body.items, ...second.body.items].map((item) => item.id));
    expect(ids.size).toBe(25);
  });
});

describe('the passive count (SES-2)', () => {
  it('doesn’t move the session’s last-seen time, while the list does', async () => {
    const session = await t.signIn(workspace, people.layla);
    const lastSeen = async () =>
      (await t.db.select({ at: sessions.lastSeenAt }).from(sessions))[0]?.at.getTime();
    const signedInAt = await lastSeen();
    t.clock.now += 5 * minute;
    expect((await t.request('GET', `${base}/count`, { cookies: [session] })).statusCode).toBe(200);
    expect(await lastSeen()).toBe(signedInAt);
    expect((await t.request('GET', base, { cookies: [session] })).statusCode).toBe(200);
    expect(await lastSeen()).toBe(t.clock.now);
  });

  it('lets a session polled every minute still end at its idle limit', async () => {
    const session = await t.signIn(workspace, people.layla); // an Employee: 30 minutes
    const answers: number[] = [];
    for (let i = 1; i <= 30; i += 1) {
      t.clock.now += minute;
      answers.push((await t.request('GET', `${base}/count`, { cookies: [session] })).statusCode);
    }
    expect(answers.slice(0, 29).every((status) => status === 200)).toBe(true);
    expect(answers[29]).toBe(401);
    expect(await t.db.select().from(sessions)).toEqual([]);
  });
});

describe('labels resolved when shown (§4)', () => {
  it('show the member’s current name and the members page to the Owner', async () => {
    const session = await t.signIn(workspace, people.astrid);
    await joined([people.astrid.id]);
    const { body } = await get<NotificationPage>(base, session);
    expect(body.items).toEqual([
      {
        id: expect.any(String) as string,
        type: 'member.joined',
        params: { role: 'employee' },
        count: 1,
        actor: { name: 'Oskar Nyberg' },
        subject: { label: 'Oskar Nyberg', path: '/settings/members' },
        at: new Date(t.clock.now).toISOString(),
        read: false,
      } satisfies NotificationItem,
    ]);
  });

  it('say “no longer available”, with no name in the answer, once the member is gone', async () => {
    const session = await t.signIn(workspace, people.astrid);
    await joined([people.astrid.id]);
    await t.db.delete(memberships).where(eq(memberships.id, membershipOf.oskar));
    const { res, body } = await get<NotificationPage>(base, session);
    expect(body.items[0]).toMatchObject({ subject: 'gone', params: {}, actor: null });
    expect(res.body).not.toContain('Oskar');
    expect(res.body).not.toContain(membershipOf.oskar);
  });

  it('say “no longer available” to someone who may no longer open it after a role change', async () => {
    // A second Owner hears, then becomes a Manager, who can't open the members page.
    await t.db
      .update(memberships)
      .set({ role: 'owner' })
      .where(eq(memberships.id, membershipOf.johan));
    await joined([people.johan.id]);
    await t.db
      .update(memberships)
      .set({ role: 'manager' })
      .where(eq(memberships.id, membershipOf.johan));
    const session = await t.signIn(workspace, people.johan);
    const { res, body } = await get<NotificationPage>(base, session);
    expect(body.items[0]).toMatchObject({ subject: 'gone', actor: null });
    expect(res.body).not.toContain('Oskar');
  });

  it('show a deleted actor as a former member, with no name', async () => {
    const session = await t.signIn(workspace, people.astrid);
    // Layla's line about Oskar's membership: Layla has since left the company.
    await joined([people.astrid.id], people.layla.id);
    await t.db.delete(memberships).where(eq(memberships.id, membershipOf.layla));
    const { body } = await get<NotificationPage>(base, session);
    expect(body.items[0]).toMatchObject({ actor: { name: null } });
  });
});

describe('identity’s “joined” event', () => {
  it('tells the person who sent the invitation, once the newcomer has joined', async () => {
    const owner = await t.signIn(workspace, people.astrid);
    const invited = await t.request('POST', `/api/c/${workspace}/invitations`, {
      cookies: [owner],
      payload: { email: 'sofia@nordvik-lund.example', role: 'manager', language: 'en' },
    });
    expect(invited.statusCode).toBe(201);
    expect((await get<UnreadCount>(`${base}/count`, owner)).body).toEqual({ unread: 0 });

    const token = /\/invite#([A-Za-z0-9_-]+)/.exec(t.mailer.sent.at(-1)?.text ?? '')?.[1] ?? '';
    const accepted = await t.request('POST', '/api/invitations/accept', {
      payload: { token, name: 'Sofia Berg', password: testPassword },
    });
    expect(accepted.statusCode).toBe(201);

    expect((await get<UnreadCount>(`${base}/count`, owner)).body).toEqual({ unread: 1 });
    const { body } = await get<NotificationPage>(base, owner);
    expect(body.items[0]).toMatchObject({
      type: 'member.joined',
      params: { role: 'manager' },
      actor: { name: 'Sofia Berg' },
      subject: { label: 'Sofia Berg', path: '/settings/members' },
      read: false,
    });
    // Nobody else in the company heard.
    expect(await t.db.select().from(notifications)).toHaveLength(1);
  });
});
