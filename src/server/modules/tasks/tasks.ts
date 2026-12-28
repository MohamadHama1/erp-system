// Reading and writing tasks (SPEC-tasks §4 to §6, T39), always through the company scope (TEN-1).
// - Whom a task is within reach of is part of every query (reach.ts), and so is whom it can be given
//   to: the form's choices and the check when it's saved use the same condition.
// - Every write locks the company's row first, as a project's writes and deletions do, so they take
//   turns: a task can't be added to a project that's just being archived, or given to someone who's
//   just being taken off it.
// - Whoever is given a task hears about it in the same transaction, so only if it was saved.
import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, inArray, isNull, lt, lte, gte, ne, or, sql } from 'drizzle-orm';
import { addDays } from '../../../shared/days.ts';
import { reachOf } from '../../../shared/identity/permissions.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import type { AssignablePeople } from '../../../shared/tasks/project.ts';
import {
  dueOf,
  maxProjectChoices,
  mustBeOwn,
  taskPageSize,
  type ProjectChoices,
  type Task,
  type TaskDetails,
  type TaskList,
  type TaskPage,
  type TaskPerson,
  type TaskStatus,
  type TaskStatusChange,
} from '../../../shared/tasks/task.ts';
import { retryOnClash } from '../../db/batches.ts';
import { memberships, projects, tasks } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { notify } from '../notifications/notify.ts';
import type { Resolved, Resolver } from '../notifications/resolve.ts';
import type { ProjectSources } from './projects.ts';
import { canBeGivenTo, projectsWithinReach, tasksWithinReach, type Asker } from './reach.ts';

type Row = typeof tasks.$inferSelect;

/** Who is asking, and their company's country, which decides what day it is. */
export interface TaskAsker extends Asker {
  readonly country: CountryCode;
}

export type TaskProblem =
  | 'not-found'
  | 'not-the-creator'
  | 'archived'
  | 'project-done'
  | 'changed-meanwhile'
  | 'no-such-project'
  | 'no-such-assignee';

/** What the list and a task's page both show. The assignee is named by their membership. */
const columns = {
  id: tasks.id,
  title: tasks.title,
  dueOn: tasks.dueOn,
  priority: tasks.priority,
  status: tasks.status,
  doneAt: tasks.doneAt,
  projectId: projects.id,
  projectName: projects.name,
  assigneeUserId: tasks.assigneeUserId,
  assigneeId: memberships.id,
  assigneeStatus: memberships.status,
};

/** A task that isn't done. */
export const openStatuses = ['todo', 'in_progress'] as const satisfies readonly TaskStatus[];

/** Where a task's page is, in the workspace. */
const taskPath = (id: string) => `/tasks/${id}`;

function assigneeOf(
  row: {
    assigneeUserId: string | null;
    assigneeId: string | null;
    assigneeStatus: 'active' | 'disabled' | null;
  },
  nameOf: ReadonlyMap<string, string>,
): TaskPerson | null {
  const name = nameOf.get(row.assigneeUserId ?? '');
  // Someone deleted a moment ago has no name.
  if (row.assigneeId === null || name === undefined) return null;
  return { id: row.assigneeId, name, active: row.assigneeStatus === 'active' };
}

/**
 * The task's row and its project's status, both locked until the transaction ends, or why it can't
 * be changed: it's out of reach, or its project is archived.
 */
export async function lockedTask(
  scope: CompanyScope,
  asker: Asker,
  id: string,
): Promise<{ row: Row; archived: boolean } | undefined> {
  const [found] = await scope
    .select({ row: tasks, projectStatus: projects.status })
    .from(tasks)
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .where(and(eq(tasks.id, id), tasksWithinReach(scope, asker)))
    .for('update');
  return found && { row: found.row, archived: found.projectStatus === 'archived' };
}

export function createTasks({ names, transaction }: ProjectSources) {
  async function one(
    scope: CompanyScope,
    asker: TaskAsker,
    id: string,
    now: Date,
  ): Promise<Task | undefined> {
    const [row] = await scope
      .select({
        ...columns,
        description: tasks.description,
        projectStatus: projects.status,
        createdBy: tasks.createdBy,
        updatedBy: tasks.updatedBy,
        createdAt: tasks.createdAt,
        updatedAt: tasks.updatedAt,
      })
      .from(tasks)
      .leftJoin(projects, eq(projects.id, tasks.projectId))
      .leftJoin(memberships, eq(memberships.userId, tasks.assigneeUserId))
      .where(and(eq(tasks.id, id), tasksWithinReach(scope, asker)));
    if (row === undefined) return undefined;
    const people = [row.assigneeUserId, row.createdBy, row.updatedBy].filter((one) => one !== null);
    const nameOf = await names(scope, [...new Set(people)]);
    return {
      id: row.id,
      title: row.title,
      description: row.description,
      project:
        row.projectId === null || row.projectName === null || row.projectStatus === null
          ? null
          : { id: row.projectId, name: row.projectName, status: row.projectStatus },
      assignee: assigneeOf(row, nameOf),
      dueOn: row.dueOn,
      due: dueOf(row, todayAt(asker.country, now)),
      priority: row.priority,
      status: row.status,
      doneAt: row.doneAt?.toISOString() ?? null,
      createdBy: nameOf.get(row.createdBy ?? '') ?? null,
      updatedBy: nameOf.get(row.updatedBy ?? '') ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      canDelete: mayDelete(asker, row),
    };
  }

  /** Whoever created it, and any Owner or Manager (§5). */
  const mayDelete = (asker: Asker, row: Pick<Row, 'createdBy'>) =>
    reachOf(asker.role, 'tasks:write') === 'all' || row.createdBy === asker.userId;

  /** The time of a change: always later than the one before, so no two versions look the same. */
  const after = (row: Row, now: Date) =>
    new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1));

  /** What a change writes with it: who and when, and when the task was finished, if it is. */
  const changed = (row: Row, status: TaskStatus, asker: Asker, now: Date) => ({
    status,
    doneAt: status !== 'done' ? null : row.status === 'done' ? row.doneAt : now,
    updatedBy: asker.userId,
    updatedAt: after(row, now),
  });

  /** The person whose membership this is, within the asker's company. */
  async function personOf(scope: CompanyScope, memberId: string): Promise<string | undefined> {
    const [found] = await scope
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(eq(memberships.id, memberId));
    return found?.userId;
  }

  /**
   * Whose the task will be, or why it can't be saved so (§5): the project has to be within reach and
   * open for new tasks, and the assignee someone active who can open the task there. What the task
   * had already can stay, such as a project that's done or an assignee who was switched off.
   */
  async function place(
    scope: CompanyScope,
    asker: Asker,
    { projectId, assigneeId }: Pick<TaskDetails, 'projectId' | 'assigneeId'>,
    row?: Row,
  ): Promise<{ assigneeUserId: string | null } | TaskProblem> {
    const stays = row !== undefined && row.projectId === projectId;
    if (stays) {
      const had = row.assigneeUserId;
      const userId = assigneeId === null ? null : await personOf(scope, assigneeId);
      if (userId === had) return { assigneeUserId: had };
    }
    if (projectId !== null) {
      const [project] = await scope
        .select({ status: projects.status })
        .from(projects)
        .where(and(eq(projects.id, projectId), projectsWithinReach(scope, asker)))
        .for('update');
      // Someone taken off the project can finish a task that's still theirs, but not hand it on.
      if (project === undefined) return stays ? 'no-such-assignee' : 'no-such-project';
      if (project.status === 'archived') return 'archived';
      if (project.status === 'done' && !stays) return 'project-done';
    }
    if (assigneeId === null) {
      return mustBeOwn(asker.role, projectId) ? 'no-such-assignee' : { assigneeUserId: null };
    }
    const [chosen] = await scope
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(
        and(
          eq(memberships.id, assigneeId),
          eq(memberships.status, 'active'),
          canBeGivenTo(scope, asker, projectId),
        ),
      );
    return chosen === undefined ? 'no-such-assignee' : { assigneeUserId: chosen.userId };
  }

  /** Tells the person who was just given the task (§9). Nobody hears about their own doing. */
  async function tell(
    scope: CompanyScope,
    asker: Asker,
    id: string,
    assigneeUserId: string | null,
    now: Date,
  ): Promise<void> {
    if (assigneeUserId === null) return;
    await notify(
      scope,
      {
        recipients: [assigneeUserId],
        type: 'task.assigned',
        subject: { kind: 'task', id },
        actorUserId: asker.userId,
        params: {},
      },
      now,
    );
  }

  /** Work on the company's tasks, one at a time, and again when it clashes with someone else's. */
  const write = <R>(companyId: string, work: (scope: CompanyScope) => Promise<R>): Promise<R> =>
    retryOnClash(() => transaction(companyId, (scope) => work(scope)));

  return {
    /** One task, or undefined when it's out of reach: the same as one that doesn't exist. */
    one,

    /** One page of the tasks within reach that match the filters, and how many do in all (§6). */
    async list(
      scope: CompanyScope,
      asker: TaskAsker,
      { assignee, project, status, due, page }: TaskList,
      now: Date,
    ): Promise<TaskPage> {
      const today = todayAt(asker.country, now);
      const nothing = { items: [], total: 0, page };
      let whose;
      if (assignee === 'me') whose = eq(tasks.assigneeUserId, asker.userId);
      else if (assignee === 'unassigned') whose = isNull(tasks.assigneeUserId);
      else if (assignee !== 'anyone') {
        const userId = await personOf(scope, assignee);
        if (userId === undefined) return nothing;
        whose = eq(tasks.assigneeUserId, userId);
      }
      const where = and(
        tasksWithinReach(scope, asker),
        whose,
        // An archived project's tasks show only when it's the project asked for (§3).
        project === 'any'
          ? or(isNull(tasks.projectId), ne(projects.status, 'archived'))
          : project === 'none'
            ? isNull(tasks.projectId)
            : eq(tasks.projectId, project),
        status === 'open' ? inArray(tasks.status, [...openStatuses]) : eq(tasks.status, status),
        {
          any: undefined,
          none: isNull(tasks.dueOn),
          today: eq(tasks.dueOn, today),
          // The next seven days, today being the first.
          week: and(gte(tasks.dueOn, today), lte(tasks.dueOn, addDays(today, 6))),
          // Nothing is overdue once it's done.
          overdue: and(lt(tasks.dueOn, today), ne(tasks.status, 'done')),
        }[due],
      );
      const order =
        status === 'done'
          ? [desc(tasks.doneAt)]
          : [sql`${tasks.dueOn} is null`, asc(tasks.dueOn), desc(tasks.priority)];
      const [rows, [all]] = await Promise.all([
        scope
          .select(columns)
          .from(tasks)
          .leftJoin(projects, eq(projects.id, tasks.projectId))
          .leftJoin(memberships, eq(memberships.userId, tasks.assigneeUserId))
          .where(where)
          // The ID last keeps pages from overlapping.
          .orderBy(...order, asc(tasks.createdAt), asc(tasks.id))
          .limit(taskPageSize)
          .offset((page - 1) * taskPageSize),
        scope
          .select({ total: count() })
          .from(tasks)
          .leftJoin(projects, eq(projects.id, tasks.projectId))
          .where(where),
      ]);
      const userIds = rows.map((row) => row.assigneeUserId).filter((one) => one !== null);
      const nameOf = await names(scope, [...new Set(userIds)]);
      return {
        items: rows.map((row) => ({
          id: row.id,
          title: row.title,
          project:
            row.projectId === null || row.projectName === null
              ? null
              : { id: row.projectId, name: row.projectName },
          assignee: assigneeOf(row, nameOf),
          dueOn: row.dueOn,
          due: dueOf(row, today),
          priority: row.priority,
          status: row.status,
          doneAt: row.doneAt?.toISOString() ?? null,
        })),
        total: all?.total ?? 0,
        page,
      };
    },

    /**
     * Whom the asker can give a task to, in this project or without one, and those switched off among
     * them, marked. Undefined when the project is out of reach: the same as one that doesn't exist.
     */
    async people(
      scope: CompanyScope,
      asker: Asker,
      projectId: string | null,
    ): Promise<AssignablePeople | undefined> {
      if (projectId !== null) {
        const where = and(eq(projects.id, projectId), projectsWithinReach(scope, asker));
        if ((await scope.count(projects, where)) === 0) return undefined;
      }
      const rows = await scope
        .select({ id: memberships.id, userId: memberships.userId, status: memberships.status })
        .from(memberships)
        .where(canBeGivenTo(scope, asker, projectId));
      const you = rows.find((row) => row.userId === asker.userId);
      // Taken off the project a moment ago.
      if (you === undefined) return undefined;
      const userIds = rows.map((row) => row.userId);
      const nameOf = await names(scope, userIds);
      return {
        people: rows.flatMap(({ id, userId, status }) => {
          const name = nameOf.get(userId);
          return name === undefined ? [] : [{ id, name, active: status === 'active' }];
        }),
        you: you.id,
      };
    },

    /** The projects within reach that aren't archived: the active ones, then the finished ones. */
    async projects(scope: CompanyScope, asker: Asker): Promise<ProjectChoices> {
      const rows = await scope
        .select({ id: projects.id, name: projects.name, status: projects.status })
        .from(projects)
        .where(and(inArray(projects.status, ['active', 'done']), projectsWithinReach(scope, asker)))
        .orderBy(asc(projects.status), desc(projects.updatedAt), asc(projects.id))
        .limit(maxProjectChoices);
      return {
        projects: rows.flatMap(({ status, ...row }) =>
          status === 'archived' ? [] : [{ ...row, status }],
        ),
      };
    },

    /** Adds a task in the name of whoever is signed in, and gives its ID. */
    create(
      companyId: string,
      asker: Asker,
      { assigneeId, ...details }: TaskDetails,
      now: Date,
    ): Promise<{ id: string } | TaskProblem> {
      return write(companyId, async (scope) => {
        const placed = await place(scope, asker, { projectId: details.projectId, assigneeId });
        if (typeof placed === 'string') return placed;
        const id = randomUUID();
        await scope.insert(tasks).values({
          id,
          ...details,
          ...placed,
          doneAt: details.status === 'done' ? now : null,
          createdBy: asker.userId,
          updatedBy: asker.userId,
          createdAt: now,
          updatedAt: now,
        });
        await tell(scope, asker, id, placed.assigneeUserId, now);
        return { id };
      });
    },

    /** Saves a change that started from the version of `basedOn`. */
    save(
      companyId: string,
      asker: Asker,
      id: string,
      { assigneeId, status, ...details }: TaskDetails,
      { basedOn, now }: { basedOn: Date; now: Date },
    ): Promise<{ id: string } | TaskProblem> {
      return write(companyId, async (scope) => {
        const found = await lockedTask(scope, asker, id);
        if (found === undefined) return 'not-found';
        const { row, archived } = found;
        if (archived) return 'archived';
        if (row.updatedAt.getTime() !== basedOn.getTime()) return 'changed-meanwhile';
        const placed = await place(scope, asker, { projectId: details.projectId, assigneeId }, row);
        if (typeof placed === 'string') return placed;
        await scope
          .update(tasks)
          .set({ ...details, ...placed, ...changed(row, status, asker, now) })
          .where(eq(tasks.id, id));
        if (placed.assigneeUserId !== row.assigneeUserId) {
          await tell(scope, asker, id, placed.assigneeUserId, now);
        }
        return { id };
      });
    },

    /** Changes the status, when it's still the one the change started from. */
    setStatus(
      companyId: string,
      asker: Asker,
      id: string,
      { from, to }: TaskStatusChange,
      now: Date,
    ): Promise<{ id: string } | TaskProblem> {
      return write(companyId, async (scope) => {
        const found = await lockedTask(scope, asker, id);
        if (found === undefined) return 'not-found';
        if (found.archived) return 'archived';
        if (found.row.status !== from) return 'changed-meanwhile';
        await scope
          .update(tasks)
          .set(changed(found.row, to, asker, now))
          .where(eq(tasks.id, id));
        return { id };
      });
    },

    remove(companyId: string, asker: Asker, id: string): Promise<{ id: string } | TaskProblem> {
      return write(companyId, async (scope) => {
        const found = await lockedTask(scope, asker, id);
        if (found === undefined) return 'not-found';
        if (!mayDelete(asker, found.row)) return 'not-the-creator';
        if (found.archived) return 'archived';
        await scope.delete(tasks).where(eq(tasks.id, id));
        return { id };
      });
    },
  };
}

/**
 * A task in the notification list (SPEC-notifications §4): its title and its page, for whoever can
 * open it now, and 'gone' for anyone else.
 */
export const taskResolver: Resolver = async (scope, viewer, ids) => {
  const resolved = new Map<string, Resolved>();
  if (ids.length === 0) return resolved;
  const rows = await scope
    .select({ id: tasks.id, title: tasks.title })
    .from(tasks)
    .where(and(inArray(tasks.id, [...ids]), tasksWithinReach(scope, viewer)));
  for (const { id, title } of rows) resolved.set(id, { label: title, path: taskPath(id) });
  return resolved;
};
