// Where appointments go on the hour grid (SPEC-calendar §7, T48 and T49). Everything goes by the clock at the
// company, in minutes after midnight, so on the days the clocks change nothing jumps. This is only
// how it looks: each day stays a list of links in the order of time.
import type { CalendarAppointment } from '../../../shared/calendar/appointment.ts';
import { dayOf, timeOf } from '../../../shared/calendar/period.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import type { AgendaDay, AwayOn, DayPart } from './calendar-view.ts';

/** What's in one column: a day of a week, or one person's day. */
type Column = Pick<AgendaDay, 'day' | 'appointments'>;

/** From one whole hour to another, 0 to 24. */
export interface Hours {
  readonly first: number;
  readonly last: number;
}

/** What the grid shows when nothing is earlier or later. */
export const usualHours: Hours = { first: 7, last: 19 };

const midday = 12;
const dayMinutes = 24 * 60;
/** Anything shorter is drawn this high, or it couldn't be read or pressed. */
const leastMinutes = 30;
/** How much is shown of one that comes from the day before, or goes on into the next. */
const edgeMinutes = 60;
/** A click on an empty slot means the half hour it's in. */
const slotMinutes = 30;

interface Span {
  readonly from: number;
  readonly to: number;
}

function minutesOf(time: string): number {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

const timeAt = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, '0')).join(':');

/** The part of a day an appointment takes on the grid, for one that doesn't take all of it. */
function spanOn(day: IsoDate, { from, to }: CalendarAppointment): Span {
  const start = dayOf(from) === day ? minutesOf(timeOf(from)) : 0;
  const end = dayOf(to) === day ? minutesOf(timeOf(to)) : dayMinutes;
  const shown = Math.min(start, dayMinutes - leastMinutes);
  return { from: shown, to: Math.max(end, shown + leastMinutes) };
}

/** What has to be on the grid of it: all of it, or where it starts or ends when it's over midnight. */
function mustShow({ kind }: DayPart, { from, to }: Span): Span {
  if (kind === 'from') return { from, to: Math.min(from + edgeMinutes, dayMinutes) };
  if (kind === 'until') return { from: Math.max(to - edgeMinutes, 0), to };
  return { from, to };
}

/** The hours for these columns: the usual ones, stretched by what starts earlier or ends later. */
export function hoursOf(columns: readonly Column[]): Hours {
  let { first, last } = usualHours;
  for (const { day, appointments } of columns) {
    for (const { appointment, part } of appointments) {
      if (part.kind === 'allDay') continue;
      const { from, to } = mustShow(part, spanOn(day, appointment));
      first = Math.min(first, Math.floor(from / 60));
      last = Math.max(last, Math.ceil(to / 60));
    }
  }
  return { first, last };
}

/** Where something is on the grid: minutes from its first hour, and which lane of how many. */
interface Place {
  readonly from: number;
  readonly length: number;
  readonly lane: number;
  readonly lanes: number;
}

export type GridItem = Place &
  (
    | { readonly kind: 'one'; readonly appointment: CalendarAppointment; readonly part: DayPart }
    /** Those there's no room for beside the others, over the time they take. */
    | { readonly kind: 'more'; readonly appointments: readonly CalendarAppointment[] }
  );

export interface DayGrid {
  /** Those that take the whole day, above the hours. */
  readonly allDay: readonly CalendarAppointment[];
  /** The others, by when they start. */
  readonly items: readonly GridItem[];
}

interface Shown extends Span {
  readonly appointment: CalendarAppointment;
  readonly part: DayPart;
  lane: number;
}

/** Splits what's sorted by its start into groups where each one touches the next in time. */
function touching<T extends Span>(sorted: readonly T[]): T[][] {
  const groups: T[][] = [];
  let until = -1;
  for (const one of sorted) {
    if (one.from >= until) groups.push([]);
    groups.at(-1)?.push(one);
    until = Math.max(until, one.to);
  }
  return groups;
}

/**
 * One column of the grid. Appointments at the same time sit side by side, each in the first lane that's
 * free. At most `most` lanes fit: beyond that, the last one says how many more there are.
 */
export function gridOf({ day, appointments }: Column, hours: Hours, most: number): DayGrid {
  const [top, bottom] = [hours.first * 60, hours.last * 60];
  const allDay = appointments.filter(({ part }) => part.kind === 'allDay');
  const timed = appointments
    .filter(({ part }) => part.kind !== 'allDay')
    .map(({ appointment, part }): Shown => {
      const { from, to } = spanOn(day, appointment);
      return {
        appointment,
        part,
        from: Math.max(from, top) - top,
        to: Math.min(to, bottom) - top,
        lane: 0,
      };
    })
    // Steady, so those that start together stay in the order they came in.
    .sort((a, b) => a.from - b.from);

  const items: GridItem[] = [];
  for (const group of touching(timed)) {
    /** Until when each lane is taken. */
    const taken: number[] = [];
    for (const one of group) {
      const free = taken.findIndex((until) => until <= one.from);
      one.lane = free === -1 ? taken.length : free;
      taken[one.lane] = one.to;
    }
    const lanes = Math.min(taken.length, most);
    const place = ({ from, to }: Span, lane: number): Place => ({
      from,
      length: to - from,
      lane,
      lanes,
    });
    const show = (one: Shown, lane = one.lane): void => {
      items.push({
        kind: 'one',
        appointment: one.appointment,
        part: one.part,
        ...place(one, lane),
      });
    };
    if (taken.length <= most) {
      group.forEach((one) => show(one));
      continue;
    }
    const lastLane = lanes - 1;
    group.filter(({ lane }) => lane < lastLane).forEach((one) => show(one));
    for (const crowd of touching(group.filter(({ lane }) => lane >= lastLane))) {
      const [first] = crowd;
      if (first === undefined) continue;
      // Alone in the last lane, it needs nobody to speak for it.
      if (crowd.length === 1) show(first, lastLane);
      else {
        const to = Math.max(...crowd.map((one) => one.to));
        items.push({
          kind: 'more',
          appointments: crowd.map(({ appointment }) => appointment),
          ...place({ from: first.from, to }, lastLane),
        });
      }
    }
  }
  return {
    allDay: allDay.map(({ appointment }) => appointment),
    items: items.sort((a, b) => a.from - b.from || a.lane - b.lane),
  };
}

/** How far into the grid a time of day is, in minutes, or undefined when it isn't on it. */
export function minutesInto({ first, last }: Hours, time: string): number | undefined {
  const minutes = minutesOf(time) - first * 60;
  return minutes >= 0 && minutes < (last - first) * 60 ? minutes : undefined;
}

/** The part of the grid that an absence takes. Midday divides the day, as leave is counted. */
export function awaySpan(
  { first, last }: Hours,
  part: AwayOn['part'],
): Pick<Place, 'from' | 'length'> {
  const from = part === 'afternoon' ? midday : first;
  const to = part === 'morning' ? midday : last;
  return { from: (from - first) * 60, length: (to - from) * 60 };
}

/** The half hour that's a share of the way down the grid, 0 at its top and 1 at its bottom. */
export function slotAt({ first, last }: Hours, share: number): string {
  const slots = ((last - first) * 60) / slotMinutes;
  const slot = Math.min(Math.max(Math.floor(share * slots), 0), slots - 1);
  return timeAt(first * 60 + slot * slotMinutes);
}
