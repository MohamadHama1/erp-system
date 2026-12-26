// Expenses and their receipts (SPEC-finance §11, T50).
// - Not encrypted: suppliers and what it was for are internal text, and the list searches them. The
//   form asks people to leave private details out. The receipts are (§7): they're files on the disk,
//   tied to their row, and the row has their name, their size and their checksum.
// - An approved expense never changes (§4). Its receipt can only be added while it has none.
// - Approved and cancelled ones stay when their people are deleted, because the law asks for them.
import {
  char,
  date,
  datetime,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  varchar,
} from 'drizzle-orm/mysql-core';
import {
  expenseStatuses,
  maxDescriptionLength,
  maxReasonLength,
  maxSupplierLength,
  payers,
  receiptTypes,
} from '../../../shared/finance/expense.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { companies, users } from './identity.ts';

const timestamp = (name: string) => datetime(name, { mode: 'date', fsp: 3 });
/** A calendar day, YYYY-MM-DD, with no time zone to shift it. */
const day = (name: string) => date(name, { mode: 'string' }).$type<IsoDate>();
/** Someone, from their session. Emptied when they're deleted. */
const person = (name: string) =>
  varchar(name, { length: 36 }).references(() => users.id, { onDelete: 'set null' });

export const expenses = mysqlTable(
  'expenses',
  {
    /** A random UUID (TEN-1), and part of what the receipt's file is tied to. */
    id: varchar('id', { length: 36 }).primaryKey(),
    companyId: varchar('company_id', { length: 36 })
      .notNull()
      .references(() => companies.id),
    /** The day it was paid. */
    spentOn: day('spent_on').notNull(),
    supplier: varchar('supplier', { length: maxSupplierLength }).notNull(),
    /** What it was for. Plain text, with `\n` between lines. */
    description: varchar('description', { length: maxDescriptionLength }).notNull(),
    /** What was paid, VAT included, in öre or cents. */
    amount: int('amount').notNull(),
    /** In basis points, and the VAT inside the amount (§6). Both null for "No VAT to deduct". */
    vatRate: int('vat_rate'),
    vatAmount: int('vat_amount'),
    /** The company, or a person who gets it back. It still says a person once theirs is emptied. */
    paidBy: mysqlEnum('paid_by', payers).notNull(),
    paidByUserId: person('paid_by_user_id'),
    status: mysqlEnum('status', expenseStatuses).notNull(),
    /** The note with a rejection, or why it was cancelled. */
    reason: varchar('reason', { length: maxReasonLength }),
    createdBy: person('created_by'),
    /** Who approved or rejected it. The time stays when the person goes. */
    decidedBy: person('decided_by'),
    decidedAt: timestamp('decided_at'),
    cancelledBy: person('cancelled_by'),
    cancelledAt: timestamp('cancelled_at'),
    /** The day the money went back to whoever paid, and who entered it (§5). */
    repaidOn: day('repaid_on'),
    repaidBy: person('repaid_by'),
    /** Its encrypted file under `uploads/finance/<company>/`, by its random name. */
    receiptFile: varchar('receipt_file', { length: 40 }),
    receiptType: mysqlEnum('receipt_type', receiptTypes),
    /** Of the receipt itself, before it's encrypted. */
    receiptBytes: int('receipt_bytes'),
    receiptSha256: char('receipt_sha256', { length: 64 }),
    receiptAddedBy: person('receipt_added_by'),
    receiptAddedAt: timestamp('receipt_added_at'),
    /** The last day it's kept (§10). Null while it waits: it stays until someone decides. */
    keepUntil: day('keep_until'),
    createdAt: timestamp('created_at').notNull(),
    /** Every change moves it, so one that started from an older version is noticed. */
    updatedAt: timestamp('updated_at').notNull(),
  },
  (table) => [
    // The list, newest first, and a month's.
    index('expenses_company_idx').on(table.companyId, table.spentOn),
    // What waits, and what's to pay back.
    index('expenses_status_idx').on(table.companyId, table.status, table.spentOn),
    // The nightly deletion.
    index('expenses_keep_until_idx').on(table.keepUntil),
  ],
);
