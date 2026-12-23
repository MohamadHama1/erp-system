// Tasks against the test database (SPEC-tasks §4 to §6, §9, §11, §14, T39): who may see, change and
// be given one, for every pair of roles (ADM-1), the fields' 422s (INP-1), projects that are done or
// archived, two people at once, the list's filters and order, who hears about a task, and no title
// in the logs (LOG-2). The cross-company half is tests/tenancy.db.test.ts, export and deletion are
// in personal-data.db.test.ts, what a project does with its tasks in projects.db.test.ts, and the
// time a list takes in speed.db.test.ts. Everyone here is made up.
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
import type { NotificationPage } from '../../../shared/notifications/types.ts';
import type { AssignablePeople, ProjectStatus } from '../../../shared/tasks/project.ts';
import {
  emptyTask,
  type ProjectChoices,
  type Task,
  type TaskInput,
  type TaskPage,
} from '../../../shared/tasks/task.ts';
import {
  companies,
  memberships,
  notifications,
  projectMembers,
  projects,
  sessions,
  tasks,
} from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;
const now = Date.parse('2027-01-13T09:00:00.000Z'); // a Wednesday
const hour = 60 * 60_000;

const cast = {
  astrid: ['Astrid Lindqvist', 'owner'],
  bo: ['Bo Lindqvist', 'owner'],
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

/** Moves the clock, and every session with it, so nobody is signed out for being idle. */
async function sessionsNow(at = now): Promise<void> {
  t.clock.now = at;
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
  await sessionsNow();
  await t.db.delete(notifications);
  await t.db.delete(tasks);
  await t.db.delete(projectMembers);
  await t.db.delete(projects);
  for (const who of everyone) await setMember(who, { role: cast[who][1], status: 'active' });
});

const setMember = (who: Who, change: { role?: SessionRole; status?: 'active' | 'disabled' }) =>
  t.db.update(memberships).set(change).where(eq(memberships.id, member[who]));

const get = (path: string, who: Who = 'johan') =>
  t.request('GET', `${api}${path}`, { cookies: [session[who]] });
const post = (path: string, payload: object, who: Who = 'johan') =>
  t.request('POST', `${api}${path}`, { cookies: [session[who]], payload });
const put = (id: string, payload: object, who: Who = 'johan') =>
  t.request('PUT', `${api}/tasks/${id}`, { cookies: [session[who]], payload });
const remove = (id: string, who: Who = 'johan') =>
  t.request('DELETE', `${api}/tasks/${id}`, { cookies: [session[who]] });
const setStatus = (id: string, from: string, to: string, who: Who = 'johan') =>
  post(`/tasks/${id}/status`, { from, to }, who);

const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
const refusal = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).code];
const refusedField = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).fields];
const cannot = (field: 'projectId' | 'assigneeId') => [
  422,
  { [`body.${field}`]: 'cannot_be_chosen' },
];

/** A project with these people on it, straight into the database. */
async function project(
  name: string,
  on: readonly Who[] = [],
  status: ProjectStatus = 'active',
): Promise<string> {
  const id = randomUUID();
  const at = new Date(t.clock.now);
  await t.db.insert(projects).values({ id, companyId, name, status, createdAt: at, updatedAt: at });
  if (on.length > 0) {
    await t.db
      .insert(projectMembers)
      .values(
        on.map((who) => ({ id: randomUUID(), companyId, projectId: id, userId: people[who].id })),
      );
  }
  return id;
}
const setProject = (id: string, status: ProjectStatus) =>
  t.db.update(projects).set({ status }).where(eq(projects.id, id));
const takeOff = (projectId: string) =>
  t.db.delete(projectMembers).where(eq(projectMembers.projectId, projectId));

async function add(title: string, more: Partial<TaskInput> = {}, who: Who = 'johan') {
  const res = await post('/tasks', { ...emptyTask, title, ...more }, who);
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Task>();
}
async function read(id: string, who: Who = 'johan'): Promise<Task> {
  const res = await get(`/tasks/${id}`, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Task>();
}
async function list(query = '', who: Who = 'johan'): Promise<TaskPage> {
  const res = await get(`/tasks${query}`, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<TaskPage>();
}
const titles = async (query = '', who: Who = 'johan') =>
  (await list(query, who)).items.map((item) => item.title);

/** A task as the form sends it back: what it holds, and the version it started from. */
function saveOf(task: Task, change: Partial<TaskInput> = {}) {
  return {
    title: task.title,
    description: task.description,
    projectId: task.project?.id ?? null,
    assigneeId: task.assignee?.id ?? null,
    dueOn: task.dueOn,
    priority: task.priority,
    status: task.status,
    updatedAt: task.updatedAt,
    ...change,
  };
}

describe('adding and reading a task (§4)', () => {
  it('keeps every field, and gives it back with names', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const res = await post('/tasks', {
      title: 'Beställ bord',
      description: 'Sex runda.\nOljad ek.',
      projectId: terrace,
      assigneeId: member.layla,
      dueOn: '2027-01-12',
      priority: 'urgent',
      status: 'in_progress',
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const created = res.json<Task>();
    expect(created).toEqual({
      id: created.id,
      title: 'Beställ bord',
      description: 'Sex runda.\nOljad ek.',
      project: { id: terrace, name: 'Uteservering', status: 'active' },
      assignee: { id: member.layla, name: 'Layla Haddad', active: true },
      dueOn: '2027-01-12',
      due: 'overdue',
      priority: 'urgent',
      status: 'in_progress',
      doneAt: null,
      createdBy: 'Johan Ek',
      updatedBy: 'Johan Ek',
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      canDelete: true,
    });
    const again = await get(`/tasks/${created.id}`);
    expect(again.json()).toEqual(created);
    expect(again.headers['cache-control']).toBe('no-store');
  });

  it('needs only a title, and answers 422 with the field’s code for anything wrong', async () => {
    expect(await add('Ring kommunen')).toMatchObject({
      description: null,
      project: null,
      assignee: null,
      dueOn: null,
      due: null,
      priority: 'normal',
      status: 'todo',
    });
    const res = await post('/tasks', {
      ...emptyTask,
      title: ' ',
      description: 'x'.repeat(5001),
      dueOn: '2027-02-30',
    });
    expect([res.statusCode, Object.keys(errorOf(res).fields ?? {}).sort()]).toEqual([
      422,
      ['body.description', 'body.dueOn', 'body.title'],
    ]);
    expect(await titles('?assignee=anyone')).toEqual(['Ring kommunen']);
  });

  it('takes the creator from the session: a body naming one is refused', async () => {
    for (const extra of [
      { createdBy: people.astrid.id },
      { updatedBy: people.astrid.id },
      { doneAt: new Date(now).toISOString() },
      { companyId },
    ]) {
      const res = await post('/tasks', { ...emptyTask, title: 'In someone’s name', ...extra });
      expect([Object.keys(extra), res.statusCode]).toEqual([Object.keys(extra), 422]);
    }
    const { id } = await add('Mine');
    const [row] = await t.db.select().from(tasks).where(eq(tasks.id, id));
    expect([row?.createdBy, row?.updatedBy]).toEqual([people.johan.id, people.johan.id]);
  });

  it('stores script and SQL as plain text', async () => {
    const title = `<img src=x onerror=alert(1)>' OR 1=1 --`;
    const description = `=1+1\n'); DROP TABLE tasks; --`;
    const { id } = await add(title, { description });
    expect(await read(id)).toMatchObject({ title, description });
  });

  it('answers 404 for one that doesn’t exist, on every route', async () => {
    const id = randomUUID();
    const answers = [
      await get(`/tasks/${id}`),
      await put(id, { ...emptyTask, title: 'Nothing', updatedAt: new Date().toISOString() }),
      await setStatus(id, 'todo', 'done'),
      await remove(id),
    ];
    expect(answers.map(refusal)).toEqual(answers.map(() => [404, 'NOT_FOUND']));
    expect((await get('/tasks/not-an-id')).statusCode).toBe(422);
  });
});

describe('who sees which task (ADM-1, §5)', () => {
  it('is every one for Owners and Managers; their own and their projects’ for an Employee', async () => {
    const theirs = await project('Uteservering', ['layla', 'omar']);
    const others = await project('Hemsida', ['omar']);
    await add('A', { projectId: theirs, assigneeId: member.omar });
    await add('B', { projectId: theirs });
    await add('C', { projectId: others, assigneeId: member.omar });
    await add('D', { assigneeId: member.layla });
    await add('E', { assigneeId: member.johan });
    await add('F');
    for (const who of ['astrid', 'johan'] as const) {
      expect((await list('?assignee=anyone', who)).total).toBe(6);
    }
    const seen = await list('?assignee=anyone', 'layla');
    expect([seen.items.map((item) => item.title).sort(), seen.total]).toEqual([['A', 'B', 'D'], 3]);
    expect((await list('?assignee=anyone', 'omar')).total).toBe(3);
    expect(await list('?assignee=anyone', 'elin')).toEqual({ items: [], total: 0, page: 1 });
  });

  it('gives a filter for a project or person out of reach nothing, and a total of 0', async () => {
    const others = await project('Hemsida', ['omar']);
    await add('Hemligt', { projectId: others, assigneeId: member.omar });
    for (const query of [
      `?assignee=anyone&project=${others}`,
      `?assignee=${member.omar}`,
      `?assignee=unassigned&project=${others}`,
      `?assignee=anyone&project=${randomUUID()}`,
    ]) {
      expect([query, await list(query, 'layla')]).toEqual([
        query,
        { items: [], total: 0, page: 1 },
      ]);
    }
  });

  it('makes one out of reach look like one that doesn’t exist, on every route', async () => {
    const others = await project('Hemsida', ['omar']);
    const task = await add('Hemligt', { projectId: others, assigneeId: member.omar });
    const nothing = await get(`/tasks/${randomUUID()}`, 'layla');
    const answers = [
      await get(`/tasks/${task.id}`, 'layla'),
      await put(task.id, saveOf(task, { title: 'Changed' }), 'layla'),
      await setStatus(task.id, 'todo', 'done', 'layla'),
      await remove(task.id, 'layla'),
    ];
    for (const res of answers) {
      expect(refusal(res)).toEqual(refusal(nothing));
      expect(res.body).not.toContain('Hemligt');
    }
    expect(await read(task.id)).toEqual(task);
  });

  it('ends as soon as they’re taken off the project', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await add('Beställ bord', { projectId: terrace });
    expect((await get(`/tasks/${task.id}`, 'layla')).statusCode).toBe(200);
    await takeOff(terrace);
    expect(refusal(await get(`/tasks/${task.id}`, 'layla'))).toEqual([404, 'NOT_FOUND']);
    expect(await list('?assignee=anyone', 'layla')).toEqual({ items: [], total: 0, page: 1 });
  });

  it('stays with a former Manager for the tasks that are theirs, and ends for the rest', async () => {
    const terrace = await project('Uteservering');
    const theirs = await add('Mina', { projectId: terrace, assigneeId: member.sara }, 'sara');
    const other = await add('Andras', { projectId: terrace }, 'sara');
    await setMember('sara', { role: 'employee' });
    expect(await titles('?assignee=anyone', 'sara')).toEqual(['Mina']);
    expect((await read(theirs.id, 'sara')).title).toBe('Mina');
    expect((await get(`/tasks/${other.id}`, 'sara')).statusCode).toBe(404);
  });

  it('gives names only: no email, role or account ID', async () => {
    const terrace = await project('Uteservering', ['layla', 'omar']);
    const { id } = await add('Beställ bord', { projectId: terrace, assigneeId: member.omar });
    const seen = JSON.stringify([
      await read(id, 'layla'),
      await list('?assignee=anyone', 'layla'),
      (await get(`/tasks/people?project=${terrace}`, 'layla')).json(),
    ]);
    for (const hidden of ['@', people.omar.id, people.johan.id, 'manager', 'employee', 'owner']) {
      expect(seen).not.toContain(hidden);
    }
  });
});

/** Who may give whom a task (§5), by the asker's role and where the task is. */
const canGive = {
  /** Someone on the project, or an Owner or Manager, who sees every project. */
  'on a project': (_asker: Who, to: Who, on: readonly Who[]) =>
    on.includes(to) || cast[to][1] !== 'employee',
  /** Anyone for the Owners and Managers; an Employee only themselves. */
  'without a project': (asker: Who, to: Who) => cast[asker][1] !== 'employee' || asker === to,
};

describe('whom a task can be given to (§5, §14)', () => {
  const on: readonly Who[] = ['layla', 'omar', 'sara'];
  // One of each role, on the project or not. Omar is on it; Elin isn't, so she can't ask about it.
  const askers = ['astrid', 'johan', 'sara', 'layla'] as const;

  it.each(
    askers.flatMap((asker) =>
      (['on a project', 'without a project'] as const).map((place) => [asker, place] as const),
    ),
  )('by %s, %s: exactly the people the form offers, and nobody else', async (asker, place) => {
    const projectId = place === 'on a project' ? await project('Uteservering', on) : null;
    const offered = (
      await get(`/tasks/people${projectId === null ? '' : `?project=${projectId}`}`, asker)
    ).json<AssignablePeople>();
    expect(offered.you).toBe(member[asker]);
    for (const to of everyone) {
      const allowed = canGive[place](asker, to, on);
      const res = await post(
        '/tasks',
        { ...emptyTask, title: `For ${to}`, projectId, assigneeId: member[to] },
        asker,
      );
      expect([to, res.statusCode]).toEqual([to, allowed ? 201 : 422]);
      if (!allowed) expect(refusedField(res)).toEqual(cannot('assigneeId'));
      // Whoever gets it can open it, whatever their role (§5).
      else expect((await read(res.json<Task>().id, to)).assignee?.id).toBe(member[to]);
      expect([to, offered.people.some((person) => person.id === member[to])]).toEqual([
        to,
        allowed,
      ]);
    }
  });

  it('is nobody unknown, from another company, or by an account’s ID: all look the same', async () => {
    const otherCompany = await t.addCompany(
      `other-${randomUUID().slice(0, 8)}`,
      'Bergmann Haustechnik GmbH',
    );
    const greta = await t.addPerson('Greta Bergmann', `greta-${randomUUID()}@bergmann.example`);
    const hers = await t.addMember(otherCompany, greta.id, 'owner');
    for (const wrong of [randomUUID(), hers, people.layla.id]) {
      const res = await post('/tasks', { ...emptyTask, title: 'Bord', assigneeId: wrong });
      expect(refusedField(res)).toEqual(cannot('assigneeId'));
    }
    expect(await t.db.$count(tasks)).toBe(0);
  });

  it('keeps an Employee’s task without a project theirs: not nobody’s, and not handed on', async () => {
    const nobodys = await post('/tasks', { ...emptyTask, title: 'Bord' }, 'layla');
    expect(refusedField(nobodys)).toEqual(cannot('assigneeId'));
    const mine = await add('Bord', { assigneeId: member.layla }, 'layla');
    for (const assigneeId of [null, member.omar, member.johan]) {
      const res = await put(mine.id, saveOf(mine, { assigneeId }), 'layla');
      expect(refusedField(res)).toEqual(cannot('assigneeId'));
    }
    expect(await read(mine.id, 'layla')).toEqual(mine);
    // A Manager can.
    expect((await put(mine.id, saveOf(mine, { assigneeId: member.omar }))).statusCode).toBe(200);
  });

  it('leaves someone switched off their tasks, marked, and gives them no new ones', async () => {
    const terrace = await project('Uteservering', ['omar']);
    const task = await add('Bord', { projectId: terrace, assigneeId: member.omar });
    await setMember('omar', { status: 'disabled' });
    const off = { id: member.omar, name: 'Omar Öst', active: false };
    expect((await read(task.id)).assignee).toEqual(off);
    expect((await list(`?assignee=${member.omar}`)).items[0]?.assignee).toEqual(off);
    // Everything else can be saved around them, but moving the task means choosing someone.
    const saved = await put(task.id, saveOf(task, { title: 'Runda bord' }));
    expect(saved.json()).toMatchObject({ title: 'Runda bord', assignee: off });
    const moved = await put(task.id, saveOf(saved.json<Task>(), { projectId: null }));
    expect(refusedField(moved)).toEqual(cannot('assigneeId'));
    const another = { ...emptyTask, title: 'Stolar', assigneeId: member.omar };
    expect(refusedField(await post('/tasks', another))).toEqual(cannot('assigneeId'));
    expect(refusedField(await post('/tasks', { ...another, projectId: terrace }))).toEqual(
      cannot('assigneeId'),
    );
    // They're offered as a filter, and marked.
    const offered = (await get('/tasks/people')).json<AssignablePeople>().people;
    expect(offered).toContainEqual(off);
    expect(offered).toContainEqual({ id: member.layla, name: 'Layla Haddad', active: true });
  });
});

describe('choosing people and projects (§11, §14)', () => {
  it('gives an Employee the people on that project and who runs the company, not colleagues', async () => {
    const terrace = await project('Uteservering', ['layla', 'omar']);
    const res = await get(`/tasks/people?project=${terrace}`, 'layla');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(
      res
        .json<AssignablePeople>()
        .people.map((person) => person.name)
        .sort(),
    ).toEqual([
      'Astrid Lindqvist',
      'Bo Lindqvist',
      'Johan Ek',
      'Layla Haddad',
      'Omar Öst',
      'Sara Holm',
    ]);
    expect(res.body).not.toContain('Elin');
  });

  it('answers 404 for the people of a project out of reach, like one that doesn’t exist', async () => {
    const others = await project('Hemsida', ['omar']);
    for (const id of [others, randomUUID()]) {
      expect(refusal(await get(`/tasks/people?project=${id}`, 'layla'))).toEqual([
        404,
        'NOT_FOUND',
      ]);
    }
    expect((await get(`/tasks/people?project=${others}`)).statusCode).toBe(200);
  });

  it('offers the projects within reach that aren’t archived', async () => {
    const active = await project('Uteservering', ['layla']);
    const done = await project('Inventering', ['layla'], 'done');
    await project('Mässan', ['layla'], 'archived');
    const others = await project('Hemsida', ['omar']);
    const choices = async (who: Who) =>
      (await get('/tasks/projects', who)).json<ProjectChoices>().projects;
    expect(await choices('layla')).toEqual([
      { id: active, name: 'Uteservering', status: 'active' },
      { id: done, name: 'Inventering', status: 'done' },
    ]);
    expect((await choices('johan')).map((one) => one.id).sort()).toEqual(
      [active, done, others].sort(),
    );
    expect(await choices('elin')).toEqual([]);
  });
});

describe('who changes a task (§5)', () => {
  it('is everyone who sees it: an Employee changes any task on their project', async () => {
    const terrace = await project('Uteservering', ['layla', 'omar']);
    const task = await add('Bord', { projectId: terrace, assigneeId: member.omar });
    const saved = await put(
      task.id,
      saveOf(task, { title: 'Runda bord', dueOn: '2027-02-01', assigneeId: member.layla }),
      'layla',
    );
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json()).toMatchObject({
      title: 'Runda bord',
      dueOn: '2027-02-01',
      assignee: { name: 'Layla Haddad' },
      createdBy: 'Johan Ek',
      updatedBy: 'Layla Haddad',
      canDelete: false,
    });
    expect((await setStatus(task.id, 'todo', 'done', 'omar')).json()).toMatchObject({
      status: 'done',
      updatedBy: 'Omar Öst',
    });
  });

  it('puts a task only on a project the person can see', async () => {
    const mine = await project('Uteservering', ['layla']);
    const others = await project('Hemsida', ['omar']);
    for (const projectId of [others, randomUUID()]) {
      const res = await post(
        '/tasks',
        { ...emptyTask, title: 'Bord', projectId, assigneeId: member.layla },
        'layla',
      );
      expect(refusedField(res)).toEqual(cannot('projectId'));
    }
    const task = await add('Bord', { projectId: mine, assigneeId: member.layla }, 'layla');
    const moved = await put(task.id, saveOf(task, { projectId: others }), 'layla');
    expect(refusedField(moved)).toEqual(cannot('projectId'));
    // Off the project altogether, it can only be their own.
    const own = await put(task.id, saveOf(task, { projectId: null }), 'layla');
    expect(own.json()).toMatchObject({ project: null, assignee: { id: member.layla } });
  });

  it('refuses a move that would leave it with someone who can’t open it', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const other = await project('Hemsida', ['omar']);
    const task = await add('Bord', { projectId: terrace, assigneeId: member.layla });
    expect(refusedField(await put(task.id, saveOf(task, { projectId: other })))).toEqual(
      cannot('assigneeId'),
    );
    const moved = await put(task.id, saveOf(task, { projectId: other, assigneeId: member.omar }));
    expect(moved.json()).toMatchObject({ project: { id: other }, assignee: { id: member.omar } });
  });

  it('leaves someone taken off the project the tasks they finished, and lets them hand on none', async () => {
    const terrace = await project('Uteservering', ['layla', 'omar']);
    const task = await add('Bord', { projectId: terrace, assigneeId: member.layla });
    const done = (await setStatus(task.id, 'todo', 'done', 'layla')).json<Task>();
    await takeOff(terrace);
    expect((await read(task.id, 'layla')).status).toBe('done');
    // They don't see who's on the project any more, so there's nobody to choose.
    expect((await get(`/tasks/people?project=${terrace}`, 'layla')).statusCode).toBe(404);
    for (const assigneeId of [null, member.omar, member.johan]) {
      const res = await put(task.id, saveOf(done, { assigneeId }), 'layla');
      expect(refusedField(res)).toEqual(cannot('assigneeId'));
    }
    const saved = await put(task.id, saveOf(done, { title: 'Runda bord' }), 'layla');
    expect(saved.json()).toMatchObject({ title: 'Runda bord', assignee: { id: member.layla } });
  });

  it('isn’t another site, without the CSRF token', async () => {
    const task = await add('Bord');
    for (const [method, url, payload] of [
      ['POST', '/tasks', { ...emptyTask, title: 'From elsewhere' }],
      ['PUT', `/tasks/${task.id}`, saveOf(task, { title: 'From elsewhere' })],
      ['POST', `/tasks/${task.id}/status`, { from: 'todo', to: 'done' }],
      ['DELETE', `/tasks/${task.id}`, undefined],
    ] as const) {
      const res = await t.app.inject({
        method,
        url: `${api}${url}`,
        ...(payload === undefined ? {} : { payload }),
        headers: { cookie: session.johan, origin: 'https://elsewhere.example' },
      });
      expect([method, url, res.statusCode]).toEqual([method, url, 403]);
    }
    expect(await read(task.id)).toEqual(task);
  });
});

describe('deleting a task (§4, §5)', () => {
  it('is for whoever created it and any Owner or Manager; a refusal is logged', async () => {
    const terrace = await project('Uteservering', ['layla', 'omar']);
    const byManager = await add('Bord', { projectId: terrace, assigneeId: member.layla });
    const byLayla = await add('Stolar', { projectId: terrace }, 'layla');
    const events = await t.storedDuring('access_denied', async () => {
      // Having the task isn't enough, and nor is being on the project.
      expect(refusal(await remove(byManager.id, 'layla'))).toEqual([403, 'FORBIDDEN']);
      expect(refusal(await remove(byLayla.id, 'omar'))).toEqual([403, 'FORBIDDEN']);
    });
    expect(events.map((event) => event.userId).sort()).toEqual(
      [people.layla.id, people.omar.id].sort(),
    );
    expect(JSON.stringify(events)).not.toContain('Bord');
    expect((await read(byLayla.id, 'layla')).canDelete).toBe(true);
    expect((await read(byLayla.id, 'omar')).canDelete).toBe(false);
    const gone = await remove(byLayla.id, 'layla');
    expect([gone.statusCode, gone.body]).toEqual([204, '']);
    expect((await remove(byManager.id, 'sara')).statusCode).toBe(204);
    expect(await t.db.$count(tasks)).toBe(0);
  });

  it('isn’t for whoever created it once they can’t see it any more', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await add('Bord', { projectId: terrace }, 'layla');
    await takeOff(terrace);
    expect(refusal(await remove(task.id, 'layla'))).toEqual([404, 'NOT_FOUND']);
    expect(await t.db.$count(tasks)).toBe(1);
  });
});

describe('a project that’s done (§3)', () => {
  it('takes no new tasks, and its own can still be changed', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const inside = await add('Bord', { projectId: terrace });
    const outside = await add('Stolar');
    await setProject(terrace, 'done');
    const added = await post('/tasks', { ...emptyTask, title: 'Parasoll', projectId: terrace });
    expect(refusal(added)).toEqual([409, 'PROJECT_DONE']);
    const moved = await put(outside.id, saveOf(outside, { projectId: terrace }));
    expect(refusal(moved)).toEqual([409, 'PROJECT_DONE']);
    const saved = await put(inside.id, saveOf(inside, { title: 'Runda bord' }), 'layla');
    expect(saved.json()).toMatchObject({ title: 'Runda bord', project: { status: 'done' } });
    expect((await setStatus(inside.id, 'todo', 'done', 'layla')).statusCode).toBe(200);
    // Someone who can't see the project isn't told that it's done.
    const outOfReach = await post(
      '/tasks',
      { ...emptyTask, title: 'Bord', projectId: terrace, assigneeId: member.elin },
      'elin',
    );
    expect(refusedField(outOfReach)).toEqual(cannot('projectId'));
  });
});

describe('a project that’s archived (§3)', () => {
  it('makes its tasks read-only for everyone', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await add('Bord', { projectId: terrace, assigneeId: member.layla });
    const outside = await add('Stolar');
    await setProject(terrace, 'archived');
    for (const who of ['astrid', 'johan', 'layla'] as const) {
      const answers = [
        await put(task.id, saveOf(task, { title: 'Changed' }), who),
        await put(task.id, saveOf(task, { projectId: null }), who), // nor taken out of it
        await setStatus(task.id, 'todo', 'done', who),
        await post(
          '/tasks',
          { ...emptyTask, title: 'New', projectId: terrace, assigneeId: member.layla },
          who,
        ),
      ];
      expect(answers.map(refusal)).toEqual(answers.map(() => [409, 'PROJECT_ARCHIVED']));
    }
    expect(refusal(await remove(task.id))).toEqual([409, 'PROJECT_ARCHIVED']);
    expect(refusal(await put(outside.id, saveOf(outside, { projectId: terrace })))).toEqual([
      409,
      'PROJECT_ARCHIVED',
    ]);
    expect(await read(task.id, 'layla')).toMatchObject({
      title: 'Bord',
      project: { status: 'archived' },
    });
    await setProject(terrace, 'active');
    expect((await setStatus(task.id, 'todo', 'done', 'layla')).statusCode).toBe(200);
  });

  it('takes its tasks out of the lists, unless it’s the project asked for', async () => {
    const terrace = await project('Uteservering', ['layla'], 'active');
    await add('Bord', { projectId: terrace, assigneeId: member.layla });
    await add('Stolar', { assigneeId: member.layla });
    await setProject(terrace, 'archived');
    expect(await list('', 'layla')).toMatchObject({ total: 1, items: [{ title: 'Stolar' }] });
    expect(await titles('?assignee=anyone')).toEqual(['Stolar']);
    expect(await titles(`?assignee=anyone&project=${terrace}`, 'layla')).toEqual(['Bord']);
  });
});

describe('two people at once (§4, §14)', () => {
  it('refuses the second save instead of overwriting the first', async () => {
    const task = await add('Bord');
    const first = await put(task.id, saveOf(task, { description: 'Sex.' }), 'astrid');
    const second = await put(task.id, saveOf(task, { title: 'Runda bord' }));
    expect(refusal(second)).toEqual([409, 'CHANGED_MEANWHILE']);
    const current = await read(task.id);
    expect(current).toEqual(first.json());
    expect((await put(task.id, saveOf(current, { title: 'Runda bord' }))).statusCode).toBe(200);
  });

  it('refuses a change from a status it no longer has', async () => {
    const task = await add('Bord');
    await setStatus(task.id, 'todo', 'done', 'astrid');
    await setStatus(task.id, 'done', 'todo', 'astrid');
    await setStatus(task.id, 'todo', 'in_progress', 'astrid');
    // Johan's page still says To do.
    expect(refusal(await setStatus(task.id, 'todo', 'done'))).toEqual([409, 'CHANGED_MEANWHILE']);
    expect((await read(task.id)).status).toBe('in_progress');
    // And a form opened before the status moved is behind too.
    expect(refusal(await put(task.id, saveOf(task)))).toEqual([409, 'CHANGED_MEANWHILE']);
  });

  it('lets only one of two changes sent at the same moment through', async () => {
    const task = await add('Bord');
    const moves = await Promise.all(
      ['in_progress', 'done'].map((to) => setStatus(task.id, 'todo', to)),
    );
    expect(moves.map((res) => res.statusCode).sort()).toEqual([200, 409]);
    const current = await read(task.id);
    const saves = await Promise.all(
      ['One', 'Two'].map((title) => put(task.id, saveOf(current, { title }))),
    );
    expect(saves.map((res) => res.statusCode).sort()).toEqual([200, 409]);
  });

  it.each([
    ['archived', [409, 'PROJECT_ARCHIVED']],
    ['done', [409, 'PROJECT_DONE']],
  ] as const)('waits for a project just being %s, and leaves no row', async (status, expected) => {
    const terrace = await project('Uteservering');
    const { running } = await t.db.transaction(async (tx) => {
      await tx.select().from(companies).where(eq(companies.id, companyId)).for('update');
      const adding = post('/tasks', { ...emptyTask, title: 'Bord', projectId: terrace });
      await wait(250); // it now waits for the company's row
      await tx.update(projects).set({ status }).where(eq(projects.id, terrace));
      // Wrapped, so the transaction can end before the request does.
      return { running: adding };
    });
    expect(refusal(await running)).toEqual(expected);
    expect(await t.db.$count(tasks)).toBe(0);
  });

  it('adds and changes many at once without a deadlock', async () => {
    const terrace = await project('Uteservering', ['layla', 'omar']);
    const added = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        post('/tasks', {
          ...emptyTask,
          title: `Task ${i}`,
          projectId: i % 2 === 0 ? terrace : null,
          assigneeId: i % 3 === 0 ? member.layla : null,
        }),
      ),
    );
    expect(added.map((res) => res.statusCode)).toEqual(added.map(() => 201));
    const moved = await Promise.all(
      added.map((res) => setStatus(res.json<Task>().id, 'todo', 'done')),
    );
    expect(moved.map((res) => res.statusCode)).toEqual(moved.map(() => 200));
  });
});

describe('when it was finished (§4, §10)', () => {
  it('is the last time it was set to done, and nothing once it’s reopened', async () => {
    const task = await add('Bord');
    await sessionsNow(t.clock.now + hour);
    const done = (await setStatus(task.id, 'todo', 'done')).json<Task>();
    expect(done.doneAt).toBe(new Date(now + hour).toISOString());
    // Saving something else leaves it, through the form.
    await sessionsNow(t.clock.now + hour);
    const saved = (await put(done.id, saveOf(done, { title: 'Runda bord' }))).json<Task>();
    expect(saved).toMatchObject({ doneAt: done.doneAt, status: 'done' });
    expect((await setStatus(task.id, 'done', 'todo')).json<Task>().doneAt).toBeNull();
    const again = await read(task.id);
    const finished = await put(task.id, saveOf(again, { status: 'done' }));
    expect(finished.json<Task>().doneAt).toBe(new Date(now + 2 * hour).toISOString());
  });
});

describe('the list (§6)', () => {
  it('opens on the reader’s own open tasks', async () => {
    await add('Min', { assigneeId: member.johan });
    await add('Min, påbörjad', { assigneeId: member.johan, status: 'in_progress' });
    await add('Min, klar', { assigneeId: member.johan, status: 'done' });
    await add('Någon annans', { assigneeId: member.layla });
    await add('Ingens');
    expect(await list()).toMatchObject({ total: 2, page: 1 });
    expect((await titles()).sort()).toEqual(['Min', 'Min, påbörjad']);
  });

  it('is by due date, then by priority, and the ones without a date come last', async () => {
    for (const [title, dueOn, priority] of [
      ['No date, low', null, 'low'],
      ['No date, urgent', null, 'urgent'],
      ['Friday, normal', '2027-01-15', 'normal'],
      ['Friday, urgent', '2027-01-15', 'urgent'],
      ['Friday, low', '2027-01-15', 'low'],
      ['Friday, high', '2027-01-15', 'high'],
      ['Late, low', '2027-01-04', 'low'],
      ['Next year', '2028-01-01', 'urgent'],
    ] as const) {
      t.clock.now += 1000;
      await add(title, { dueOn, priority });
    }
    const expected = [
      'Late, low',
      'Friday, urgent',
      'Friday, high',
      'Friday, normal',
      'Friday, low',
      'Next year',
      'No date, urgent',
      'No date, low',
    ];
    expect(await titles('?assignee=anyone')).toEqual(expected);
    expect(await titles('?assignee=anyone&status=todo')).toEqual(expected);
  });

  it('shows the finished ones with the most recent first', async () => {
    for (const [title, dueOn] of [
      ['First', '2027-01-01'],
      ['Second', null],
      ['Third', '2027-03-01'],
    ] as const) {
      const { id } = await add(title, { dueOn, priority: 'urgent' });
      await sessionsNow(t.clock.now + hour);
      await setStatus(id, 'todo', 'done');
    }
    expect(await titles('?assignee=anyone&status=done')).toEqual(['Third', 'Second', 'First']);
  });

  it('has everything a line needs, and nothing more', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const { id } = await add('Bord', {
      projectId: terrace,
      assigneeId: member.layla,
      description: 'Sex runda.',
      dueOn: '2027-01-13',
    });
    expect((await list('', 'layla')).items).toEqual([
      {
        id,
        title: 'Bord',
        project: { id: terrace, name: 'Uteservering' },
        assignee: { id: member.layla, name: 'Layla Haddad', active: true },
        dueOn: '2027-01-13',
        due: 'today',
        priority: 'normal',
        status: 'todo',
        doneAt: null,
      },
    ]);
  });

  /** The 13th is today; the week ends on the 19th. */
  async function several(): Promise<string> {
    const terrace = await project('Uteservering', ['layla', 'omar']);
    for (const [title, more] of [
      ['a', { projectId: terrace, assigneeId: member.layla, dueOn: '2027-01-12' }],
      ['b', { projectId: terrace, assigneeId: member.omar, dueOn: '2027-01-13' }],
      ['c', { projectId: terrace, dueOn: '2027-01-19', status: 'in_progress' }],
      ['d', { assigneeId: member.layla, dueOn: '2027-01-20' }],
      ['e', { assigneeId: member.layla }],
      ['f', { projectId: terrace, assigneeId: member.layla, dueOn: '2027-01-01', status: 'done' }],
    ] as const) {
      await add(title, more);
    }
    return terrace;
  }

  it.each([
    ['anyone', '?assignee=anyone', 'abcde'],
    ['a person', '?assignee=LAYLA', 'ade'],
    ['nobody', '?assignee=unassigned', 'c'],
    ['a project', '?assignee=anyone&project=PROJECT', 'abc'],
    ['no project', '?assignee=anyone&project=none', 'de'],
    ['to do', '?assignee=anyone&status=todo', 'abde'],
    ['in progress', '?assignee=anyone&status=in_progress', 'c'],
    ['done', '?assignee=anyone&status=done', 'f'],
    ['overdue, which a finished one never is', '?assignee=anyone&due=overdue', 'a'],
    ['overdue and done', '?assignee=anyone&status=done&due=overdue', ''],
    ['today', '?assignee=anyone&due=today', 'b'],
    ['the next 7 days, today with them', '?assignee=anyone&due=week', 'bc'],
    ['no date', '?assignee=anyone&due=none', 'e'],
    ['a person, a project and a date', '?assignee=LAYLA&project=PROJECT&due=overdue', 'a'],
    ['nobody’s, in progress, this week', '?assignee=unassigned&status=in_progress&due=week', 'c'],
  ])('filters by %s, with the total to match', async (_, query, expected) => {
    const terrace = await several();
    const asked = query.replace('LAYLA', member.layla).replace('PROJECT', terrace);
    const found = await list(asked);
    expect([found.items.map((item) => item.title).join(''), found.total]).toEqual([
      expected,
      expected.length,
    ]);
  });

  it('goes by the day it is at the company, on both sides of midnight', async () => {
    await add('Due on the 13th', { dueOn: '2027-01-13' });
    const seen = async () => {
      const [item] = (await list('?assignee=anyone')).items;
      return [
        item?.due,
        await titles('?assignee=anyone&due=today'),
        await titles('?assignee=anyone&due=overdue'),
      ];
    };
    // One minute before midnight in Stockholm, and one after. In UTC it's still the 13th.
    await sessionsNow(Date.parse('2027-01-13T22:59:00.000Z'));
    expect(await seen()).toEqual(['today', ['Due on the 13th'], []]);
    await sessionsNow(Date.parse('2027-01-13T23:01:00.000Z'));
    expect(await seen()).toEqual(['overdue', [], ['Due on the 13th']]);
  });

  it('comes in pages of 50 with the total, and no task twice', async () => {
    const at = new Date(now);
    await t.db.insert(tasks).values(
      Array.from({ length: 60 }, () => ({
        id: randomUUID(),
        companyId,
        title: 'The same title',
        priority: 'normal' as const,
        status: 'todo' as const,
        createdAt: at,
        updatedAt: at,
      })),
    );
    const pages = [
      await list('?assignee=anyone'),
      await list('?assignee=anyone&page=2'),
      await list('?assignee=anyone&page=3'),
    ];
    expect(pages.map((page) => [page.page, page.items.length, page.total])).toEqual([
      [1, 50, 60],
      [2, 10, 60],
      [3, 0, 60],
    ]);
    expect(new Set(pages.flatMap((page) => page.items.map((item) => item.id))).size).toBe(60);
  });
});

describe('who hears about a task (§9)', () => {
  const bell = async (who: Who) =>
    (await get('/notifications', who)).json<NotificationPage>().items;

  it('is the person it’s given to, with the title and who gave it', async () => {
    const task = await add('Laga pannan', { assigneeId: member.layla });
    expect(await bell('layla')).toEqual([
      expect.objectContaining({
        type: 'task.assigned',
        actor: { name: 'Johan Ek' },
        params: {},
        subject: { label: 'Laga pannan', path: `/tasks/${task.id}` },
      }),
    ]);
    // Handed on: the new one hears it too. Saving without changing the person says nothing.
    await put(task.id, saveOf(task, { assigneeId: member.omar }), 'astrid');
    expect(await bell('omar')).toMatchObject([{ count: 1, actor: { name: 'Astrid Lindqvist' } }]);
    const current = await read(task.id);
    await put(task.id, saveOf(current, { title: 'Laga pannan nu' }), 'astrid');
    await setStatus(task.id, 'todo', 'done');
    expect(await bell('omar')).toMatchObject([{ count: 1, subject: { label: 'Laga pannan nu' } }]);
    expect(await bell('johan')).toEqual([]);
    // What's stored names no title.
    const stored = await t.db.select().from(notifications);
    expect(JSON.stringify(stored)).not.toContain('Laga');
    expect(stored.map((row) => row.params)).toEqual([{}, {}]);
  });

  it('isn’t the person who does it, nor someone the save was refused for', async () => {
    const terrace = await project('Uteservering', ['layla']);
    await add('Min egen', { assigneeId: member.johan });
    await add('Min egen', { assigneeId: member.layla }, 'layla');
    await post('/tasks', {
      ...emptyTask,
      title: 'Bord',
      projectId: terrace,
      assigneeId: member.omar, // not on it
    });
    expect(await t.db.$count(notifications)).toBe(0);
  });

  it('says nothing of the title once they can’t open it', async () => {
    const terrace = await project('Uteservering', ['layla']);
    const task = await add('Laga pannan', { projectId: terrace, assigneeId: member.layla });
    await put(task.id, saveOf(task, { assigneeId: null }));
    // Still on the project, so still readable.
    expect(await bell('layla')).toMatchObject([{ subject: { label: 'Laga pannan' } }]);
    await takeOff(terrace);
    const res = await get('/notifications', 'layla');
    expect(res.json<NotificationPage>().items).toMatchObject([
      { subject: 'gone', actor: null, params: {} },
    ]);
    expect(res.body).not.toContain('Laga');
    await remove(task.id);
    expect(await bell('layla')).toMatchObject([{ subject: 'gone' }]);
  });

  it('makes one line of twenty assignments of the same task (§14)', async () => {
    let task = await add('Bord');
    for (let i = 0; i < 40; i += 1) {
      const res = await put(
        task.id,
        saveOf(task, { assigneeId: i % 2 === 0 ? member.layla : null }),
      );
      task = res.json<Task>();
    }
    expect(await bell('layla')).toMatchObject([{ type: 'task.assigned', count: 20 }]);
  });
});

describe('the logs (LOG-2)', () => {
  it('never hold a title, a description or a project', async () => {
    const terrace = await project('Hemligt projekt', ['layla']);
    const task = await add('Hemlig uppgift', {
      description: 'Hemlig text',
      projectId: terrace,
      assigneeId: member.layla,
    });
    await put(task.id, saveOf(task, { title: 'Hemligare uppgift' }));
    await setStatus(task.id, 'todo', 'done');
    await post('/tasks', { ...emptyTask, title: '', description: 'Hemlig text' }); // a 422
    await remove(task.id, 'layla'); // a 403
    await list(`?assignee=anyone&project=${terrace}`);
    await get('/notifications', 'layla');
    await remove(task.id);
    expect(t.logText()).toContain('/tasks');
    expect(t.logText().toLowerCase()).not.toContain('hemlig');
    expect(JSON.stringify(await t.stored('access_denied')).toLowerCase()).not.toContain('hemlig');
  });
});
