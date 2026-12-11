// The security log (LOG-1…4, SPEC-identity §11 and "T24: design"). Every security event is stored
// here as well as in the app log, because Hostinger's app log is wiped by every deploy.
// - Append-only: triggers in migration 0007 refuse every update, and every delete of an event
//   younger than 90 days, whichever database user asks (the owner's decision, 2026-12-11).
// - No foreign keys: an event outlives the company, person or session it names, and InnoDB's
//   cascading deletes skip triggers, so a cascade would get round the lock.
// - `company_id` is empty for events before sign-in. Owners read only their company's events,
//   through the company scope (TEN-1).
import { customType, datetime, index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';

/** An event's details: only allowlisted keys, with text cut short (LOG-2, security/events.ts). */
export type StoredDetails = Record<string, string | number>;

/** JSON in a TEXT column: MariaDB's JSON type comes back as a string, so it's parsed here. */
const detailsText = customType<{ data: StoredDetails; driverData: string }>({
  dataType: () => 'text',
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => JSON.parse(value) as StoredDetails,
});

export const securityEvents = mysqlTable(
  'security_events',
  {
    /**
     * A random UUID, like every ID (TEN-1). A counter would let an Owner tell how busy other
     * companies are. Events are ordered by `created_at`, then `id`.
     */
    id: varchar('id', { length: 36 }).primaryKey(),
    /** UTC (LOG-1). */
    createdAt: datetime('created_at', { mode: 'date', fsp: 3 }).notNull(),
    event: varchar('event', { length: 64 }).notNull(),
    outcome: varchar('outcome', { length: 16 }).notNull(),
    /** Empty before sign-in, when no company is known yet. */
    companyId: varchar('company_id', { length: 36 }),
    /** Who acted, when known. */
    userId: varchar('user_id', { length: 36 }),
    /** Whom the event was about, such as the member whose role changed. */
    targetUserId: varchar('target_user_id', { length: 36 }),
    ip: varchar('ip', { length: 45 }).notNull(),
    userAgent: varchar('user_agent', { length: 200 }).notNull(),
    requestId: varchar('request_id', { length: 36 }).notNull(),
    method: varchar('method', { length: 10 }).notNull(),
    /** Without the query string (LOG-2). */
    path: varchar('path', { length: 200 }).notNull(),
    details: detailsText('details').notNull(),
  },
  (table) => [
    index('security_events_company_idx').on(table.companyId, table.createdAt),
    index('security_events_company_user_idx').on(table.companyId, table.userId, table.createdAt),
    index('security_events_company_target_idx').on(
      table.companyId,
      table.targetUserId,
      table.createdAt,
    ),
    index('security_events_company_event_idx').on(table.companyId, table.event, table.createdAt),
    index('security_events_created_at_idx').on(table.createdAt),
  ],
);
