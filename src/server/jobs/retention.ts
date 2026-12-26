// The daily job's retention steps (SPEC-privacy §10, DB-5, LOG-4), after the backup. Each module
// keeps its own deletions; this lists them in order. Each step deletes in batches, says how many
// rows or files went, and the job goes on to the next step if one fails.
import { readdir, rm, rmdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isNotNull, lte, sql } from 'drizzle-orm';
import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import { deleteOldRows } from '../db/batches.ts';
import type { Database } from '../db/client.ts';
import {
  companies,
  companyProfiles,
  expenses,
  invoices,
  quotes,
  retiredWorkspaces,
} from '../db/schema/index.ts';
import type { UploadFolder } from '../files/company-files.ts';
import { deleteExpiredAppointments } from '../modules/calendar/retention.ts';
import { deleteExpiredExpenses } from '../modules/finance/retention.ts';
import { identityRetention } from '../modules/identity/retention.ts';
import { deleteExpiredNotifications } from '../modules/notifications/retention.ts';
import { deleteExpiredDocuments } from '../modules/sales/retention.ts';
import { deleteExpiredLeave } from '../modules/staff/retention.ts';
import { deleteExpiredCounters } from '../security/rate-limit.ts';
import { deleteExpiredSecurityEvents } from '../security/security-log.ts';
import { deleteOldBackups } from './backup.ts';

export interface JobStep {
  readonly name: string;
  run(now: Date): Promise<number>;
}

/** An upload nothing points to is deleted once it's this old: one still being saved is younger. */
export const orphanGraceMs = 24 * 60 * 60_000;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The files each folder's rows point to: `<company id>/<file>`. A row deleted by its date, a step
 * earlier the same night, leaves its file to this one.
 */
const pointedTo: Record<UploadFolder, (db: Database) => Promise<string[]>> = {
  company: (db) => filesIn(db, companyProfiles, companyProfiles.logoFile),
  sales: async (db) => [
    ...(await filesIn(db, quotes, quotes.pdfFile)),
    ...(await filesIn(db, invoices, invoices.pdfFile)),
  ],
  finance: (db) => filesIn(db, expenses, expenses.receiptFile),
};
async function filesIn(
  db: Database,
  table: typeof companyProfiles | typeof quotes | typeof invoices | typeof expenses,
  file: AnyMySqlColumn,
): Promise<string[]> {
  const path = sql<string>`concat(${table.companyId}, '/', ${file})`;
  return (await db.select({ path }).from(table).where(isNotNull(file))).map((row) => row.path);
}

/**
 * Deletes files under uploads/<company, sales or finance>/<company id>/ that no row points to, once they are
 * over 24 hours old, and the folders of companies that no longer exist once they're empty. Only that
 * layout is touched: anything else under uploads is left alone.
 */
export async function deleteOrphanUploads(
  db: Database,
  storageDir: string,
  now: Date,
): Promise<number> {
  let deleted = 0;
  for (const folder of ['company', 'sales', 'finance'] as const) {
    deleted += await deleteOrphansIn(folder, { db, storageDir, now });
  }
  return deleted;
}

async function deleteOrphansIn(
  uploads: UploadFolder,
  { db, storageDir, now }: { db: Database; storageDir: string; now: Date },
): Promise<number> {
  const root = join(storageDir, 'uploads', uploads);
  const entries = await readdir(root, { withFileTypes: true }).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  });
  const folders = entries
    .filter((entry) => entry.isDirectory() && uuid.test(entry.name))
    .map((entry) => entry.name);
  if (folders.length === 0) return 0;
  const needed = new Set(await pointedTo[uploads](db));
  const existing = new Set(
    (await db.select({ id: companies.id }).from(companies)).map((row) => row.id),
  );
  let deleted = 0;
  for (const companyId of folders) {
    const folder = join(root, companyId);
    const files = await readdir(folder, { withFileTypes: true });
    let left = files.length;
    for (const file of files) {
      if (!file.isFile() || needed.has(`${companyId}/${file.name}`)) continue;
      const path = join(folder, file.name);
      if (now.getTime() - (await stat(path)).mtimeMs < orphanGraceMs) continue;
      await rm(path, { force: true });
      deleted += 1;
      left -= 1;
    }
    if (left === 0 && !existing.has(companyId)) await rmdir(folder);
  }
  return deleted;
}

/** The retention steps, in the order the daily job runs them. */
export function retentionSteps(options: { db: Database; storageDir: string }): JobStep[] {
  const { db, storageDir } = options;
  const identity = identityRetention(db);
  return [
    { name: 'security-log', run: () => deleteExpiredSecurityEvents(db) },
    { name: 'sessions', run: identity.sessions },
    { name: 'sign-in-steps', run: identity['sign-in-steps'] },
    { name: 'sign-up-requests', run: identity['sign-up-requests'] },
    { name: 'reset-links', run: identity['reset-links'] },
    { name: 'invitations', run: identity.invitations },
    { name: 'sign-in-throttles', run: identity['sign-in-throttles'] },
    { name: 'devices-and-countries', run: identity['devices-and-countries'] },
    { name: 'rate-limit-counters', run: (now) => deleteExpiredCounters(db, now) },
    { name: 'notifications', run: (now) => deleteExpiredNotifications(db, now) },
    { name: 'leave', run: (now) => deleteExpiredLeave(db, now) },
    { name: 'appointments', run: (now) => deleteExpiredAppointments(db, now) },
    { name: 'quotes-and-invoices', run: (now) => deleteExpiredDocuments(db, now) },
    { name: 'expenses', run: (now) => deleteExpiredExpenses(db, now) },
    {
      name: 'reserved-addresses',
      run: (now) =>
        deleteOldRows(
          db,
          retiredWorkspaces,
          [retiredWorkspaces.slugSkeleton],
          lte(retiredWorkspaces.freeFrom, now),
        ),
    },
    { name: 'orphan-uploads', run: (now) => deleteOrphanUploads(db, storageDir, now) },
    { name: 'old-backups', run: (now) => deleteOldBackups(storageDir, now) },
  ];
}
