// Reading and writing appointments (SPEC-calendar §3 to §6, §9, T47), always through the company
// scope (TEN-1).
// - Everyone reads every appointment. An Employee changes only what's theirs alone, checked on who is
//   on it now and on who would be (§4), as roles are at that moment.
// - The server turns clock times into moments (§5), and says once what a save would clash with (§6).
// - Every write locks the company's row first, as deletions do, so the two take turns: an appointment
//   can't be saved with a customer, or a person, who is just being deleted.
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import {
  mayChange,
  type Appointment,
  type AppointmentDetails,
  type CalendarPerson,
  type Conflicts,
} from '../../../shared/calendar/appointment.ts';
import { dayOf, readPeriod, type PeriodProblem } from '../../../shared/calendar/period.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { NotificationType } from '../../../shared/notifications/types.ts';
import { clockIn } from '../../../shared/time-zone.ts';
import { retryOnClash } from '../../db/batches.ts';
import { appointmentPeople, appointments, customers, memberships } from '../../db/schema/index.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import { readMembers, type Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { notify, type Notification } from '../notifications/notify.ts';
import type { Resolved, Resolver } from '../notifications/resolve.ts';
import { findConflicts, type Period } from './conflicts.ts';
import type { Viewer } from './viewer.ts';

type Row = typeof appointments.$inferSelect;

export type AppointmentProblem =
  | 'not-found'
  | 'not-theirs'
  | 'changed-meanwhile'
  | 'no-such-customer'
  | 'no-such-person'
  | PeriodProblem
  | { readonly conflicts: Conflicts };

export interface AppointmentSources {
  names: Names;
  /** A transaction that holds the company's row. */
  transaction: CompanyTransaction;
}

export type AppointmentResult = { readonly id: string } | AppointmentProblem;

export function createAppointments({ names, transaction }: AppointmentSources) {
  const peopleOn = async (scope: CompanyScope, appointmentId: string) =>
    (
      await scope
        .select({ userId: appointmentPeople.userId })
        .from(appointmentPeople)
        .where(eq(appointmentPeople.appointmentId, appointmentId))
    ).map(({ userId }) => userId);

  /** The appointment's row, locked until the transaction ends. */
  async function locked(scope: CompanyScope, id: string): Promise<Row | undefined> {
    const [row] = await scope
      .select()
      .from(appointments)
      .where(eq(appointments.id, id))
      .for('update');
    return row;
  }

  /** Whether it may be with this customer: one who isn't archived, or whom it had already. */
  async function customerFits(
    scope: CompanyScope,
    customerId: string | null,
    had: string | null,
  ): Promise<boolean> {
    if (customerId === null || customerId === had) return true;
    const [found] = await scope
      .select({ archivedAt: customers.archivedAt })
      .from(customers)
      .where(eq(customers.id, customerId));
    return found?.archivedAt === null;
  }

  /**
   * The accounts behind these memberships, or undefined when one can't be chosen: not at this
   * company, or switched off, unless they're on it already.
   */
  async function choose(
    scope: CompanyScope,
    personIds: string[],
    had: readonly string[],
  ): Promise<string[] | undefined> {
    const chosen = await scope
      .select({ userId: memberships.userId, status: memberships.status })
      .from(memberships)
      .where(inArray(memberships.id, personIds));
    const fit = chosen.every(({ userId, status }) => status === 'active' || had.includes(userId));
    return fit && chosen.length === personIds.length
      ? chosen.map(({ userId }) => userId)
      : undefined;
  }

  /** What's in the way for these people then, or undefined when they're all free. */
  async function clashes(
    scope: CompanyScope,
    viewer: Viewer,
    { userIds, period, except }: { userIds: string[]; period: Period; except: string | null },
    now: Date,
  ): Promise<{ conflicts: Conflicts } | undefined> {
    if (userIds.length === 0) return undefined;
    const members = await readMembers(scope, names);
    const people = new Map([...members].filter(([userId]) => userIds.includes(userId)));
    const conflicts = await findConflicts(scope, viewer, { period, people, except, now });
    return conflicts.items.length === 0 ? undefined : { conflicts };
  }

  const putOn = (scope: CompanyScope, appointmentId: string, userIds: string[]) =>
    scope
      .insert(appointmentPeople)
      .values(userIds.map((userId) => ({ id: randomUUID(), appointmentId, userId })));

  /** Tells people, but for whoever did it (notify.ts). */
  async function tell<T extends NotificationType>(
    scope: CompanyScope,
    by: Viewer,
    { recipients, ...about }: Omit<Notification<T>, 'actorUserId'>,
    now: Date,
  ): Promise<void> {
    if (recipients.length === 0) return;
    await notify(scope, { ...about, recipients, actorUserId: by.userId }, now);
  }

  /** Work on the company's calendar, one at a time, and again when it clashes with someone else's. */
  const write = <R>(companyId: string, work: (scope: CompanyScope) => Promise<R>): Promise<R> =>
    retryOnClash(() => transaction(companyId, (scope) => work(scope)));

  /** The day an appointment starts, at the company. */
  const startDay = (viewer: Viewer, { startsAt }: Period) =>
    dayOf(clockIn(getJurisdiction(viewer.country).timeZone, startsAt));

  return {
    /** One appointment as `viewer` may see it, or undefined when there is none. */
    async one(
      scope: CompanyScope,
      viewer: Viewer,
      id: string,
      now: Date,
    ): Promise<Appointment | undefined> {
      const [found] = await scope
        .select({
          row: appointments,
          customer: { id: customers.id, name: customers.name, archivedAt: customers.archivedAt },
        })
        .from(appointments)
        .leftJoin(customers, eq(customers.id, appointments.customerId))
        .where(eq(appointments.id, id));
      if (found === undefined) return undefined;
      const { row, customer } = found;
      const [on, members] = await Promise.all([peopleOn(scope, id), readMembers(scope, names)]);
      const people = new Map<string, CalendarPerson>();
      for (const userId of on) {
        const person = members.get(userId);
        if (person !== undefined) people.set(userId, person);
      }
      const { timeZone } = getJurisdiction(viewer.country);
      const nameOf = (userId: string | null) =>
        (userId === null ? undefined : members.get(userId))?.name ?? null;
      return {
        id,
        title: row.title,
        from: clockIn(timeZone, row.startsAt),
        to: clockIn(timeZone, row.endsAt),
        minutes: Math.round((row.endsAt.getTime() - row.startsAt.getTime()) / 60_000),
        timeZone,
        people: [...people.values()],
        customer:
          customer === null
            ? null
            : { id: customer.id, name: customer.name, archived: customer.archivedAt !== null },
        place: row.place,
        notes: row.notes,
        conflicts: await findConflicts(scope, viewer, { period: row, people, except: id, now }),
        createdBy: nameOf(row.createdBy),
        updatedBy: nameOf(row.updatedBy),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        canChange: mayChange(viewer, on),
      };
    },

    /** Adds an appointment in the name of whoever is signed in, and gives its ID. */
    create(
      companyId: string,
      by: Viewer,
      { from, to, personIds, despiteConflicts, ...details }: AppointmentDetails,
      now: Date,
    ): Promise<AppointmentResult> {
      return write(companyId, async (scope) => {
        const chosen = await choose(scope, personIds, []);
        if (chosen === undefined) return 'no-such-person';
        if (!mayChange(by, chosen)) return 'not-theirs';
        if (!(await customerFits(scope, details.customerId, null))) return 'no-such-customer';
        const { timeZone } = getJurisdiction(by.country);
        const period = readPeriod({ from, to }, timeZone, todayAt(by.country, now));
        if ('reason' in period) return period;
        if (!despiteConflicts) {
          const clash = await clashes(scope, by, { userIds: chosen, period, except: null }, now);
          if (clash !== undefined) return clash;
        }
        const id = randomUUID();
        await scope.insert(appointments).values({
          id,
          ...details,
          ...period,
          createdBy: by.userId,
          updatedBy: by.userId,
          createdAt: now,
          updatedAt: now,
        });
        await putOn(scope, id, chosen);
        if (period.endsAt > now) {
          const subject = { kind: 'appointment', id } as const;
          await tell(
            scope,
            by,
            { recipients: chosen, type: 'appointment.added', subject, params: {} },
            now,
          );
        }
        return { id };
      });
    },

    /** Saves a change that started from the version of `basedOn`. */
    save(
      companyId: string,
      id: string,
      { from, to, personIds, despiteConflicts, ...details }: AppointmentDetails,
      { by, basedOn, now }: { by: Viewer; basedOn: Date; now: Date },
    ): Promise<AppointmentResult> {
      return write(companyId, async (scope) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        const had = await peopleOn(scope, id);
        if (!mayChange(by, had)) return 'not-theirs';
        if (row.updatedAt.getTime() !== basedOn.getTime()) return 'changed-meanwhile';
        const chosen = await choose(scope, personIds, had);
        if (chosen === undefined) return 'no-such-person';
        if (!mayChange(by, chosen)) return 'not-theirs';
        if (!(await customerFits(scope, details.customerId, row.customerId))) {
          return 'no-such-customer';
        }

        const { timeZone } = getJurisdiction(by.country);
        // A time that stays as it was isn't checked again, however long ago it is by now.
        const isMoved =
          from !== clockIn(timeZone, row.startsAt) || to !== clockIn(timeZone, row.endsAt);
        const period: Period | PeriodProblem = isMoved
          ? readPeriod({ from, to }, timeZone, todayAt(by.country, now))
          : { startsAt: row.startsAt, endsAt: row.endsAt };
        if ('reason' in period) return period;
        const added = chosen.filter((userId) => !had.includes(userId));
        const gone = had.filter((userId) => !chosen.includes(userId));
        if (!despiteConflicts) {
          // What was known before isn't said again: only a new time, or the people who are new.
          const userIds = isMoved ? chosen : added;
          const clash = await clashes(scope, by, { userIds, period, except: id }, now);
          if (clash !== undefined) return clash;
        }

        await scope
          .update(appointments)
          .set({
            ...details,
            ...period,
            updatedBy: by.userId,
            // Always later than the version before, so no two of them look the same.
            updatedAt: new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1)),
          })
          .where(eq(appointments.id, id));
        if (gone.length > 0) {
          const theirs = await scope
            .select({ id: appointmentPeople.id, userId: appointmentPeople.userId })
            .from(appointmentPeople)
            .where(eq(appointmentPeople.appointmentId, id));
          await scope.delete(appointmentPeople).where(
            inArray(
              appointmentPeople.id,
              theirs.filter(({ userId }) => gone.includes(userId)).map((one) => one.id),
            ),
          );
        }
        if (added.length > 0) await putOn(scope, id, added);

        // One that was over, and still is, is nobody's news.
        if (row.endsAt <= now && period.endsAt <= now) return { id };
        const subject = { kind: 'appointment', id } as const;
        await tell(
          scope,
          by,
          { recipients: added, type: 'appointment.added', subject, params: {} },
          now,
        );
        if (isMoved || details.place !== row.place) {
          const stay = chosen.filter((userId) => had.includes(userId));
          const maker =
            row.createdBy === null || added.includes(row.createdBy) || gone.includes(row.createdBy)
              ? []
              : [row.createdBy];
          await tell(
            scope,
            by,
            { recipients: [...stay, ...maker], type: 'appointment.changed', subject, params: {} },
            now,
          );
        }
        await tell(
          scope,
          by,
          {
            recipients: gone,
            type: 'appointment.removed',
            subject: { kind: 'day', id: startDay(by, row) },
            params: { how: 'taken_off' },
          },
          now,
        );
        return { id };
      });
    },

    /** Deletes one, and tells the people on it and whoever made it. */
    remove(
      companyId: string,
      id: string,
      { by, now }: { by: Viewer; now: Date },
    ): Promise<AppointmentResult> {
      return write(companyId, async (scope) => {
        const row = await locked(scope, id);
        if (row === undefined) return 'not-found';
        const had = await peopleOn(scope, id);
        if (!mayChange(by, had)) return 'not-theirs';
        await scope.delete(appointmentPeople).where(eq(appointmentPeople.appointmentId, id));
        await scope.delete(appointments).where(eq(appointments.id, id));
        if (row.endsAt > now) {
          await tell(
            scope,
            by,
            {
              recipients: [...had, ...(row.createdBy === null ? [] : [row.createdBy])],
              type: 'appointment.removed',
              subject: { kind: 'day', id: startDay(by, row) },
              params: { how: 'deleted' },
            },
            now,
          );
        }
        return { id };
      });
    },
  };
}

/** An appointment in the notification list (SPEC-notifications §4): its title and its page. */
export const appointmentResolver: Resolver = async (scope, _viewer, ids) => {
  const resolved = new Map<string, Resolved>();
  if (ids.length === 0) return resolved;
  const rows = await scope
    .select({ id: appointments.id, title: appointments.title })
    .from(appointments)
    .where(inArray(appointments.id, [...ids]));
  for (const { id, title } of rows) resolved.set(id, { label: title, path: `/calendar/${id}` });
  return resolved;
};

/** A day, `2027-01-12`: its label is the day itself, which the browser writes in its language. */
export const dayResolver: Resolver = (_scope, _viewer, ids) =>
  Promise.resolve(new Map(ids.map((day) => [day, { label: day, path: `/calendar?day=${day}` }])));
