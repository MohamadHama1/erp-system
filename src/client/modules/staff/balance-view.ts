// The leave balance in the reader's own words (SPEC-staff §7, §13, T36): what a leave year is called,
// and the days an Owner adds or takes off, as typed.
import type { LeaveYear } from '../../../shared/jurisdiction/types.ts';
import { maxAdjustmentHalfDays } from '../../../shared/staff/balance.ts';
import { daysText, halfDaysFrom } from './draft.ts';

/** "2026", or "2026/27" for a leave year that isn't a calendar year. */
export function yearText({ start, end }: LeaveYear, language: string): string {
  const year = (day: string, digits: number) =>
    new Intl.NumberFormat(language, { useGrouping: false, minimumIntegerDigits: digits }).format(
      Number(day.slice(4 - digits, 4)),
    );
  return start.slice(0, 4) === end.slice(0, 4)
    ? year(start, 4)
    : `${year(start, 4)}/${year(end, 2)}`;
}

/** Marks that only say which way a number is written. */
const directionMarks = /[\u061C\u200E\u200F]/g;

/** What the field starts with: the days as they are, or nothing. */
export function typedDays(halfDays: number, language: string): string {
  return halfDays === 0 ? '' : daysText(halfDays, language).replace(directionMarks, '');
}

/** Half days from days as typed, with or without a sign. Nothing typed is none; undefined isn't days. */
export function signedHalfDaysFrom(typed: string): number | undefined {
  const text = typed.replace(directionMarks, '').trim();
  if (text === '') return 0;
  const [, sign = '', days = ''] = /^([+\-−–]?)\s*(.*)$/.exec(text) ?? [];
  const halfDays = halfDaysFrom(days);
  if (halfDays === undefined || halfDays > maxAdjustmentHalfDays) return undefined;
  return halfDays === 0 || sign === '' || sign === '+' ? halfDays : -halfDays;
}
