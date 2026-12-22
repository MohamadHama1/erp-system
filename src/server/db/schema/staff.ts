// Employee profiles (SPEC-staff §3, §9, T34): the work details the company keeps about a member, and
// nothing else (DB-5). Their name and email are the account's own, never copied here.
// - A member has no row until something is saved: the defaults stand in until then.
// - Kept until the person is deleted (§10). Where they were someone's manager, that link is emptied.
import {
  date,
  datetime,
  index,
  mysqlTable,
  smallint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { companies, users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

export const staffProfiles = mysqlTable(
  'staff_profiles',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** Whose profile it is. */
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    phone: varchar('phone', { length: 30 }),
    position: varchar('position', { length: 100 }),
    /** A day, YYYY-MM-DD, with no time zone to shift it. */
    startDate: date('start_date', { mode: 'string' }),
    /** Leave days a year, in half days. Empty means the country's minimum. */
    leaveHalfDays: smallint('leave_half_days'),
    /** Who approves their leave. Only counts while that person may be their manager (§3). */
    managerUserId: varchar('manager_user_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull(),
    /** Every save moves it, so a save that started from an older version is noticed. */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    // One profile per person: two first saves at once can't both make one.
    uniqueIndex('staff_profiles_person_unique').on(table.companyId, table.userId),
    // A Manager's team.
    index('staff_profiles_manager_idx').on(table.companyId, table.managerUserId),
  ],
);
