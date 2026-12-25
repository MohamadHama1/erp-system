// Weeks as Sweden and Germany count them (SPEC-calendar §7, T47): from Monday, and numbered by
// ISO 8601, where week 1 is the one with the year's first Thursday.
import { addDays } from '../days.ts';
import type { IsoDate } from '../jurisdiction/types.ts';

const dayMs = 86_400_000;

/** The Monday of the week a day is in. */
export function mondayOf(day: IsoDate): IsoDate {
  // getUTCDay() counts from Sunday, 0.
  return addDays(day, -((new Date(day).getUTCDay() + 6) % 7));
}

export function weekNumber(day: IsoDate): number {
  const thursday = addDays(mondayOf(day), 3);
  const firstOfYear = Date.parse(`${thursday.slice(0, 4)}-01-01`);
  return Math.floor((Date.parse(thursday) - firstOfYear) / dayMs / 7) + 1;
}

/** Every day from one to another, both included. */
export function daysFrom(first: IsoDate, last: IsoDate): IsoDate[] {
  const days: IsoDate[] = [];
  for (let day = first; day <= last; day = addDays(day, 1)) days.push(day);
  return days;
}
