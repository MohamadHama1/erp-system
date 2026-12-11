// The company's members (SPEC-identity §9, "T21: design and threat model"): the list, changing a
// role, and switching an account off and on. Only an active Owner may change anyone (ADM-3), never
// their own membership. The person acting is checked again under a lock on the company's Owner
// rows, so two Owners demoting each other at once can't leave the company without one: another
// active Owner (the one acting) always remains. A change of role, or switching off, ends that
// person's sessions in this company (SES-2).
import { and, eq, inArray } from 'drizzle-orm';
import type { MemberInfo, MemberStatus } from '../../../shared/identity/members.ts';
import type { Database } from '../../db/client.ts';
import { memberships, sessions, users, type Role } from '../../db/schema/index.ts';
import type { CompanyScope } from './scope.ts';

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
