// Restoring a backup (SPEC-privacy §9, DB-4): `pnpm db:restore <file>`, and the restore test.
//
// 1. The whole file is checked against its tag first: nothing from a changed file is used.
// 2. Its schema must be the one this code migrates to, so every column means what it meant.
// 3. The app's own migrations build the schema, and the database must hold no rows yet: a restore
//    never mixes with or overwrites data.
// 4. Every row goes in inside one transaction, as parameters, into tables and columns that exist.
//    The counts must match the backup's own. Anything wrong rolls it all back.
import { createInterface } from 'node:readline';
import type mysql from 'mysql2/promise';
import { connectExactly } from '../db/client.ts';
import { runMigrations } from '../db/migrations.ts';
import type { DatabaseConfig } from '../config/env.ts';
import { readBackupFile, verifyBackup } from './backup-file.ts';
import {
  backupFormat,
  columnNames,
  decodeValue,
  schemaVersion,
  tableNames,
  type BackupHeader,
  type DumpValue,
} from './backup.ts';

export class RestoreRefused extends Error {
  constructor(reason: string) {
    super(`restore refused: ${reason}`);
    this.name = 'RestoreRefused';
  }
}

const rowsPerInsert = 200;

async function* backupLines(file: string, key: Buffer): AsyncGenerator<unknown> {
  const lines = createInterface({ input: await readBackupFile(file, key), crlfDelay: Infinity });
  for await (const line of lines) {
    if (line !== '') yield JSON.parse(line);
  }
}

function isHeader(value: unknown): value is BackupHeader {
  const header = value as Partial<BackupHeader> | null;
  return (
    header?.backup === 'erp-system' &&
    typeof header.format === 'number' &&
    typeof header.schema === 'string' &&
    Array.isArray(header.tables)
  );
}

/** The backup's header, from a checked file. */
export async function readHeader(file: string, key: Buffer): Promise<BackupHeader> {
  for await (const first of backupLines(file, key)) {
    if (!isHeader(first)) break;
    return first;
  }
  throw new RestoreRefused('not an ERP System backup');
}

/** Every table but the migration history, the ones a backup leaves out included. */
async function everyTable(connection: mysql.Connection): Promise<string[]> {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE' AND table_name <> '__drizzle_migrations'",
  );
  return rows.map((row) => String(row.name));
}

async function rowsIn(connection: mysql.Connection, table: string): Promise<number> {
  const [rows] = await connection.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS n FROM ??', [
    table,
  ]);
  return Number(rows[0]?.n ?? 0);
}

export interface RestoreResult {
  readonly createdAt: string;
  readonly schema: string;
  readonly rows: Readonly<Record<string, number>>;
}

/** Restores `file` into the empty database `login` points at (the migration login: it builds the schema). */
export async function restoreBackup(options: {
  file: string;
  key: Buffer;
  login: DatabaseConfig;
}): Promise<RestoreResult> {
  const { file, key, login } = options;
  await verifyBackup(file, key);
  const header = await readHeader(file, key);
  if (header.format !== backupFormat)
    throw new RestoreRefused(`format ${header.format} is unknown`);
  const expected = schemaVersion();
  if (header.schema !== expected) {
    throw new RestoreRefused(`made with schema ${header.schema}, and this code has ${expected}`);
  }

  await runMigrations(login);
  const connection = await connectExactly(login);
  try {
    for (const table of await everyTable(connection)) {
      if ((await rowsIn(connection, table)) > 0) {
        throw new RestoreRefused('the database already holds data');
      }
    }
    const existing = new Set(await tableNames(connection));
    // Rows go in table by table, so a row can come before the one it points to.
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    await connection.query('START TRANSACTION');
    try {
      const rows = await load(connection, backupLines(file, key), existing);
      await connection.query('COMMIT');
      return { createdAt: header.createdAt, schema: header.schema, rows };
    } catch (error) {
      await connection.query('ROLLBACK');
      throw error;
    } finally {
      await connection.query('SET FOREIGN_KEY_CHECKS = 1');
    }
  } finally {
    await connection.end();
  }
}

async function load(
  connection: mysql.Connection,
  lines: AsyncGenerator<unknown>,
  existing: ReadonlySet<string>,
): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  let table: string | undefined;
  let columns: string[] = [];
  let batch: (string | number | null | Buffer)[][] = [];
  let header = true;
  let ended: Record<string, number> | undefined;

  const flush = async () => {
    if (table === undefined || batch.length === 0) return;
    await connection.query('INSERT INTO ?? (??) VALUES ?', [table, columns, batch]);
    batch = [];
  };

  for await (const line of lines) {
    if (header) {
      header = false;
      continue;
    }
    if (ended !== undefined) throw new RestoreRefused('lines after the end');
    const entry = line as { table?: unknown; columns?: unknown; r?: unknown; end?: unknown };
    if (typeof entry.table === 'string') {
      await flush();
      table = entry.table;
      if (!existing.has(table) || table in counts) {
        throw new RestoreRefused(`unexpected table ${table}`);
      }
      const known = new Set(await columnNames(connection, table));
      columns = Array.isArray(entry.columns) ? entry.columns.map(String) : [];
      if (columns.length === 0 || !columns.every((column) => known.has(column))) {
        throw new RestoreRefused(`columns of ${table} don't match`);
      }
      counts[table] = 0;
    } else if (Array.isArray(entry.r)) {
      if (table === undefined || entry.r.length !== columns.length) {
        throw new RestoreRefused('a row outside its table');
      }
      batch.push((entry.r as DumpValue[]).map(decodeValue));
      counts[table] = (counts[table] ?? 0) + 1;
      if (batch.length >= rowsPerInsert) await flush();
    } else if (entry.end !== null && typeof entry.end === 'object') {
      await flush();
      ended = entry.end as Record<string, number>;
    } else {
      throw new RestoreRefused('an unknown line');
    }
  }
  if (ended === undefined) throw new RestoreRefused('the backup has no end');
  if (JSON.stringify(ended) !== JSON.stringify(counts)) {
    throw new RestoreRefused("the row counts don't match the backup's own");
  }
  return counts;
}
