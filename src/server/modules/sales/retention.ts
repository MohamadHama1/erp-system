// Quotes and invoices are deleted once the time the law asks for is over (SPEC-sales §11, T43). Their
// `keep_until` is the last day they stay, worked out when they went out. Drafts have none: they stay
// until someone deletes them.
// The daily job (SPEC-privacy §10) runs across every company, so this is the one file of the module
// that reaches the database directly (eslint.config.js lists it): it only ever deletes whole documents
// past their day, which the lock on issued invoices lets through (migration 0022).
import { lt } from 'drizzle-orm';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { invoices, quotes } from '../../db/schema/index.ts';

/** Deletes every quote and invoice whose last day has passed, with its lines, and says how many. */
export async function deleteExpiredDocuments(db: Database, now: Date): Promise<number> {
  const today = now.toISOString().slice(0, 10);
  return (
    (await deleteOldRows(db, invoices, [invoices.id], lt(invoices.keepUntil, today))) +
    (await deleteOldRows(db, quotes, [quotes.id], lt(quotes.keepUntil, today)))
  );
}
