// Where each Owner signs in from (SPEC-identity "T24: design", part 3), so a sign-in on a new device
// or from a new country can alert them (LOG-3). Owners only, and kept per person like their 2FA: an
// account belongs to one company (T23a), so neither table has company_id (COMPLIANCE.md §2).
// - A device is known by the SHA-256 hash of its random cookie, never the cookie itself.
// - Unused rows go after 400 days, and a person's rows when they stop being an Owner.
import { char, datetime, index, mysqlTable, uniqueIndex, varchar } from 'drizzle-orm/mysql-core';
import { users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

export const knownDevices = mysqlTable(
  'known_devices',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** SHA-256 of the device cookie, as hex. */
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    createdAt: timestamp('created_at').notNull(),
    lastSeenAt: timestamp('last_seen_at').notNull(),
  },
  (table) => [
    uniqueIndex('known_devices_user_token_unique').on(table.userId, table.tokenHash),
    index('known_devices_last_seen_idx').on(table.lastSeenAt),
  ],
);

export const ownerCountries = mysqlTable(
  'owner_countries',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    userId: varchar('user_id', { length: 36 })
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** ISO 3166-1 alpha-2, from DB-IP's data. */
    country: char('country', { length: 2 }).notNull(),
    createdAt: timestamp('created_at').notNull(),
    lastSeenAt: timestamp('last_seen_at').notNull(),
  },
  (table) => [
    uniqueIndex('owner_countries_user_country_unique').on(table.userId, table.country),
    index('owner_countries_last_seen_idx').on(table.lastSeenAt),
  ],
);
