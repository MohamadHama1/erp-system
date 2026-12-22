// Leave in the reader's own words (SPEC-staff §13, T35): the days as they write dates, with a half
// day in words.
import type { TFunction } from 'i18next';
import type { LeaveSpan } from '../../../shared/staff/day-count.ts';
import { formatDay } from '../../lib/dates.ts';

const utc = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** "8–12 February 2027", or one day, without shifting either by the reader's time zone. */
export function daysOf(
  { firstDay, lastDay }: Pick<LeaveSpan, 'firstDay' | 'lastDay'>,
  language: string,
) {
  const format = new Intl.DateTimeFormat(language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  return firstDay === lastDay
    ? format.format(utc(firstDay))
    : format.formatRange(utc(firstDay), utc(lastDay));
}

/** The same, and where it starts or ends at midday. */
export function spanText(span: LeaveSpan, language: string, t: TFunction): string {
  const days = daysOf(span, language);
  const fromMidday = span.firstPart === 'afternoon';
  const untilMidday = span.lastPart === 'morning';
  if (span.firstDay === span.lastDay) {
    if (fromMidday) return t('staff.leave.span.afternoon', { days });
    return untilMidday ? t('staff.leave.span.morning', { days }) : days;
  }
  if (fromMidday && untilMidday) return t('staff.leave.span.both', { days });
  if (fromMidday) return t('staff.leave.span.fromMidday', { days });
  return untilMidday ? t('staff.leave.span.untilMidday', { days }) : days;
}

/** What's wrong with a chosen day, from the code the browser's check or the server gave it. */
export function dayProblemText(
  code: string,
  days: { min: string; max: string; startDate?: string | null },
  language: string,
  t: TFunction,
): string {
  switch (code) {
    case 'before-first':
    case 'no-working-day':
      return t(`staff.leave.form.errors.${code}`);
    case 'before-start':
      return t('staff.leave.form.errors.before-start', {
        day: formatDay(days.startDate ?? days.min, language),
      });
    case 'too-early':
    case 'sick-too-early':
      return t('staff.leave.form.errors.too-early', { day: formatDay(days.min, language) });
    case 'too-late':
    case 'sick-too-late':
      return t('staff.leave.form.errors.too-late', { day: formatDay(days.max, language) });
    default:
      return t('staff.leave.form.errors.format');
  }
}
