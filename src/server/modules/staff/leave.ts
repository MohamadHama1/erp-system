// Leave requests and sick leave (SPEC-staff §4 to §6, §8, §11, T35), always through the company
// scope (TEN-1).
// - Who may see one is part of the query (ADM-1): the person, their manager and the Owners. For
//   anyone else it doesn't exist.
// - Every change locks the company's row first, as deletions do, so changes take turns: two
//   overlapping requests can't both get in, a request can't be approved as it's cancelled, and
//   nothing is written for someone who is just being deleted. Roles and managers are read again
//   inside it, and what each person may do is decided from those.
// - The type, the comment and the note are opened only for someone in reach (leave-fields.ts), and
//   never put in a log, an error or a notification (LOG-2, §8).
// - Names are looked up after the transaction: that takes another database connection.
import { randomUUID } from 'node:crypto';
import { and, asc, count, desc, eq, gte, inArray, lte, ne, or, type SQL } from 'drizzle-orm';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import { leaveActions, mayDecide } from '../../../shared/staff/approval.ts';
import { leftAfter, type YearAfter } from '../../../shared/staff/balance.ts';
import {
  countLeave,
  overlaps,
  sharedPart,
  type HolidaysOf,
} from '../../../shared/staff/day-count.ts';
import {
  lastDayProblem,
  leaveDeletedOn,
  leavePageSize,
  leaveProblem,
  spanOf,
  type LeaveContext,
  type LeaveDecision,
  type LeaveDetail,
  type LeaveFormContext,
  type LeaveItem,
  type LeaveListQuery,
  type LeaveNew,
  type LeavePage,
  type LeaveProblem,
} from '../../../shared/staff/leave.ts';
import { managedRoles, mayManage } from '../../../shared/staff/profile.ts';
import { retryOnClash } from '../../db/batches.ts';
import { leaveRequests, memberships, staffProfiles } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import { readHolidaySettings } from '../company/holiday-settings.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { notify } from '../notifications/notify.ts';
import type { Resolved, Resolver } from '../notifications/resolve.ts';
import { readAbsences } from './absences.ts';
import { balanceReader } from './balances.ts';
import { leaveFields } from './leave-fields.ts';
import { othersWithinReach, withinReach, type Asker } from './reach.ts';

type Row = typeof leaveRequests.$inferSelect;

/** Who is asking, and their company's country. */
export interface LeaveViewer extends Asker {
  readonly country: CountryCode;
}

export type LeaveRefusal =
  'not-found' | 'forbidden' | 'changed-meanwhile' | 'overlaps' | LeaveProblem;

/** How many of the others who are away the approver sees by name. */
export const maxAlsoAway = 20;

export interface LeaveStoreOptions {
  cipher: FieldCipher;
  /** Names of the company's members, from identity. */
  contacts: (scope: CompanyScope, userIds: readonly string[]) => Promise<Map<string, Contact>>;
  /** A transaction that holds the company's row. */
  transaction: CompanyTransaction;
}

/** Where a leave's page is, in the workspace. */
const leavePath = (id: string) => `/staff/leave/${id}`;

export function createLeaveStore({ cipher, contacts, transaction }: LeaveStoreOptions) {
  const fields = leaveFields(cipher);
  const readBalances = balanceReader(cipher);

  /** Leave with whose it is, for the rows `which` names. */
  const withPerson = (scope: CompanyScope, which: SQL | undefined) =>
    scope
      .select({
        leave: leaveRequests,
        memberId: memberships.id,
        role: memberships.role,
        managerUserId: staffProfiles.managerUserId,
        startDate: staffProfiles.startDate,
        leaveHalfDays: staffProfiles.leaveHalfDays,
      })
      .from(leaveRequests)
      .innerJoin(memberships, eq(memberships.userId, leaveRequests.userId))
      .leftJoin(staffProfiles, eq(staffProfiles.userId, leaveRequests.userId))
      .where(which)
      .$dynamic();
  type Found = Awaited<ReturnType<typeof withPerson>>[number];

  /** One leave within reach, or undefined: the same as one that doesn't exist. */
  async function find(scope: CompanyScope, asker: Asker, id: string): Promise<Found | undefined> {
    const [found] = await withPerson(
      scope,
      and(eq(leaveRequests.id, id), withinReach(asker, 'leave:approve')),
    );
    return found;
  }

  /** A member of the company as they are now, with what their profile says about their leave. */
  async function memberNow(scope: CompanyScope, userId: string) {
    const [found] = await scope
      .select({
        userId: memberships.userId,
        role: memberships.role,
        status: memberships.status,
        managerUserId: staffProfiles.managerUserId,
        startDate: staffProfiles.startDate,
        leaveHalfDays: staffProfiles.leaveHalfDays,
      })
      .from(memberships)
      .leftJoin(staffProfiles, eq(staffProfiles.userId, memberships.userId))
      .where(eq(memberships.userId, userId));
    return found;
  }

  type Managed = Pick<NonNullable<Awaited<ReturnType<typeof memberNow>>>, 'role' | 'managerUserId'>;

  /** Someone's manager, while that manager's own role and account still fit. */
  async function managerOf(scope: CompanyScope, person: Managed): Promise<string | undefined> {
    const { managerUserId } = person;
    const manager = managerUserId === null ? undefined : await memberNow(scope, managerUserId);
    return manager !== undefined && mayManage(manager, person) ? manager.userId : undefined;
  }

  /** Who hears about someone's leave (§8): their manager, or every Owner while they have none. */
  async function approversOf(scope: CompanyScope, person: Managed): Promise<string[]> {
    if (person.role === 'owner') return []; // nobody is above them
    const manager = await managerOf(scope, person);
    if (manager !== undefined) return [manager];
    const owners = await scope
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.role, 'owner'), eq(memberships.status, 'active')));
    return owners.map((owner) => owner.userId);
  }

  /** A person's leave that still counts, on any of a span's days. */
  function openLeave(
    scope: CompanyScope,
    userId: string,
    { firstDay, lastDay }: { firstDay: IsoDate; lastDay: IsoDate },
    statuses: Row['status'][] = ['pending', 'approved'],
  ): Promise<Row[]> {
    return scope
      .select()
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.userId, userId),
          inArray(leaveRequests.status, statuses),
          lte(leaveRequests.firstDay, lastDay),
          gte(leaveRequests.lastDay, firstDay),
        ),
      );
  }

  /** What every list and page says about a leave. */
  function toItem(
    { leave, memberId }: Found,
    viewer: Asker,
    holidaysOf: HolidaysOf,
    names: ReadonlyMap<string, Contact>,
  ): LeaveItem {
    const { firstDay, firstPart, lastDay, lastPart } = leave;
    return {
      id: leave.id,
      person: { id: memberId, name: names.get(leave.userId)?.name ?? '' },
      mine: leave.userId === viewer.userId,
      type: fields.openType(leave),
      status: leave.status,
      firstDay,
      firstPart,
      lastDay,
      lastPart,
      halfDays: countLeave(leave, holidaysOf).halfDays,
    };
  }

  /** For sick leave: how much of it falls on approved vacation, in working half days (§5.3). */
  async function onVacation(scope: CompanyScope, sick: Row, holidaysOf: HolidaysOf) {
    const rows = await openLeave(scope, sick.userId, sick, ['approved']);
    return rows
      .filter((row) => fields.openType(row) === 'vacation')
      .map((row) => sharedPart(sick, row))
      .reduce(
        (sum, part) => (part === undefined ? sum : sum + countLeave(part, holidaysOf).halfDays),
        0,
      );
  }

  /** For vacation that waits: what its leave years have left once it's approved (§4). */
  async function afterwards(
    scope: CompanyScope,
    { leave, ...person }: Found,
    holidaysOf: HolidaysOf,
    today: IsoDate,
  ): Promise<YearAfter[]> {
    const whose = { ...person, userId: leave.userId };
    const { balances, sick } = await readBalances(scope, whose, holidaysOf, today);
    return leftAfter(leave, balances, holidaysOf, { sick, isWaiting: true });
  }

  /** Runs `change` on a leave its asker can see, as everyone's roles and managers are now. */
  function changing(
    companyId: string,
    askerId: string,
    id: string,
    change: (
      scope: CompanyScope,
      at: { found: Found; asker: Asker; decides: boolean; country: CountryCode },
    ) => Promise<LeaveRefusal | 'done'>,
  ): Promise<LeaveRefusal | 'done'> {
    return retryOnClash(() =>
      transaction(companyId, async (scope, { country }) => {
        const asker = await memberNow(scope, askerId);
        const found = asker && (await find(scope, asker, id));
        if (asker === undefined || found === undefined) return 'not-found';
        const decides = mayDecide(asker, { ...found, userId: found.leave.userId });
        return change(scope, { found, asker, decides, country });
      }),
    );
  }

  /** Writes a change, with who made it and when. */
  function write(scope: CompanyScope, id: string, by: Asker, now: Date, change: Partial<Row>) {
    return scope
      .update(leaveRequests)
      .set({ ...change, decidedBy: by.userId, decidedAt: now, updatedAt: now })
      .where(eq(leaveRequests.id, id));
  }

  /** What a request by this person is checked with. */
  async function contextOf(
    scope: CompanyScope,
    country: CountryCode,
    startDate: string | null,
    now: Date,
  ): Promise<LeaveContext> {
    const settings = await readHolidaySettings(scope);
    return { country, ...settings, startDate, today: todayAt(country, now) };
  }

  return {
    /** What the form counts with, or undefined for someone who has just been deleted. */
    async forForm(
      scope: CompanyScope,
      viewer: LeaveViewer,
      now: Date,
    ): Promise<LeaveFormContext | undefined> {
      const person = await memberNow(scope, viewer.userId);
      if (person === undefined) return undefined;
      const manager = await managerOf(scope, person);
      const names = manager === undefined ? undefined : await contacts(scope, [manager]);
      const context = await contextOf(scope, viewer.country, person.startDate, now);
      return {
        ...context,
        ...(await readBalances(scope, person, context, context.today)),
        manager: names?.get(manager ?? '')?.name ?? null,
      };
    },

    /** A page of the viewer's own leave, or of the leave of those they approve for (§11). */
    async page(
      scope: CompanyScope,
      viewer: LeaveViewer,
      { view, status, person, page }: LeaveListQuery,
    ): Promise<LeavePage> {
      const where = and(
        view === 'mine'
          ? eq(leaveRequests.userId, viewer.userId)
          : and(
              othersWithinReach(viewer, 'leave:approve'),
              // An Owner's leave never waits for anyone. One sent before they became an Owner still
              // says so, and nobody could decide it.
              or(
                ne(leaveRequests.status, 'pending'),
                inArray(memberships.role, [...managedRoles[viewer.role]]),
              ),
            ),
        status === undefined ? undefined : eq(leaveRequests.status, status),
        person === undefined ? undefined : eq(memberships.id, person),
      );
      // What waits is shown soonest first, and everything else with the latest first.
      const order = status === 'pending' ? asc : desc;
      const [rows, [counted], settings] = await Promise.all([
        withPerson(scope, where)
          .orderBy(order(leaveRequests.firstDay), order(leaveRequests.id))
          .limit(leavePageSize)
          .offset((page - 1) * leavePageSize),
        scope
          .select({ total: count() })
          .from(leaveRequests)
          .innerJoin(memberships, eq(memberships.userId, leaveRequests.userId))
          .leftJoin(staffProfiles, eq(staffProfiles.userId, leaveRequests.userId))
          .where(where),
        readHolidaySettings(scope),
      ]);
      const names = await contacts(scope, [...new Set(rows.map((row) => row.leave.userId))]);
      const holidaysOf = { country: viewer.country, ...settings };
      return {
        items: rows.map((row) => toItem(row, viewer, holidaysOf, names)),
        total: counted?.total ?? 0,
        page,
      };
    },

    /** One leave with everything about it, or undefined when it's out of reach. */
    async one(
      scope: CompanyScope,
      viewer: LeaveViewer,
      id: string,
      now: Date,
    ): Promise<LeaveDetail | undefined> {
      const found = await find(scope, viewer, id);
      if (found === undefined) return undefined;
      const { leave } = found;
      const holidaysOf = { country: viewer.country, ...(await readHolidaySettings(scope)) };
      const decides = mayDecide(viewer, { ...found, userId: leave.userId });
      // Who else is away matters while there's something to decide.
      const away =
        decides && leave.status === 'pending'
          ? await readAbsences(
              scope,
              { from: leave.firstDay, to: leave.lastDay },
              and(othersWithinReach(viewer, 'leave:approve'), ne(memberships.userId, leave.userId)),
            )
          : null;
      const alsoAway = away?.filter((absence) => overlaps(absence, leave)) ?? null;
      const names = await contacts(scope, [
        ...new Set([
          leave.userId,
          ...(leave.decidedBy === null ? [] : [leave.decidedBy]),
          ...(alsoAway ?? []).slice(0, maxAlsoAway).map((absence) => absence.userId),
        ]),
      ]);
      const item = toItem(found, viewer, holidaysOf, names);
      const today = todayAt(viewer.country, now);
      return {
        ...item,
        ...fields.openTexts(leave),
        createdAt: leave.createdAt.toISOString(),
        changed:
          leave.decidedAt === null
            ? null
            : {
                by:
                  (leave.decidedBy === null ? undefined : names.get(leave.decidedBy))?.name ?? null,
                at: leave.decidedAt.toISOString(),
              },
        actions: leaveActions(item, { own: item.mine, decides, role: viewer.role }, today),
        onVacation:
          item.type === 'sick' && leave.status === 'approved'
            ? await onVacation(scope, leave, holidaysOf)
            : 0,
        afterwards:
          item.type === 'vacation' && leave.status === 'pending'
            ? await afterwards(scope, found, holidaysOf, today)
            : null,
        alsoAway:
          alsoAway === null
            ? null
            : {
                people: alsoAway.slice(0, maxAlsoAway).flatMap(({ userId, ...span }) => {
                  const name = names.get(userId)?.name;
                  return name === undefined ? [] : [{ name, ...span }];
                }),
                total: alsoAway.length,
              },
      };
    },

    /**
     * Asks for leave, or reports sick, for the person who is signed in (§4, §5). Sick leave and an
     * Owner's own leave are recorded at once. Gives the new leave's ID.
     */
    send(
      companyId: string,
      userId: string,
      body: LeaveNew,
      now: Date,
    ): Promise<{ id: string } | LeaveRefusal> {
      return retryOnClash(() =>
        transaction(
          companyId,
          async (scope, { country }): Promise<{ id: string } | LeaveRefusal> => {
            const person = await memberNow(scope, userId);
            if (person === undefined) return 'not-found';
            const context = await contextOf(scope, country, person.startDate, now);
            const problem = leaveProblem(body, context);
            if (problem !== undefined) return problem;

            const span = spanOf(body);
            const isSick = body.type === 'sick';
            // Someone can fall ill on vacation (§5.3), so sick leave only meets other sick leave.
            const clash = (await openLeave(scope, userId, span)).some(
              (row) => overlaps(row, span) && (fields.openType(row) === 'sick') === isSick,
            );
            if (clash) return 'overlaps';

            const id = randomUUID();
            const at = { id, companyId };
            await scope.insert(leaveRequests).values({
              id,
              userId,
              type: fields.sealType(at, body.type),
              ...span,
              comment: body.type === 'sick' ? null : fields.sealText(at, 'comment', body.comment),
              decisionNote: null,
              status: isSick || person.role === 'owner' ? 'approved' : 'pending',
              decidedBy: null,
              decidedAt: null,
              deleteOn: leaveDeletedOn(span.lastDay, country),
              createdAt: now,
              updatedAt: now,
            });
            // The same for every type, so the bell can't tell that someone is ill (§8).
            await notify(
              scope,
              {
                recipients: await approversOf(scope, person),
                type: 'leave.sent',
                subject: { kind: 'leave', id },
                actorUserId: userId,
                params: {},
              },
              now,
            );
            return { id };
          },
        ),
      );
    },

    /** Approves or rejects a request that's still waiting (§4). */
    decide(
      companyId: string,
      userId: string,
      id: string,
      decision: LeaveDecision,
      now: Date,
    ): Promise<LeaveRefusal | 'done'> {
      return changing(companyId, userId, id, async (scope, { found, asker, decides }) => {
        const { leave } = found;
        if (!decides) return 'forbidden';
        if (leave.status !== 'pending') return 'changed-meanwhile';
        const note = decision.decision === 'rejected' ? decision.note : null;
        await write(scope, id, asker, now, {
          status: decision.decision,
          decisionNote: fields.sealText(leave, 'decision_note', note),
        });
        await notify(
          scope,
          {
            recipients: [leave.userId],
            type: decision.decision === 'approved' ? 'leave.approved' : 'leave.rejected',
            subject: { kind: 'leave', id },
            actorUserId: userId,
            params: {},
          },
          now,
        );
        return 'done';
      });
    },

    /** Cancels a leave that still has the status it had when they decided to (§4, §5.2). */
    cancel(
      companyId: string,
      userId: string,
      id: string,
      from: 'pending' | 'approved',
      now: Date,
    ): Promise<LeaveRefusal | 'done'> {
      return changing(companyId, userId, id, async (scope, at) => {
        const { found, asker, decides, country } = at;
        const { leave } = found;
        const own = leave.userId === userId;
        if (leave.status !== from) return 'changed-meanwhile';
        const actions = leaveActions(
          { ...leave, type: fields.openType(leave) },
          { own, decides, role: asker.role },
          todayAt(country, now),
        );
        if (!actions.includes('cancel')) return 'forbidden';
        await write(scope, id, asker, now, { status: 'cancelled' });
        // A request nobody had decided yet just goes. Approved leave was agreed, so the other side
        // hears that it's off.
        if (from === 'approved') {
          await notify(
            scope,
            {
              recipients: own ? await approversOf(scope, found) : [leave.userId],
              type: 'leave.cancelled',
              subject: { kind: 'leave', id },
              actorUserId: userId,
              params: { whose: own ? 'theirs' : 'yours' },
            },
            now,
          );
        }
        return 'done';
      });
    },

    /** Moves the last day of sick leave, from the one it had when they decided to (§5.2). */
    moveLastDay(
      companyId: string,
      userId: string,
      id: string,
      { from, to }: { from: IsoDate; to: IsoDate },
      now: Date,
    ): Promise<LeaveRefusal | 'done'> {
      return changing(companyId, userId, id, async (scope, at) => {
        const { found, asker, decides, country } = at;
        const { leave } = found;
        const own = leave.userId === userId;
        if (fields.openType(leave) !== 'sick' || !(own || decides)) return 'forbidden';
        if (leave.status !== 'approved' || leave.lastDay !== from) return 'changed-meanwhile';
        if (from === to) return 'done';
        const problem = lastDayProblem(leave, to, await contextOf(scope, country, null, now));
        if (problem !== undefined) return problem;
        const moved = { ...leave, lastDay: to };
        const clash = (await openLeave(scope, leave.userId, moved)).some(
          (row) => row.id !== id && overlaps(row, moved) && fields.openType(row) === 'sick',
        );
        if (clash) return 'overlaps';
        await write(scope, id, asker, now, {
          lastDay: to,
          deleteOn: leaveDeletedOn(to, country),
        });
        return 'done';
      });
    },
  };
}

/**
 * A leave in the notification list (SPEC-notifications §4): whose it is and its page, for the person,
 * their manager and the Owners as they are now, and 'gone' for anyone else. Nothing about its type.
 */
export function leaveResolver(contacts: LeaveStoreOptions['contacts']): Resolver {
  return async (scope, viewer, ids) => {
    const resolved = new Map<string, Resolved>();
    if (ids.length === 0) return resolved;
    const rows = await scope
      .select({ id: leaveRequests.id, userId: leaveRequests.userId })
      .from(leaveRequests)
      .innerJoin(memberships, eq(memberships.userId, leaveRequests.userId))
      .leftJoin(staffProfiles, eq(staffProfiles.userId, leaveRequests.userId))
      .where(and(inArray(leaveRequests.id, [...ids]), withinReach(viewer, 'leave:approve')));
    const names = await contacts(scope, [...new Set(rows.map((row) => row.userId))]);
    for (const { id, userId } of rows) {
      const name = names.get(userId)?.name;
      if (name !== undefined) resolved.set(id, { label: name, path: leavePath(id) });
    }
    return resolved;
  };
}
