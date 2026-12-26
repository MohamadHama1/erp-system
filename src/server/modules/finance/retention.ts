// Expenses are deleted once their time is over (SPEC-finance §10, T50): approved and cancelled ones after
// what the law asks for, rejected ones a year after the decision. Their `keep_until` is the last day
// they stay. One that waits has none: it stays until someone decides or deletes it.
// The daily job (SPEC-privacy §10) runs across every company, so this file reaches the database directly
// (eslint.config.js lists it): that way it only ever deletes rows past their day. Their receipts go in
// the job's last step, which deletes the files that nothing points to any more.
import { lt } from 'drizzle-orm';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { expenses } from '../../db/schema/index.ts';

/** Deletes every expense whose last day has passed, and says how many. */
export function deleteExpiredExpenses(db: Database, now: Date): Promise<number> {
  const today = now.toISOString().slice(0, 10) as IsoDate;
  return deleteOldRows(db, expenses, [expenses.id], lt(expenses.keepUntil, today));
}
