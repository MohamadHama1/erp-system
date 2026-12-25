// Appointments in the reader's own words (SPEC-calendar §5, §6, §7, T47): days as they write dates, and
// times as the clock at the company shows them, from left to right in every language.
import type { TFunction } from 'i18next';
import type { Conflict } from '../../../shared/calendar/appointment.ts';
import { dayOf, halfDaysOf, timeOf, type ClockPeriod } from '../../../shared/calendar/period.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { clockIn, momentAt } from '../../../shared/time-zone.ts';
import { apart, asWritten } from '../../lib/apart.ts';
import { spanText } from '../staff/leave-format.ts';
import type { AwayOn, DayPart } from './calendar-view.ts';

const utc = (day: IsoDate) => new Date(`${day}T00:00:00.000Z`);

/** "Tuesday, January 12", and the year where it isn't clear from the page. */
export function dayText(day: IsoDate, language: string, { year = false } = {}): string {
  return new Intl.DateTimeFormat(language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(utc(day));
}

/** "Tue" and "12", for the head of a narrow column. */
export function shortDay(day: IsoDate, language: string): { weekday: string; date: string } {
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(language, { ...options, timeZone: 'UTC' }).format(utc(day));
  return { weekday: part({ weekday: 'short' }), date: part({ day: 'numeric' }) };
}

/** "January 11 – 17, 2027". */
export function daysText(
  { first, last }: { first: IsoDate; last: IsoDate },
  language: string,
): string {
  return new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).formatRange(
    utc(first),
    utc(last),
  );
}

/** "09:00–10:30". */
export const timesText = ({ from, to }: ClockPeriod) => apart(`${timeOf(from)}–${timeOf(to)}`);

/** What a day has of an appointment: "09:00–10:30", "From 22:00", "Until 06:00" or "All day". */
export function partText(part: DayPart, appointment: ClockPeriod, t: TFunction): string {
  if (part.kind === 'times') return timesText(appointment);
  if (part.kind === 'allDay') return t('calendar.when.allDay');
  return t(`calendar.when.${part.kind}`, { time: apart(part.time) });
}

const isOneDay = (period: ClockPeriod) => {
  const { firstDay, lastDay } = halfDaysOf(period);
  return firstDay === lastDay;
};

/** The day and the times, or both days when it runs over several. */
export function whenText(period: ClockPeriod, language: string, t: TFunction): string {
  const day = (clock: string) => dayText(dayOf(clock), language, { year: true });
  if (isOneDay(period)) {
    return t('calendar.when.day', { day: day(period.from), times: timesText(period) });
  }
  const point = (clock: string) =>
    t('calendar.when.day', { day: day(clock), times: apart(timeOf(clock)) });
  return t('calendar.when.days', { from: point(period.from), to: point(period.to) });
}

/** "7 hours", "1 hour, 30 minutes" or "2 days, 9 hours": the time that really passes. */
export function lengthText(minutes: number, language: string): string {
  const parts = [
    ['day', Math.floor(minutes / 1440)],
    ['hour', Math.floor((minutes % 1440) / 60)],
    ['minute', minutes % 60],
  ] as const;
  const written = parts
    .filter(([, amount]) => amount > 0)
    .map(([unit, amount]) =>
      new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay: 'long' }).format(amount),
    );
  return new Intl.ListFormat(language, { type: 'unit', style: 'long' }).format(written);
}

/** Names one after another, as the language lists them. */
export const namesText = (names: readonly string[], language: string) =>
  new Intl.ListFormat(language, { type: 'conjunction' }).format(names.map(asWritten));

/** Who is away that day: "Kim Lind and Layla Haddad (morning)". */
export function awayText(away: readonly AwayOn[], language: string, t: TFunction): string {
  const names = away.map(({ name, part }) =>
    part === 'day' ? name : t(`calendar.away.${part}`, { name }),
  );
  return namesText(names, language);
}

/** Why someone can't really be there (§6). An appointment on the same day is said by its times. */
export function conflictText(
  conflict: Conflict,
  own: ClockPeriod,
  language: string,
  t: TFunction,
): string {
  const name = asWritten(conflict.person.name);
  if (conflict.kind === 'absent') {
    return t('calendar.clashes.absent', { name, days: spanText(conflict, language, t) });
  }
  const { title, ...period } = conflict.appointment;
  const isSameDay = isOneDay(own) && isOneDay(period) && dayOf(own.from) === dayOf(period.from);
  return t('calendar.clashes.appointment', {
    name,
    title: asWritten(title),
    when: isSameDay ? timesText(period) : whenText(period, language, t),
  });
}

/** The company's time zone, such as "Central European Time", when this device's clock differs. */
export function otherZone(
  timeZone: string,
  day: IsoDate,
  language: string,
  device = Intl.DateTimeFormat().resolvedOptions().timeZone,
): string | undefined {
  const noon = momentAt(timeZone, `${day}T12:00`);
  if (noon === undefined || clockIn(device, noon) === `${day}T12:00`) return undefined;
  const parts = new Intl.DateTimeFormat(language, {
    timeZone,
    timeZoneName: 'longGeneric',
  }).formatToParts(noon);
  return parts.find(({ type }) => type === 'timeZoneName')?.value ?? timeZone;
}
