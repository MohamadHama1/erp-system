// Whether people are free at a time (SPEC-calendar §6, T47): what else they have then, and whether
// they're away. A warning, never a refusal. Everyone looked up here was found through the company
// scope first, so it says nothing about people at other companies (TEN-1).
import { and, asc, eq, gt, gte, inArray, lt, ne } from 'drizzle-orm';
import {
  maxConflicts,
  type CalendarPerson,
  type Conflict,
  type Conflicts,
} from '../../../shared/calendar/appointment.ts';
import { halfDaysOf, longestMs } from '../../../shared/calendar/period.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { sharedPart } from '../../../shared/staff/day-count.ts';
import { clockIn } from '../../../shared/time-zone.ts';
import { appointmentPeople, appointments, memberships } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { visibleAbsences } from './absences.ts';
import type { Viewer } from './members.ts';

/** From one moment to another. */
export interface Period {
  readonly startsAt: Date;
  readonly endsAt: Date;
}

/**
 * Appointments with any time in common with a period. None is longer than `longestMs`, so the index
 * on when they start reads those weeks, not years.
 */
export const during = ({ startsAt, endsAt }: Period) =>
  and(
    gte(appointments.startsAt, new Date(startsAt.getTime() - longestMs)),
    lt(appointments.startsAt, endsAt),
    gt(appointments.endsAt, startsAt),
  );

/** What each of these people has in a period, by when it starts. `except` leaves one out. */
export function busyDuring(
  scope: CompanyScope,
  userIds: readonly string[],
  period: Period,
  except: string | null = null,
) {
  return scope
    .select({
      userId: appointmentPeople.userId,
      id: appointments.id,
      title: appointments.title,
      startsAt: appointments.startsAt,
      endsAt: appointments.endsAt,
    })
    .from(appointments)
    .innerJoin(appointmentPeople, eq(appointmentPeople.appointmentId, appointments.id))
    .where(
      and(
        during(period),
        inArray(appointmentPeople.userId, [...userIds]),
        except === null ? undefined : ne(appointments.id, except),
      ),
    )
    .orderBy(asc(appointments.startsAt), asc(appointments.id));
}

export interface ConflictQuestion {
  readonly period: Period;
  /** The people it's about, by their account's ID. */
  readonly people: ReadonlyMap<string, CalendarPerson>;
  /** The appointment itself, which isn't in its own way. */
  readonly except: string | null;
  readonly now: Date;
}

/** What's in the way for these people at that time, as far as `viewer` may know. */
export async function findConflicts(
  scope: CompanyScope,
  viewer: Viewer,
  { period, people, except, now }: ConflictQuestion,
): Promise<Conflicts> {
  const userIds = [...people.keys()];
  if (userIds.length === 0) return { items: [], more: 0 };
  const { timeZone } = getJurisdiction(viewer.country);
  const clock = (at: Date) => clockIn(timeZone, at);
  const touched = halfDaysOf({ from: clock(period.startsAt), to: clock(period.endsAt) });
  const [busy, away] = await Promise.all([
    busyDuring(scope, userIds, period, except),
    visibleAbsences(
      scope,
      viewer,
      { first: touched.firstDay, last: touched.lastDay },
      { now, among: inArray(memberships.userId, userIds) },
    ),
  ]);

  const found: Conflict[] = [];
  for (const [userId, { id, name }] of people) {
    const person = { id, name };
    for (const absence of away) {
      if (absence.userId !== userId) continue;
      const part = sharedPart(absence, touched);
      if (part !== undefined) found.push({ kind: 'absent', person, ...part });
    }
    for (const other of busy) {
      if (other.userId !== userId) continue;
      found.push({
        kind: 'appointment',
        person,
        appointment: {
          id: other.id,
          title: other.title,
          from: clock(other.startsAt),
          to: clock(other.endsAt),
        },
      });
    }
  }
  return { items: found.slice(0, maxConflicts), more: Math.max(0, found.length - maxConflicts) };
}
