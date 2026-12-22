// Leave is deleted two years after the end of the leave year it ended in, whatever its type
// (SPEC-staff §10, T35). Its `delete_on` says when, so this doesn't open anything encrypted.
// It runs across every company, so it's the one file of the module that reaches the database
// directly (eslint.config.js lists it): it only ever deletes rows past their day. The daily job
// (SPEC-privacy §10) runs it.
import { lte } from 'drizzle-orm';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { leaveRequests } from '../../db/schema/index.ts';

/** Deletes every leave whose day has come, and says how many. */
export function deleteExpiredLeave(db: Database, now: Date): Promise<number> {
  const today = now.toISOString().slice(0, 10) as IsoDate;
  return deleteOldRows(db, leaveRequests, [leaveRequests.id], lte(leaveRequests.deleteOn, today));
}
