// Deleting old rows in batches while people use the app (SPEC-privacy §10). A plain
// `DELETE … WHERE expires_at < now` also locks live rows it only passes over, so it would wait for
// the people using them, make them wait, or end in a deadlock. So each batch first reads the keys
// of the old rows, which locks nothing, then deletes exactly those by primary key. Each batch
// commits on its own, so a stopped run keeps what it already did.
import { and, eq, or, type SQL } from 'drizzle-orm';
import type { MySqlColumn, MySqlTable } from 'drizzle-orm/mysql-core';
import type { Database } from './client.ts';
import { errorCode } from './error-code.ts';

/** Rows per batch. */
export const deleteBatchSize = 200;

/** Someone else got to a row first. Nothing was deleted, so the batch can simply run again. */
const clashes: ReadonlySet<string | undefined> = new Set([
  'ER_LOCK_DEADLOCK',
  'ER_LOCK_WAIT_TIMEOUT',
  'ER_CHECKREAD', // the row changed since the statement's snapshot (MariaDB 11.6 and later)
]);
const attempts = 3;

export async function retryOnClash<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      if (attempt >= attempts || !clashes.has(errorCode(error))) throw error;
    }
  }
}

/**
 * Deletes every row of `table` that matches `old`, and returns how many went. `key` is its whole
 * primary key. `old` is checked again as each row goes, so one renewed meanwhile stays.
 */
export async function deleteOldRows(
  db: Database,
  table: MySqlTable,
  key: readonly [MySqlColumn, ...MySqlColumn[]],
  old: SQL | undefined,
): Promise<number> {
  // Drizzle's and() and or() are undefined when they're empty, which would match every row.
  if (old === undefined) throw new Error('deleteOldRows needs a condition');
  const columns = Object.fromEntries(key.map((column, i) => [`k${i}`, column]));
  let total = 0;
  for (;;) {
    const rows = await db.select(columns).from(table).where(old).limit(deleteBatchSize);
    if (rows.length > 0) {
      const these = or(
        ...rows.map((row) => and(...key.map((column, i) => eq(column, row[`k${i}`])))),
      );
      const [result] = await retryOnClash(() => db.delete(table).where(and(these, old)));
      total += result.affectedRows;
    }
    if (rows.length < deleteBatchSize) return total;
  }
}
