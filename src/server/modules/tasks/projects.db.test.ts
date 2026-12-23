// Projects against the test database (SPEC-tasks §3, §5, §11, §14, T38): who may see and change
// them (ADM-1), the fields' 422s (INP-1), whom a project can be for and who can be on it, the three
// statuses, what a project does with its tasks (T39), two people at once, and no name in the logs
// (LOG-2). The tasks themselves are in tasks.db.test.ts. The cross-company half is
// tests/tenancy.db.test.ts, export and deletion are in personal-data.db.test.ts, and the time a list
// takes is in speed.db.test.ts. Everyone here is made up.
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
import {
  emptyProject,
  type AssignablePeople,
  type Project,
  type ProjectInput,
  type ProjectPage,
} from '../../../shared/tasks/project.ts';
import { emptyTask, type Task, type TaskInput } from '../../../shared/tasks/task.ts';
import {
  companies,
  customers,
  memberships,
  notifications,
  projectMembers,
  projects,
  tasks,
} from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const base = `/api/c/${workspace}/projects`;

type Who = 'astrid' | 'johan' | 'layla' | 'omar' | 'sven';
let t: IdentityApp;
let companyId: string;
const people = {} as Record<Who, Person>;
/** Their memberships' IDs, which name people in the API. */
const memberId = {} as Record<Who, string>;
const session = {} as Record<Exclude<Who, 'sven'>, string>;

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  companyId = await t.addCompany(workspace, 'Nordvik & Lund AB');
  for (const [key, name, role] of [
    ['astrid', 'Astrid Lindqvist', 'owner'],
    ['johan', 'Johan Ek', 'manager'],
    ['layla', 'Layla Haddad', 'employee'],
    ['omar', 'Omar Öst', 'employee'],
    ['sven', 'Sven Åberg', 'employee'],
  ] as const) {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    memberId[key] = await t.addMember(companyId, people[key].id, role);
    if (key !== 'sven') session[key] = await t.signIn(workspace, people[key]);
  }
});

afterAll(async () => {
  await t.close();
});

beforeEach(async () => {
  await t.db.delete(notifications);
  await t.db.delete(tasks);
  await t.db.delete(projectMembers);
  await t.db.delete(projects);
  await t.db.delete(customers);
  await t.db.update(memberships).set({ status: 'active' });
  t.clock.now = Date.now();
});

const as = (who: keyof typeof session) => ({ cookies: [session[who]] });
const get = (path: string, who: keyof typeof session = 'johan') =>
  t.request('GET', `${base}${path}`, as(who));
const post = (path: string, payload: object, who: keyof typeof session = 'johan') =>
  t.request('POST', `${base}${path}`, { ...as(who), payload });
const put = (id: string, payload: object, who: keyof typeof session = 'johan') =>
  t.request('PUT', `${base}/${id}`, { ...as(who), payload });
const remove = (id: string, who: keyof typeof session = 'johan') =>
  t.request('DELETE', `${base}/${id}`, as(who));

const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
const refusal = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).code];

async function addCustomer(name: string, archived = false): Promise<string> {
  const id = randomUUID();
  const at = new Date(t.clock.now);
  await t.db.insert(customers).values({
    id,
    companyId,
    kind: 'person',
    name,
    country: 'SE',
    archivedAt: archived ? at : null,
    createdAt: at,
    updatedAt: at,
  });
  return id;
}

async function add(name: string, more: Partial<ProjectInput> = {}): Promise<Project> {
  const res = await post('', { ...emptyProject, name, ...more });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Project>();
}
async function read(id: string, who: keyof typeof session = 'johan'): Promise<Project> {
  const res = await get(`/${id}`, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<Project>();
}
async function list(query = '', who: keyof typeof session = 'johan'): Promise<ProjectPage> {
  const res = await get(query, who);
  expect(res.statusCode, res.body).toBe(200);
  return res.json<ProjectPage>();
}
const names = async (query = '', who: keyof typeof session = 'johan') =>
  (await list(query, who)).items.map((item) => item.name);
const setStatus = (id: string, from: string, to: string, who: keyof typeof session = 'johan') =>
  post(`/${id}/status`, { from, to }, who);

/** A project as the form sends it back: what it holds, and the version it started from. */
function saveOf(project: Project, change: Partial<ProjectInput> = {}) {
  return {
    name: project.name,
    description: project.description,
    customerId: project.customer?.id ?? null,
    memberIds: project.members.map((person) => person.id),
    updatedAt: project.updatedAt,
    ...change,
  };
}

describe('adding and reading a project (§3)', () => {
  it('keeps every field, starts active, and gives it back with names', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    const res = await post('', {
      name: 'Uteservering',
      description: 'Sex bord.\nTolv stolar.',
      customerId,
      memberIds: [memberId.omar, memberId.layla, memberId.johan],
    });
    expect(res.statusCode).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    const created = res.json<Project>();
    expect(created).toEqual({
      id: created.id,
      name: 'Uteservering',
      description: 'Sex bord.\nTolv stolar.',
      customer: { id: customerId, name: 'Kafé Måsen', archived: false },
      members: expect.arrayContaining([
        { id: memberId.johan, name: 'Johan Ek', active: true, openTasks: 0 },
        { id: memberId.layla, name: 'Layla Haddad', active: true, openTasks: 0 },
        { id: memberId.omar, name: 'Omar Öst', active: true, openTasks: 0 },
      ]) as unknown,
      status: 'active',
      tasks: 0,
      openTasks: 0,
      createdBy: 'Johan Ek',
      createdAt: new Date(t.clock.now).toISOString(),
      updatedAt: new Date(t.clock.now).toISOString(),
    });
    expect(created.members).toHaveLength(3);
    const again = await get(`/${created.id}`);
    expect(again.json()).toEqual(created);
    expect(again.headers['cache-control']).toBe('no-store');
  });

  it('needs only a name, and answers 422 with the field’s code for anything wrong', async () => {
    expect(await add('Website')).toMatchObject({ description: null, customer: null, members: [] });
    const res = await post('', { ...emptyProject, name: '', description: 'x'.repeat(2001) });
    expect([res.statusCode, errorOf(res).fields]).toEqual([
      422,
      { 'body.name': 'too_small', 'body.description': 'too_big' },
    ]);
    expect(await names()).toEqual(['Website']);
  });

  it('takes the creator from the session: a body naming one is refused', async () => {
    for (const extra of [{ createdBy: people.astrid.id }, { status: 'done' }, { companyId }]) {
      const res = await post('', { ...emptyProject, name: 'In someone else’s name', ...extra });
      expect([Object.keys(extra), res.statusCode]).toEqual([Object.keys(extra), 422]);
    }
    expect(await names()).toEqual([]);
    const { id } = await add('Mine');
    const [row] = await t.db.select().from(projects).where(eq(projects.id, id));
    expect(row?.createdBy).toBe(people.johan.id);
  });

  it('stores script and SQL as plain text', async () => {
    const name = `<img src=x onerror=alert(1)>' OR 1=1 --`;
    const description = `=1+1\n'); DROP TABLE projects; --`;
    const { id } = await add(name, { description });
    expect(await read(id)).toMatchObject({ name, description });
  });

  it('answers 404 for one that doesn’t exist, on every route', async () => {
    const id = randomUUID();
    const save = { ...emptyProject, name: 'Nothing', updatedAt: new Date().toISOString() };
    const answers = [
      await get(`/${id}`),
      await put(id, save),
      await setStatus(id, 'active', 'done'),
      await remove(id),
    ];
    expect(answers.map(refusal)).toEqual(answers.map(() => [404, 'NOT_FOUND']));
    expect((await get('/not-an-id')).statusCode).toBe(422);
  });
});

describe('who sees which project (ADM-1, §5)', () => {
  it('is every one for Owners and Managers, and their own for an Employee, totals included', async () => {
    await add('Uteservering', { memberIds: [memberId.layla, memberId.omar] });
    await add('Hemsida', { memberIds: [memberId.omar] });
    await add('Lager');
    for (const who of ['astrid', 'johan'] as const) {
      expect((await list('', who)).total).toBe(3);
    }
    expect(await list('', 'layla')).toMatchObject({ total: 1, items: [{ name: 'Uteservering' }] });
    expect(await names('', 'omar')).toEqual(['Hemsida', 'Uteservering']);
  });

  it('makes one out of reach look like one that doesn’t exist', async () => {
    const { id } = await add('Hemsida', { memberIds: [memberId.omar] });
    expect((await get(`/${id}`, 'omar')).statusCode).toBe(200);
    const res = await get(`/${id}`, 'layla');
    const nothing = await get(`/${randomUUID()}`, 'layla');
    expect(refusal(res)).toEqual([404, 'NOT_FOUND']);
    expect(refusal(res)).toEqual(refusal(nothing));
    expect(res.body).not.toContain('Hemsida');
  });

  it('ends as soon as they’re taken off it', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.layla, memberId.omar] });
    expect((await get(`/${created.id}`, 'layla')).statusCode).toBe(200);
    await put(created.id, saveOf(created, { memberIds: [memberId.omar] }));
    expect((await get(`/${created.id}`, 'layla')).statusCode).toBe(404);
    expect(await list('', 'layla')).toEqual({ items: [], total: 0, page: 1 });
  });

  it('gives an Employee the names of the people on it, and nothing else about anyone', async () => {
    const { id } = await add('Uteservering', { memberIds: [memberId.layla, memberId.omar] });
    const seen = await read(id, 'layla');
    expect(seen.members).toHaveLength(2);
    for (const person of seen.members) {
      expect(Object.keys(person).sort()).toEqual(['active', 'id', 'name']);
    }
    // The Manager who made it isn't on it.
    expect(seen).not.toHaveProperty('createdBy');
    const everything = JSON.stringify([seen, await list('', 'layla')]);
    for (const hidden of ['Johan', 'nordvik-lund.example', people.omar.id, 'employee']) {
      expect(everything).not.toContain(hidden);
    }
  });
});

describe('who changes projects (ADM-1, SES-3)', () => {
  it('isn’t an Employee, not even on their own project: nothing is saved', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.layla] });
    const answers = [
      await post('', { ...emptyProject, name: 'My own', memberIds: [memberId.layla] }, 'layla'),
      await put(created.id, saveOf(created, { memberIds: [memberId.omar] }), 'layla'),
      await setStatus(created.id, 'active', 'done', 'layla'),
      await remove(created.id, 'layla'),
    ];
    expect(answers.map(refusal)).toEqual(answers.map(() => [403, 'FORBIDDEN']));
    expect(await read(created.id)).toEqual(created);
    expect(await names()).toEqual(['Uteservering']);
  });

  it('isn’t a former Manager', async () => {
    const created = await add('Uteservering');
    await t.db
      .update(memberships)
      .set({ role: 'employee' })
      .where(eq(memberships.id, memberId.johan));
    try {
      expect(refusal(await put(created.id, saveOf(created, { name: 'Changed' })))).toEqual([
        403,
        'FORBIDDEN',
      ]);
      // They aren't on it either, so they don't see it any more.
      expect((await get(`/${created.id}`)).statusCode).toBe(404);
    } finally {
      await t.db
        .update(memberships)
        .set({ role: 'manager' })
        .where(eq(memberships.id, memberId.johan));
    }
  });

  it('isn’t another site, without the CSRF token', async () => {
    const created = await add('Uteservering');
    const attempts = [
      ['POST', base, { ...emptyProject, name: 'From elsewhere' }],
      ['PUT', `${base}/${created.id}`, saveOf(created, { name: 'From elsewhere' })],
      ['POST', `${base}/${created.id}/status`, { from: 'active', to: 'archived' }],
      ['DELETE', `${base}/${created.id}`, undefined],
    ] as const;
    for (const [method, url, payload] of attempts) {
      const res = await t.app.inject({
        method,
        url,
        ...(payload === undefined ? {} : { payload }),
        headers: { cookie: session.johan, origin: 'https://elsewhere.example' },
      });
      expect([method, url, res.statusCode]).toEqual([method, url, 403]);
    }
    expect(await read(created.id)).toEqual(created);
  });
});

describe('the customer (§3)', () => {
  const chosen = (customerId: string) =>
    post('', { ...emptyProject, name: 'Uteservering', customerId });

  it('can’t be archived, unknown or another company’s: all look the same', async () => {
    const otherCompany = await t.addCompany(
      `other-${randomUUID().slice(0, 8)}`,
      'Bergmann Haustechnik GmbH',
    );
    const theirs = randomUUID();
    const at = new Date();
    await t.db.insert(customers).values({
      id: theirs,
      companyId: otherCompany,
      kind: 'person',
      name: 'Renate Vogel',
      country: 'DE',
      createdAt: at,
      updatedAt: at,
    });
    const refused = await Promise.all([
      chosen(await addCustomer('Per-Olof Ek', true)),
      chosen(randomUUID()),
      chosen(theirs),
    ]);
    for (const res of refused) {
      expect([res.statusCode, errorOf(res).fields]).toEqual([
        422,
        { 'body.customerId': 'cannot_be_chosen' },
      ]);
    }
    expect(await names()).toEqual([]);
  });

  it('stays when they’re archived, and the project can still be saved', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    const created = await add('Uteservering', { customerId });
    await t.db
      .update(customers)
      .set({ archivedAt: new Date() })
      .where(eq(customers.id, customerId));
    const now = await read(created.id);
    expect(now.customer).toEqual({ id: customerId, name: 'Kafé Måsen', archived: true });
    const saved = await put(created.id, saveOf(now, { name: 'Ny uteservering' }));
    expect(saved.json()).toMatchObject({ name: 'Ny uteservering', customer: { id: customerId } });
    // Once they're taken off, they can't be chosen again.
    const without = await put(created.id, saveOf(saved.json<Project>(), { customerId: null }));
    expect(without.json<Project>().customer).toBeNull();
    expect((await put(created.id, saveOf(without.json(), { customerId }))).statusCode).toBe(422);
  });
});

describe('the people (§3, §5)', () => {
  it('can’t be switched off, unknown or from another company when they’re chosen', async () => {
    await t.db
      .update(memberships)
      .set({ status: 'disabled' })
      .where(eq(memberships.id, memberId.sven));
    const otherCompany = await t.addCompany(
      `other-${randomUUID().slice(0, 8)}`,
      'Bergmann Haustechnik GmbH',
    );
    const greta = await t.addPerson('Greta Bergmann', `greta-${randomUUID()}@bergmann.example`);
    const hers = await t.addMember(otherCompany, greta.id, 'owner');
    // A person's own ID isn't their membership's.
    for (const wrong of [memberId.sven, randomUUID(), hers, people.layla.id]) {
      const memberIds = [memberId.layla, wrong];
      const res = await post('', { ...emptyProject, name: 'Uteservering', memberIds });
      expect([res.statusCode, errorOf(res).fields]).toEqual([
        422,
        { 'body.memberIds': 'cannot_be_chosen' },
      ]);
    }
    expect(await names()).toEqual([]);
    expect(await t.db.$count(projectMembers)).toBe(0);
  });

  it('stay when they’re switched off, marked, until someone takes them off', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.sven, memberId.layla] });
    await t.db
      .update(memberships)
      .set({ status: 'disabled' })
      .where(eq(memberships.id, memberId.sven));
    const now = await read(created.id);
    expect(now.members).toContainEqual({
      id: memberId.sven,
      name: 'Sven Åberg',
      active: false,
      openTasks: 0,
    });
    const saved = await put(created.id, saveOf(now, { name: 'Ny uteservering' }));
    expect(saved.json<Project>().members).toHaveLength(2);
    const without = await put(
      created.id,
      saveOf(saved.json<Project>(), { memberIds: [memberId.layla] }),
    );
    expect(without.json<Project>().members).toHaveLength(1);
    // They can't come back while they're switched off.
    expect(
      (await put(created.id, saveOf(without.json(), { memberIds: [memberId.sven] }))).statusCode,
    ).toBe(422);
  });

  it('are written only where they differ: those who stay keep their row', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.layla, memberId.omar] });
    const rows = () =>
      t.db.select().from(projectMembers).where(eq(projectMembers.projectId, created.id));
    const before = (await rows()).find((row) => row.userId === people.layla.id);
    await put(created.id, saveOf(created, { memberIds: [memberId.layla, memberId.johan] }));
    const after = await rows();
    expect(after.map((row) => row.userId).sort()).toEqual(
      [people.layla.id, people.johan.id].sort(),
    );
    expect(after).toContainEqual(before);
  });
});

describe('choosing people (`GET …/tasks/people`)', () => {
  const ask = async (who: keyof typeof session) => {
    const res = await t.request('GET', `/api/c/${workspace}/tasks/people`, as(who));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    return res.json<AssignablePeople>().people;
  };

  it('gives Owners and Managers everyone, by ID and name only, and marks who’s switched off', async () => {
    await t.db
      .update(memberships)
      .set({ status: 'disabled' })
      .where(eq(memberships.id, memberId.sven));
    for (const who of ['astrid', 'johan'] as const) {
      const found = await ask(who);
      expect(found).toHaveLength(5);
      expect(found).toContainEqual({ id: memberId.layla, name: 'Layla Haddad', active: true });
      expect(found).toContainEqual({ id: memberId.sven, name: 'Sven Åberg', active: false });
      expect(JSON.stringify(found)).not.toContain('@');
    }
  });

  it('gives an Employee only themselves, never the whole company', async () => {
    expect(await ask('layla')).toEqual([
      { id: memberId.layla, name: 'Layla Haddad', active: true },
    ]);
  });
});

describe('the list (§11)', () => {
  it('has each project’s customer, its first three people by name, and how many people and open tasks', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    const created = await add('Uteservering', { customerId, memberIds: Object.values(memberId) });
    await addTask('Bord', { projectId: created.id });
    await addTask('Stolar', { projectId: created.id, status: 'in_progress' });
    await addTask('Ritning', { projectId: created.id, status: 'done' });
    await addTask('Något annat');
    expect((await list('?language=sv')).items).toEqual([
      {
        id: created.id,
        name: 'Uteservering',
        status: 'active',
        customer: { id: customerId, name: 'Kafé Måsen', archived: false },
        members: ['Astrid Lindqvist', 'Johan Ek', 'Layla Haddad'],
        memberCount: 5,
        openTasks: 2,
      },
    ]);
  });

  it('shows one status at a time, the active ones first', async () => {
    const done = await add('Done');
    const archived = await add('Archived');
    await add('Active');
    await setStatus(done.id, 'active', 'done');
    await setStatus(archived.id, 'active', 'archived');
    expect(await names()).toEqual(['Active']);
    expect(await names('?status=done')).toEqual(['Done']);
    expect(await names('?status=archived')).toEqual(['Archived']);
    expect((await get('?status=everything')).statusCode).toBe(422);
  });

  it('is in the reader’s alphabet', async () => {
    for (const name of ['Zeta', 'Ärla', 'Ast', 'Åke']) await add(name);
    expect(await names('?language=sv')).toEqual(['Ast', 'Zeta', 'Åke', 'Ärla']);
    expect(await names('?language=de')).toEqual(['Åke', 'Ärla', 'Ast', 'Zeta']);
  });

  it('comes in pages of 50 with the total, and no project twice', async () => {
    const at = new Date(t.clock.now);
    await t.db.insert(projects).values(
      Array.from({ length: 60 }, () => ({
        id: randomUUID(),
        companyId,
        name: 'The same name',
        status: 'active' as const,
        createdAt: at,
        updatedAt: at,
      })),
    );
    const pages = [await list(), await list('?page=2'), await list('?page=3')];
    expect(pages.map((page) => [page.page, page.items.length, page.total])).toEqual([
      [1, 50, 60],
      [2, 10, 60],
      [3, 0, 60],
    ]);
    expect(new Set(pages.flatMap((page) => page.items.map((item) => item.id))).size).toBe(60);
  });
});

describe('the status (§3)', () => {
  it('goes from active to done and back', async () => {
    const created = await add('Uteservering');
    const done = await setStatus(created.id, 'active', 'done');
    expect(done.json()).toMatchObject({ status: 'done', name: 'Uteservering' });
    // A project that's done can still be changed.
    expect((await put(created.id, saveOf(done.json(), { name: 'Klar' }))).statusCode).toBe(200);
    expect((await setStatus(created.id, 'done', 'active')).json()).toMatchObject({
      status: 'active',
      name: 'Klar',
    });
  });

  it('makes an archived project read-only for everyone until it’s restored', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.layla] });
    const archived = await setStatus(created.id, 'active', 'archived');
    expect(archived.json<Project>().status).toBe('archived');
    expect(await names('', 'layla')).toEqual([]);
    expect((await read(created.id, 'layla')).status).toBe('archived');
    for (const who of ['astrid', 'johan'] as const) {
      const refused = await put(created.id, saveOf(archived.json(), { name: 'Changed' }), who);
      expect(refusal(refused)).toEqual([409, 'PROJECT_ARCHIVED']);
    }
    const restored = await setStatus(created.id, 'archived', 'active');
    expect(restored.json()).toMatchObject({ status: 'active', name: 'Uteservering' });
    expect((await put(created.id, saveOf(restored.json(), { name: 'Ny' }))).statusCode).toBe(200);
  });

  it('refuses a change from a status it no longer has', async () => {
    const created = await add('Uteservering');
    await setStatus(created.id, 'active', 'archived', 'astrid');
    // Johan's page still says active: marking it done would have restored it without a word.
    expect(refusal(await setStatus(created.id, 'active', 'done'))).toEqual([
      409,
      'CHANGED_MEANWHILE',
    ]);
    expect((await read(created.id)).status).toBe('archived');
  });
});

describe('two people at once (§14)', () => {
  it('refuses the second save instead of overwriting the first', async () => {
    const created = await add('Uteservering');
    const first = await put(created.id, saveOf(created, { description: 'Sex bord.' }), 'astrid');
    const second = await put(created.id, saveOf(created, { name: 'Terrass' }));
    expect(refusal(second)).toEqual([409, 'CHANGED_MEANWHILE']);
    const now = await read(created.id);
    expect(now).toEqual(first.json());
    expect((await put(created.id, saveOf(now, { name: 'Terrass' }))).statusCode).toBe(200);
  });

  it('lets only one of two saves sent at the same moment through', async () => {
    const created = await add('Uteservering');
    const answers = await Promise.all(
      ['One', 'Two'].map((name) => put(created.id, saveOf(created, { name }))),
    );
    expect(answers.map((res) => res.statusCode).sort()).toEqual([200, 409]);
  });

  it('saves many projects at once, with their people, without a deadlock', async () => {
    const created = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        post('', {
          ...emptyProject,
          name: `Project ${i}`,
          memberIds: i % 2 === 0 ? [] : [memberId.layla, memberId.omar],
        }),
      ),
    );
    expect(created.map((res) => res.statusCode)).toEqual(created.map(() => 201));
    const changed = await Promise.all(
      created.map((res) =>
        put(res.json<Project>().id, saveOf(res.json(), { memberIds: [memberId.johan] })),
      ),
    );
    expect(changed.map((res) => res.statusCode)).toEqual(changed.map(() => 200));
    expect(await t.db.$count(projectMembers)).toBe(20);
  });

  it('waits for a customer’s or a person’s deletion, and then can’t choose them', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    // As `privacy` deletes: the company's row first, then theirs.
    const { running } = await t.db.transaction(async (tx) => {
      await tx.select().from(companies).where(eq(companies.id, companyId)).for('update');
      const saving = post('', { ...emptyProject, name: 'Uteservering', customerId });
      await wait(250); // it now waits for the company's row
      await tx.delete(customers).where(eq(customers.id, customerId));
      // Wrapped, so the transaction can end before the request does.
      return { running: saving };
    });
    const res = await running;
    expect([res.statusCode, errorOf(res).fields]).toEqual([
      422,
      { 'body.customerId': 'cannot_be_chosen' },
    ]);
    expect(await names()).toEqual([]);
  });
});

/** A task, added by Johan. */
async function addTask(title: string, more: Partial<TaskInput> = {}): Promise<Task> {
  const res = await t.request('POST', `/api/c/${workspace}/tasks`, {
    ...as('johan'),
    payload: { ...emptyTask, title, ...more },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Task>();
}
async function readTask(id: string): Promise<Task> {
  const res = await t.request('GET', `/api/c/${workspace}/tasks/${id}`, as('johan'));
  return res.json<Task>();
}

describe('its tasks (§3, T39)', () => {
  it('are counted: all of them, the open ones, and each person’s for whoever can take them off', async () => {
    const { id } = await add('Uteservering', {
      memberIds: [memberId.layla, memberId.omar, memberId.johan],
    });
    const other = await add('Hemsida', { memberIds: [memberId.layla] });
    await addTask('Bord', { projectId: id, assigneeId: memberId.layla });
    await addTask('Stolar', { projectId: id, assigneeId: memberId.layla, status: 'in_progress' });
    await addTask('Ritning', { projectId: id, assigneeId: memberId.layla, status: 'done' });
    await addTask('Tillstånd', { projectId: id, assigneeId: memberId.johan });
    await addTask('Offert', { projectId: id });
    await addTask('Texter', { projectId: other.id, assigneeId: memberId.layla });
    const seen = await read(id);
    expect([seen.tasks, seen.openTasks]).toEqual([5, 4]);
    // Johan would keep his as a Manager, so there's nothing to warn about.
    expect(Object.fromEntries(seen.members.map((one) => [one.name, one.openTasks]))).toEqual({
      'Layla Haddad': 2,
      'Omar Öst': 0,
      'Johan Ek': 0,
    });
    // An Employee takes nobody off, and isn't told who has how many.
    const byLayla = await read(id, 'layla');
    expect([byLayla.tasks, byLayla.openTasks]).toEqual([5, 4]);
    for (const person of byLayla.members) expect(person).not.toHaveProperty('openTasks');
  });

  it('lose their assignee when that person is taken off, if they’re open', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.layla, memberId.omar] });
    const other = await add('Hemsida', { memberIds: [memberId.layla] });
    const mine = { assigneeId: memberId.layla };
    const open = await addTask('Bord', { projectId: created.id, ...mine });
    const started = await addTask('Stolar', {
      projectId: created.id,
      ...mine,
      status: 'in_progress',
    });
    const done = await addTask('Ritning', { projectId: created.id, ...mine, status: 'done' });
    const omars = await addTask('Offert', { projectId: created.id, assigneeId: memberId.omar });
    const elsewhere = await addTask('Texter', { projectId: other.id, ...mine });
    const without = await addTask('Ring kommunen', mine);
    await t.db.delete(notifications);

    const saved = await put(created.id, saveOf(created, { memberIds: [memberId.omar] }), 'astrid');
    expect(saved.statusCode, saved.body).toBe(200);
    for (const { id, title } of [open, started]) {
      const now = await readTask(id);
      expect(now).toMatchObject({ title, assignee: null, updatedBy: 'Astrid Lindqvist' });
    }
    // A form that was open before is behind now: it can't put her back without a word.
    expect(Date.parse((await readTask(open.id)).updatedAt)).toBeGreaterThan(
      Date.parse(open.updatedAt),
    );
    // The finished one keeps her name, and nothing else changes.
    for (const task of [done, omars, elsewhere, without]) {
      expect(await readTask(task.id)).toEqual(task);
    }
    expect(await t.db.$count(notifications)).toBe(0);
  });

  it('stay with an Owner or a Manager who’s taken off, as they see every project', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.johan, memberId.astrid] });
    const his = await addTask('Bord', { projectId: created.id, assigneeId: memberId.johan });
    const hers = await addTask('Stolar', { projectId: created.id, assigneeId: memberId.astrid });
    await put(created.id, saveOf(created, { memberIds: [] }));
    expect(await readTask(his.id)).toEqual(his);
    expect(await readTask(hers.id)).toEqual(hers);
  });

  it('stay as they are when the project is done or archived', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.layla] });
    const task = await addTask('Bord', { projectId: created.id, assigneeId: memberId.layla });
    await setStatus(created.id, 'active', 'done');
    await setStatus(created.id, 'done', 'archived');
    expect(await readTask(task.id)).toEqual({
      ...task,
      project: { id: created.id, name: 'Uteservering', status: 'archived' },
    });
    expect(await read(created.id)).toMatchObject({ tasks: 1, openTasks: 1 });
  });

  it('keep the project from being deleted, finished ones too', async () => {
    const created = await add('Uteservering', { memberIds: [memberId.layla] });
    const task = await addTask('Bord', { projectId: created.id, status: 'done' });
    for (const status of ['active', 'archived'] as const) {
      expect(refusal(await remove(created.id, 'astrid'))).toEqual([409, 'PROJECT_HAS_TASKS']);
      if (status === 'active') await setStatus(created.id, 'active', 'archived');
    }
    expect(await t.db.$count(projectMembers)).toBe(1);
    await setStatus(created.id, 'archived', 'active');
    await t.request('DELETE', `/api/c/${workspace}/tasks/${task.id}`, as('johan'));
    expect((await remove(created.id)).statusCode).toBe(204);
  });

  it('can’t slip in while the project is being deleted', async () => {
    const { id } = await add('Uteservering');
    const [removed, added] = await Promise.all([
      remove(id),
      t.request('POST', `/api/c/${workspace}/tasks`, {
        ...as('johan'),
        payload: { ...emptyTask, title: 'Bord', projectId: id },
      }),
    ]);
    // Whoever came first wins, and a task never points at a project that's gone.
    expect([
      [204, 422],
      [409, 201],
    ]).toContainEqual([removed.statusCode, added.statusCode]);
    expect(await t.db.$count(tasks)).toBe(added.statusCode === 201 ? 1 : 0);
  });
});

describe('deleting a project (§3)', () => {
  it('takes its people off with it, whatever its status', async () => {
    const kept = await add('Hemsida', { memberIds: [memberId.layla] });
    const created = await add('Uteservering', { memberIds: [memberId.layla, memberId.omar] });
    await setStatus(created.id, 'active', 'archived');
    const res = await remove(created.id, 'astrid');
    expect([res.statusCode, res.body]).toEqual([204, '']);
    expect((await get(`/${created.id}`)).statusCode).toBe(404);
    const left = await t.db.select().from(projectMembers);
    expect(left.map((row) => row.projectId)).toEqual([kept.id]);
    expect(refusal(await remove(created.id))).toEqual([404, 'NOT_FOUND']);
  });
});

describe('the logs (LOG-2)', () => {
  it('never hold a name, a description or a customer', async () => {
    const customerId = await addCustomer('Hemlig Kundsson');
    const created = await add('Hemligt projekt', { description: 'Hemlig text', customerId });
    await put(created.id, saveOf(created, { name: 'Hemligare projekt' }));
    await setStatus(created.id, 'active', 'done');
    await post('', { ...emptyProject, name: '', description: 'Hemlig text' }); // a 422
    await post('', { ...emptyProject, name: 'Hemligt projekt' }, 'layla'); // a 403
    await list();
    await remove(created.id);
    expect(t.logText()).toContain('/projects');
    expect(t.logText().toLowerCase()).not.toContain('hemlig');
    // The refusal is in the security log, by the route alone.
    const [denied] = (await t.stored('access_denied')).slice(-1);
    expect(denied).toMatchObject({ userId: people.layla.id, companyId });
    expect(JSON.stringify(denied).toLowerCase()).not.toContain('hemlig');
  });
});
