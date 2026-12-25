// Where the calendar's pages live (SPEC-calendar §13, T47), and what they tell each other when moving.
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { workspaceHref } from '../identity/paths.ts';

/** The calendar, with the query it was left with. */
export function calendarHref(workspace: string, query = ''): string {
  return `${workspaceHref(workspace, '/calendar')}${query}`;
}

/** The form for a new appointment, on this day and from this time if they're given. */
export function newAppointmentHref(workspace: string, day?: IsoDate, time?: string): string {
  const query = new URLSearchParams();
  if (day !== undefined) query.set('day', day);
  if (time !== undefined) query.set('time', time);
  const text = query.toString();
  return `${calendarHref(workspace)}/new${text === '' ? '' : `?${text}`}`;
}

export function appointmentHref(workspace: string, id: string): string {
  return `${calendarHref(workspace)}/${encodeURIComponent(id)}`;
}

export function editAppointmentHref(workspace: string, id: string): string {
  return `${appointmentHref(workspace, id)}/edit`;
}

/** The calendar, told after an appointment was deleted, to say so once. */
export interface CalendarState {
  deleted?: string;
}

/** One appointment's page, and its form. */
export interface AppointmentState {
  /** The calendar it was opened from: its query, so going back finds the same days. */
  list?: string;
  /** What the form just did, for the page to say once. */
  done?: 'added' | 'saved';
}
