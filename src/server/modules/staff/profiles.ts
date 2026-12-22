// Reading and writing employee profiles (SPEC-staff §3, §6, §9, T34), always through the company
// scope (TEN-1).
// - Who may see one is part of the query (ADM-1): an Owner everyone, a Manager their team and
//   themselves, an Employee themselves. A team is the people whose manager they are and whose role
//   still fits, so someone who was promoted, or a Manager who isn't one any more, drops out at once.
// - Saving locks the company's row first, as deletions do, so the two take turns: a profile can't be
//   saved for someone who is just being deleted, nor with a manager who is.
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, or, type SQL } from 'drizzle-orm';
import { reachOf } from '../../../shared/identity/permissions.ts';
import type { SessionRole } from '../../../shared/identity/session.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import {
  managedRoles,
  mayManage,
  minimumLeaveHalfDays,
  type StaffProfile,
  type StaffProfileDetails,
} from '../../../shared/staff/profile.ts';
import { retryOnClash } from '../../db/batches.ts';
import { memberships, staffProfiles } from '../../db/schema/index.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';

type Row = typeof staffProfiles.$inferSelect;
/** What an Owner changes, as the table holds it. */
type Columns = Pick<Row, 'phone' | 'position' | 'startDate' | 'leaveHalfDays' | 'managerUserId'>;

/** Who is asking. */
export interface Viewer {
  readonly userId: string;
  readonly role: SessionRole;
  readonly country: CountryCode;
}

export type SaveProblem = 'not-found' | 'changed-meanwhile' | 'below-minimum' | 'not-a-manager';

/** The fields an Owner's save changed, by name, for the security log. */
export type ChangedField = 'phone' | 'position' | 'startDate' | 'leaveDays' | 'manager';
const fieldOf = {
  phone: 'phone',
  position: 'position',
  startDate: 'startDate',
  leaveHalfDays: 'leaveDays',
  managerUserId: 'manager',
} as const satisfies Record<keyof Columns, ChangedField>;
const columnNames = Object.keys(fieldOf) as (keyof Columns)[];

const nothingYet: Columns = {
  phone: null,
  position: null,
  startDate: null,
  leaveHalfDays: null,
  managerUserId: null,
};

/** The profiles `viewer` may see. */
function withinReach(viewer: Viewer): SQL | undefined {
  const own = eq(memberships.userId, viewer.userId);
  switch (reachOf(viewer.role, 'staff:read')) {
    case 'all':
      return undefined;
    case 'team':
      return or(
        own,
        and(
          eq(staffProfiles.managerUserId, viewer.userId),
          inArray(memberships.role, [...managedRoles[viewer.role]]),
        ),
      );
    default:
      return own;
  }
}

export function createStaffProfiles(options: {
  /** Names and emails of the company's members, from identity. */
  contacts: (scope: CompanyScope, userIds: readonly string[]) => Promise<Map<string, Contact>>;
  /** A transaction that holds the company's row. */
  transaction: CompanyTransaction;
}) {
  const { contacts, transaction } = options;

  /** The profiles `viewer` may see: everyone's within reach, or only those `which` names. */
  async function read(scope: CompanyScope, viewer: Viewer, which?: SQL): Promise<StaffProfile[]> {
    const rows = await scope
      .select({
        id: memberships.id,
        userId: memberships.userId,
        role: memberships.role,
        status: memberships.status,
        phone: staffProfiles.phone,
        position: staffProfiles.position,
        startDate: staffProfiles.startDate,
        leaveHalfDays: staffProfiles.leaveHalfDays,
        managerUserId: staffProfiles.managerUserId,
        updatedAt: staffProfiles.updatedAt,
      })
      .from(memberships)
      .leftJoin(staffProfiles, eq(staffProfiles.userId, memberships.userId))
      .where(and(withinReach(viewer), which));
    if (rows.length === 0) return [];

    const managerIds = [...new Set(rows.flatMap((row) => row.managerUserId ?? []))];
    const managers =
      managerIds.length === 0
        ? []
        : await scope
            .select({
              id: memberships.id,
              userId: memberships.userId,
              role: memberships.role,
              status: memberships.status,
            })
            .from(memberships)
            .where(inArray(memberships.userId, managerIds));
    const people = await contacts(scope, [
      ...new Set([...rows, ...managers].map((person) => person.userId)),
    ]);
    const minimum = minimumLeaveHalfDays(viewer.country);

    return rows.flatMap(({ managerUserId, updatedAt, leaveHalfDays, ...row }) => {
      const person = people.get(row.userId);
      if (person === undefined) return []; // deleted a moment ago
      const manager = managers.find(
        (candidate) => candidate.userId === managerUserId && mayManage(candidate, row),
      );
      const managerName = manager && people.get(manager.userId)?.name;
      return {
        ...row,
        ...person,
        // Never less than the law gives, also after the company moved to the other country.
        leaveHalfDays: Math.max(leaveHalfDays ?? 0, minimum),
        manager:
          manager === undefined || managerName === undefined
            ? null
            : { id: manager.id, name: managerName },
        updatedAt: updatedAt?.toISOString() ?? null,
      };
    });
  }

  /** Writes the profile's columns, in a row of its own the first time. */
  async function write(
    scope: CompanyScope,
    userId: string,
    row: Row | undefined,
    columns: Partial<Columns>,
    now: Date,
  ): Promise<void> {
    if (row === undefined) {
      await scope
        .insert(staffProfiles)
        .values({ id: randomUUID(), userId, ...columns, createdAt: now, updatedAt: now });
      return;
    }
    // Always later than the version before, so no two versions look the same.
    const updatedAt = new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1));
    await scope
      .update(staffProfiles)
      .set({ ...columns, updatedAt })
      .where(eq(staffProfiles.id, row.id));
  }

  /** A member of the company, as the roles are now. */
  async function member(scope: CompanyScope, which: SQL) {
    const [found] = await scope
      .select({ userId: memberships.userId, role: memberships.role, status: memberships.status })
      .from(memberships)
      .where(which);
    return found;
  }

  async function rowOf(scope: CompanyScope, userId: string): Promise<Row | undefined> {
    const [row] = await scope.select().from(staffProfiles).where(eq(staffProfiles.userId, userId));
    return row;
  }

  return {
    list: (scope: CompanyScope, viewer: Viewer) => read(scope, viewer),

    /** One profile, or undefined when it's out of reach: the same as one that doesn't exist. */
    async one(scope: CompanyScope, viewer: Viewer, id: string): Promise<StaffProfile | undefined> {
      const [profile] = await read(scope, viewer, eq(memberships.id, id));
      return profile;
    },

    /** The person's own profile. */
    async own(scope: CompanyScope, viewer: Viewer): Promise<StaffProfile | undefined> {
      const [profile] = await read(scope, viewer, eq(memberships.userId, viewer.userId));
      return profile;
    },

    /**
     * An Owner's save of anyone's profile, which started from the version of `basedOn`. Gives the
     * fields that changed: none when it was saved as it was.
     */
    save(
      companyId: string,
      id: string,
      { managerId, ...details }: StaffProfileDetails,
      { basedOn, now }: { basedOn: Date | null; now: Date },
    ): Promise<{ userId: string; changed: ChangedField[] } | SaveProblem> {
      return retryOnClash(() =>
        transaction(companyId, async (scope, { country }) => {
          const person = await member(scope, eq(memberships.id, id));
          if (person === undefined) return 'not-found';
          const row = await rowOf(scope, person.userId);
          if (row?.updatedAt.getTime() !== basedOn?.getTime()) return 'changed-meanwhile';

          const minimum = minimumLeaveHalfDays(country);
          if (details.leaveHalfDays < minimum) return 'below-minimum';
          const manager =
            managerId === null ? undefined : await member(scope, eq(memberships.id, managerId));
          if (managerId !== null && (manager === undefined || !mayManage(manager, person))) {
            return 'not-a-manager';
          }

          const before: Columns = row ?? nothingYet;
          const after: Columns = {
            ...details,
            // The minimum is kept as "the minimum", so it follows the law and the country.
            leaveHalfDays: details.leaveHalfDays === minimum ? null : details.leaveHalfDays,
            managerUserId: manager?.userId ?? null,
          };
          const changed = columnNames.filter((name) => before[name] !== after[name]);
          if (changed.length > 0) await write(scope, person.userId, row, after, now);
          return { userId: person.userId, changed: changed.map((name) => fieldOf[name]) };
        }),
      );
    },

    /** The person's own phone number, whatever their role. Nothing, if they've just been deleted. */
    async savePhone(
      companyId: string,
      userId: string,
      phone: string | null,
      now: Date,
    ): Promise<void> {
      await retryOnClash(() =>
        transaction(companyId, async (scope) => {
          if ((await member(scope, eq(memberships.userId, userId))) === undefined) return;
          const row = await rowOf(scope, userId);
          if ((row?.phone ?? null) !== phone) await write(scope, userId, row, { phone }, now);
        }),
      );
    },
  };
}
