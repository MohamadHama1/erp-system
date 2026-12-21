// Notifications are kept 90 days after their last update, read or not (SPEC-notifications §5).
// This runs across every company, so it's the one file of the module that reaches the database
// directly (eslint.config.js lists it): it only ever deletes rows past their time. Until the daily
// retention job comes (T30), identity's clean-up calls it.
import { lt } from 'drizzle-orm';
import type { Database } from '../../db/client.ts';
import { notifications } from '../../db/schema/index.ts';

export const notificationRetentionMs = 90 * 24 * 60 * 60_000;

/** Deletes every notification last updated more than 90 days before `now`. */
export async function deleteExpiredNotifications(db: Database, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - notificationRetentionMs);
  await db.delete(notifications).where(lt(notifications.updatedAt, cutoff));
}
