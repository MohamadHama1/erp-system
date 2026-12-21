// Notifications are kept 90 days after their last update, read or not (SPEC-notifications §5).
// This runs across every company, so it's the one file of the module that reaches the database
// directly (eslint.config.js lists it): it only ever deletes rows past their time. The daily job
// (T30, SPEC-privacy §10) runs it.
import { lt } from 'drizzle-orm';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { notifications } from '../../db/schema/index.ts';

export const notificationRetentionMs = 90 * 24 * 60 * 60_000;

/** Deletes every notification last updated more than 90 days before `now`, and says how many. */
export function deleteExpiredNotifications(db: Database, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - notificationRetentionMs);
  return deleteOldRows(db, notifications, [notifications.id], lt(notifications.updatedAt, cutoff));
}
