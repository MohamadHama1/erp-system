// Leave is deleted two years after the end of the leave year it ended in, whatever its type
// (SPEC-staff §10, T35). Its `delete_on` says when, so this doesn't open anything encrypted.
// The daily job (SPEC-privacy §10) runs across every company, so this is the one file of the module
// that reaches the database directly (eslint.config.js lists it): that way it only ever deletes rows
// past their day. A move to the other country goes through the company's own scope.
import { inArray, lte } from 'drizzle-orm';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import { leaveDeletedOn } from '../../../shared/staff/leave.ts';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { leaveRequests } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** Deletes every leave whose day has come, and says how many. */
export function deleteExpiredLeave(db: Database, now: Date): Promise<number> {
  const today = now.toISOString().slice(0, 10) as IsoDate;
  return deleteOldRows(db, leaveRequests, [leaveRequests.id], lte(leaveRequests.deleteOn, today));
}

/**
 * Keeps a company's leave as long as `country` says, when it moves there (SPEC-company §7): the two
 * countries' leave years end on different days.
 */
export async function keepLeaveAsIn(scope: CompanyScope, country: CountryCode): Promise<void> {
  const rows = await scope
    .select({ lastDay: leaveRequests.lastDay })
    .from(leaveRequests)
    .groupBy(leaveRequests.lastDay);
  const lastDaysBy = new Map<IsoDate, IsoDate[]>();
  for (const { lastDay } of rows) {
    const deleteOn = leaveDeletedOn(lastDay, country);
    lastDaysBy.set(deleteOn, [...(lastDaysBy.get(deleteOn) ?? []), lastDay]);
  }
  for (const [deleteOn, lastDays] of lastDaysBy) {
    await scope
      .update(leaveRequests)
      .set({ deleteOn })
      .where(inArray(leaveRequests.lastDay, lastDays));
  }
}
