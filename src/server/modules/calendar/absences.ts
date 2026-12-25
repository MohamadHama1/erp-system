// What the calendar says about who is away (SPEC-calendar §8, T47).
// - It comes from the staff module's one function (T35), which knows neither the type of a leave nor
//   that one is still waiting.
// - Colleagues see it from the current week on, for planning. Earlier than that it's for those who may
//   open the leave itself: the person, their manager and the Owners. Otherwise anyone could look up
//   how often a colleague was away (GDPR Art. 5(1)(c)).
// - Only the days asked for are said, never when the leave itself starts and ends.
import { and, type SQL } from 'drizzle-orm';
import { mondayOf } from '../../../shared/calendar/week.ts';
import { addDays } from '../../../shared/days.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { sharedPart, type LeaveSpan } from '../../../shared/staff/day-count.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { mergeAbsences, readAbsences, type Absence } from '../staff/absences.ts';
import { withinReach } from '../staff/reach.ts';
import type { Viewer } from './members.ts';

export interface Days {
  readonly first: IsoDate;
  readonly last: IsoDate;
}

const wholeDays = ({ first, last }: Days): LeaveSpan => ({
  firstDay: first,
  firstPart: 'morning',
  lastDay: last,
  lastPart: 'afternoon',
});

/** The absences that are on any of these days, cut to them. */
export function cutTo(days: Days, absences: readonly Absence[]): Absence[] {
  return absences.flatMap((absence) => {
    const part = sharedPart(absence, wholeDays(days));
    return part === undefined ? [] : [{ ...part, userId: absence.userId }];
  });
}

/**
 * Who `viewer` may see is away on these days, cut to them. `among` narrows it to some people, as a
 * condition on `memberships`.
 */
export async function visibleAbsences(
  scope: CompanyScope,
  viewer: Viewer,
  { first, last }: Days,
  { now, among }: { now: Date; among?: SQL | undefined },
): Promise<Absence[]> {
  const monday = mondayOf(todayAt(viewer.country, now));
  const read = async (days: Days, which: SQL | undefined) =>
    days.first > days.last
      ? []
      : cutTo(days, await readAbsences(scope, { from: days.first, to: days.last }, which));
  const sunday = addDays(monday, -1);
  const [earlier, fromMonday] = await Promise.all([
    read(
      { first, last: last < sunday ? last : sunday },
      and(among, withinReach(viewer, 'leave:approve')),
    ),
    read({ first: first > monday ? first : monday, last }, among),
  ]);
  // One that goes over that Monday was cut in two.
  return mergeAbsences([...earlier, ...fromMonday]);
}
