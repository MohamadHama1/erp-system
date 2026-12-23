// Reading and writing projects and who is on them (SPEC-tasks §3, §5, T38), always through the
// company scope (TEN-1).
// - Who may see one is part of every query (reach.ts). Only Owners and Managers write, and they
//   reach every project, so the writes need no reach of their own.
// - Every write locks the company's row first, as deletions do, so the two take turns: a project
//   can't be saved for a customer, or with a person, who is just being deleted.
// - A project's tasks follow it (T39): whoever is taken off loses the open ones they have there, and
//   a project with tasks can't be deleted.
import { randomUUID } from 'node:crypto';
import { and, asc, count, eq, inArray, ne, notInArray, sql, sum } from 'drizzle-orm';
import { can } from '../../../shared/identity/permissions.ts';
import {
  listedMembers,
  projectPageSize,
  type Project,
  type ProjectCustomer,
  type ProjectDetails,
  type ProjectList,
  type ProjectPage,
  type ProjectStatusChange,
} from '../../../shared/tasks/project.ts';
import { inAlphabet } from '../../db/alphabet.ts';
import { retryOnClash } from '../../db/batches.ts';
import { customers, memberships, projectMembers, projects, tasks } from '../../db/schema/index.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { projectsWithinReach, seeEverything, type Asker } from './reach.ts';

type Row = typeof projects.$inferSelect;

export type ProjectProblem =
  | 'not-found'
  | 'archived'
  | 'changed-meanwhile'
  | 'no-such-customer'
  | 'no-such-person'
  | 'has-tasks';

/** A project and the customer it's for, whose name is read each time. */
const columns = {
  id: projects.id,
  name: projects.name,
  description: projects.description,
  status: projects.status,
  createdBy: projects.createdBy,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
  customerId: customers.id,
  customerName: customers.name,
  customerArchivedAt: customers.archivedAt,
};

function customerOf(row: {
  customerId: string | null;
  customerName: string | null;
  customerArchivedAt: Date | null;
}): ProjectCustomer | null {
  return row.customerId === null || row.customerName === null
    ? null
    : { id: row.customerId, name: row.customerName, archived: row.customerArchivedAt !== null };
}

export interface ProjectSources {
  /** Names of the company's members, from identity. */
  names: (scope: CompanyScope, userIds: readonly string[]) => Promise<ReadonlyMap<string, string>>;
  /** A transaction that holds the company's row. */
  transaction: CompanyTransaction;
}

const isOpen = ne(tasks.status, 'done');

/** How many tasks these projects have, and how many of them are open. None means no entry. */
async function taskCounts(
  scope: CompanyScope,
  projectIds: readonly string[],
): Promise<ReadonlyMap<string | null, { tasks: number; openTasks: number }>> {
  if (projectIds.length === 0) return new Map();
  const rows = await scope
    .select({ projectId: tasks.projectId, all: count(), open: sum(isOpen) })
    .from(tasks)
    .where(inArray(tasks.projectId, [...projectIds]))
    .groupBy(tasks.projectId);
  return new Map(
    rows.map(({ projectId, all, open }) => [projectId, { tasks: all, openTasks: Number(open) }]),
  );
}

/** How many open tasks each of these people would lose if they were taken off the project (§3). */
async function openTasksToLose(
  scope: CompanyScope,
  projectId: string,
): Promise<ReadonlyMap<string | null, number>> {
  const rows = await scope
    .select({ userId: tasks.assigneeUserId, open: count() })
    .from(tasks)
    .innerJoin(
      memberships,
      and(
        eq(memberships.userId, tasks.assigneeUserId),
        notInArray(memberships.role, seeEverything),
      ),
    )
    .where(and(eq(tasks.projectId, projectId), isOpen))
    .groupBy(tasks.assigneeUserId);
  return new Map(rows.map(({ userId, open }) => [userId, open]));
}

export function createProjects({ names, transaction }: ProjectSources) {
  async function one(scope: CompanyScope, asker: Asker, id: string): Promise<Project | undefined> {
    const [row] = await scope
      .select(columns)
      .from(projects)
      .leftJoin(customers, eq(customers.id, projects.customerId))
      .where(and(eq(projects.id, id), projectsWithinReach(scope, asker)));
    if (row === undefined) return undefined;
    const members = await scope
      .select({ id: memberships.id, userId: memberships.userId, status: memberships.status })
      .from(projectMembers)
      .innerJoin(memberships, eq(memberships.userId, projectMembers.userId))
      .where(eq(projectMembers.projectId, id));
    const withCreator = can(asker.role, 'projects:manage');
    const userIds = members.map((member) => member.userId);
    if (withCreator && row.createdBy !== null) userIds.push(row.createdBy);
    const [nameOf, counts, toLose] = await Promise.all([
      names(scope, [...new Set(userIds)]),
      taskCounts(scope, [id]),
      withCreator ? openTasksToLose(scope, id) : undefined,
    ]);
    return {
      id: row.id,
      name: row.name,
      description: row.description,
      customer: customerOf(row),
      members: members.flatMap(({ id: memberId, userId, status }) => {
        const name = nameOf.get(userId);
        // Someone deleted a moment ago has no name.
        if (name === undefined) return [];
        const person = { id: memberId, name, active: status === 'active' };
        return [toLose === undefined ? person : { ...person, openTasks: toLose.get(userId) ?? 0 }];
      }),
      status: row.status,
      ...(counts.get(id) ?? { tasks: 0, openTasks: 0 }),
      ...(withCreator ? { createdBy: nameOf.get(row.createdBy ?? '') ?? null } : {}),
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  /** The project's row, locked until the transaction ends. */
  async function locked(scope: CompanyScope, id: string): Promise<Row | undefined> {
    const [row] = await scope.select().from(projects).where(eq(projects.id, id)).for('update');
    return row;
  }

  /** The time of a change: always later than the one before, so no two versions look the same. */
  const after = (row: Row, now: Date) =>
    new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1));

  /** Whether the project may be for this customer: one who isn't archived, or whom it had already. */
  async function customerFits(
    scope: CompanyScope,
    customerId: string | null,
    row?: Row,
  ): Promise<boolean> {
    if (customerId === null || customerId === row?.customerId) return true;
    const [found] = await scope
      .select({ archivedAt: customers.archivedAt })
      .from(customers)
      .where(eq(customers.id, customerId));
    return found?.archivedAt === null;
  }

  /**
   * The people behind these memberships, or undefined when one of them can't be chosen: not a member
   * of the company, or switched off, unless they're on the project already.
   */
  async function choose(
    scope: CompanyScope,
    memberIds: string[],
    had: readonly { userId: string }[],
  ): Promise<string[] | undefined> {
    if (memberIds.length === 0) return [];
    const chosen = await scope
      .select({ userId: memberships.userId, status: memberships.status })
      .from(memberships)
      .where(inArray(memberships.id, memberIds));
    const fits = chosen.every(
      ({ userId, status }) => status === 'active' || had.some((member) => member.userId === userId),
    );
    return fits && chosen.length === memberIds.length
      ? chosen.map(({ userId }) => userId)
      : undefined;
  }

  const membersOf = (scope: CompanyScope, projectId: string) =>
    scope
      .select({ id: projectMembers.id, userId: projectMembers.userId })
      .from(projectMembers)
      .where(eq(projectMembers.projectId, projectId));

  /**
   * Empties the assignee of the open tasks these people have in the project (§3), as they can't open
   * them any more. Owners and Managers still can, and what's finished keeps its name. The tasks count
   * as changed, so a form that was open before is behind.
   */
  async function takeTasksFrom(
    scope: CompanyScope,
    projectId: string,
    userIds: string[],
    { by, now }: { by: string; now: Date },
  ): Promise<void> {
    if (userIds.length === 0) return;
    const lose = await scope
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(
        and(inArray(memberships.userId, userIds), notInArray(memberships.role, seeEverything)),
      );
    if (lose.length === 0) return;
    await scope
      .update(tasks)
      .set({
        assigneeUserId: null,
        updatedBy: by,
        // Always later than the change before, as `after` does for one row.
        updatedAt: sql`greatest(${sql.param(now, tasks.updatedAt)}, ${tasks.updatedAt} + interval 1000 microsecond)`,
      })
      .where(
        and(
          eq(tasks.projectId, projectId),
          inArray(
            tasks.assigneeUserId,
            lose.map(({ userId }) => userId),
          ),
          isOpen,
        ),
      );
  }

  /** Puts exactly these people on the project. Only what differs is written, each row by its ID. */
  async function writeMembers(
    scope: CompanyScope,
    projectId: string,
    userIds: string[],
    had: readonly { id: string; userId: string }[],
  ): Promise<void> {
    const gone = had.filter(({ userId }) => !userIds.includes(userId)).map(({ id }) => id);
    if (gone.length > 0) {
      await scope.delete(projectMembers).where(inArray(projectMembers.id, gone));
    }
    const added = userIds.filter((userId) => !had.some((member) => member.userId === userId));
    if (added.length > 0) {
      await scope
        .insert(projectMembers)
        .values(added.map((userId) => ({ id: randomUUID(), projectId, userId })));
    }
  }

  /** Work on the company's projects, one at a time, and again when it clashes with someone else's. */
  const write = <R>(companyId: string, work: (scope: CompanyScope) => Promise<R>): Promise<R> =>
    retryOnClash(() => transaction(companyId, (scope) => work(scope)));

  return {
    /** One project, or undefined when it's out of reach: the same as one that doesn't exist. */
    one,

    /** One page of the projects within reach that have this status, and how many there are in all. */
    async list(
      scope: CompanyScope,
      asker: Asker,
      { status, language, page }: ProjectList,
    ): Promise<ProjectPage> {
      const where = and(eq(projects.status, status), projectsWithinReach(scope, asker));
      const [rows, total] = await Promise.all([
        scope
          .select(columns)
          .from(projects)
          .leftJoin(customers, eq(customers.id, projects.customerId))
          .where(where)
          // The ID last keeps pages from overlapping.
          .orderBy(asc(inAlphabet(projects.name, language)), asc(projects.id))
          .limit(projectPageSize)
          .offset((page - 1) * projectPageSize),
        scope.count(projects, where),
      ]);
      const members =
        rows.length === 0
          ? []
          : await scope
              .select({ projectId: projectMembers.projectId, userId: projectMembers.userId })
              .from(projectMembers)
              .where(
                inArray(
                  projectMembers.projectId,
                  rows.map((row) => row.id),
                ),
              );
      const [nameOf, counts] = await Promise.all([
        names(scope, [...new Set(members.map((member) => member.userId))]),
        taskCounts(
          scope,
          rows.map((row) => row.id),
        ),
      ]);
      const { compare } = new Intl.Collator(language);
      return {
        items: rows.map((row) => {
          const people = members
            .filter((member) => member.projectId === row.id)
            .flatMap((member) => nameOf.get(member.userId) ?? [])
            .sort(compare);
          return {
            id: row.id,
            name: row.name,
            status: row.status,
            customer: customerOf(row),
            members: people.slice(0, listedMembers),
            memberCount: people.length,
            openTasks: counts.get(row.id)?.openTasks ?? 0,
          };
        }),
        total,
        page,
      };
    },

    /** Adds a project in the name of whoever is signed in, and gives its ID. */
    create(
      companyId: string,
      createdBy: string,
      { memberIds, ...details }: ProjectDetails,
      now: Date,
    ): Promise<{ id: string } | ProjectProblem> {
      return write(companyId, async (scope) => {
        if (!(await customerFits(scope, details.customerId))) return 'no-such-customer';
        const chosen = await choose(scope, memberIds, []);
        if (chosen === undefined) return 'no-such-person';
        const id = randomUUID();
        await scope
          .insert(projects)
          .values({ id, ...details, status: 'active', createdBy, createdAt: now, updatedAt: now });
        await writeMembers(scope, id, chosen, []);
        return { id };
      });
    },

    /** Saves a change that started from the version of `basedOn`. */
    save(
      companyId: string,
      id: string,
      { memberIds, ...details }: ProjectDetails,
      { by, basedOn, now }: { by: string; basedOn: Date; now: Date },
    ): Promise<{ id: string } | ProjectProblem> {
      return write(companyId, async (scope) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.status === 'archived') return 'archived';
        if (row.updatedAt.getTime() !== basedOn.getTime()) return 'changed-meanwhile';
        if (!(await customerFits(scope, details.customerId, row))) return 'no-such-customer';
        const had = await membersOf(scope, id);
        const chosen = await choose(scope, memberIds, had);
        if (chosen === undefined) return 'no-such-person';
        await writeMembers(scope, id, chosen, had);
        const gone = had.map(({ userId }) => userId).filter((userId) => !chosen.includes(userId));
        await takeTasksFrom(scope, id, gone, { by, now });
        await scope
          .update(projects)
          .set({ ...details, updatedAt: after(row, now) })
          .where(eq(projects.id, id));
        return { id };
      });
    },

    /** Changes the status, when it's still the one the change started from. */
    setStatus(
      companyId: string,
      id: string,
      { from, to }: ProjectStatusChange,
      now: Date,
    ): Promise<{ id: string } | ProjectProblem> {
      return write(companyId, async (scope) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        if (row.status !== from) return 'changed-meanwhile';
        await scope
          .update(projects)
          .set({ status: to, updatedAt: after(row, now) })
          .where(eq(projects.id, id));
        return { id };
      });
    },

    /** Deletes a project without tasks, and takes everyone off it. */
    remove(companyId: string, id: string): Promise<{ id: string } | ProjectProblem> {
      return write(companyId, async (scope) => {
        if ((await locked(scope, id)) === undefined) return 'not-found';
        if ((await scope.count(tasks, eq(tasks.projectId, id))) > 0) return 'has-tasks';
        await scope.delete(projectMembers).where(eq(projectMembers.projectId, id));
        await scope.delete(projects).where(eq(projects.id, id));
        return { id };
      });
    },
  };
}
