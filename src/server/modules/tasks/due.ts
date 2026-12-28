// Someone's own tasks for the day (SPEC-insights §4, T53): open, and due today or overdue. What's in
// an archived project isn't there, as in the task list.
import { and, asc, count, desc, eq, inArray, isNull, lte, ne, or } from 'drizzle-orm';
import type { DashboardTask } from '../../../shared/insights/dashboard.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { projects, tasks } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { openStatuses } from './tasks.ts';

/** The first `most` of them, the longest overdue first, and how many there are. */
export async function dueTasks(
  scope: CompanyScope,
  userId: string,
  { today, most }: { today: IsoDate; most: number },
): Promise<{ total: number; items: DashboardTask[] }> {
  const where = and(
    eq(tasks.assigneeUserId, userId),
    inArray(tasks.status, [...openStatuses]),
    lte(tasks.dueOn, today),
    or(isNull(tasks.projectId), ne(projects.status, 'archived')),
  );
  const [rows, [all]] = await Promise.all([
    scope
      .select({
        id: tasks.id,
        title: tasks.title,
        dueOn: tasks.dueOn,
        priority: tasks.priority,
        project: projects.name,
      })
      .from(tasks)
      .leftJoin(projects, eq(projects.id, tasks.projectId))
      .where(where)
      .orderBy(asc(tasks.dueOn), desc(tasks.priority), asc(tasks.createdAt), asc(tasks.id))
      .limit(most),
    scope
      .select({ total: count() })
      .from(tasks)
      .leftJoin(projects, eq(projects.id, tasks.projectId))
      .where(where),
  ]);
  return {
    total: all?.total ?? 0,
    items: rows.flatMap(({ dueOn, ...row }) =>
      dueOn === null ? [] : [{ ...row, dueOn, due: dueOn < today ? 'overdue' : 'today' }],
    ),
  };
}
