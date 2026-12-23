// Comments on a task against the test database (SPEC-tasks §5, §8, §9, §11, §14, T41): who may read,
// write, change and delete them (ADM-1), 422s for a text that isn't one and for a comment that
// names its author (INP-1), 404s, archived projects, pages, former members, who hears about one,
// people acting at the same moment, and no comment's text in the logs (LOG-2). Another company's
// comments are in tests/tenancy.db.test.ts, export and deletion in personal-data.db.test.ts, and the
// time a page takes in speed.db.test.ts. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { NotificationPage } from '../../../shared/notifications/types.ts';
import {
  maxCommentLength,
  type CommentPage,
  type TaskComment,
} from '../../../shared/tasks/comment.ts';
import type { Project, ProjectStatus } from '../../../shared/tasks/project.ts';
import { emptyTask, type Task, type TaskInput } from '../../../shared/tasks/task.ts';
import {
  memberships,
  notifications,
  projectMembers,
  projects,
  taskComments,
  tasks,
  users,
} from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;

const cast = {
  astrid: ['Astrid Lindqvist', 'owner'],
  johan: ['Johan Ek', 'manager'],
  sara: ['Sara Holm', 'manager'],
  layla: ['Layla Haddad', 'employee'],
  elin: ['Elin Sandberg', 'employee'],
  omar: ['Omar Öst', 'employee'],
} as const satisfies Record<string, readonly [string, SessionRole]>;
type Who = keyof typeof cast;
const everyone = Object.keys(cast) as Who[];

let t: IdentityApp;
let companyId: string;
const people = {} as Record<Who, Person>;
/** Their memberships' IDs, which name people in the API. */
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
  t.clock.now = Date.now();
  await t.db.delete(notifications);
  await t.db.delete(tasks); // and their comments
  await t.db.delete(projectMembers);
  await t.db.delete(projects);
  for (const who of everyone) await setMember(who, { role: cast[who][1], status: 'active' });
});

const setMember = (who: Who, change: { role?: SessionRole; status?: 'active' | 'disabled' }) =>
  t.db.update(memberships).set(change).where(eq(memberships.id, member[who]));

const get = (path: string, who: Who = 'johan') =>
  t.request('GET', `${api}${path}`, { cookies: [session[who]] });
const send = (method: 'POST' | 'PUT', path: string, payload: object, who: Who = 'johan') =>
  t.request(method, `${api}${path}`, { cookies: [session[who]], payload });
const change = (task: string, comment: string, body: string, who: Who) =>
  send('PUT', `/tasks/${task}/comments/${comment}`, { body }, who);
const remove = (task: string, comment: string, who: Who) =>
  t.request('DELETE', `${api}/tasks/${task}/comments/${comment}`, { cookies: [session[who]] });

const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
const refusal = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).code];

/** A project with these people on it, straight into the database. */
async function project(name: string, on: readonly Who[] = []): Promise<string> {
  const id = randomUUID();
  const at = new Date(t.clock.now);
  await t.db
    .insert(projects)
    .values({ id, companyId, name, status: 'active', createdAt: at, updatedAt: at });
  for (const who of on) {
    await t.db
      .insert(projectMembers)
      .values({ id: randomUUID(), companyId, projectId: id, userId: people[who].id });
  }
  return id;
}
const setProject = (id: string, status: ProjectStatus) =>
  t.db.update(projects).set({ status }).where(eq(projects.id, id));
const takeOff = (projectId: string, who: Who) =>
  t.db
    .delete(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, people[who].id)));

async function addTask(title: string, more: Partial<TaskInput> = {}, who: Who = 'johan') {
  const res = await send('POST', '/tasks', { ...emptyTask, title, ...more }, who);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Task>().id;
}
/** A comment, a minute after the last one. */
async function write(task: string, body: string, who: Who = 'johan'): Promise<TaskComment> {
  t.clock.now += 60_000;
  const res = await send('POST', `/tasks/${task}/comments`, { body }, who);
  expect(res.statusCode, res.body).toBe(201);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json<TaskComment>();
}
async function read(task: string, who: Who = 'johan', before?: string): Promise<CommentPage> {
  const res = await get(
    `/tasks/${task}/comments${before === undefined ? '' : `?before=${before}`}`,
    who,
  );
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json<CommentPage>();
}
const rows = () => t.db.select().from(taskComments).orderBy(taskComments.createdAt);

describe('writing and reading comments (§8)', () => {
  it('records the author and the time from the session, the newest first', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await addTask('Beställ bord', { projectId: terrace });
    const first = await write(task, 'Sex eller åtta?\r\nEk eller ask?', 'layla');
    const firstAt = new Date(t.clock.now).toISOString();
    await write(task, 'Sex, i ek.', 'johan');
    await write(task, 'Tack!', 'elin');
    expect(first).toEqual({
      id: first.id,
      body: 'Sex eller åtta?\nEk eller ask?',
      author: 'Layla Haddad',
      mine: true,
      createdAt: firstAt,
      editedAt: null,
    });
    const seen = await read(task, 'layla');
    expect(seen.next).toBeNull();
    expect(seen.comments.map(({ author, mine }) => [author, mine])).toEqual([
      ['Elin Sandberg', false],
      ['Johan Ek', false],
      ['Layla Haddad', true],
    ]);
    expect(seen.comments[2]).toEqual(first);
    // Nobody's ID goes to the browser.
    expect(JSON.stringify(seen)).not.toContain(people.johan.id);
  });

  it('isn’t a change to the task, so nobody’s edit is refused over it', async () => {
    const task = await addTask('Beställ bord');
    const [before] = await t.db.select().from(tasks);
    await write(task, 'Ringt dem.');
    expect(await t.db.select().from(tasks)).toEqual([before]);
  });

  it('refuses a text that isn’t one, and a comment that names its author, time or company', async () => {
    const task = await addTask('Beställ bord');
    const kept = await write(task, 'Kept');
    for (const [payload, fields] of [
      [{ body: '' }, { 'body.body': 'too_small' }],
      [{ body: ' \n ' }, { 'body.body': 'too_small' }],
      [{ body: 'a'.repeat(maxCommentLength + 1) }, { 'body.body': 'too_big' }],
      [{ body: 'Done\u0000' }, { 'body.body': 'custom' }],
      [{}, { 'body.body': 'invalid_type' }],
      [{ body: 'Hi', authorUserId: people.astrid.id }, { body: 'unrecognized_keys' }],
      [{ body: 'Hi', author: 'Astrid Lindqvist' }, { body: 'unrecognized_keys' }],
      [{ body: 'Hi', createdAt: '2020-01-01T00:00:00.000Z' }, { body: 'unrecognized_keys' }],
      [{ body: 'Hi', companyId: randomUUID() }, { body: 'unrecognized_keys' }],
    ] as const) {
      for (const res of [
        await send('POST', `/tasks/${task}/comments`, payload),
        await send('PUT', `/tasks/${task}/comments/${kept.id}`, payload),
      ]) {
        expect([payload, res.statusCode, errorOf(res).fields]).toEqual([payload, 422, fields]);
      }
    }
    expect((await read(task)).comments).toEqual([kept]);
  });

  it('stores script and SQL as plain text, and the longest comment whole', async () => {
    const task = await addTask('Beställ bord');
    const script = `<img src=x onerror="alert(1)">'); DROP TABLE task_comments; --`;
    const longest = '€'.repeat(maxCommentLength);
    await write(task, script);
    await write(task, longest);
    expect((await read(task)).comments.map(({ body }) => body)).toEqual([longest, script]);
  });

  it('answers 404 for a task that doesn’t exist, and a comment that isn’t on it', async () => {
    const task = await addTask('Beställ bord');
    const other = await addTask('Måla staketet');
    const comment = await write(task, 'Mine');
    const missing = randomUUID();
    for (const res of [
      await get(`/tasks/${missing}/comments`),
      await send('POST', `/tasks/${missing}/comments`, { body: 'Hi' }),
      await change(missing, comment.id, 'Hi', 'johan'),
      await remove(missing, comment.id, 'johan'),
      await change(task, missing, 'Hi', 'johan'),
      await remove(task, missing, 'johan'),
      // Their own comment, under another task's address.
      await change(other, comment.id, 'Hi', 'johan'),
      await remove(other, comment.id, 'johan'),
    ]) {
      expect(refusal(res)).toEqual([404, 'NOT_FOUND']);
    }
    expect((await read(other)).comments).toEqual([]);
    expect((await read(task)).comments).toEqual([comment]);
  });

  it('goes with its task', async () => {
    const task = await addTask('Beställ bord');
    await write(task, 'Ringt dem.');
    const res = await t.request('DELETE', `${api}/tasks/${task}`, { cookies: [session.johan] });
    expect(res.statusCode).toBe(204);
    expect(await rows()).toEqual([]);
  });
});

describe('whose comments someone reaches (§5, ADM-1)', () => {
  /** What someone gets for reading, writing, changing their own and deleting their own. */
  async function tried(task: string, comment: string, who: Who): Promise<number[]> {
    return [
      (await get(`/tasks/${task}/comments`, who)).statusCode,
      (await send('POST', `/tasks/${task}/comments`, { body: 'Hej' }, who)).statusCode,
      (await change(task, comment, 'Ändrad', who)).statusCode,
      (await remove(task, comment, who)).statusCode,
    ];
  }
  /** Straight into the database: a comment on a task its author may not see any more. */
  async function commentBy(task: string, who: Who): Promise<string> {
    const id = randomUUID();
    await t.db.insert(taskComments).values({
      id,
      companyId,
      taskId: task,
      authorUserId: people[who].id,
      body: 'Från förr',
      createdAt: new Date(t.clock.now),
    });
    return id;
  }

  it('are those of the tasks they can see, for each role', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const inProject = await addTask('Beställ bord', { projectId: terrace, assigneeId: null });
    const ofOmar = await addTask('Städa förrådet', { assigneeId: member.omar });
    const reached = [200, 201, 200, 204];
    const hidden = [404, 404, 404, 404];
    for (const [who, inTerrace, omars] of [
      ['astrid', reached, reached],
      ['sara', reached, reached],
      ['layla', reached, hidden], // on the project
      ['omar', hidden, reached], // has the task
      ['elin', hidden, hidden],
    ] as const) {
      expect([
        who,
        await tried(inProject, await commentBy(inProject, who), who),
        await tried(ofOmar, await commentBy(ofOmar, who), who),
      ]).toEqual([who, inTerrace, omars]);
    }
  });

  it('go at once when they’re taken off the project, their own comments too', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await addTask('Beställ bord', { projectId: terrace });
    const mine = await write(task, 'Ringt dem.', 'layla');
    await takeOff(terrace, 'layla');
    expect(await tried(task, mine.id, 'layla')).toEqual([404, 404, 404, 404]);
    expect((await read(task)).comments).toEqual([{ ...mine, mine: false }]);
  });

  it('go for someone who was a Manager until now', async () => {
    const task = await addTask('Beställ bord');
    const mine = await write(task, 'Ringt dem.', 'sara');
    await setMember('sara', { role: 'employee' });
    expect(await tried(task, mine.id, 'sara')).toEqual([404, 404, 404, 404]);
  });
});

describe('changing and deleting comments (§8, ADM-1)', () => {
  let task: string;
  beforeEach(async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    task = await addTask('Beställ bord', { projectId: terrace });
  });

  it('lets the author change their own, and says when', async () => {
    const comment = await write(task, 'Ring före 9.', 'layla');
    t.clock.now += 60_000;
    const res = await change(task, comment.id, 'Ring före 10.', 'layla');
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const changed = res.json<TaskComment>();
    expect(changed).toEqual({
      ...comment,
      body: 'Ring före 10.',
      editedAt: new Date(t.clock.now).toISOString(),
    });
    expect((await read(task, 'layla')).comments).toEqual([changed]);
  });

  it('isn’t “edited” by saving the same text again', async () => {
    const comment = await write(task, 'Ring före 9.', 'layla');
    t.clock.now += 60_000;
    const res = await change(task, comment.id, '  Ring före 9.\n', 'layla');
    expect([res.statusCode, res.json()]).toEqual([200, comment]);
  });

  it('refuses everyone else’s changes, an Owner’s too, and logs who tried', async () => {
    const comment = await write(task, 'Leverantören svarar inte.', 'layla');
    const events = await t.storedDuring('access_denied', async () => {
      for (const who of ['elin', 'johan', 'astrid'] as const) {
        t.clock.now += 1000;
        const res = await change(task, comment.id, 'Allt är bra.', who);
        expect([who, ...refusal(res)]).toEqual([who, 403, 'FORBIDDEN']);
      }
    });
    expect((await read(task, 'layla')).comments).toEqual([comment]);
    expect(events.map((event) => [event.userId, event.outcome, event.details])).toEqual(
      (['elin', 'johan', 'astrid'] as const).map((who) => [
        people[who].id,
        'blocked',
        { reason: 'not-the-author' },
      ]),
    );
  });

  it('lets the author, a Manager and an Owner delete one, and no other Employee', async () => {
    const comment = await write(task, 'Elin glömde det igen.', 'layla');
    const events = await t.storedDuring('access_denied', async () => {
      expect(refusal(await remove(task, comment.id, 'elin'))).toEqual([403, 'FORBIDDEN']);
    });
    expect(events.map((event) => event.userId)).toEqual([people.elin.id]);
    expect((await read(task, 'layla')).comments).toEqual([comment]);

    for (const who of ['layla', 'johan', 'astrid'] as const) {
      const one = await write(task, `För ${who} att radera`, 'layla');
      const res = await remove(task, one.id, who);
      expect([who, res.statusCode, res.body]).toEqual([who, 204, '']);
      expect((await remove(task, one.id, who)).statusCode).toBe(404);
    }
    expect((await read(task, 'layla')).comments).toEqual([comment]);
  });

  it('logs who deleted someone else’s comment and whose it was, and never what it said (LOG-1)', async () => {
    const theirs = await write(task, 'Hemlig kommentar', 'layla');
    const own = await write(task, 'Hemlig egen', 'johan');
    const events = await t.storedDuring('task_comment_removed', async () => {
      await remove(task, own.id, 'johan');
      await remove(task, theirs.id, 'elin'); // refused
      await remove(task, theirs.id, 'johan');
      await remove(task, theirs.id, 'johan'); // gone already
    });
    expect(events).toMatchObject([
      {
        userId: people.johan.id,
        targetUserId: people.layla.id,
        companyId,
        outcome: 'succeeded',
      },
    ]);
    expect(JSON.stringify(events)).not.toContain('Hemlig');
  });

  it('refuses a change sent from another site, without the CSRF token (SES-3)', async () => {
    const comment = await write(task, 'Kept', 'layla');
    const refused = [];
    for (const [method, path] of [
      ['POST', `/tasks/${task}/comments`],
      ['PUT', `/tasks/${task}/comments/${comment.id}`],
      ['DELETE', `/tasks/${task}/comments/${comment.id}`],
    ] as const) {
      const res = await t.app.inject({
        method,
        url: `${api}${path}`,
        remoteAddress: '10.99.0.1',
        headers: { cookie: session.layla, origin: t.config.appOrigin },
        ...(method === 'DELETE' ? {} : { payload: { body: 'Forged' } }),
      });
      refused.push(refusal(res));
    }
    expect(refused).toEqual(refused.map(() => [403, 'CSRF_INVALID']));
    expect((await read(task, 'layla')).comments).toEqual([comment]);
  });
});

describe('an archived project', () => {
  it('keeps its comments readable, and refuses every change until it’s restored', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await addTask('Beställ bord', { projectId: terrace });
    const comment = await write(task, 'Levererat.', 'layla');
    await setProject(terrace, 'archived');
    for (const res of [
      await send('POST', `/tasks/${task}/comments`, { body: 'En till' }, 'astrid'),
      await change(task, comment.id, 'Ändrad', 'layla'),
      await remove(task, comment.id, 'layla'),
      await remove(task, comment.id, 'astrid'),
    ]) {
      expect(refusal(res)).toEqual([409, 'PROJECT_ARCHIVED']);
    }
    // What someone may not do stays 403, whatever the project's status.
    expect((await change(task, comment.id, 'Ändrad', 'elin')).statusCode).toBe(403);
    expect((await read(task, 'layla')).comments).toEqual([comment]);

    await setProject(terrace, 'active');
    expect((await remove(task, comment.id, 'layla')).statusCode).toBe(204);
  });

  it('is the only one: a finished project’s tasks can still be commented on', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await addTask('Beställ bord', { projectId: terrace });
    await setProject(terrace, 'done');
    const comment = await write(task, 'Garantin gäller två år.', 'layla');
    expect((await change(task, comment.id, 'Garantin gäller fem år.', 'layla')).statusCode).toBe(
      200,
    );
  });
});

describe('pages', () => {
  it('hold the 20 newest, then 20 earlier ones at a time, each once', async () => {
    const task = await addTask('Beställ bord');
    const at = new Date('2026-12-01T09:00:00.000Z');
    await t.db.insert(taskComments).values(
      Array.from({ length: 45 }, (_, i) => ({
        id: randomUUID(),
        companyId,
        taskId: task,
        authorUserId: people.layla.id,
        body: `Comment ${i}`,
        // Three moments, so the pages end in the middle of one.
        createdAt: new Date(at.getTime() + (i % 3) * 1000),
      })),
    );
    const pages = [await read(task)];
    for (let next = pages[0]?.next; next != null; next = pages.at(-1)?.next) {
      pages.push(await read(task, 'johan', next));
    }
    expect(pages.map((page) => page.comments.length)).toEqual([20, 20, 5]);
    const all = pages.flatMap((page) => page.comments);
    expect(new Set(all.map((comment) => comment.id)).size).toBe(45);
    const times = all.map((comment) => comment.createdAt);
    expect(times).toEqual([...times].sort().reverse());
  });

  it('refuse a cursor that isn’t one, and filters there aren’t', async () => {
    const task = await addTask('Beställ bord');
    for (const query of ['before=1', "before=1' OR 1=1", 'author=x', 'limit=1000']) {
      const res = await get(`/tasks/${task}/comments?${encodeURI(query)}`);
      expect([query, res.statusCode]).toEqual([query, 422]);
    }
  });
});

describe('authors', () => {
  it('show by their current name, and as nobody once their account is gone', async () => {
    const terrace = await project('Uteservering', ['elin']);
    const task = await addTask('Beställ bord', { projectId: terrace });
    const sven = await t.addPerson('Sven Falk', 'sven@nordvik-lund.example');
    await t.addMember(companyId, sven.id, 'manager');
    const cookies = [await t.signIn(workspace, sven)];
    const res = await t.request('POST', `${api}/tasks/${task}/comments`, {
      cookies,
      payload: { body: 'Kunden vill ha ek.' },
    });
    const { id } = res.json<TaskComment>();
    await t.db.update(users).set({ name: 'Sven Berg' }).where(eq(users.id, sven.id));
    expect((await read(task)).comments[0]?.author).toBe('Sven Berg');

    await t.db.delete(memberships).where(eq(memberships.userId, sven.id));
    await t.db.delete(users).where(eq(users.id, sven.id));
    expect((await read(task)).comments).toMatchObject([
      { body: 'Kunden vill ha ek.', author: null, mine: false },
    ]);
    // Nobody can change it any more. A Manager can still delete it, and the log has nobody to name.
    expect((await change(task, id, 'Min nu', 'elin')).statusCode).toBe(403);
    expect((await remove(task, id, 'elin')).statusCode).toBe(403);
    const events = await t.storedDuring('task_comment_removed', async () => {
      expect((await remove(task, id, 'johan')).statusCode).toBe(204);
    });
    expect(events).toMatchObject([{ userId: people.johan.id, targetUserId: null }]);
  });
});

describe('who hears about a comment (§9)', () => {
  const bell = async (who: Who) =>
    (await get('/notifications', who)).json<NotificationPage>().items;
  const heard = async () => {
    const all = await t.db.select().from(notifications);
    return everyone.filter((who) =>
      all.some((row) => row.userId === people[who].id && row.type === 'task.commented'),
    );
  };
  /** A task, with the bell emptied of what giving it out said. */
  async function quietTask(more: Partial<TaskInput>, who: Who = 'johan'): Promise<string> {
    const id = await addTask('Laga pannan', more, who);
    await t.db.delete(notifications);
    return id;
  }

  it('is whoever has the task and whoever created it, with the title and who wrote it', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await quietTask({ projectId: terrace, assigneeId: member.layla });
    await write(task, 'Pannan läcker.', 'elin');
    expect(await heard()).toEqual(['johan', 'layla']);
    for (const who of ['johan', 'layla'] as const) {
      expect(await bell(who)).toEqual([
        expect.objectContaining({
          type: 'task.commented',
          count: 1,
          actor: { name: 'Elin Sandberg' },
          params: {},
          subject: { label: 'Laga pannan', path: `/tasks/${task}` },
        }),
      ]);
    }
    // What's stored has neither the title nor the text.
    const stored = JSON.stringify(await t.db.select().from(notifications));
    expect(stored).not.toMatch(/Laga|läcker/);
  });

  it('is never the person who wrote it, whichever of the two they are', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await quietTask({ projectId: terrace, assigneeId: member.layla });
    await write(task, 'Vilken panna?', 'layla');
    expect(await heard()).toEqual(['johan']);
    await t.db.delete(notifications);
    await write(task, 'Den i källaren.', 'johan');
    expect(await heard()).toEqual(['layla']);
    await t.db.delete(notifications);
    const own = await quietTask({ assigneeId: member.johan });
    await write(own, 'Till mig själv.', 'johan');
    expect(await heard()).toEqual([]);
  });

  it('isn’t whoever created it once they can’t open it', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await quietTask({ projectId: terrace, assigneeId: member.elin }, 'layla');
    await write(task, 'Ett.', 'johan');
    expect(await heard()).toEqual(['layla', 'elin']);
    await t.db.delete(notifications);
    await takeOff(terrace, 'layla');
    await write(task, 'Två.', 'johan');
    expect(await heard()).toEqual(['elin']);
    await t.db.delete(notifications);
    // Without a project, an Employee's own task that was handed on.
    const own = await quietTask({ assigneeId: member.layla }, 'layla');
    await t.db.update(tasks).set({ assigneeUserId: people.omar.id }).where(eq(tasks.id, own));
    await write(own, 'Tre.', 'johan');
    expect(await heard()).toEqual(['omar']);
  });

  it('isn’t someone switched off, nor anyone for a change, a deletion or a refusal', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await quietTask({ projectId: terrace, assigneeId: member.layla });
    await setMember('layla', { status: 'disabled' });
    const comment = await write(task, 'Ett.', 'elin');
    expect(await heard()).toEqual(['johan']);
    await t.db.delete(notifications);
    await change(task, comment.id, 'Två.', 'elin');
    await remove(task, comment.id, 'elin');
    await setProject(terrace, 'archived');
    await send('POST', `/tasks/${task}/comments`, { body: 'Tre.' }, 'elin');
    expect(await heard()).toEqual([]);
  });

  it('makes one line of ten comments, by the latest to write (§14)', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await quietTask({ projectId: terrace, assigneeId: member.layla });
    for (let i = 0; i < 9; i += 1) await write(task, `Nummer ${i}`, 'johan');
    await write(task, 'Den sista', 'elin');
    expect(await bell('layla')).toMatchObject([
      { type: 'task.commented', count: 10, actor: { name: 'Elin Sandberg' } },
    ]);
  });

  it('says nothing of the title once they can’t open it', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await quietTask({ projectId: terrace }, 'layla');
    await write(task, 'Pannan läcker.', 'johan');
    await takeOff(terrace, 'layla');
    const res = await get('/notifications', 'layla');
    expect(res.json<NotificationPage>().items).toMatchObject([
      { subject: 'gone', actor: null, params: {} },
    ]);
    expect(res.body).not.toContain('Laga');
  });
});

describe('at the same moment', () => {
  it('many people’s comments on one task are all saved', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await addTask('Beställ bord', { projectId: terrace, assigneeId: member.layla });
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        send(
          'POST',
          `/tasks/${task}/comments`,
          { body: `Comment ${i}` },
          i % 2 === 0 ? 'layla' : 'elin',
        ),
      ),
    );
    expect(answers.map((res) => res.statusCode)).toEqual(answers.map(() => 201));
    expect((await rows()).map((row) => row.body).sort()).toEqual(
      Array.from({ length: 20 }, (_, i) => `Comment ${i}`).sort(),
    );
  });

  it('a comment and deleting the task, or archiving its project, take turns (§14)', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await addTask('Beställ bord', { projectId: terrace });
    const late = (id: string) =>
      Array.from({ length: 6 }, (_, i) =>
        send('POST', `/tasks/${id}/comments`, { body: `Late ${i}` }, 'layla'),
      );
    const [archived, ...added] = await Promise.all([
      send('POST', `/projects/${terrace}/status`, { from: 'active', to: 'archived' }),
      ...late(task),
    ]);
    expect(archived.statusCode, archived.body).toBe(200);
    expect(archived.json<Project>().status).toBe('archived');
    for (const res of added) expect([201, 409]).toContain(res.statusCode);
    expect(await rows()).toHaveLength(added.filter((res) => res.statusCode === 201).length);

    await setProject(terrace, 'active');
    const [deleted, ...more] = await Promise.all([
      t.request('DELETE', `${api}/tasks/${task}`, { cookies: [session.johan] }),
      ...late(task),
    ]);
    expect(deleted.statusCode).toBe(204);
    for (const res of more) expect([201, 404]).toContain(res.statusCode);
    expect(await rows()).toEqual([]);
  });
});

describe('the logs (LOG-2)', () => {
  it('hold no comment’s text, whatever happened to it', async () => {
    const terrace = await project('Uteservering', ['layla', 'elin']);
    const task = await addTask('Beställ bord', { projectId: terrace, assigneeId: member.elin });
    const comment = await write(task, 'Hemlig-från-början', 'layla');
    await change(task, comment.id, 'Hemlig-efteråt', 'layla');
    await change(task, comment.id, 'Hemlig-och-nekad', 'elin');
    await send('POST', `/tasks/${task}/comments`, { body: 'Hemlig-och-fel', author: 'x' });
    await read(task);
    await get('/notifications', 'elin');
    await remove(task, comment.id, 'johan');
    expect(t.logText()).toContain('/comments');
    expect(t.logText().toLowerCase()).not.toContain('hemlig');
    expect(t.logText()).not.toContain('Layla Haddad');
  });
});
