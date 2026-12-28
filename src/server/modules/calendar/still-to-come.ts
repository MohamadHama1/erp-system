// Today's appointments for the dashboard (SPEC-insights §4, T53): those that aren't over yet, the
// next one first, and how many the day has. An Employee gets their own. Owners and Managers get
// everyone's, with who is there.
import { and, asc, count, eq, exists, gt, sql, sum } from 'drizzle-orm';
import { addDays } from '../../../shared/days.ts';
import { reachOf } from '../../../shared/identity/permissions.ts';
import type { DashboardAppointment } from '../../../shared/insights/dashboard.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import { clockIn } from '../../../shared/time-zone.ts';
import { appointmentPeople, appointments } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';
import { readMembers, type Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { during } from './conflicts.ts';
import { midnight, peopleOn } from './range.ts';
import type { Viewer } from './viewer.ts';

export async function stillToCome(
  scope: CompanyScope,
  viewer: Viewer,
  names: Names,
  { now, most }: { now: Date; most: number },
): Promise<{ total: number; left: number; items: DashboardAppointment[] }> {
  const { timeZone } = getJurisdiction(viewer.country);
  const today = todayAt(viewer.country, now);
  // Everyone's, for whoever arranges everyone's.
  const everyones = reachOf(viewer.role, 'calendar:write') === 'all';
  const inTheDay = and(
    during({ startsAt: midnight(timeZone, today), endsAt: midnight(timeZone, addDays(today, 1)) }),
    everyones
      ? undefined
      : exists(
          scope
            .select({ one: sql`1` })
            .from(appointmentPeople)
            .where(
              and(
                eq(appointmentPeople.appointmentId, appointments.id),
                eq(appointmentPeople.userId, viewer.userId),
              ),
            ),
        ),
  );
  const isLeft = gt(appointments.endsAt, now);
  const [rows, [all]] = await Promise.all([
    scope
      .select({
        id: appointments.id,
        title: appointments.title,
        startsAt: appointments.startsAt,
        endsAt: appointments.endsAt,
        place: appointments.place,
      })
      .from(appointments)
      .where(and(inTheDay, isLeft))
      .orderBy(asc(appointments.startsAt), asc(appointments.endsAt), asc(appointments.id))
      .limit(most),
    scope
      .select({ total: count(), left: sum(sql`${isLeft}`) })
      .from(appointments)
      .where(inTheDay),
  ]);
  const counts = { total: all?.total ?? 0, left: Number(all?.left ?? 0) };
  const items = rows.map(({ startsAt, endsAt, ...row }) => ({
    ...row,
    from: clockIn(timeZone, startsAt),
    to: clockIn(timeZone, endsAt),
  }));
  if (!everyones || items.length === 0) return { ...counts, items };

  const [members, peopleOf] = await Promise.all([
    readMembers(scope, names),
    peopleOn(
      scope,
      items.map(({ id }) => id),
    ),
  ]);
  return {
    ...counts,
    items: items.map((one) => ({
      ...one,
      people: (peopleOf.get(one.id) ?? []).flatMap((userId) => members.get(userId)?.name ?? []),
    })),
  };
}
