// The notes in a customer's history (SPEC-insights §6, T55): the beginning of each, and who wrote it.
import { and, desc, eq } from 'drizzle-orm';
import { dayOf } from '../../../shared/calendar/period.ts';
import { beginningOf, type MomentStart, type Placed } from '../../../shared/insights/history.ts';
import { clockIn } from '../../../shared/time-zone.ts';
import { olderThan } from '../../db/older.ts';
import { customerNotes, customers } from '../../db/schema/index.ts';
import type { Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** Whether the company has this customer, an archived one too. */
export const isCustomer = async (scope: CompanyScope, id: string): Promise<boolean> =>
  (await scope.count(customers, eq(customers.id, id))) > 0;

export async function noteEntries(
  scope: CompanyScope,
  customerId: string,
  names: Names,
  { start, most, timeZone }: { start: MomentStart; most: number; timeZone: string },
): Promise<Placed[]> {
  const rows = await scope
    .select()
    .from(customerNotes)
    .where(
      and(
        eq(customerNotes.customerId, customerId),
        olderThan(customerNotes.createdAt, customerNotes.id, start),
      ),
    )
    .orderBy(desc(customerNotes.createdAt), desc(customerNotes.id))
    .limit(most);
  const authors = new Set(rows.flatMap(({ authorUserId }) => authorUserId ?? []));
  const nameOf = await names(scope, [...authors]);
  return rows.map(({ id, body, authorUserId, createdAt }) => {
    const at = clockIn(timeZone, createdAt);
    return {
      place: { day: dayOf(at), timed: true, at: createdAt.getTime(), id },
      entry: {
        kind: 'note',
        id,
        at,
        text: beginningOf(body),
        author: nameOf.get(authorUserId ?? '') ?? null,
      },
    };
  });
}
