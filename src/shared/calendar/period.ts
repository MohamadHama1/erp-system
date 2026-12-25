// When an appointment is (SPEC-calendar §3, §5, §6, T47): its limits, what overlaps with what, and the
// half days it touches. The server decides with these (INP-1). Times are clock times at the company,
// `2027-03-28T09:00` (time-zone.ts), so two of them compare as text.
import { addDays, addYears } from '../days.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { LeaveSpan } from '../staff/day-count.ts';
import { momentAt } from '../time-zone.ts';

/** From one clock time to another. */
export interface ClockPeriod {
  readonly from: string;
  readonly to: string;
}

const minuteMs = 60_000;
const minMinutes = 5;
const maxDays = 14;
/** The longest an appointment lasts: 14 days on the clock, and the hour that autumn can add. */
export const longestMs = (maxDays * 24 + 1) * 60 * minuteMs;

/** The app keeps appointments for two years after they end (§9), so none is made further back. */
export const keptYears = 2;
const yearsAhead = 5;

export const dayOf = (clock: string) => clock.slice(0, 10) as IsoDate;
export const timeOf = (clock: string) => clock.slice(11);

/** The first and the last day an appointment can be saved on. */
export const bookableDays = (today: IsoDate) => ({
  first: addYears(today, -keptYears),
  last: addYears(today, yearsAhead),
});

/** Why a time can't be used, as the field code the form shows. */
export type PeriodProblem = {
  readonly field: 'from' | 'to';
  readonly reason: 'skipped' | 'too_short' | 'too_long' | 'too_early' | 'too_late';
};

/** The two moments of a period, or what's wrong with it. `today` is the day it is at the company. */
export function readPeriod(
  { from, to }: ClockPeriod,
  timeZone: string,
  today: IsoDate,
): { startsAt: Date; endsAt: Date } | PeriodProblem {
  const startsAt = momentAt(timeZone, from);
  if (startsAt === undefined) return { field: 'from', reason: 'skipped' };
  const endsAt = momentAt(timeZone, to);
  if (endsAt === undefined) return { field: 'to', reason: 'skipped' };
  if (endsAt.getTime() - startsAt.getTime() < minMinutes * minuteMs) {
    return { field: 'to', reason: 'too_short' };
  }
  if (to > `${addDays(dayOf(from), maxDays)}T${timeOf(from)}`) {
    return { field: 'to', reason: 'too_long' };
  }
  const { first, last } = bookableDays(today);
  if (dayOf(from) < first) return { field: 'from', reason: 'too_early' };
  if (dayOf(to) > last) return { field: 'to', reason: 'too_late' };
  return { startsAt, endsAt };
}

/** Whether two periods have any time in common. One that starts when the other ends doesn't. */
export function overlapping<T extends string | number>(
  a: { readonly from: T; readonly to: T },
  b: { readonly from: T; readonly to: T },
): boolean {
  return a.from < b.to && b.from < a.to;
}

const midday = '12:00';

/** The half days a period touches, which midday divides, as leave is counted. */
export function halfDaysOf({ from, to }: ClockPeriod): LeaveSpan {
  const untilMidnight = timeOf(to) === '00:00';
  return {
    firstDay: dayOf(from),
    firstPart: timeOf(from) < midday ? 'morning' : 'afternoon',
    lastDay: untilMidnight ? addDays(dayOf(to), -1) : dayOf(to),
    lastPart: !untilMidnight && timeOf(to) <= midday ? 'morning' : 'afternoon',
  };
}
