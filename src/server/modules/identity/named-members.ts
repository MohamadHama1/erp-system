// Who works at the company, for pages where everyone may see everyone: the calendar (SPEC-calendar §4,
// T47) and who paid an expense (SPEC-finance §3, T50). By their membership's ID, with their name and
// whether they're still active, and no email, phone number or role.
import { memberships } from '../../db/schema/index.ts';
import type { CompanyScope } from './scope.ts';

/** Names of the company's members, from identity. */
export type Names = (
  scope: CompanyScope,
  userIds: readonly string[],
) => Promise<ReadonlyMap<string, string>>;

export interface NamedMember {
  /** Their membership's ID. */
  id: string;
  name: string;
  /** False once their account is switched off: they stay on what they had. */
  active: boolean;
}

/** Every member by their account's ID, those switched off too. */
export async function readMembers(
  scope: CompanyScope,
  names: Names,
): Promise<ReadonlyMap<string, NamedMember>> {
  const rows = await scope
    .select({ id: memberships.id, userId: memberships.userId, status: memberships.status })
    .from(memberships);
  const nameOf = await names(
    scope,
    rows.map((row) => row.userId),
  );
  return new Map(
    rows.flatMap(({ id, userId, status }) => {
      const name = nameOf.get(userId);
      // Someone deleted a moment ago has no name.
      return name === undefined ? [] : [[userId, { id, name, active: status === 'active' }]];
    }),
  );
}
