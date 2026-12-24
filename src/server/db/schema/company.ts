// The company profile (SPEC-company §9.1, T27): one row per company (its own UUID, like every
// company-owned table, and a unique company_id), made the first time its
// settings page is saved. The name stays in `companies`. Both countries' fields share the table;
// the other country's columns stay empty.
// - Encrypted (DB-3, §9.2): the ID numbers (tax_number, vat_number) and bank accounts (bankgiro,
//   plusgiro, iban), as `v1:` + AES-256-GCM, bound to the company and the column
//   (security/field-crypto.ts). 255 characters holds the longest IBAN sealed.
// - Not encrypted: the BIC, the register details and managing directors (public, printed on every
//   business letter), the address and the switches. All are classified in COMPLIANCE.md.
// - `municipal_days` (T36) is the town-only holidays the company has switched on. It came later, so
//   it starts empty for the companies already there.
// - The logo's file lives under STORAGE_DIR/uploads (logo.ts); the row keeps its random name.
import { sql } from 'drizzle-orm';
import {
  boolean,
  customType,
  datetime,
  int,
  mysqlEnum,
  mysqlTable,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { legalForms } from '../../../shared/company/profile.ts';
import { germanStates } from '../../../shared/jurisdiction/holidays.ts';
import type { GermanState, HolidayId } from '../../../shared/jurisdiction/types.ts';
import { companies } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });
const sealed = (name: string) => varchar(name, { length: 255 });

/** The managing directors' names, already checked by the schema: a JSON list in a TEXT column. */
const namesText = customType<{ data: string[]; driverData: string }>({
  dataType: () => 'text',
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => JSON.parse(value) as string[],
});

/** Town-only holidays by their ID, already checked by the schema: a short JSON list. */
const holidayIds = customType<{ data: HolidayId[]; driverData: string }>({
  dataType: () => 'varchar(255)',
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (value) => JSON.parse(value) as HolidayId[],
});

export const logoTypes = ['png', 'jpeg'] as const;
export type LogoType = (typeof logoTypes)[number];

export const companyProfiles = mysqlTable(
  'company_profiles',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    street: varchar('street', { length: 100 }),
    street2: varchar('street2', { length: 100 }),
    postalCode: varchar('postal_code', { length: 10 }),
    city: varchar('city', { length: 60 }),
    paymentTermsDays: int('payment_terms_days').notNull(),
    privacyContact: varchar('privacy_contact', { length: 254 }),
    quoteNumbering: varchar('quote_numbering', { length: 30 }).notNull(),
    invoiceNumbering: varchar('invoice_numbering', { length: 30 }).notNull(),
    /** Organisationsnummer or Steuernummer: encrypted. */
    taxNumber: sealed('tax_number'),
    /** Momsregistreringsnummer or USt-IdNr.: encrypted. */
    vatNumber: sealed('vat_number'),
    smallBusinessExempt: boolean('small_business_exempt').notNull(),
    fSkatt: boolean('f_skatt').notNull(),
    /** Sweden: null until someone has answered (SPEC-sales §5). */
    aktiebolag: boolean('aktiebolag'),
    state: mysqlEnum('state', germanStates as [GermanState, ...GermanState[]]),
    municipalDays: holidayIds('municipal_days')
      .notNull()
      .default(sql`'[]'`),
    legalForm: mysqlEnum('legal_form', legalForms),
    seat: varchar('seat', { length: 60 }),
    registerCourt: varchar('register_court', { length: 100 }),
    registerNumber: varchar('register_number', { length: 40 }),
    directors: namesText('directors').notNull(),
    supervisoryChair: varchar('supervisory_chair', { length: 100 }),
    bankgiro: sealed('bankgiro'),
    plusgiro: sealed('plusgiro'),
    iban: sealed('iban'),
    bic: varchar('bic', { length: 11 }),
    /** The logo's random file name, its type and a hash of its bytes for the ETag. */
    logoFile: varchar('logo_file', { length: 64 }),
    logoType: mysqlEnum('logo_type', logoTypes),
    logoHash: varchar('logo_hash', { length: 64 }),
    createdAt: timestamp('created_at').notNull(),
    updatedAt: timestamp('updated_at').notNull(),
  },
  // One profile per company: two first saves at once can't both make one.
  (table) => [uniqueIndex('company_profiles_company_unique').on(table.companyId)],
);
