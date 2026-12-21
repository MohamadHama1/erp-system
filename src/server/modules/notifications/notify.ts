// How other modules notify people (SPEC-notifications §3). A module calls notify() with the company
// scope of its own transaction, so a notification exists only if the action happened, and the
// company comes from the scope, never from the request (TEN-1).
// - Only registered types, with params checked by the type's schema (IDs and enums, at most 1 KB).
// - Nobody hears about their own action, and only active members of the company hear at all.
// - An unread notification of the same type about the same item is grouped: its count goes up,
//   the latest actor and time replace the old ones, and it moves to the top.
// - At most 500 per person: past that, the oldest read ones go first, then the oldest unread.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  maxParamsBytes,
  notificationTypes,
  type NotificationParams,
  type NotificationType,
} from '../../../shared/notifications/types.ts';
import { memberships, notifications } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';

/** The most notifications one person keeps (§5). */
export const maxNotificationsPerPerson = 500;

export interface Notification<T extends NotificationType> {
  /** Active members of the scope's company. Anyone else is skipped. */
  recipients: readonly string[];
  type: T;
  /** What opening it leads to: an item of the type's subject kind. */
  subject: { kind: (typeof notificationTypes)[T]['subject']; id: string };
  /** Who did it, or null for the system (an overdue invoice). They're never told themselves. */
  actorUserId: string | null;
  params: NotificationParams<T>;
}

/** Sends `notification` inside the caller's transaction, through its company scope. */
export async function notify<T extends NotificationType>(
  scope: CompanyScope,
  notification: Notification<T>,
  now: Date,
): Promise<void> {
  const { type, subject, actorUserId } = notification;
  const definition = notificationTypes[type];
  const kind: string = subject.kind;
  if (kind !== definition.subject) {
    throw new Error(`notify(): ${type} is about a ${definition.subject}, not a ${kind}`);
  }
  // A bug in the calling module, never a user error: params come from our own code.
  const params = definition.params.parse(notification.params);
  if (Buffer.byteLength(JSON.stringify(params)) > maxParamsBytes) {
    throw new Error(`notify(): ${type}'s params are over ${maxParamsBytes} bytes`);
  }

  const wanted = [...new Set(notification.recipients)].filter((id) => id !== actorUserId);
  if (wanted.length === 0) return;
  const active = await scope
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(and(inArray(memberships.userId, wanted), eq(memberships.status, 'active')));

  for (const { userId } of active) {
    const [open] = await scope
      .select({ id: notifications.id })
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, userId),
          isNull(notifications.readAt),
          eq(notifications.type, type),
          eq(notifications.subjectKind, subject.kind),
          eq(notifications.subjectId, subject.id),
        ),
      )
      .limit(1)
      .for('update');
    if (open !== undefined) {
      await scope
        .update(notifications)
        .set({ count: sql`${notifications.count} + 1`, actorUserId, params, updatedAt: now })
        .where(eq(notifications.id, open.id));
      continue;
    }
    await scope.insert(notifications).values({
      id: randomUUID(),
      userId,
      type,
      subjectKind: subject.kind,
      subjectId: subject.id,
      actorUserId,
      count: 1,
      params,
      createdAt: now,
      updatedAt: now,
      readAt: null,
    });
    await keepWithinCap(scope, userId);
  }
}

/** Deletes a person's oldest notifications past the cap: read ones first (§5). */
async function keepWithinCap(scope: CompanyScope, userId: string): Promise<void> {
  const mine = eq(notifications.userId, userId);
  const over = (await scope.count(notifications, mine)) - maxNotificationsPerPerson;
  if (over <= 0) return;
  const oldest = await scope
    .select({ id: notifications.id })
    .from(notifications)
    .where(mine)
    // Read ones (read_at set) before unread ones, then the oldest first.
    .orderBy(sql`${notifications.readAt} is null`, asc(notifications.updatedAt))
    .limit(over);
  await scope.delete(notifications).where(
    inArray(
      notifications.id,
      oldest.map((row) => row.id),
    ),
  );
}
