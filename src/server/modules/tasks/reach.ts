// Which projects and tasks someone may see, and whom a task can be given to (SPEC-tasks §5, T38 to
// T41): the record-level half of ADM-1, as conditions on `projects`, `tasks` and `memberships`.
// They're part of every query, counts included, so nothing out of reach is shown or counted. Who is
// on a project is read each time, so someone taken off it loses it at once.
import { and, eq, exists, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { MySqlColumn } from 'drizzle-orm/mysql-core';
import { reachOf } from '../../../shared/identity/permissions.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import { memberships, projectMembers, projects, roles, tasks } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** Who is asking, as their session has them. */
export interface Asker {
  readonly userId: string;
  readonly role: SessionRole;
}

/** The roles that see every project and task. */
export const seeEverything = roles.filter((role) => reachOf(role, 'tasks:read') === 'all');

/** This person is on this project. The query inside goes through the scope, so it stays in the company. */
const isOn = (scope: CompanyScope, userId: MySqlColumn | string, projectId: MySqlColumn | string) =>
  exists(
    scope
      .select({ one: sql`1` })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))),
  );

/** A condition on `projects`. Undefined is every project. */
export function projectsWithinReach(scope: CompanyScope, asker: Asker): SQL | undefined {
  if (reachOf(asker.role, 'tasks:read') === 'all') return undefined;
  return isOn(scope, asker.userId, projects.id);
}

/** A condition on `tasks`: every one, or the asker's own and those of the projects they're on. */
export function tasksWithinReach(scope: CompanyScope, asker: Asker): SQL | undefined {
  if (reachOf(asker.role, 'tasks:read') === 'all') return undefined;
  return or(eq(tasks.assigneeUserId, asker.userId), isOn(scope, asker.userId, tasks.projectId));
}

/** Who can open this task, as a condition on `memberships`: the rule above, from the task's side. */
export function canOpen(
  scope: CompanyScope,
  { assigneeUserId, projectId }: Pick<typeof tasks.$inferSelect, 'assigneeUserId' | 'projectId'>,
): SQL | undefined {
  return or(
    inArray(memberships.role, seeEverything),
    assigneeUserId === null ? undefined : eq(memberships.userId, assigneeUserId),
    projectId === null ? undefined : isOn(scope, memberships.userId, projectId),
  );
}

/**
 * Whom the asker can give a task to, as a condition on `memberships`: in a project, whoever is on it
 * or sees every project. Without one, anyone, or for an Employee only themselves. Whether they're
 * switched off is for the caller to check.
 */
export function canBeGivenTo(
  scope: CompanyScope,
  asker: Asker,
  projectId: string | null,
): SQL | undefined {
  if (projectId !== null) {
    return or(inArray(memberships.role, seeEverything), isOn(scope, memberships.userId, projectId));
  }
  if (reachOf(asker.role, 'tasks:write') === 'all') return undefined;
  return eq(memberships.userId, asker.userId);
}
