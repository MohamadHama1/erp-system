// In-app notifications (SPEC-notifications §5, T26). A row stores IDs and enums, never copied text:
// labels come from the item's own module each time the list is shown (§4), so deleting a person or
// a record needs no clean-up here, and nothing goes stale.
// - Kept 90 days after the last update, read or not, then deleted (§5). Until the retention job
//   comes (T30), identity's clean-up runs it.
// - At most 500 per person: past that, the oldest read ones go first (notify.ts).
// - `actor_user_id` has no foreign key: a deleted person's notifications to others stay, and show
//   them as "A former member".
import { customType, datetime, index, int, mysqlTable, varchar } from 'drizzle-orm/mysql-core';
import { companies, users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

/** The params, already checked by the type's schema: JSON in a TEXT column, at most 1 KB. */
const paramsText = customType<{ data: Record<string, string | number>; driverData: string }>({
  dataType: () => 'text',
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => JSON.parse(value) as Record<string, string | number>,
});

export const notifications = mysqlTable(
  'notifications',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** The recipient. Their notifications go with their account. */
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** A registered type (shared/notifications/types.ts). */
    type: varchar('type', { length: 64 }).notNull(),
    subjectKind: varchar('subject_kind', { length: 32 }).notNull(),
    subjectId: varchar('subject_id', { length: 36 }).notNull(),
    /** Who did it, or empty for the system. */
    actorUserId: varchar('actor_user_id', { length: 36 }),
    /** How many times it was grouped (§3). */
    count: int('count').notNull().default(1),
    params: paramsText('params').notNull(),
    createdAt: timestamp('created_at').notNull(),
    /** When it last arrived or was grouped: the list's order, and the 90 days count from it. */
    updatedAt: timestamp('updated_at').notNull(),
    readAt: timestamp('read_at'),
  },
  (table) => [
    // The count, the list and the grouping lookup all start from the person's own rows.
    index('notifications_recipient_idx').on(
      table.companyId,
      table.userId,
      table.readAt,
      table.updatedAt,
    ),
    index('notifications_updated_at_idx').on(table.updatedAt),
  ],
);
