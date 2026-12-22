// When people are away, and never why (SPEC-staff §6, T35). This is the one way approved leave
// reaches anyone but the person, their manager and the Owners: the calendar (T47) reads it, and an
// approver sees from it who else is away. It doesn't even read the type from the database.
// Someone who falls ill on vacation has two leaves on the same days, and two entries would show it.
// So a person's leaves that overlap, or follow on from each other, come out as one absence.
import { and, asc, eq, gte, lte, type SQL } from 'drizzle-orm';
import { addDays } from '../../../shared/days.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { endOf, startOf, type LeaveSpan } from '../../../shared/staff/day-count.ts';
import { leaveRequests, memberships, staffProfiles } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

export interface Absence extends LeaveSpan {
  readonly userId: string;
}

/** The half day after a span's last one, as a span that starts there. */
const followedBy = (span: LeaveSpan) =>
  startOf(
    span.lastPart === 'morning'
      ? { ...span, firstDay: span.lastDay, firstPart: 'afternoon' }
      : { ...span, firstDay: addDays(span.lastDay, 1), firstPart: 'morning' },
  );

/** Joins each person's spans that overlap or touch. The first to leave comes first. */
export function mergeAbsences(rows: readonly Absence[]): Absence[] {
  const inOrder = [...rows].sort((a, b) => startOf(a).localeCompare(startOf(b)));
  const merged: Absence[] = [];
  /** Where each person's latest absence is in `merged`. */
  const latest = new Map<string, number>();
  for (const row of inOrder) {
    const at = latest.get(row.userId);
    const before = at === undefined ? undefined : merged[at];
    if (at === undefined || before === undefined || startOf(row) > followedBy(before)) {
      latest.set(row.userId, merged.length);
      merged.push(row);
    } else if (endOf(row) > endOf(before)) {
      merged[at] = { ...before, lastDay: row.lastDay, lastPart: row.lastPart };
    }
  }
  return merged;
}

/**
 * Who is away on any day from `from` to `to`. `among` narrows it to some people, as a condition on
 * `memberships` and `staff_profiles`.
 */
export async function readAbsences(
  scope: CompanyScope,
  { from, to }: { from: IsoDate; to: IsoDate },
  among?: SQL,
): Promise<Absence[]> {
  const rows = await scope
    .select({
      userId: leaveRequests.userId,
      firstDay: leaveRequests.firstDay,
      firstPart: leaveRequests.firstPart,
      lastDay: leaveRequests.lastDay,
      lastPart: leaveRequests.lastPart,
    })
    .from(leaveRequests)
    .innerJoin(memberships, eq(memberships.userId, leaveRequests.userId))
    .leftJoin(staffProfiles, eq(staffProfiles.userId, leaveRequests.userId))
    .where(
      and(
        eq(leaveRequests.status, 'approved'),
        lte(leaveRequests.firstDay, to),
        gte(leaveRequests.lastDay, from),
        among,
      ),
    )
    .orderBy(asc(leaveRequests.firstDay), asc(leaveRequests.id));
  return mergeAbsences(rows);
}
