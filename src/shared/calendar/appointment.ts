// Appointments, shared by the browser and the server so both check the same shapes (SPEC-calendar §3,
// §4, §11, T47). The server has the final say (INP-1).
// - Titles, places and notes are plain text the company writes. Notes keep their lines.
// - People are named by their membership's ID, as on the staff pages.
// - Times are clock times at the company, `2027-03-28T09:00`. Only the server turns them into moments
//   (§5), so what's wrong with one, such as an hour the clocks skip, comes from there (period.ts).
import { z } from 'zod';
import { optionalLines, optionalText, requiredText } from '../fields.ts';
import { reachOf } from '../identity/permissions.ts';
import type { SessionRole } from '../identity/session.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { LeaveSpan } from '../staff/day-count.ts';
import { daysFrom } from './week.ts';

export const maxTitleLength = 200;
export const maxPlaceLength = 200;
export const maxNotesLength = 2000;
export const maxPeople = 20;

/** A day and a time that exist, to the minute. */
const clockTime = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/)
  .refine((text) => z.iso.date().safeParse(text.slice(0, 10)).success, 'format');

const fields = z
  .object({
    title: requiredText(maxTitleLength),
    from: clockTime,
    to: clockTime,
    personIds: z
      .array(z.uuid())
      .min(1)
      .max(maxPeople)
      .refine((ids) => new Set(ids).size === ids.length, 'twice'),
    customerId: z.uuid().nullable(),
    place: optionalText(maxPlaceLength),
    notes: optionalLines(maxNotesLength),
    /** Save it although someone is double-booked or away (§6). */
    despiteConflicts: z.boolean().default(false),
  })
  .strict();

/** A new appointment (`POST …/appointments`). Who made it is the session's. */
export const appointmentBody = fields;
export type AppointmentInput = z.input<typeof fields>;
export type AppointmentDetails = z.output<typeof fields>;

/** A changed one (`PUT …/appointments/:id`), with the `updatedAt` the change started from. */
export const appointmentSaveBody = fields.extend({ updatedAt: z.iso.datetime() }).strict();
export type AppointmentSave = z.input<typeof appointmentSaveBody>;

/** One appointment, by its ID, in the workspace from the URL. */
export const appointmentParams = z
  .object({ workspace: z.string().min(3).max(40), id: z.uuid() })
  .strict();

/** The days a calendar can show. The public holidays are worked out from 2023 on. */
export const firstCalendarDay: IsoDate = '2023-01-01';
export const lastCalendarDay: IsoDate = '2099-12-31';
/** One answer covers a week. */
const maxCalendarDays = 7;
/** More than this many appointments in the days asked for aren't sent: pick a person (§7). */
export const maxShown = 500;

const calendarDay = z.iso
  .date()
  .refine((day) => day >= firstCalendarDay && day <= lastCalendarDay, 'range')
  .transform((text) => text as IsoDate);

export const whoFilters = ['me', 'all'] as const;

/** `GET …/calendar`: days, and whose they are. IDs and codes only, never a name (LOG-2). */
export const calendarQuery = z
  .object({
    from: calendarDay,
    to: calendarDay,
    who: z.union([z.enum(whoFilters), z.uuid()]).default('me'),
  })
  .strict()
  .refine(
    ({ from, to }) => {
      const [first, last] = [Date.parse(from), Date.parse(to)];
      return first <= last && last - first < maxCalendarDays * 86_400_000;
    },
    { path: ['to'], message: 'range' },
  );
export type CalendarQuery = z.output<typeof calendarQuery>;

/** Who is asking, as their session has them. */
export interface Asker {
  readonly userId: string;
  readonly role: SessionRole;
}

/**
 * Whether someone may change or delete an appointment with these people on it, or make it so (§4):
 * Owners and Managers any, an Employee only what's theirs alone.
 */
export function mayChange({ userId, role }: Asker, people: readonly string[]): boolean {
  const reach = reachOf(role, 'calendar:write');
  if (reach === 'all') return true;
  return reach === 'own' && people.length === 1 && people[0] === userId;
}

export interface CalendarPerson {
  /** Their membership's ID. */
  id: string;
  name: string;
  /** False once their account is switched off: they stay on what they had, marked. */
  active: boolean;
}

/** `GET …/calendar/people`: everyone, those switched off too, as they have a past. */
export interface CalendarPeople {
  people: CalendarPerson[];
  /** The asker's own membership's ID. */
  you: string;
}

/** Someone on an appointment, and what's in the way of it for them (§7). */
export interface OnAppointment extends CalendarPerson {
  doubleBooked: boolean;
  absent: boolean;
}

export interface CalendarAppointment {
  id: string;
  title: string;
  from: string;
  to: string;
  place: string | null;
  customer: { id: string; name: string } | null;
  people: OnAppointment[];
}

/** When someone is away, cut to the days asked for, and never why (§8). */
export interface CalendarAbsence extends LeaveSpan {
  person: { id: string; name: string };
}

export interface CalendarDays {
  /** The day it is at the company. */
  today: IsoDate;
  timeZone: string;
  holidays: { date: IsoDate; name: string }[];
  absences: CalendarAbsence[];
  /** By when they start. Null when there are more than `maxShown`. */
  appointments: CalendarAppointment[] | null;
}

/** Why someone on an appointment can't really be there (§6). */
export type Conflict =
  | {
      kind: 'appointment';
      person: { id: string; name: string };
      appointment: { id: string; title: string; from: string; to: string };
    }
  /** Cut to the half days the appointment touches. */
  | ({ kind: 'absent'; person: { id: string; name: string } } & LeaveSpan);

/** The first conflicts, and how many there are beyond those. */
export interface Conflicts {
  items: Conflict[];
  more: number;
}
export const maxConflicts = 20;

/** One appointment, as its page shows it. */
export interface Appointment {
  id: string;
  title: string;
  from: string;
  to: string;
  /** How long it lasts, which the clock doesn't always tell (§5). */
  minutes: number;
  timeZone: string;
  people: CalendarPerson[];
  customer: { id: string; name: string; archived: boolean } | null;
  place: string | null;
  notes: string | null;
  conflicts: Conflicts;
  /** Names, or null once that person has been deleted. */
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** Whether the asker may change and delete it (§4). */
  canChange: boolean;
}

/** The days of a period that a calendar from `first` to `last` shows. */
export function daysShown(
  days: { first: IsoDate; last: IsoDate },
  touched: Pick<LeaveSpan, 'firstDay' | 'lastDay'>,
): IsoDate[] {
  return daysFrom(
    touched.firstDay > days.first ? touched.firstDay : days.first,
    touched.lastDay < days.last ? touched.lastDay : days.last,
  );
}
