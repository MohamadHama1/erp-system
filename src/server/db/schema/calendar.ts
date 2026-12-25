// Appointments and who is on them (SPEC-calendar §3, §10, T47).
// - Not encrypted: titles, places and notes are internal text, like tasks and the notes on
//   customers. The form asks people to leave health and other private details out.
// - Kept until two years after they end (§9). An appointment goes with its customer, and with the
//   last person on it: without them it would still say who it was, or be nobody's.
import { datetime, index, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import {
  maxNotesLength,
  maxPlaceLength,
  maxTitleLength,
} from '../../../shared/calendar/appointment.ts';
import { customers } from './customers.ts';
import { companies, users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

export const appointments = mysqlTable(
  'appointments',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    title: varchar('title', { length: maxTitleLength }).notNull(),
    /** Moments, in UTC. The company's time zone shows them (§5). */
    startsAt: timestamp('starts_at').notNull(),
    endsAt: timestamp('ends_at').notNull(),
    /** With whom. A deletion of theirs that forgot their appointments would fail on this. */
    customerId: varchar('customer_id', { length: 36 }).references(() => customers.id),
    place: varchar('place', { length: maxPlaceLength }),
    /** Plain text, with `\n` between lines. */
    notes: varchar('notes', { length: maxNotesLength }),
    /** Who made and last changed it, from their sessions. Emptied when they're deleted. */
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedBy: varchar('updated_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull(),
    /** Every save moves it, so a save that started from an older version is noticed. */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    // What's on in a week, from the longest appointment's length before it.
    index('appointments_company_idx').on(table.companyId, table.startsAt),
    // The nightly deletion of what ended two years ago.
    index('appointments_end_idx').on(table.endsAt),
  ],
);

export const appointmentPeople = mysqlTable(
  'appointment_people',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    appointmentId: varchar('appointment_id', { length: 36 })
      .notNull()
      .references(() => appointments.id, { onDelete: 'cascade' }),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id),
  },
  (table) => [
    uniqueIndex('appointment_people_person_unique').on(table.appointmentId, table.userId),
    // A person's appointments: their week, whether they're free, and their export and deletion.
    index('appointment_people_company_idx').on(table.companyId, table.userId),
  ],
);
