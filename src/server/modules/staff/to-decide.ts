// How much leave waits for someone's decision (SPEC-insights §4, T53): the same rule as the list of
// requests they approve. A number only: who is off, and why, is nobody else's business.
import { and, count, eq, inArray } from 'drizzle-orm';
import { managedRoles } from '../../../shared/staff/profile.ts';
import { leaveRequests, memberships, staffProfiles } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { othersWithinReach, type Asker } from './reach.ts';

export async function leaveToDecide(scope: CompanyScope, asker: Asker): Promise<number> {
  const [found] = await scope
    .select({ total: count() })
    .from(leaveRequests)
    .innerJoin(memberships, eq(memberships.userId, leaveRequests.userId))
    .leftJoin(staffProfiles, eq(staffProfiles.userId, leaveRequests.userId))
    .where(
      and(
        othersWithinReach(asker, 'leave:approve'),
        inArray(memberships.role, [...managedRoles[asker.role]]),
        eq(leaveRequests.status, 'pending'),
      ),
    );
  return found?.total ?? 0;
}
