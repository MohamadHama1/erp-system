// Who works at the company, as the calendar names them (SPEC-calendar §4, T47): by their membership's
// ID, with their name and whether they're still active. Everyone sees everyone here, and no email,
// phone number or role.
import type { CalendarPerson } from '../../../shared/calendar/appointment.ts';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { memberships } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Asker } from '../staff/reach.ts';

/** Who is looking, and where their company is: its clock is the calendar's. */
export interface Viewer extends Asker {
  readonly country: CountryCode;
}

/** Names of the company's members, from identity. */
export type Names = (
  scope: CompanyScope,
  userIds: readonly string[],
) => Promise<ReadonlyMap<string, string>>;

/** Every member by their account's ID, those switched off too: they're on what they had. */
export async function readMembers(
  scope: CompanyScope,
  names: Names,
): Promise<ReadonlyMap<string, CalendarPerson>> {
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
