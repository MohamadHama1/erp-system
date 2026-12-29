// The appointments in a customer's history (SPEC-insights §6, T55): those that have started, and those
// that are still to come. Everyone at the company sees every appointment, so they're all in it, with who
// was there.
import { and, asc, count, desc, eq, gt } from 'drizzle-orm';
import { dayOf } from '../../../shared/calendar/period.ts';
import type { HistoryAppointment, MomentStart, Placed } from '../../../shared/insights/history.ts';
import { clockIn } from '../../../shared/time-zone.ts';
import { olderThan } from '../../db/older.ts';
import { appointments } from '../../db/schema/index.ts';
import { readMembers, type Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { peopleOn } from './range.ts';

type Row = Pick<typeof appointments.$inferSelect, 'id' | 'title' | 'startsAt' | 'endsAt'>;

const shown = {
  id: appointments.id,
  title: appointments.title,
  startsAt: appointments.startsAt,
  endsAt: appointments.endsAt,
};

async function describe(
  scope: CompanyScope,
  names: Names,
  timeZone: string,
  rows: readonly Row[],
): Promise<HistoryAppointment[]> {
  if (rows.length === 0) return [];
  const members = await readMembers(scope, names);
  const peopleOf = await peopleOn(
    scope,
    rows.map(({ id }) => id),
  );
  return rows.map(({ id, title, startsAt, endsAt }) => ({
    kind: 'appointment',
    id,
    from: clockIn(timeZone, startsAt),
    to: clockIn(timeZone, endsAt),
    title,
    people: (peopleOf.get(id) ?? []).flatMap((userId) => members.get(userId)?.name ?? []),
  }));
}

/** Those that started before a moment, the newest first. */
export async function appointmentEntries(
  scope: CompanyScope,
  customerId: string,
  names: Names,
  { start, most, timeZone }: { start: MomentStart; most: number; timeZone: string },
): Promise<Placed[]> {
  const rows = await scope
    .select(shown)
    .from(appointments)
    .where(
      and(
        eq(appointments.customerId, customerId),
        olderThan(appointments.startsAt, appointments.id, start),
      ),
    )
    .orderBy(desc(appointments.startsAt), desc(appointments.id))
    .limit(most);
  const startOf = new Map(rows.map(({ id, startsAt }) => [id, startsAt.getTime()]));
  return (await describe(scope, names, timeZone, rows)).map((entry) => ({
    place: { day: dayOf(entry.from), timed: true, at: startOf.get(entry.id) ?? 0, id: entry.id },
    entry,
  }));
}

/** Those that haven't started, the next one first, and how many there are. */
export async function appointmentsToCome(
  scope: CompanyScope,
  customerId: string,
  names: Names,
  { now, most, timeZone }: { now: Date; most: number; timeZone: string },
): Promise<{ total: number; items: HistoryAppointment[] }> {
  const toCome = and(eq(appointments.customerId, customerId), gt(appointments.startsAt, now));
  const rows = await scope
    .select(shown)
    .from(appointments)
    .where(toCome)
    .orderBy(asc(appointments.startsAt), asc(appointments.endsAt), asc(appointments.id))
    .limit(most);
  const [all] = await scope.select({ total: count() }).from(appointments).where(toCome);
  return { total: all?.total ?? 0, items: await describe(scope, names, timeZone, rows) };
}
