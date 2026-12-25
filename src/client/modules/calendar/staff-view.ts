// One day with a column per person (SPEC-calendar §7 and §8, T49): who has one, and what's in it.
import type {
  CalendarAppointment,
  CalendarPerson,
  OnAppointment,
} from '../../../shared/calendar/appointment.ts';
import { byName, type AgendaDay, type AwayOn } from './calendar-view.ts';

export interface StaffColumn extends Pick<AgendaDay, 'day' | 'appointments'> {
  readonly person: CalendarPerson;
  /** When they're absent that day, never why. */
  readonly away: AwayOn['part'] | undefined;
}

/**
 * A column for everyone who's active, by name. Someone who was switched off has one on the days they
 * still have something, or it would be on nobody's.
 */
export function staffOf(
  { day, away, appointments }: AgendaDay,
  people: readonly CalendarPerson[],
  language: string,
): StaffColumn[] {
  return byName(people, language)
    .map((person) => ({
      person,
      day,
      away: away.find(({ id }) => id === person.id)?.part,
      appointments: appointments.filter(({ appointment }) =>
        appointment.people.some(({ id }) => id === person.id),
      ),
    }))
    .filter(({ person, appointments: theirs }) => person.active || theirs.length > 0);
}

/**
 * Whose marks an appointment shows, and who it names: everyone's, or in one person's column their
 * marks and who is there with them.
 */
export function seenFrom(
  { people }: CalendarAppointment,
  personId: string | undefined,
): { marked: readonly OnAppointment[]; named: readonly OnAppointment[] } {
  if (personId === undefined) return { marked: people, named: people };
  return {
    marked: people.filter(({ id }) => id === personId),
    named: people.filter(({ id }) => id !== personId),
  };
}
