// Projects (T38), tasks (T39) and comments (T41) in exports and deletions, against the test database
// (SPEC-tasks §9, SPEC-privacy §5 to §7): what a customer's, a person's and the company's file hold,
// what each deletion leaves behind, and the list the Owner sees before deleting a customer. Everyone
// here is made up.
import { randomUUID } from 'node:crypto';
import { asc } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { unzip } from '../../../../tests/fixtures/unzip.ts';
import type { CustomerErasurePreview } from '../../../shared/privacy/api.ts';
import type { CommentPage, TaskComment } from '../../../shared/tasks/comment.ts';
import { emptyProject, type Project, type ProjectInput } from '../../../shared/tasks/project.ts';
import { emptyTask, type Task, type TaskInput } from '../../../shared/tasks/task.ts';
import { customers, projectMembers, projects, taskComments, tasks } from '../../db/schema/index.ts';

const workspace = 'nordvik-lund';
const api = `/api/c/${workspace}`;

type Who = 'astrid' | 'johan' | 'layla';
let t: IdentityApp;
let companyId: string;
let owner: string;
const people = {} as Record<Who, Person>;
const memberId = {} as Record<Who, string>;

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
  ] as const) {
    people[key] = await t.addPerson(name, `${key}@nordvik-lund.example`);
    memberId[key] = await t.addMember(companyId, people[key].id, role);
  }
  owner = await t.signIn(workspace, people.astrid);
  await t.reauthenticate(workspace, owner, people.astrid);
});

async function addCustomer(name: string): Promise<string> {
  const id = randomUUID();
  const at = new Date(t.clock.now);
  await t.db.insert(customers).values({
    id,
    companyId,
    kind: 'person',
    name,
    country: 'SE',
    createdAt: at,
    updatedAt: at,
  });
  return id;
}

/** A project, a second after the last one. */
async function add(session: string, name: string, more: Partial<ProjectInput> = {}) {
  t.clock.now += 1000;
  const res = await t.request('POST', `${api}/projects`, {
    cookies: [session],
    payload: { ...emptyProject, name, ...more },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Project>();
}
/** A task, a second after the last thing. */
async function addTask(session: string, title: string, more: Partial<TaskInput> = {}) {
  t.clock.now += 1000;
  const res = await t.request('POST', `${api}/tasks`, {
    cookies: [session],
    payload: { ...emptyTask, title, ...more },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<Task>();
}
/** A comment, a second after the last thing. */
async function comment(session: string, taskId: string, body: string) {
  t.clock.now += 1000;
  const res = await t.request('POST', `${api}/tasks/${taskId}/comments`, {
    cookies: [session],
    payload: { body },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<TaskComment>();
}
async function exportOf(payload: object): Promise<LightMyRequestResponse> {
  const res = await t.request('POST', `${api}/privacy/export`, {
    cookies: [owner],
    payload: { language: 'sv', ...payload },
  });
  expect(res.statusCode).toBe(200);
  return res;
}
const fileOf = (res: LightMyRequestResponse, name: string) =>
  unzip(res.rawPayload).get(name)?.data.toString('utf8') ?? '';
const post = (path: string, payload: object) =>
  t.request('POST', `${api}${path}`, { cookies: [owner], payload });
const get = (path: string) => t.request('GET', `${api}${path}`, { cookies: [owner] });

describe('the company’s export', () => {
  it('has every project and who is on it, with formulas defused in the CSV', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const customerId = await addCustomer('Kafé Måsen');
    const first = await add(johan, 'Uteservering', {
      description: 'Sex bord.\nTolv stolar.',
      customerId,
      memberIds: [memberId.layla],
    });
    const second = await add(owner, '=1+1');
    const res = await exportOf({ scope: 'company' });
    const details = {
      description: null,
      customerId: null,
      status: 'active',
      memberIds: [],
    };
    expect(JSON.parse(fileOf(res, 'tasks/projects.json'))).toEqual({
      projects: [
        {
          ...details,
          id: first.id,
          name: 'Uteservering',
          description: 'Sex bord.\nTolv stolar.',
          customerId,
          memberIds: [people.layla.id],
          createdByMemberId: people.johan.id,
          createdAt: first.createdAt,
          updatedAt: first.updatedAt,
        },
        {
          ...details,
          id: second.id,
          name: '=1+1',
          createdByMemberId: people.astrid.id,
          createdAt: second.createdAt,
          updatedAt: second.updatedAt,
        },
      ],
    });
    expect(fileOf(res, 'tasks/projects.csv')).toBe(
      '\uFEFFid,name,description,customer_id,status,created_by_member_id,created_at,updated_at\r\n' +
        `${first.id},Uteservering,"Sex bord.\nTolv stolar.",${customerId},active,${people.johan.id},${first.createdAt},${first.updatedAt}\r\n` +
        `${second.id},'=1+1,,,active,${people.astrid.id},${second.createdAt},${second.updatedAt}\r\n`,
    );
    expect(fileOf(res, 'tasks/project-members.csv')).toBe(
      `\uFEFFproject_id,member_id\r\n${first.id},${people.layla.id}\r\n`,
    );
  });

  it('has every task and who has it, with formulas defused in the CSV', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const { id: projectId } = await add(johan, 'Uteservering', { memberIds: [memberId.layla] });
    const first = await addTask(johan, 'Beställ bord', {
      description: 'Sex runda.\nTolv stolar.',
      projectId,
      assigneeId: memberId.layla,
      dueOn: '2027-01-08',
      priority: 'high',
      status: 'done',
    });
    const second = await addTask(owner, '=1+1');
    const res = await exportOf({ scope: 'company' });
    expect(JSON.parse(fileOf(res, 'tasks/tasks.json'))).toEqual({
      tasks: [
        {
          id: first.id,
          title: 'Beställ bord',
          description: 'Sex runda.\nTolv stolar.',
          projectId,
          assigneeMemberId: people.layla.id,
          dueOn: '2027-01-08',
          priority: 'high',
          status: 'done',
          doneAt: first.createdAt,
          createdByMemberId: people.johan.id,
          updatedByMemberId: people.johan.id,
          createdAt: first.createdAt,
          updatedAt: first.updatedAt,
        },
        {
          id: second.id,
          title: '=1+1',
          description: null,
          projectId: null,
          assigneeMemberId: null,
          dueOn: null,
          priority: 'normal',
          status: 'todo',
          doneAt: null,
          createdByMemberId: people.astrid.id,
          updatedByMemberId: people.astrid.id,
          createdAt: second.createdAt,
          updatedAt: second.updatedAt,
        },
      ],
    });
    expect(fileOf(res, 'tasks/tasks.csv')).toBe(
      '\uFEFFid,title,description,project_id,assignee_member_id,due_on,priority,status,done_at,' +
        'created_by_member_id,updated_by_member_id,created_at,updated_at\r\n' +
        `${first.id},Beställ bord,"Sex runda.\nTolv stolar.",${projectId},${people.layla.id},` +
        `2027-01-08,high,done,${first.createdAt},${people.johan.id},${people.johan.id},` +
        `${first.createdAt},${first.updatedAt}\r\n` +
        `${second.id},'=1+1,,,,,normal,todo,,${people.astrid.id},${people.astrid.id},` +
        `${second.createdAt},${second.updatedAt}\r\n`,
    );
  });
});

describe('the comments in the company’s export', () => {
  it('are all there, with who wrote each, and with formulas defused in the CSV', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const { id: taskId } = await addTask(owner, 'Beställ bord');
    const first = await comment(johan, taskId, 'Sex, i ek.\nOljade.');
    t.clock.now += 1000;
    const changed = await t.request('PUT', `${api}/tasks/${taskId}/comments/${first.id}`, {
      cookies: [johan],
      payload: { body: 'Åtta, i ek.\nOljade.' },
    });
    const { editedAt } = changed.json<TaskComment>();
    const second = await comment(owner, taskId, '=1+1');
    const res = await exportOf({ scope: 'company' });
    expect(JSON.parse(fileOf(res, 'tasks/comments.json'))).toEqual({
      comments: [
        {
          id: first.id,
          taskId,
          authorMemberId: people.johan.id,
          body: 'Åtta, i ek.\nOljade.',
          createdAt: first.createdAt,
          editedAt,
        },
        {
          id: second.id,
          taskId,
          authorMemberId: people.astrid.id,
          body: '=1+1',
          createdAt: second.createdAt,
          editedAt: null,
        },
      ],
    });
    expect(fileOf(res, 'tasks/comments.csv')).toBe(
      '\uFEFFid,task_id,author_member_id,body,created_at,edited_at\r\n' +
        `${first.id},${taskId},${people.johan.id},"Åtta, i ek.\nOljade.",${first.createdAt},${editedAt}\r\n` +
        `${second.id},${taskId},${people.astrid.id},'=1+1,${second.createdAt},\r\n`,
    );
  });
});

describe('a customer’s export', () => {
  it('has the projects linked to them with their tasks and comments, without anything about the staff', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    const linked = await add(owner, 'Uteservering', {
      description: 'Sex bord.',
      customerId,
      memberIds: [memberId.layla, memberId.johan],
    });
    const other = await add(owner, 'Lager', { memberIds: [memberId.layla] });
    const empty = await add(owner, 'Skyltar', { customerId });
    const task = await addTask(owner, 'Beställ bord', {
      description: 'Sex runda.',
      projectId: linked.id,
      assigneeId: memberId.layla,
      dueOn: '2027-01-08',
    });
    const elsewhere = await addTask(owner, 'Räkna lagret', { projectId: other.id });
    await addTask(owner, 'Ring revisorn');
    const layla = await t.signIn(workspace, people.layla);
    const asked = await comment(layla, task.id, 'Vill de ha ek?');
    await comment(owner, elsewhere.id, 'Något helt annat');
    const answered = await comment(owner, task.id, 'Ja, oljad.');
    const uncommented = await addTask(owner, 'Rita', { projectId: linked.id });
    const res = await exportOf({ scope: 'customer', customerId });
    const file = fileOf(res, 'tasks/projects.json');
    expect(JSON.parse(file)).toEqual({
      projects: [
        {
          name: 'Uteservering',
          description: 'Sex bord.',
          status: 'active',
          createdAt: linked.createdAt,
          updatedAt: linked.updatedAt,
          tasks: [
            {
              title: 'Beställ bord',
              description: 'Sex runda.',
              dueOn: '2027-01-08',
              priority: 'normal',
              status: 'todo',
              doneAt: null,
              createdAt: task.createdAt,
              updatedAt: task.updatedAt,
              comments: [
                { body: 'Vill de ha ek?', createdAt: asked.createdAt, editedAt: null },
                { body: 'Ja, oljad.', createdAt: answered.createdAt, editedAt: null },
              ],
            },
            {
              title: 'Rita',
              description: null,
              dueOn: null,
              priority: 'normal',
              status: 'todo',
              doneAt: null,
              createdAt: uncommented.createdAt,
              updatedAt: uncommented.updatedAt,
              comments: [],
            },
          ],
        },
        {
          name: 'Skyltar',
          description: null,
          status: 'active',
          createdAt: empty.createdAt,
          updatedAt: empty.updatedAt,
          tasks: [],
        },
      ],
    });
    const everything = [...unzip(res.rawPayload).values()].map(({ data }) => data.toString('utf8'));
    const staff = ['Layla', 'Johan', people.layla.id, memberId.layla];
    for (const theirs of [...staff, 'Lager', 'Räkna lagret', 'Något helt annat', 'Ring revisorn']) {
      expect(everything.join()).not.toContain(theirs);
    }
  });
});

describe('a person’s export', () => {
  it('has the projects they’re on or created, without the text or anyone else', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const both = await add(johan, 'Uteservering', {
      description: 'Åsa vill ha runda bord.',
      memberIds: [memberId.johan, memberId.layla],
    });
    const created = await add(johan, 'Lager');
    const joined = await add(owner, 'Hemsida', { memberIds: [memberId.johan] });
    await add(owner, 'Någon annans', { memberIds: [memberId.layla] });
    const res = await exportOf({ scope: 'member', memberId: memberId.johan });
    const file = fileOf(res, 'tasks/projects.json');
    const dates = ({ createdAt, updatedAt }: Project) => ({ createdAt, updatedAt });
    expect(JSON.parse(file)).toEqual({
      projects: [
        { name: 'Uteservering', status: 'active', member: true, created: true, ...dates(both) },
        { name: 'Lager', status: 'active', member: false, created: true, ...dates(created) },
        { name: 'Hemsida', status: 'active', member: true, created: false, ...dates(joined) },
      ],
    });
    for (const other of ['Åsa', 'Någon annans', people.layla.id]) expect(file).not.toContain(other);
  });

  it('has the tasks they have, created or changed last, without the text or anyone else', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const given = await addTask(owner, 'Beställ bord', {
      description: 'Åsa vill ha runda.',
      assigneeId: memberId.johan,
      dueOn: '2027-01-08',
    });
    const created = await addTask(johan, 'Ring kommunen', { assigneeId: memberId.layla });
    const finished = await addTask(owner, 'Räkna lagret', { assigneeId: memberId.layla });
    const done = await t.request('POST', `${api}/tasks/${finished.id}/status`, {
      cookies: [johan],
      payload: { from: 'todo', to: 'done' },
    });
    const { doneAt, updatedAt } = done.json<Task>();
    await addTask(owner, 'Någon annans', { assigneeId: memberId.layla });
    const file = fileOf(
      await exportOf({ scope: 'member', memberId: memberId.johan }),
      'tasks/tasks.json',
    );
    const dates = (task: Task) => ({ createdAt: task.createdAt, updatedAt: task.updatedAt });
    const open = { status: 'todo', dueOn: null, doneAt: null };
    expect(JSON.parse(file)).toEqual({
      tasks: [
        {
          ...open,
          title: 'Beställ bord',
          dueOn: '2027-01-08',
          ...dates(given),
          assigned: true,
          created: false,
          changed: false,
        },
        {
          ...open,
          title: 'Ring kommunen',
          ...dates(created),
          assigned: false,
          created: true,
          changed: true,
        },
        {
          title: 'Räkna lagret',
          status: 'done',
          dueOn: null,
          doneAt,
          createdAt: finished.createdAt,
          updatedAt,
          assigned: false,
          created: false,
          changed: true,
        },
      ],
    });
    for (const other of ['Åsa', 'Någon annans', people.layla.id]) expect(file).not.toContain(other);
  });
});

describe('the comments in a person’s export', () => {
  it('say when they wrote and changed theirs, never what or on which task', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const { id } = await addTask(owner, 'Ring kommunen');
    const first = await comment(johan, id, 'Åsa var sur.');
    t.clock.now += 1000;
    const changed = await t.request('PUT', `${api}/tasks/${id}/comments/${first.id}`, {
      cookies: [johan],
      payload: { body: 'Åsa var glad.' },
    });
    await comment(owner, id, 'Någon annans');
    const second = await comment(johan, id, 'Ringt igen.');
    const res = await exportOf({ scope: 'member', memberId: memberId.johan });
    expect(fileOf(res, 'tasks/comments-written.csv')).toBe(
      '\uFEFFcreated_at,edited_at\r\n' +
        `${first.createdAt},${changed.json<TaskComment>().editedAt}\r\n${second.createdAt},\r\n`,
    );
    const everything = [...unzip(res.rawPayload).values()].map(({ data }) => data.toString('utf8'));
    for (const text of ['Åsa', 'Någon annans', 'Ringt igen', 'Ring kommunen']) {
      expect(everything.join()).not.toContain(text);
    }
  });
});

describe('deleting a customer', () => {
  it('shows the projects first, then keeps them without the link', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    const linked = await add(owner, 'Uteservering', { description: 'Åsas bord.', customerId });
    const archived = await add(owner, 'Bardisk', { customerId });
    await post(`/projects/${archived.id}/status`, { from: 'active', to: 'archived' });
    const other = await add(owner, 'Lager', { customerId: await addCustomer('Per-Olof Ek') });

    const shown: unknown = (await get(`/privacy/customers/${customerId}/erasure`)).json();
    expect(shown as CustomerErasurePreview).toEqual({
      name: 'Kafé Måsen',
      outcomes: [
        { table: 'projects', action: 'anonymised', rows: 2 },
        { table: 'customers', action: 'deleted', rows: 1 },
      ],
      projects: {
        items: [
          { id: archived.id, name: 'Bardisk' },
          { id: linked.id, name: 'Uteservering' },
        ],
        total: 2,
      },
    });

    const res = await post(`/privacy/customers/${customerId}/erase`, { name: 'Kafé Måsen' });
    expect(res.statusCode, res.body).toBe(200);
    expect((await get(`/projects/${linked.id}`)).json()).toEqual({ ...linked, customer: null });
    expect((await get(`/projects/${archived.id}`)).json()).toMatchObject({
      name: 'Bardisk',
      status: 'archived',
      customer: null,
    });
    expect((await get(`/projects/${other.id}`)).json()).toEqual(other);
  });

  it('lists 50 of them at most, with how many there are', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    const at = new Date(t.clock.now);
    await t.db.insert(projects).values(
      Array.from({ length: 51 }, (_, i) => ({
        id: randomUUID(),
        companyId,
        name: `Projekt ${i}`,
        customerId,
        status: 'active' as const,
        createdAt: at,
        updatedAt: at,
      })),
    );
    const shown: unknown = (await get(`/privacy/customers/${customerId}/erasure`)).json();
    const { projects: found } = shown as CustomerErasurePreview;
    expect([found.items.length, found.total]).toEqual([50, 51]);
  });
});

describe('deleting a member', () => {
  it('takes them off their projects, and leaves the ones they made without a name', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const made = await add(johan, 'Uteservering', { memberIds: [memberId.johan, memberId.layla] });
    const joined = await add(owner, 'Hemsida', { memberIds: [memberId.johan] });
    const shown = (await get(`/privacy/members/${memberId.johan}/erasure`)).json<{
      outcomes: unknown[];
    }>();
    expect(shown.outcomes).toEqual(
      expect.arrayContaining([
        { table: 'project_members', action: 'deleted', rows: 2 },
        { table: 'projects', action: 'anonymised', rows: 1 },
      ]),
    );
    // Only a customer's page lists projects: a member's has their number alone.
    expect(shown).not.toHaveProperty('projects');

    const res = await post(`/privacy/members/${memberId.johan}/erase`, {
      email: people.johan.email,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect((await get(`/projects/${made.id}`)).json()).toEqual({
      ...made,
      members: [{ id: memberId.layla, name: 'Layla Haddad', active: true, openTasks: 0 }],
      createdBy: null,
    });
    expect((await get(`/projects/${joined.id}`)).json()).toEqual({ ...joined, members: [] });
    const left = JSON.stringify([
      await t.db.select().from(projects),
      await t.db.select().from(projectMembers),
    ]);
    expect(left).not.toContain(people.johan.id);
  });
});

describe('deleting a member who has tasks', () => {
  it('leaves the tasks to nobody, open or done, and their name nowhere', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const { id: projectId } = await add(owner, 'Uteservering', { memberIds: [memberId.johan] });
    const open = await addTask(owner, 'Beställ bord', { projectId, assigneeId: memberId.johan });
    const done = await addTask(owner, 'Ritning', { assigneeId: memberId.johan, status: 'done' });
    const made = await addTask(johan, 'Ring kommunen', { assigneeId: memberId.layla });
    const other = await addTask(owner, 'Räkna lagret', { assigneeId: memberId.layla });
    const shown = (await get(`/privacy/members/${memberId.johan}/erasure`)).json<{
      outcomes: unknown[];
    }>();
    expect(shown.outcomes).toContainEqual({ table: 'tasks', action: 'anonymised', rows: 3 });

    const res = await post(`/privacy/members/${memberId.johan}/erase`, {
      email: people.johan.email,
    });
    expect(res.statusCode, res.body).toBe(200);
    for (const task of [open, done]) {
      expect((await get(`/tasks/${task.id}`)).json()).toEqual({ ...task, assignee: null });
    }
    expect((await get(`/tasks/${made.id}`)).json()).toEqual({
      ...made,
      createdBy: null,
      updatedBy: null,
    });
    expect((await get(`/tasks/${other.id}`)).json()).toEqual(other);
    expect(JSON.stringify(await t.db.select().from(tasks))).not.toContain(people.johan.id);
  });
});

describe('deleting a member who has commented', () => {
  it('keeps the comments, without their name', async () => {
    const johan = await t.signIn(workspace, people.johan);
    const { id } = await addTask(owner, 'Ring kommunen');
    const first = await comment(johan, id, 'Upptaget.');
    const second = await comment(johan, id, 'Klart.');
    const other = await comment(owner, id, 'Tack!');
    const shown = (await get(`/privacy/members/${memberId.johan}/erasure`)).json<{
      outcomes: unknown[];
    }>();
    expect(shown.outcomes).toContainEqual({
      table: 'task_comments',
      action: 'anonymised',
      rows: 2,
    });
    const res = await post(`/privacy/members/${memberId.johan}/erase`, {
      email: people.johan.email,
    });
    expect(res.statusCode, res.body).toBe(200);
    const nameless = { author: null, mine: false };
    expect((await get(`/tasks/${id}/comments`)).json<CommentPage>().comments).toEqual([
      other,
      { ...second, ...nameless },
      { ...first, ...nameless },
    ]);
    expect(JSON.stringify(await t.db.select().from(taskComments))).not.toContain(people.johan.id);
  });
});

describe('deleting the company', () => {
  it('takes its projects, who’s on them, its tasks and comments with it, and nobody else’s', async () => {
    const customerId = await addCustomer('Kafé Måsen');
    const ours = await add(owner, 'Uteservering', { customerId, memberIds: [memberId.layla] });
    const { id: taskId } = await addTask(owner, 'Beställ bord', {
      projectId: ours.id,
      assigneeId: memberId.layla,
    });
    await comment(owner, taskId, 'Sex, i ek.');
    await addTask(owner, 'Ring kommunen');
    const otherId = await t.addCompany('bergmann-haustechnik', 'Bergmann Haustechnik GmbH', 'DE');
    const greta = await t.addPerson('Greta Bergmann', 'greta@bergmann.example');
    await t.addMember(otherId, greta.id, 'owner');
    const at = new Date(t.clock.now);
    const theirs = randomUUID();
    await t.db.insert(projects).values({
      id: theirs,
      companyId: otherId,
      name: 'Heizung',
      status: 'active',
      createdBy: greta.id,
      createdAt: at,
      updatedAt: at,
    });
    await t.db.insert(projectMembers).values({
      id: randomUUID(),
      companyId: otherId,
      projectId: theirs,
      userId: greta.id,
    });
    const theirTask = randomUUID();
    await t.db.insert(tasks).values({
      id: theirTask,
      companyId: otherId,
      projectId: theirs,
      title: 'Pumpe prüfen',
      assigneeUserId: greta.id,
      priority: 'normal',
      status: 'todo',
      createdBy: greta.id,
      createdAt: at,
      updatedAt: at,
    });
    await t.db.insert(taskComments).values({
      id: randomUUID(),
      companyId: otherId,
      taskId: theirTask,
      authorUserId: greta.id,
      body: 'Läuft wieder.',
      createdAt: at,
    });
    const res = await post('/privacy/company/delete', { workspace, exported: true });
    expect(res.statusCode).toBe(204);
    const left = await t.db.select().from(projects).orderBy(asc(projects.id));
    expect(left.map((row) => row.id)).toEqual([theirs]);
    expect((await t.db.select().from(projectMembers)).map((row) => row.projectId)).toEqual([
      theirs,
    ]);
    expect((await t.db.select().from(tasks)).map((row) => row.title)).toEqual(['Pumpe prüfen']);
    expect((await t.db.select().from(taskComments)).map((row) => row.body)).toEqual([
      'Läuft wieder.',
    ]);
  });
});
