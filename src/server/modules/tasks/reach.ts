// Which projects someone may see, as a condition on `projects` (SPEC-tasks §5, T38): the
// record-level half of ADM-1. It's part of every query, counts included, so a project out of reach
// is neither shown nor counted. Who is on a project is read each time, so someone taken off it loses
// it at once.
import { and, eq, exists, sql, type SQL } from 'drizzle-orm';
import { reachOf } from '../../../shared/identity/permissions.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import { projectMembers, projects } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** Who is asking, as their session has them. */
export interface Asker {
  readonly userId: string;
  readonly role: SessionRole;
}

/** Undefined is every project. The inner query goes through the scope too, so it stays in the company. */
export function projectsWithinReach(scope: CompanyScope, asker: Asker): SQL | undefined {
  if (reachOf(asker.role, 'tasks:read') === 'all') return undefined;
  return exists(
    scope
      .select({ one: sql`1` })
      .from(projectMembers)
      .where(
        and(eq(projectMembers.projectId, projects.id), eq(projectMembers.userId, asker.userId)),
      ),
  );
}
