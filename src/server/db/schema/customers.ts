// Customers, their tags (SPEC-customers §8, T32) and notes about them (T33).
// - `vat_id` is encrypted (DB-3): a Swedish sole trader's holds their personnummer. It's bound to
//   the company, the column and the row (security/field-crypto.ts), so two customers' values can't
//   be swapped. The rest is contact details, classified in COMPLIANCE.md.
// - Kept until the company deletes the customer through `privacy`. Archiving only sets
//   `archived_at`.
// - A note outlives its author: deleting their account empties `author_user_id`, and the note shows
//   "A former member" (§6).
import {
  customType,
  datetime,
  index,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { customerKinds, maxTagLength } from '../../../shared/customers/customer.ts';
import { maxNoteLength } from '../../../shared/customers/note.ts';
import { companies, users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });

/**
 * A tag's key (`tagKey` in shared/customers), compared byte by byte: the database's own rules would
 * also ignore accents, which make a different word. A small letter can take three characters.
 */
const exactText = customType<{ data: string; driverData: string }>({
  dataType: () => `varchar(${maxTagLength * 3}) character set utf8mb4 collate utf8mb4_bin`,
});

export const customers = mysqlTable(
  'customers',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    kind: mysqlEnum('kind', customerKinds).notNull(),
    name: varchar('name', { length: 100 }).notNull(),
    /** Companies only, like the VAT ID. */
    contactPerson: varchar('contact_person', { length: 100 }),
    email: varchar('email', { length: 254 }),
    phone: varchar('phone', { length: 30 }),
    street: varchar('street', { length: 100 }),
    street2: varchar('street2', { length: 100 }),
    postalCode: varchar('postal_code', { length: 12 }),
    city: varchar('city', { length: 60 }),
    /** ISO 3166-1, two letters. */
    country: varchar('country', { length: 2 }).notNull(),
    /** Encrypted. */
    vatId: varchar('vat_id', { length: 255 }),
    archivedAt: timestamp('archived_at'),
    createdAt: timestamp('created_at').notNull(),
    /** Every save moves it, so a save that started from an older version is noticed (§3). */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [index('customers_company_idx').on(table.companyId, table.archivedAt)],
);

export const customerTags = mysqlTable(
  'customer_tags',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    customerId: varchar('customer_id', { length: 36 })
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    /** As it's shown. */
    tag: varchar('tag', { length: maxTagLength }).notNull(),
    /** What makes it the same tag as another: "VIP" and "vip" are both `vip` (§4). */
    tagKey: exactText('tag_key').notNull(),
  },
  (table) => [
    uniqueIndex('customer_tags_customer_unique').on(table.customerId, table.tagKey),
    // The tag filter and the company's tag list.
    index('customer_tags_company_idx').on(table.companyId, table.tagKey),
  ],
);

export const customerNotes = mysqlTable(
  'customer_notes',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    customerId: varchar('customer_id', { length: 36 })
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    /** Who wrote it, from their session. Empty once their account is deleted. */
    authorUserId: varchar('author_user_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    /** Plain text, with `\n` between lines. */
    body: varchar('body', { length: maxNoteLength }).notNull(),
    createdAt: timestamp('created_at').notNull(),
    /** When the author last changed the text. */
    editedAt: timestamp('edited_at'),
  },
  (table) => [
    // A customer's notes, in the page's own order.
    index('customer_notes_customer_idx').on(table.customerId, table.createdAt, table.id),
    // A member's notes, for their export and deletion.
    index('customer_notes_company_idx').on(table.companyId, table.authorUserId),
  ],
);
