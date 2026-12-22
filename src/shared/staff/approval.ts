// Who decides whose leave, and what each person can do with a request (SPEC-staff §4, §5, T35). The
// server checks every change with these, and tells the page which ones to offer.
import type { SessionRole } from '../identity/session.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { LeaveStatus, LeaveType } from './leave.ts';
import { managedRoles } from './profile.ts';

/**
 * Whether `actor` decides `person`'s leave: an Owner everyone's but another Owner's, a Manager that
 * of the Employees whose manager they are. Never their own. An Owner has nobody above them, so an
 * Owner's leave is approved at once.
 */
export function mayDecide(
  actor: { readonly userId: string; readonly role: SessionRole },
  person: {
    readonly userId: string;
    readonly role: SessionRole;
    readonly managerUserId: string | null;
  },
): boolean {
  if (actor.userId === person.userId || !managedRoles[actor.role].includes(person.role)) {
    return false;
  }
  return actor.role === 'owner' || person.managerUserId === actor.userId;
}

export type LeaveAction = 'decide' | 'move-last-day' | 'cancel';

/** What someone can do with a request now (§4 "Cancelling", §5.2). */
export function leaveActions(
  leave: { readonly type: LeaveType; readonly status: LeaveStatus; readonly firstDay: IsoDate },
  viewer: { readonly own: boolean; readonly decides: boolean; readonly role: SessionRole },
  today: IsoDate,
): LeaveAction[] {
  const { own, decides, role } = viewer;
  if (leave.status === 'pending') {
    if (decides) return ['decide'];
    return own ? ['cancel'] : [];
  }
  if (leave.status !== 'approved' || !(own || decides)) return [];
  // Once it has started, the person asks their approver. An Owner has none.
  const cancels = decides || role === 'owner' || leave.firstDay > today;
  return [
    ...(leave.type === 'sick' ? (['move-last-day'] as const) : []),
    ...(cancels ? (['cancel'] as const) : []),
  ];
}
