// The company's members (SPEC-identity §9, "T21: design and threat model"): the list, changing a
// role, switching an account off and on, and resetting a lost 2FA (T23). Only an active Owner may
// change anyone (ADM-3), never their own membership. The person acting is checked again under a
// lock on the company's Owner rows, so two Owners demoting each other at once can't leave the
// company without one: another active Owner (the one acting) always remains. A change of role, or
// switching off, ends that person's sessions in this company (SES-2).
import { and, eq, inArray, like } from 'drizzle-orm';
import type { MemberInfo, MemberStatus } from '../../../shared/identity/members.ts';
import type { Database } from '../../db/client.ts';
import {
  memberships,
  sessions,
  twoFactors,
  users,
  verifications,
  type Role,
} from '../../db/schema/index.ts';
import { forCompany, type CompanyScope } from './scope.ts';

type MembershipRow = typeof memberships.$inferSelect;

async function withPeople(db: Database, rows: readonly MembershipRow[]): Promise<MemberInfo[]> {
  if (rows.length === 0) return [];
  const people = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      twoFactorEnabled: users.twoFactorEnabled,
    })
    .from(users)
    .where(
      inArray(
        users.id,
        rows.map((row) => row.userId),
      ),
    );
  const byId = new Map(people.map((person) => [person.id, person]));
  return rows.flatMap((row) => {
    const person = byId.get(row.userId);
    if (person === undefined) return [];
    return [
      {
        id: row.id,
        userId: row.userId,
        name: person.name,
        email: person.email,
        role: row.role,
        status: row.status,
        twoFactorEnabled: person.twoFactorEnabled,
        joinedAt: row.createdAt.toISOString(),
      },
    ];
  });
}

/** Someone's name and email, as their account has them. */
export interface Contact {
  readonly name: string;
  readonly email: string;
}

/**
 * The names and emails of the people among `ids` who are members of this company, and no one
 * else's, by user ID.
 */
export async function contactsInCompany(
  scope: CompanyScope,
  db: Database,
  ids: readonly string[],
): Promise<Map<string, Contact>> {
  if (ids.length === 0) return new Map();
  const members = await scope
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(inArray(memberships.userId, [...ids]));
  if (members.length === 0) return new Map();
  const people = await db
    .select({ id: users.id, name: users.name, email: users.email })
    .from(users)
    .where(
      inArray(
        users.id,
        members.map((member) => member.userId),
      ),
    );
  return new Map(people.map(({ id, ...contact }) => [id, contact]));
}

/** The same people's names only. */
export async function namesInCompany(
  scope: CompanyScope,
  db: Database,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const contacts = await contactsInCompany(scope, db, ids);
  return new Map([...contacts].map(([id, { name }]) => [id, name]));
}

const roleOrder: Record<Role, number> = { owner: 0, manager: 1, employee: 2 };

/** Everyone in the company: Owners first, then Managers and Employees, each by name. */
export async function listMembers(scope: CompanyScope, db: Database): Promise<MemberInfo[]> {
  const rows = await scope.select().from(memberships);
  const members = await withPeople(db, rows);
  return members.sort(
    (a, b) => roleOrder[a.role] - roleOrder[b.role] || a.name.localeCompare(b.name),
  );
}

export type MemberChange = { role: Role } | { status: MemberStatus };

export type ChangeResult =
  | { ok: true; member: MemberInfo; before: { role: Role; status: MemberStatus }; changed: boolean }
  | { ok: false; reason: 'not-found' | 'own' | 'not-owner' };

/** Changes one member's role or status, as an active Owner of the company (`actorUserId`). */
export async function changeMember(
  scope: CompanyScope,
  db: Database,
  input: { actorUserId: string; membershipId: string; change: MemberChange },
  now: Date,
): Promise<ChangeResult> {
  const result = await scope.transaction(async (tx) => {
    // Locks the active Owners first, in one order, so two changes at once wait for each other.
    const owners = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.role, 'owner'), eq(memberships.status, 'active')))
      .for('update');
    if (!owners.some((owner) => owner.userId === input.actorUserId)) {
      return { ok: false, reason: 'not-owner' } as const;
    }
    const [target] = await tx
      .select()
      .from(memberships)
      .where(eq(memberships.id, input.membershipId))
      .limit(1)
      .for('update');
    if (target === undefined) return { ok: false, reason: 'not-found' } as const;
    if (target.userId === input.actorUserId) return { ok: false, reason: 'own' } as const;

    const before = { role: target.role, status: target.status };
    const after: MembershipRow =
      'role' in input.change
        ? { ...target, role: input.change.role }
        : {
            ...target,
            status: input.change.status,
            disabledAt: input.change.status === 'disabled' ? now : null,
          };
    const changed = after.role !== before.role || after.status !== before.status;
    if (changed) {
      await tx
        .update(memberships)
        .set({ role: after.role, status: after.status, disabledAt: after.disabledAt })
        .where(eq(memberships.id, target.id));
      // A new role, or switched off: their sessions here end, so they sign in again (SES-2).
      // Switching on needs nothing: a switched-off member has no sessions.
      if (after.status === 'disabled' || after.role !== before.role) {
        await tx.delete(sessions).where(eq(sessions.userId, target.userId));
      }
    }
    return { ok: true, row: after, before, changed } as const;
  });
  if (!result.ok) return result;
  const [member] = await withPeople(db, [result.row]);
  if (member === undefined) throw new Error('a membership without its person');
  return { ok: true, member, before: result.before, changed: result.changed };
}

export type TwoFactorResetResult =
  | { ok: true; member: MemberInfo; sessionsEnded: number }
  | {
      ok: false;
      reason: 'not-found' | 'own' | 'not-owner' | 'two-factor-off';
    };

/**
 * Resets the lost 2FA of one member (SPEC-identity "T23: design"), as an active Owner of the company
 * with 2FA on (`actorUserId`): the key and backup codes go, 2FA is off, and every session of the
 * person ends, with any sign-in waiting for its code. They set it up again at their next sign-in.
 *
 * 2FA belongs to the account, and an account belongs to this one company (T23a: the database
 * refuses a second membership), so an Owner resets only their own company's people (the owner's
 * decision). The membership reads go through the company scope; the account is changed directly.
 */
export async function resetMemberTwoFactor(
  db: Database,
  companyId: string,
  input: { actorUserId: string; membershipId: string },
  now: Date,
): Promise<TwoFactorResetResult> {
  const result = await db.transaction(async (tx) => {
    const scope = forCompany(tx, companyId);
    // The same locks, in the same order, as changeMember: the active Owners, then the member.
    const owners = await scope
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(and(eq(memberships.role, 'owner'), eq(memberships.status, 'active')))
      .for('update');
    if (!owners.some((owner) => owner.userId === input.actorUserId)) {
      return { ok: false, reason: 'not-owner' } as const;
    }
    const [target] = await scope
      .select()
      .from(memberships)
      .where(eq(memberships.id, input.membershipId))
      .limit(1)
      .for('update');
    if (target === undefined) return { ok: false, reason: 'not-found' } as const;
    if (target.userId === input.actorUserId) return { ok: false, reason: 'own' } as const;

    // Two Owners resetting each other at once already take turns at the Owners' lock above, and
    // the second then finds their own 2FA gone, so only the first reset happens. Both people's rows
    // are locked too (in one order), so the person's row is changed after a locking read of it, as
    // MariaDB's snapshot check needs (a plain read first could fail the update below).
    const people = await tx
      .select({ id: users.id, twoFactorEnabled: users.twoFactorEnabled })
      .from(users)
      .where(inArray(users.id, [input.actorUserId, target.userId]))
      .orderBy(users.id)
      .for('update');
    const actor = people.find((person) => person.id === input.actorUserId);
    const person = people.find((candidate) => candidate.id === target.userId);
    if (actor?.twoFactorEnabled !== true) return { ok: false, reason: 'not-owner' } as const;
    if (person === undefined) return { ok: false, reason: 'not-found' } as const;

    if (!person.twoFactorEnabled) return { ok: false, reason: 'two-factor-off' } as const;

    await tx.delete(twoFactors).where(eq(twoFactors.userId, target.userId));
    await tx
      .update(users)
      .set({ twoFactorEnabled: false, updatedAt: now })
      .where(eq(users.id, target.userId));
    const [ended] = await tx.delete(sessions).where(eq(sessions.userId, target.userId));
    // A sign-in waiting for its code: Better Auth's step row, `2fa-<id>`, holds the person's ID.
    await tx
      .delete(verifications)
      .where(and(like(verifications.identifier, '2fa-%'), eq(verifications.value, target.userId)));
    return { ok: true, row: target, sessionsEnded: ended.affectedRows } as const;
  });
  if (!result.ok) return result;
  const [member] = await withPeople(db, [result.row]);
  if (member === undefined) throw new Error('a membership without its person');
  return { ok: true, member, sessionsEnded: result.sessionsEnded };
}
