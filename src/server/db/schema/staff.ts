// Employee profiles (SPEC-staff §3, §9, T34): the work details the company keeps about a member, and
// nothing else (DB-5). Their name and email are the account's own, never copied here.
// - A member has no row until something is saved: the defaults stand in until then.
// - Kept until the person is deleted (§10). Where they were someone's manager, that link is emptied.
//
// Leave requests and sick leave (§4, §5, §9, T35). That someone was ill is health data, so the type
// of every leave is encrypted, with the comment and the note (DB-3), each tied to its row.
// - The dates aren't encrypted: the overlap check, the team's list and the calendar need them. The
//   impact assessment in COMPLIANCE.md §6 accepts that.
// - There's no column for a reason, a diagnosis or a certificate, and there never will be (§15).
import {
  date,
  datetime,
  index,
  mysqlEnum,
  mysqlTable,
  smallint,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { dayParts } from '../../../shared/staff/day-count.ts';
import { leaveStatuses } from '../../../shared/staff/leave.ts';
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

/** A calendar day, YYYY-MM-DD, with no time zone to shift it. */
const day = (name: string) => date(name, { mode: 'string' }).$type<IsoDate>();

export const leaveRequests = mysqlTable(
  'leave_requests',
  {
    /** A random UUID (TEN-1), and part of what the encrypted columns are tied to. */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** Whose leave it is. It goes with their account. */
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** Encrypted: one letter for each type, so every ciphertext is as long as the next. */
    type: varchar('type', { length: 64 }).notNull(),
    firstDay: day('first_day').notNull(),
    /** `afternoon` when it starts at midday. */
    firstPart: mysqlEnum('first_part', dayParts).notNull(),
    lastDay: day('last_day').notNull(),
    /** `morning` when it ends at midday. */
    lastPart: mysqlEnum('last_part', dayParts).notNull(),
    /** Encrypted: people write private things here. */
    comment: text('comment'),
    /** Encrypted. Only a rejection has one. */
    decisionNote: text('decision_note'),
    /** Sick leave and an Owner's own leave start as approved. */
    status: mysqlEnum('status', leaveStatuses).notNull(),
    /** Who last decided it, cancelled it or moved its last day. Emptied when they're deleted. */
    decidedBy: varchar('decided_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    /** Stays when `decided_by` is emptied, so the page can still say "A former member". */
    decidedAt: timestamp('decided_at'),
    /** The first day it's no longer kept: two years after its leave year, whatever its type (§10). */
    deleteOn: day('delete_on').notNull(),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    // A person's own leave, and the overlap check.
    index('leave_requests_person_idx').on(table.companyId, table.userId, table.firstDay),
    // What waits for a decision, and who is away.
    index('leave_requests_status_idx').on(table.companyId, table.status, table.firstDay),
    // The daily job (§10).
    index('leave_requests_delete_on_idx').on(table.deleteOn),
  ],
);

/**
 * What an Owner added to a person's leave for one leave year, or took off it (§7, §9, T36), such as
 * days saved from the year before. No row is the same as nothing. Kept until the person is deleted.
 */
export const leaveAdjustments = mysqlTable(
  'leave_adjustments',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** Whose leave it changes. */
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** The leave year's first day, by the country's rules when it was saved. */
    yearStart: day('year_start').notNull(),
    /** From −120 to 120. */
    halfDays: smallint('half_days').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  // One for each person and leave year, and what a balance is read by.
  (table) => [
    uniqueIndex('leave_adjustments_person_year_unique').on(
      table.companyId,
      table.userId,
      table.yearStart,
    ),
  ],
);
