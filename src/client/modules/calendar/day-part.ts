// What a day has of an appointment, and people by name. Apart from calendar-view.ts, which reads
// addresses with Zod, because the dashboard is in the app's first load (SPEC-platform §8.7, T53).
import { dayOf, halfDaysOf, timeOf, type ClockPeriod } from '../../../shared/calendar/period.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';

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

/** People in the order the reader's language sorts names. */
export function byName<T extends { readonly name: string }>(
  people: readonly T[],
  language: string,
): T[] {
  const { compare } = new Intl.Collator(language);
  return [...people].sort((a, b) => compare(a.name, b.name));
}
