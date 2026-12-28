// The appointments, absences and public holidays of up to seven days (SPEC-calendar §7, §8, §11, T47).
// Everyone at the company sees every appointment. What's marked is worked out here for each person on
// each one: double-booked, or absent as far as the viewer may know (absences.ts).
import { and, asc, eq, inArray } from 'drizzle-orm';
import {
  maxShown,
  type CalendarDays,
  type CalendarPeople,
  type CalendarPerson,
  type CalendarQuery,
} from '../../../shared/calendar/appointment.ts';
import { halfDaysOf, overlapping } from '../../../shared/calendar/period.ts';
import { addDays } from '../../../shared/days.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { overlaps } from '../../../shared/staff/day-count.ts';
import { clockIn, momentAt } from '../../../shared/time-zone.ts';
import { appointmentPeople, appointments, customers, memberships } from '../../db/schema/index.ts';
import { readHolidaySettings } from '../company/holiday-settings.ts';
import { todayAt } from '../company/today.ts';
import { readMembers, type Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { cutTo, visibleAbsences } from './absences.ts';
import { busyDuring, during, type Period } from './conflicts.ts';
import type { Viewer } from './viewer.ts';

/** The first moment of a day at the company. Both countries' clocks change later at night. */
export function midnight(timeZone: string, day: IsoDate): Date {
  const moment = momentAt(timeZone, `${day}T00:00`);
  if (moment === undefined) throw new Error(`${day} has no midnight in ${timeZone}`);
  return moment;
}

const time = ({ startsAt, endsAt }: Period) => ({ from: startsAt.getTime(), to: endsAt.getTime() });

/** Who is on each of these appointments, by its ID. */
export async function peopleOn(scope: CompanyScope, ids: readonly string[]) {
  const peopleOf = new Map<string, string[]>(ids.map((id) => [id, []]));
  if (ids.length === 0) return peopleOf;
  const rows = await scope
    .select({ appointmentId: appointmentPeople.appointmentId, userId: appointmentPeople.userId })
    .from(appointmentPeople)
    .where(inArray(appointmentPeople.appointmentId, [...ids]));
  for (const { appointmentId, userId } of rows) peopleOf.get(appointmentId)?.push(userId);
  return peopleOf;
}

export function createCalendar(names: Names) {
  /** The public holidays from one day to another, as the company's settings have them. */
  async function holidays(scope: CompanyScope, viewer: Viewer, from: IsoDate, to: IsoDate) {
    const { state, municipalDays } = await readHolidaySettings(scope);
    const options = state === null ? {} : { state, municipalDays };
    const years = new Set([from, to].map((day) => Number(day.slice(0, 4))));
    return [...years]
      .flatMap((year) => getJurisdiction(viewer.country).holidays(year, options))
      .filter(({ date }) => date >= from && date <= to)
      .map(({ date, name }) => ({ date, name }));
  }

  /** What's on, for one person or everyone. One more than `maxShown` says there's too much. */
  function shownIn(scope: CompanyScope, period: Period, userId: string | undefined) {
    const query = scope
      .select({
        id: appointments.id,
        title: appointments.title,
        startsAt: appointments.startsAt,
        endsAt: appointments.endsAt,
        place: appointments.place,
        customerId: customers.id,
        customerName: customers.name,
      })
      .from(appointments)
      .leftJoin(customers, eq(customers.id, appointments.customerId))
      .where(during(period))
      .orderBy(asc(appointments.startsAt), asc(appointments.endsAt), asc(appointments.id))
      .limit(maxShown + 1)
      .$dynamic();
    return userId === undefined
      ? query
      : query.innerJoin(
          appointmentPeople,
          and(
            eq(appointmentPeople.appointmentId, appointments.id),
            eq(appointmentPeople.userId, userId),
          ),
        );
  }

  return {
    /** Everyone at the company, to show or to put on an appointment. */
    async people(scope: CompanyScope, viewer: Viewer): Promise<CalendarPeople> {
      const members = await readMembers(scope, names);
      return { people: [...members.values()], you: members.get(viewer.userId)?.id ?? '' };
    },

    /** The days asked for, or undefined when `who` isn't someone at the company. */
    async days(
      scope: CompanyScope,
      viewer: Viewer,
      { from, to, who }: CalendarQuery,
      now: Date,
    ): Promise<CalendarDays | undefined> {
      const { timeZone } = getJurisdiction(viewer.country);
      const members = await readMembers(scope, names);
      let whose: string | undefined;
      if (who === 'me') whose = viewer.userId;
      else if (who !== 'all') {
        whose = [...members].find(([, { id }]) => id === who)?.[0];
        if (whose === undefined) return undefined;
      }

      const asked = {
        startsAt: midnight(timeZone, from),
        endsAt: midnight(timeZone, addDays(to, 1)),
      };
      const [found, publicHolidays] = await Promise.all([
        shownIn(scope, asked, whose),
        holidays(scope, viewer, from, to),
      ]);
      const shown = (found.length > maxShown ? [] : found).map((row) => {
        const clock = { from: clockIn(timeZone, row.startsAt), to: clockIn(timeZone, row.endsAt) };
        return { ...row, clock, touched: halfDaysOf(clock) };
      });
      const peopleOf = await peopleOn(
        scope,
        shown.map(({ id }) => id),
      );
      const everyoneOnThem = [...new Set([...peopleOf.values()].flat())];

      // An appointment can start before the days asked for and end after them, and so can what's in
      // its way: the marks look at all of it.
      const whole = shown.reduce<Period>(
        (sum, { startsAt, endsAt }) => ({
          startsAt: startsAt < sum.startsAt ? startsAt : sum.startsAt,
          endsAt: endsAt > sum.endsAt ? endsAt : sum.endsAt,
        }),
        asked,
      );
      const wholeDays = shown.reduce(
        (sum, { touched }) => ({
          first: touched.firstDay < sum.first ? touched.firstDay : sum.first,
          last: touched.lastDay > sum.last ? touched.lastDay : sum.last,
        }),
        { first: from, last: to },
      );
      const [busy, away] = await Promise.all([
        everyoneOnThem.length === 0 ? [] : busyDuring(scope, everyoneOnThem, whole),
        visibleAbsences(scope, viewer, wholeDays, {
          now,
          among:
            whose === undefined
              ? undefined
              : inArray(memberships.userId, [...new Set([whose, ...everyoneOnThem])]),
        }),
      ]);

      const absent = cutTo({ first: from, last: to }, away).flatMap(({ userId, ...span }) => {
        const person = members.get(userId);
        // Someone who no longer works there isn't away.
        const isShown = whose === undefined ? person?.active === true : userId === whose;
        return person === undefined || !isShown
          ? []
          : [{ person: { id: person.id, name: person.name }, ...span }];
      });

      return {
        today: todayAt(viewer.country, now),
        timeZone,
        holidays: publicHolidays,
        absences: absent,
        appointments:
          found.length > maxShown
            ? null
            : shown.map((one) => ({
                id: one.id,
                title: one.title,
                ...one.clock,
                place: one.place,
                customer:
                  one.customerId === null || one.customerName === null
                    ? null
                    : { id: one.customerId, name: one.customerName },
                people: (peopleOf.get(one.id) ?? []).flatMap((userId) => {
                  const person: CalendarPerson | undefined = members.get(userId);
                  if (person === undefined) return [];
                  const doubleBooked = busy.some(
                    (other) =>
                      other.userId === userId &&
                      other.id !== one.id &&
                      overlapping(time(other), time(one)),
                  );
                  const isAway = away.some(
                    (absence) => absence.userId === userId && overlaps(absence, one.touched),
                  );
                  return [{ ...person, doubleBooked, absent: isAway }];
                }),
              })),
      };
    },
  };
}
