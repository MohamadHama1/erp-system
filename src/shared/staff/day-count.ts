// What leave costs (SPEC-staff §7, T35): one count for the form and the server, so the two can't
// disagree, and the server's decides. Working days are Monday to Friday without the company's
// public holidays, which come from `jurisdiction`. It counts in half days, in whole numbers.
import { addDays } from '../days.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import type {
  CountryCode,
  GermanState,
  Holiday,
  HolidayId,
  IsoDate,
} from '../jurisdiction/types.ts';

/** The two halves of a working day, which midday divides. */
export const dayParts = ['morning', 'afternoon'] as const;
export type DayPart = (typeof dayParts)[number];

/** Leave from the first half day to the last, both included. */
export interface LeaveSpan {
  readonly firstDay: IsoDate;
  /** `afternoon` when it starts at midday. */
  readonly firstPart: DayPart;
  readonly lastDay: IsoDate;
  /** `morning` when it ends at midday. */
  readonly lastPart: DayPart;
}

/** Whose public holidays count: the company's country and, in Germany, its federal state. */
export interface HolidaysOf {
  readonly country: CountryCode;
  /** Null when the company hasn't said, and always in Sweden: then only the days all states have. */
  readonly state: GermanState | null;
  /** The town-only days the company has switched on, because its town has them (T36). */
  readonly municipalDays: readonly HolidayId[];
}

export interface LeaveCount {
  readonly halfDays: number;
  /** The public holidays it skipped, on days that would have been worked. */
  readonly holidays: readonly Holiday[];
}

const isWeekday = (day: IsoDate) => ![0, 6].includes(new Date(day).getUTCDay());

/** The working half days in `span`, and the holidays in between. Its first day must be in 2023 or later. */
export function countLeave(
  span: LeaveSpan,
  { country, state, municipalDays }: HolidaysOf,
): LeaveCount {
  const { firstDay, firstPart, lastDay, lastPart } = span;
  const holidayOn = new Map<string, Holiday>();
  for (let year = Number(firstDay.slice(0, 4)); year <= Number(lastDay.slice(0, 4)); year += 1) {
    const options = state === null ? {} : { state, municipalDays };
    for (const holiday of getJurisdiction(country).holidays(year, options)) {
      holidayOn.set(holiday.date, holiday);
    }
  }

  let halfDays = 0;
  const holidays: Holiday[] = [];
  for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
    if (!isWeekday(day)) continue;
    const holiday = holidayOn.get(day);
    if (holiday !== undefined) {
      holidays.push(holiday);
      continue;
    }
    halfDays += 2;
    if (day === firstDay && firstPart === 'afternoon') halfDays -= 1;
    if (day === lastDay && lastPart === 'morning') halfDays -= 1;
  }
  return { halfDays, holidays };
}

/** A half day as text that sorts in time: `2026-06-15 0` is that morning. */
const at = (day: IsoDate, part: DayPart) => `${day} ${dayParts.indexOf(part)}`;
export const startOf = (span: LeaveSpan) => at(span.firstDay, span.firstPart);
export const endOf = (span: LeaveSpan) => at(span.lastDay, span.lastPart);

/** Whether two spans have a half day in common. */
export function overlaps(a: LeaveSpan, b: LeaveSpan): boolean {
  return startOf(a) <= endOf(b) && startOf(b) <= endOf(a);
}

/** The half days two spans have in common, or undefined when there are none. */
export function sharedPart(a: LeaveSpan, b: LeaveSpan): LeaveSpan | undefined {
  if (!overlaps(a, b)) return undefined;
  const later = startOf(a) >= startOf(b) ? a : b;
  const earlier = endOf(a) <= endOf(b) ? a : b;
  return {
    firstDay: later.firstDay,
    firstPart: later.firstPart,
    lastDay: earlier.lastDay,
    lastPart: earlier.lastPart,
  };
}
