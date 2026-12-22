// Whose records someone may see, as a condition on `memberships` and `staff_profiles` (SPEC-staff
// §3, §6): the record-level half of ADM-1, shared by the profiles (T34) and leave (T35).
// A team is the people whose manager someone is and whose role still fits, read each time, so a
// person who was promoted, or a Manager who isn't one any more, drops out at once.
import { and, eq, inArray, ne, or, type SQL } from 'drizzle-orm';
import { reachOf, type Permission } from '../../../shared/identity/permissions.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import { managedRoles } from '../../../shared/staff/profile.ts';
import { memberships, staffProfiles } from '../../db/schema/index.ts';

/** Who is asking, as their session has them. */
export interface Asker {
  readonly userId: string;
  readonly role: SessionRole;
}

const teamOf = (asker: Asker) =>
  and(
    eq(staffProfiles.managerUserId, asker.userId),
    inArray(memberships.role, [...managedRoles[asker.role]]),
  );

/** Their own record, and those `permission` reaches. Undefined is everyone's. */
export function withinReach(asker: Asker, permission: Permission): SQL | undefined {
  const own = eq(memberships.userId, asker.userId);
  switch (reachOf(asker.role, permission)) {
    case 'all':
      return undefined;
    case 'team':
      return or(own, teamOf(asker));
    default:
      return own;
  }
}

/** The records `permission` reaches without their own: everyone else's, or their team's. */
export function othersWithinReach(asker: Asker, permission: Permission): SQL | undefined {
  const others = ne(memberships.userId, asker.userId);
  return and(others, withinReach(asker, permission));
}
