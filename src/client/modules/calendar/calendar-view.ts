// What the calendar shows (SPEC-calendar §7, §8, §13, T47): whose week it is, from the address, and
// the week as a list grouped by day. The address holds days, codes and IDs only (LOG-2).
import { z } from 'zod';
import {
  daysShown,
  firstCalendarDay,
  lastCalendarDay,
  whoFilters,
  type CalendarAppointment,
  type CalendarDays,
} from '../../../shared/calendar/appointment.ts';
import { dayOf, halfDaysOf, timeOf, type ClockPeriod } from '../../../shared/calendar/period.ts';
import { daysFrom, mondayOf } from '../../../shared/calendar/week.ts';
import { addDays } from '../../../shared/days.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';

export interface CalendarView {
  /** Any day of the week to show. Left out for the week it is now. */
  day?: IsoDate;
  /** Oneself, everyone, or one person by their membership's ID. */
  who: string;
}

const whoShape = z.union([z.enum(whoFilters), z.uuid()]);

/** A day the calendar can show, or undefined. */
export function calendarDayOf(text: string | null): IsoDate | undefined {
  if (text === null || !z.iso.date().safeParse(text).success) return undefined;
  return text >= firstCalendarDay && text <= lastCalendarDay ? (text as IsoDate) : undefined;
}

/** What an address asks for. Anything it can't mean is left out, as if it weren't there. */
export function viewOf(query: URLSearchParams): CalendarView {
  const day = calendarDayOf(query.get('day'));
  const who = whoShape.safeParse(query.get('who'));
  return { ...(day === undefined ? {} : { day }), who: who.success ? who.data : 'me' };
}

/** The address for a view: `?day=2027-01-12&who=all`, or nothing for one's own week now. */
export function queryOf({ day, who }: CalendarView): string {
  const query = new URLSearchParams();
  if (day !== undefined) query.set('day', day);
  if (who !== 'me') query.set('who', who);
  const text = query.toString();
  return text === '' ? '' : `?${text}`;
}

export interface Week {
  readonly first: IsoDate;
  readonly last: IsoDate;
}

/** The week a day is in, as far as the calendar goes. */
export function weekOf(day: IsoDate): Week {
  const monday = mondayOf(day);
  const sunday = addDays(monday, 6);
  return {
    first: monday < firstCalendarDay ? firstCalendarDay : monday,
    last: sunday > lastCalendarDay ? lastCalendarDay : sunday,
  };
}

/** The first day of the week before or after, or undefined where the calendar ends. */
export function weekBeside(day: IsoDate, step: -1 | 1): IsoDate | undefined {
  const monday = addDays(mondayOf(day), step * 7);
  const { first, last } = weekOf(monday);
  return first <= last ? first : undefined;
}

/** What one day has of an appointment: its times, or the part of it that falls on this day. */
export type DayPart =
  | { readonly kind: 'times' }
  | { readonly kind: 'from' | 'until'; readonly time: string }
  | { readonly kind: 'allDay' };

export function partOn(day: IsoDate, appointment: ClockPeriod): DayPart {
  const { firstDay, lastDay } = halfDaysOf(appointment);
  if (firstDay === lastDay) return { kind: 'times' };
  if (day === dayOf(appointment.from)) return { kind: 'from', time: timeOf(appointment.from) };
  return day === lastDay && timeOf(appointment.to) !== '00:00'
    ? { kind: 'until', time: timeOf(appointment.to) }
    : { kind: 'allDay' };
}

export interface AwayOn {
  readonly id: string;
  readonly name: string;
  readonly part: 'day' | 'morning' | 'afternoon';
}

export interface AgendaDay {
  readonly day: IsoDate;
  readonly holidays: readonly string[];
  readonly away: readonly AwayOn[];
  readonly appointments: readonly { appointment: CalendarAppointment; part: DayPart }[];
}

/** The days of a week, each with what's on it. An appointment over several days is on each. */
export function agendaOf(week: Week, found: CalendarDays): AgendaDay[] {
  const days = daysFrom(week.first, week.last).map((day) => ({
    day,
    holidays: found.holidays.filter(({ date }) => date === day).map(({ name }) => name),
    away: [] as AwayOn[],
    appointments: [] as { appointment: CalendarAppointment; part: DayPart }[],
  }));
  const byDay = new Map(days.map((one) => [one.day, one]));
  for (const { person, ...span } of found.absences) {
    for (const day of daysShown(week, span)) {
      const isAfternoon = day === span.firstDay && span.firstPart === 'afternoon';
      const isMorning = day === span.lastDay && span.lastPart === 'morning';
      const part = isAfternoon ? 'afternoon' : isMorning ? 'morning' : 'day';
      byDay.get(day)?.away.push({ ...person, part });
    }
  }
  for (const appointment of found.appointments ?? []) {
    for (const day of daysShown(week, halfDaysOf(appointment))) {
      byDay.get(day)?.appointments.push({ appointment, part: partOn(day, appointment) });
    }
  }
  return days;
}

/** People in the order the reader's language sorts names. */
export function byName<T extends { readonly name: string }>(
  people: readonly T[],
  language: string,
): T[] {
  const { compare } = new Intl.Collator(language);
  return [...people].sort((a, b) => compare(a.name, b.name));
}
