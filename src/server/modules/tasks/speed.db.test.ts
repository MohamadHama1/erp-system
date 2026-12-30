// The list with 10,000 tasks (SPEC-tasks §6 and §17, T39): the first page, each filter and each
// status answer within 300 ms, 95 times out of 100, through the real routes, for an Owner, who sees
// them all, and for an Employee, whose reach is worked out in the same query. So do the board's three
// columns, which are asked for at the same moment (§7, T40), and a task with 5,000 comments among
// 10,000 (§8, T41). Another company has as many tasks, so the time includes keeping them apart. All
// made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createIdentityApp,
  type IdentityApp,
  type Person,
} from '../../../../tests/setup/identity-app.ts';
import { addDays } from '../../../shared/days.ts';
import { commentPageSize, type CommentPage } from '../../../shared/tasks/comment.ts';
import { taskPriorities, taskStatuses, type TaskPage } from '../../../shared/tasks/task.ts';
import {
  memberships,
  projectMembers,
  projects,
  taskComments,
  tasks,
} from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';

const perCompany = 10_000;
const projectCount = 200;
const peopleCount = 10;
/** Someone on a quarter of the projects. */
const oneIn = 4;
const budgetMs = 300;
const runs = 20;
// Runs that all stay just within the budget take longer than Vitest's 5 s, so the budget decides.
vi.setConfig({ testTimeout: 30_000 });
const today = todayAt('SE', new Date());

type Row = typeof tasks.$inferInsert;

let t: IdentityApp;
let made: Row[];
let projectIds: string[];
let archived: Set<string>;
let laylasProjects: Set<string>;
let astrid: Person;
let layla: Person;
let laylasMembership: string;
let sessions: Record<'owner' | 'employee', string>;

const pick = <T>(from: readonly T[], i: number): T => from[i % from.length] as T;

/** Fills a company with projects, some of them archived, and tasks for its people. */
async function fill(companyId: string, people: readonly Person[], on: Person) {
  const at = new Date();
  const ids = Array.from({ length: projectCount }, () => randomUUID());
  const isArchived = (i: number) => i % 20 === 19;
  await t.db.insert(projects).values(
    ids.map((id, i) => ({
      id,
      companyId,
      name: `Project ${i}`,
      status: isArchived(i) ? ('archived' as const) : ('active' as const),
      createdAt: at,
      updatedAt: at,
    })),
  );
  const theirs = ids.filter((_, i) => i % oneIn === 0);
  await t.db
    .insert(projectMembers)
    .values(theirs.map((projectId) => ({ id: randomUUID(), companyId, projectId, userId: on.id })));
  const rows = Array.from({ length: perCompany }, (_, i): Row => {
    const status = pick(taskStatuses, i);
    // One in 7 has no project, one in 13 no date, and one in 11 nobody: numbers that share nothing
    // with each other or with the ten people, so there are tasks with each combination.
    return {
      id: randomUUID(),
      companyId,
      title: `Task ${i}`,
      description: `Made up, number ${i}. `.repeat(20),
      projectId: i % 7 === 6 ? null : pick(ids, i * 7),
      assigneeUserId: i % 11 === 10 ? null : pick(people, i * 3).id,
      dueOn: i % 13 === 12 ? null : addDays(today, (i % 61) - 30),
      priority: pick(taskPriorities, i),
      status,
      doneAt: status === 'done' ? new Date(at.getTime() - i * 1000) : null,
      createdAt: new Date(at.getTime() - i * 60_000),
      updatedAt: new Date(at.getTime() - i * 60_000),
    };
  });
  for (let start = 0; start < rows.length; start += 1000) {
    await t.db.insert(tasks).values(rows.slice(start, start + 1000));
  }
  return { rows, ids, theirs, archived: ids.filter((_, i) => isArchived(i)) };
}

beforeAll(async () => {
  t = await createIdentityApp();
  await t.reset();
  const companies = [];
  for (const [slug, name] of [
    ['nordvik-lund', 'Nordvik & Lund AB'],
    ['bergmann-haustechnik', 'Bergmann Haustechnik GmbH'],
  ] as const) {
    const companyId = await t.addCompany(slug, name);
    const people = [];
    for (let i = 0; i < peopleCount; i += 1) {
      const person = await t.addPerson(`Person ${i}`, `person${i}@${slug}.example`);
      await t.addMember(companyId, person.id, i === 0 ? 'owner' : 'employee');
      people.push(person);
    }
    const [owner, employee] = people;
    if (owner === undefined || employee === undefined) throw new Error('nobody was made');
    companies.push({ owner, employee, ...(await fill(companyId, people, employee)) });
  }
  const [first] = companies;
  if (first === undefined) throw new Error('no company was made');
  made = first.rows;
  projectIds = first.ids;
  archived = new Set(first.archived);
  laylasProjects = new Set(first.theirs);
  astrid = first.owner;
  layla = first.employee;
  const [membership] = await t.db
    .select({ id: memberships.id })
    .from(memberships)
    .where(eq(memberships.userId, layla.id));
  laylasMembership = membership?.id ?? '';
  sessions = {
    owner: await t.signIn('nordvik-lund', astrid),
    employee: await t.signIn('nordvik-lund', layla),
  };
}, 90_000);

afterAll(async () => {
  await t.close();
});

/** The time that 95 of 100 answers stay within, over `runs` requests one after another. */
async function p95(ask: () => Promise<{ statusCode: number }>): Promise<number> {
  await ask(); // the first one also opens connections
  const times: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const start = performance.now();
    const res = await ask();
    times.push(performance.now() - start);
    expect(res.statusCode).toBe(200);
  }
  times.sort((a, b) => a - b);
  return times[Math.ceil(runs * 0.95) - 1] ?? Infinity;
}

const open = (task: Row) => task.status !== 'done';
const dueOn = (task: Row) => task.dueOn ?? '';

describe.each(['owner', 'employee'] as const)('10,000 tasks, for an %s', (role) => {
  const me = () => (role === 'owner' ? astrid : layla).id;
  const sees = (task: Row) =>
    role === 'owner' || task.assigneeUserId === me() || laylasProjects.has(task.projectId ?? '');

  // Each with which it must find: the other company's tasks never count.
  it.each<[string, () => Record<string, string>, (task: Row) => boolean]>([
    ['their own open ones', () => ({}), (task) => open(task) && task.assigneeUserId === me()],
    ['everyone’s open ones', () => ({ assignee: 'anyone' }), open],
    ['a page from the middle', () => ({ assignee: 'anyone', page: '20' }), open],
    [
      'everyone’s to do, as a column of the board',
      () => ({ assignee: 'anyone', status: 'todo' }),
      (task) => task.status === 'todo',
    ],
    [
      'everyone’s in progress',
      () => ({ assignee: 'anyone', status: 'in_progress' }),
      (task) => task.status === 'in_progress',
    ],
    [
      'everyone’s finished ones',
      () => ({ assignee: 'anyone', status: 'done' }),
      (task) => task.status === 'done',
    ],
    [
      'one project’s',
      () => ({ assignee: 'anyone', project: projectIds[0] ?? '' }),
      (task) => open(task) && task.projectId === projectIds[0],
    ],
    [
      'one person’s, overdue',
      () => ({ assignee: laylasMembership, due: 'overdue' }),
      (task) =>
        open(task) &&
        task.assigneeUserId === layla.id &&
        task.dueOn !== null &&
        dueOn(task) < today,
    ],
    [
      'nobody’s, due in the next seven days',
      () => ({ assignee: 'unassigned', due: 'week' }),
      (task) =>
        open(task) &&
        task.assigneeUserId === null &&
        dueOn(task) >= today &&
        dueOn(task) <= addDays(today, 6),
    ],
    [
      'without a project or a date',
      () => ({ assignee: 'anyone', project: 'none', due: 'none' }),
      (task) => open(task) && task.projectId === null && task.dueOn === null,
    ],
  ])('%s within 300 ms (p95)', async (name, filters, matches) => {
    const ask = () =>
      t.request('GET', `/api/c/nordvik-lund/tasks?${new URLSearchParams(filters()).toString()}`, {
        cookies: [sessions[role]],
      });
    const { total } = (await ask()).json<TaskPage>();
    const expected = made.filter(
      (task) => !archived.has(task.projectId ?? '') && sees(task) && matches(task),
    );
    expect(expected.length).toBeGreaterThan(0);
    expect(total).toBe(expected.length);
    const time = await p95(ask);
    expect(time, `${name}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('the board, all three of its columns, within 300 ms (p95)', async () => {
    const time = await p95(async () => {
      const columns = await Promise.all(
        taskStatuses.map((status) =>
          t.request('GET', `/api/c/nordvik-lund/tasks?assignee=anyone&status=${status}`, {
            cookies: [sessions[role]],
          }),
        ),
      );
      return columns.find(({ statusCode }) => statusCode !== 200) ?? { statusCode: 200 };
    });
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });

  it('the project list, with their open tasks counted, within 300 ms (p95)', async () => {
    const time = await p95(() =>
      t.request('GET', '/api/c/nordvik-lund/projects', { cookies: [sessions[role]] }),
    );
    expect(time, `${Math.round(time)} ms`).toBeLessThan(budgetMs);
  });
});

describe('a task with 5,000 comments', () => {
  it('shows the newest, and a page from the middle, within 300 ms (p95)', async () => {
    // Layla's own, so both of them can open it.
    const [one, other] = made.filter((task) => task.assigneeUserId === layla.id);
    if (one === undefined || other === undefined) throw new Error('Layla has no tasks');
    const at = Date.now();
    const rows = Array.from({ length: 10_000 }, (_, i) => ({
      id: randomUUID(),
      companyId: one.companyId,
      taskId: i % 2 === 0 ? one.id : other.id,
      authorUserId: layla.id,
      body: `Comment ${i}: `.padEnd(400, 'ring igen '),
      createdAt: new Date(at - i * 60_000),
    }));
    for (let start = 0; start < rows.length; start += 1000) {
      await t.db.insert(taskComments).values(rows.slice(start, start + 1000));
    }
    const middle = rows[5000];
    for (const role of ['owner', 'employee'] as const) {
      for (const query of ['', `?before=${middle?.createdAt.getTime()}.${middle?.id}`]) {
        const ask = () =>
          t.request('GET', `/api/c/nordvik-lund/tasks/${one.id}/comments${query}`, {
            cookies: [sessions[role]],
          });
        expect((await ask()).json<CommentPage>().comments).toHaveLength(commentPageSize);
        const time = await p95(ask);
        expect(time, `${role} ${query}: ${Math.round(time)} ms`).toBeLessThan(budgetMs);
      }
    }
  });
});
