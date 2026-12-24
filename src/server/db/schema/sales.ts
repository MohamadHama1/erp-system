// Quotes, invoices, their lines and the document counters (SPEC-sales §3, §5 to §7, §13, T42 to T45).
// - Encrypted (DB-3): `seller`, a sent quote's or issued invoice's copy of the company's details. A
//   Swedish sole trader's org. number is their personnummer, and an invoice has the bank accounts. It's
//   bound to the company, the column and the row (security/field-crypto.ts).
// - Not encrypted: the buyer's name and address, as in `customers`, because the list searches them,
//   and the amounts, because the reports will add them up (§13).
// - A draft holds only what someone typed. What it would print is worked out each time it's shown.
//   Sending or issuing fills in the copy (from `number` to `total`), and nothing changes it afterwards
//   (§8). For an issued invoice and its lines, triggers in migrations 0022 to 0024 refuse the change
//   too. Its PDF is written once, right after (§9). Only its payment can still change (§6), and that
//   isn't printed.
// - `keep_until` is the last day the app keeps a sent quote or an issued invoice (§11). Drafts are
//   kept until someone deletes them.
import {
  bigint,
  boolean,
  customType,
  date,
  datetime,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
  type AnyMySqlColumn,
} from 'drizzle-orm/mysql-core';
import type { RateTotal } from '../../../shared/jurisdiction/money.ts';
import {
  maxExemptReason,
  maxLineDescription,
  units,
  vatRateIds,
} from '../../../shared/sales/lines.ts';
import type { PrintedBuyer } from '../../../shared/sales/printed.ts';
import {
  documentLanguages,
  maxDocumentText,
  maxReference,
} from '../../../shared/sales/document.ts';
import { invoiceConfirmations, invoiceKinds } from '../../../shared/sales/invoice.ts';
import { quoteStatuses } from '../../../shared/sales/quote.ts';
import { customers } from './customers.ts';
import { companies, users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });
/** Whole öre or cents. */
const money = (name: string) => bigint(name, { mode: 'number' });
/** Something the server itself wrote, as JSON in a TEXT column. */
const jsonText = <T>(name: string) =>
  customType<{ data: T; driverData: string }>({
    dataType: () => 'text',
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => JSON.parse(value) as T,
  })(name);

/** What a line is on a quote and on an invoice alike. */
const lineColumns = () => ({
  /** Its place on the document, from 0. */
  position: int('position').notNull(),
  description: varchar('description', { length: maxLineDescription }).notNull(),
  /** In thousandths: 7.5 hours is 7500. */
  quantity: int('quantity').notNull(),
  unit: mysqlEnum('unit', units).notNull(),
  /** In öre or cents. Below zero for a discount. */
  unitPrice: int('unit_price').notNull(),
  /** Empty with the small-business exemption, or until someone picks one. */
  vatRate: mysqlEnum('vat_rate', vatRateIds),
  /** Why there's no VAT, for a line at the exempt rate. */
  exemptReason: varchar('exempt_reason', { length: maxExemptReason }),
  /** The rate the document went out with, and what the line came to. Empty until then. */
  basisPoints: int('basis_points'),
  net: money('net'),
});

/** The copy a document keeps of all it prints (§8): empty until it goes out, never changed after. */
const copyColumns = () => ({
  number: varchar('number', { length: 40 }),
  /** Encrypted: `PrintedSeller` (a quote) or `PrintedPayee` (an invoice) as JSON. */
  seller: text('seller'),
  buyerName: varchar('buyer_name', { length: 100 }),
  buyerAddress: jsonText<Omit<PrintedBuyer, 'name'>>('buyer_address'),
  notes: jsonText<string[]>('notes'),
  smallBusinessExempt: boolean('small_business_exempt'),
  vatPerRate: jsonText<RateTotal[]>('vat_per_rate'),
  net: money('net'),
  vat: money('vat'),
  total: money('total'),
  /**
   * Its PDF, made once from this copy: the file's random name under uploads/sales/<company>/, and the
   * SHA-256 of what's in it, in hex. Empty until it's made.
   */
  pdfFile: varchar('pdf_file', { length: 40 }),
  pdfSha256: varchar('pdf_sha256', { length: 64 }),
});

export const quotes = mysqlTable(
  'quotes',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** "Expired" isn't one: it's worked out when a quote is shown. */
    status: mysqlEnum('status', quoteStatuses).notNull(),
    /** Whom it's for. Emptied when they're deleted: an accepted quote stays (§12). */
    customerId: varchar('customer_id', { length: 36 }).references(() => customers.id, {
      onDelete: 'set null',
    }),
    /** The day it was sent, and until then the day it was started, by the company's own clock. */
    datedOn: date('dated_on', { mode: 'string' }).notNull(),
    validUntil: date('valid_until', { mode: 'string' }),
    reference: varchar('reference', { length: maxReference }),
    /** Printed under the lines. Plain text, with `\n` between lines. */
    text: varchar('text', { length: maxDocumentText }),
    language: mysqlEnum('language', documentLanguages).notNull(),
    ...copyColumns(),
    /** The day the customer's answer was entered. */
    answeredOn: date('answered_on', { mode: 'string' }),
    keepUntil: date('keep_until', { mode: 'string' }),
    /** Who created and sent it, from their sessions. Emptied when they're deleted. */
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    sentBy: varchar('sent_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull(),
    /** Every save moves it, so a save that started from an older version is noticed. */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    // The last guard against two quotes with one number. The counter below is the first.
    uniqueIndex('quotes_number_unique').on(table.companyId, table.number),
    // The list, newest first, and its status filter.
    index('quotes_company_idx').on(table.companyId, table.datedOn, table.createdAt),
    index('quotes_status_idx').on(table.companyId, table.status, table.datedOn),
  ],
);

export const quoteLines = mysqlTable(
  'quote_lines',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** They go with their quote. */
    quoteId: varchar('quote_id', { length: 36 })
      .notNull()
      .references(() => quotes.id, { onDelete: 'cascade' }),
    ...lineColumns(),
  },
  (table) => [
    uniqueIndex('quote_lines_position_unique').on(table.quoteId, table.position),
    index('quote_lines_company_idx').on(table.companyId),
  ],
);

/** Invoices (§5), and the ones that cancel them (§6). */
export const invoices = mysqlTable(
  'invoices',
  {
    /** A random UUID (TEN-1). */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    kind: mysqlEnum('kind', invoiceKinds).notNull().default('invoice'),
    /** Whom it's for. Emptied when they're deleted: an issued invoice stays (§12). */
    customerId: varchar('customer_id', { length: 36 }).references(() => customers.id, {
      onDelete: 'set null',
    }),
    /**
     * The quote it was made from. Unique, so a quote is never invoiced twice. Emptied when the invoice
     * is cancelled, which frees the quote.
     */
    quoteId: varchar('quote_id', { length: 36 }).references(() => quotes.id, {
      onDelete: 'set null',
    }),
    /**
     * For a cancellation: the invoice it cancels, whose lines and details it has with every amount
     * negated. Unique, so nothing is cancelled twice. Emptied when that one's time is over (§11).
     */
    cancelsInvoiceId: varchar('cancels_invoice_id', { length: 36 }).references(
      (): AnyMySqlColumn => invoices.id,
      { onDelete: 'set null' },
    ),
    /** What a cancellation prints of it, so it still names it after that. */
    cancelsNumber: varchar('cancels_number', { length: 40 }),
    cancelsDatedOn: date('cancels_dated_on', { mode: 'string' }),
    /** The day it was issued, and until then the day it was started, by the company's own clock. */
    datedOn: date('dated_on', { mode: 'string' }).notNull(),
    /** The first and the last day it was delivered or done. The last one decides the VAT rates. */
    supplyFrom: date('supply_from', { mode: 'string' }),
    supplyTo: date('supply_to', { mode: 'string' }),
    paymentTermsDays: int('payment_terms_days').notNull(),
    /** Empty for a draft and for a cancellation, and for nothing else. */
    dueOn: date('due_on', { mode: 'string' }),
    reference: varchar('reference', { length: maxReference }),
    /** Printed under the lines. Plain text, with `\n` between lines. */
    text: varchar('text', { length: maxDocumentText }),
    language: mysqlEnum('language', documentLanguages).notNull(),
    ...copyColumns(),
    /** What whoever issued it had to say yes to (§5, §10), if anything. */
    confirmed: mysqlEnum('confirmed', invoiceConfirmations),
    keepUntil: date('keep_until', { mode: 'string' }),
    /** The day all its money arrived, and for a cancellation the day it went back (§6). */
    paidOn: date('paid_on', { mode: 'string' }),
    repaidOn: date('repaid_on', { mode: 'string' }),
    /** When Owners and Managers were told it's overdue: once, whatever happens after. */
    overdueNotifiedAt: timestamp('overdue_notified_at'),
    /** Who created and issued it, from their sessions. Emptied when they're deleted. */
    createdBy: varchar('created_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    issuedBy: varchar('issued_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    /** Who entered `paid_on` or `repaid_on`. Emptied with it, and when they're deleted. */
    paidBy: varchar('paid_by', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at').notNull(),
    /** Every save moves it, so a save that started from an older version is noticed. */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    // The last guard against two invoices with one number. The counter below is the first.
    uniqueIndex('invoices_number_unique').on(table.companyId, table.number),
    uniqueIndex('invoices_quote_unique').on(table.quoteId),
    uniqueIndex('invoices_cancels_unique').on(table.cancelsInvoiceId),
    // The list, newest first, and its status filter, which goes by the due date.
    index('invoices_company_idx').on(table.companyId, table.datedOn, table.createdAt),
    index('invoices_due_idx').on(table.companyId, table.dueOn, table.datedOn),
  ],
);

export const invoiceLines = mysqlTable(
  'invoice_lines',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** They go with their invoice. */
    invoiceId: varchar('invoice_id', { length: 36 })
      .notNull()
      .references(() => invoices.id, { onDelete: 'cascade' }),
    ...lineColumns(),
  },
  (table) => [
    uniqueIndex('invoice_lines_position_unique').on(table.invoiceId, table.position),
    index('invoice_lines_company_idx').on(table.companyId),
  ],
);

/**
 * The last number given in each series (§7). It moves only in the transaction that sends or issues,
 * with the company's row locked, so a number is never skipped or given twice.
 */
export const documentCounters = mysqlTable(
  'document_counters',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    kind: mysqlEnum('kind', ['quote', 'invoice']).notNull(),
    /** 0 for a format without a year in it, whose counter never starts again. */
    year: int('year').notNull(),
    last: int('last').notNull(),
  },
  (table) => [
    uniqueIndex('document_counters_series_unique').on(table.companyId, table.kind, table.year),
  ],
);
