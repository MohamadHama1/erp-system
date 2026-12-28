// Test helper: rows someone else is using at this moment, as a sign-in does its own. Work that is
// for others must not wait for them: a wait like that can end in a deadlock, and then the database
// stops one of the two.
import { setTimeout as wait } from 'node:timers/promises';
import type { Connection, RowDataPacket } from 'mysql2/promise';
import type { DatabaseHandle } from '../../src/server/db/client.ts';

/** A row someone is using: its table, key column and key. */
export type InUse = readonly [table: string, column: string, key: string];

/** Runs `work` while someone else's transaction holds these rows, and fails if it waits for one. */
export async function whileInUse<T>(
  handle: Pick<DatabaseHandle, 'exactConnection'>,
  rows: readonly InUse[],
  work: () => Promise<T>,
): Promise<T> {
  const someone = await handle.exactConnection();
  try {
    await someone.query('START TRANSACTION');
    for (const row of rows) {
      const [found] = await someone.query<RowDataPacket[]>(
        'SELECT 1 FROM ?? WHERE ?? = ? FOR UPDATE',
        [...row],
      );
      if (found.length !== 1) throw new Error(`no such row in ${row[0]}`);
    }
    const running = work();
    const waited = Symbol('waited');
    const first = await Promise.race([running, wait(3_000, waited)]);
    const waiting = first === waited ? await statementsOf(someone) : '';
    await someone.query('ROLLBACK');
    const result = await running;
    if (first === waited) throw new Error(`waited for someone else's row: ${waiting}`);
    return result;
  } finally {
    await someone.end();
  }
}

/** The start of each statement the app is still waiting for. */
async function statementsOf(someone: Connection): Promise<string> {
  const [rows] = await someone.query<RowDataPacket[]>('SHOW FULL PROCESSLIST');
  return rows
    .map((row) => String(row.Info ?? ''))
    .filter((statement) => statement !== '' && !statement.startsWith('SHOW'))
    .map((statement) => statement.slice(0, 120))
    .join('; ');
}
