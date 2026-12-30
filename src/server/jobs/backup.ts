// The nightly backup (SPEC-privacy §9, DB-4): the database, dumped by the app itself, and a
// snapshot of the uploads. Both live under STORAGE_DIR/backups, outside every web folder, and go
// after 30 days.
//
// The dump reads every table inside one consistent snapshot (a single read-only transaction), page
// by page in primary key order, and writes JSON lines:
//   {"backup":"erp-system","format":1,"schema":"0012_jobs","createdAt":"…","tables":[…]}
//   {"table":"users","columns":["id",…]}
//   {"r":["…",…]}                      one per row, values exactly as stored
//   {"end":{"users":3,…}}             how many rows each table had
// JSON rather than SQL text, so the restore inserts values as parameters and never runs statements
// from a file (INP-3). The restore runs the app's own migrations first, so no schema is stored.
//
// Left out: short-lived secrets and counters that a restore must not bring back (sessions, the
// 2FA step, sign-up and reset links, the sign-in throttle and the rate-limit counters). After a
// restore everyone signs in again.
//
// Left out too: demo companies (SPEC-website §9.3), their people and their files. A demo is deleted
// after 2 hours, and a backup would keep it for 30 days more. Their security events do come along.
import { link, copyFile, mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type mysql from 'mysql2/promise';
import { readFileSync } from 'node:fs';
import type { Database } from '../db/client.ts';
import { migrationsFolder } from '../db/migrations.ts';
import { companies } from '../db/schema/index.ts';
import { writeBackupFile } from './backup-file.ts';

export const backupFormat = 1;

/** Tables the backup leaves out (see above). The migration history is rebuilt by the migrations. */
export const tablesLeftOut: ReadonlySet<string> = new Set([
  '__drizzle_migrations',
  'sessions',
  'verifications',
  'signup_requests',
  'password_reset_tokens',
  'login_throttles',
  'rate_limit_counters',
]);

/** Backups older than this many days are deleted (§9). */
export const backupDays = 30;

const rowsPerPage = 500;

/** The schema the code expects: the last migration's tag, such as `0012_jobs`. */
export function schemaVersion(): string {
  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  ) as { entries: { tag: string }[] };
  const last = journal.entries.at(-1);
  if (last === undefined) throw new Error('no migrations');
  return last.tag;
}

export interface BackupHeader {
  backup: 'erp-system';
  format: number;
  schema: string;
  createdAt: string;
  tables: string[];
}

/** A stored value as JSON: binary as base64, everything else as the driver read it. */
export type DumpValue = string | number | null | { b: string };

export function encodeValue(value: unknown): DumpValue {
  if (value === null || typeof value === 'string' || typeof value === 'number') return value;
  if (Buffer.isBuffer(value)) return { b: value.toString('base64') };
  if (typeof value === 'bigint') return value.toString();
  // A JSON column some drivers parse: back to its text.
  return JSON.stringify(value);
}

export function decodeValue(value: DumpValue): string | number | null | Buffer {
  if (value !== null && typeof value === 'object') return Buffer.from(value.b, 'base64');
  return value;
}

type Rows = mysql.RowDataPacket[];

/**
 * The database's tables, the left-out ones aside. In plain character order, so `invoice_lines` comes
 * before `invoices`: a restore adds rows in this order, and an issued invoice that's already back
 * takes no more lines (migration 0022).
 */
export async function tableNames(connection: mysql.Connection): Promise<string[]> {
  const [rows] = await connection.query<Rows>(
    "SELECT table_name AS name FROM information_schema.tables WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'",
  );
  return rows
    .map((row) => String(row.name))
    .filter((name) => !tablesLeftOut.has(name))
    .sort();
}

export async function columnNames(connection: mysql.Connection, table: string): Promise<string[]> {
  const [rows] = await connection.query<Rows>(
    'SELECT column_name AS name FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? ORDER BY ordinal_position',
    [table],
  );
  return rows.map((row) => String(row.name));
}

async function primaryKey(connection: mysql.Connection, table: string): Promise<string[]> {
  const [rows] = await connection.query<Rows>(
    "SELECT column_name AS name FROM information_schema.key_column_usage WHERE table_schema = DATABASE() AND table_name = ? AND constraint_name = 'PRIMARY' ORDER BY ordinal_position",
    [table],
  );
  if (rows.length === 0) throw new Error(`${table} has no primary key`);
  return rows.map((row) => String(row.name));
}

/**
 * Which of a table's rows belong in the dump: all of them, or the ones that aren't a demo company's.
 * `NOT EXISTS` rather than `NOT IN`, which would leave out every row once a single ID were empty.
 */
function ordinaryRows(table: string, columns: string[]): { where: string; values: string[] } {
  if (table === 'security_events') return { where: '', values: [] };
  if (table === 'companies') return { where: 'WHERE NOT is_demo', values: [] };
  if (columns.includes('company_id')) {
    return {
      where: 'WHERE NOT EXISTS (SELECT 1 FROM companies demo WHERE demo.is_demo AND demo.id = ??)',
      values: [`${table}.company_id`],
    };
  }
  const person = table === 'users' ? 'id' : 'user_id';
  if (!columns.includes(person)) return { where: '', values: [] };
  return {
    where:
      'WHERE NOT EXISTS (SELECT 1 FROM memberships theirs JOIN companies demo ON demo.id = theirs.company_id WHERE demo.is_demo AND theirs.user_id = ??)',
    values: [`${table}.${person}`],
  };
}

/** The dump's lines, read inside one consistent snapshot. Counts land in `counts`. */
async function* dumpLines(
  connection: mysql.Connection,
  createdAt: Date,
  counts: Record<string, number>,
): AsyncGenerator<string> {
  await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY');
  try {
    const tables = await tableNames(connection);
    const header: BackupHeader = {
      backup: 'erp-system',
      format: backupFormat,
      schema: schemaVersion(),
      createdAt: createdAt.toISOString(),
      tables,
    };
    yield `${JSON.stringify(header)}\n`;
    for (const table of tables) {
      const columns = await columnNames(connection, table);
      const keys = await primaryKey(connection, table);
      const { where, values } = ordinaryRows(table, columns);
      yield `${JSON.stringify({ table, columns })}\n`;
      let count = 0;
      for (;;) {
        const [rows] = await connection.query<mysql.RowDataPacket[][]>({
          sql: `SELECT ?? FROM ?? ${where} ORDER BY ?? LIMIT ? OFFSET ?`,
          values: [columns, table, ...values, keys, rowsPerPage, count],
          rowsAsArray: true,
        });
        if (rows.length > 0) {
          yield rows.map((row) => `${JSON.stringify({ r: row.map(encodeValue) })}\n`).join('');
        }
        count += rows.length;
        if (rows.length < rowsPerPage) break;
      }
      counts[table] = count;
    }
    yield `${JSON.stringify({ end: counts })}\n`;
  } finally {
    await connection.query('ROLLBACK');
  }
}

/** `2026-12-21`: the UTC day a backup belongs to, and its file's name. */
export function backupDay(at: Date): string {
  return at.toISOString().slice(0, 10);
}

export function backupFolders(storageDir: string) {
  const root = join(storageDir, 'backups');
  return { root, db: join(root, 'db'), files: join(root, 'files') };
}

/** Dumps the database into `backups/db/<day>.jsonl.gz.enc`, replacing one from earlier that day. */
export async function backUpDatabase(options: {
  connection: mysql.Connection;
  key: Buffer;
  storageDir: string;
  now: Date;
}): Promise<{ file: string; rows: number }> {
  const folder = backupFolders(options.storageDir).db;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  const file = join(folder, `${backupDay(options.now)}.jsonl.gz.enc`);
  const counts: Record<string, number> = {};
  await writeBackupFile(file, dumpLines(options.connection, options.now, counts), options.key);
  return { file, rows: Object.values(counts).reduce((sum, n) => sum + n, 0) };
}

async function linkOrCopy(from: string, to: string): Promise<void> {
  try {
    await link(from, to);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code !== 'EXDEV' && code !== 'EPERM' && code !== 'ENOTSUP') throw error;
    await copyFile(from, to);
  }
}

type LeftOut = (folder: string) => Promise<boolean>;

async function snapshotFolder(from: string, to: string, leftOut: LeftOut): Promise<number> {
  let files = 0;
  const entries = await readdir(from, { withFileTypes: true }).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (await leftOut(entry.name)) continue;
      await mkdir(join(to, entry.name), { recursive: true, mode: 0o700 });
      files += await snapshotFolder(join(from, entry.name), join(to, entry.name), leftOut);
    } else if (entry.isFile()) {
      await linkOrCopy(join(from, entry.name), join(to, entry.name));
      files += 1;
    }
  }
  return files;
}

/**
 * Snapshots STORAGE_DIR/uploads into `backups/files/<day>/` with hard links: uploads are only ever
 * added and deleted, never changed in place, so a link keeps the file as it was at almost no cost.
 * Where a link isn't possible, the file is copied. A demo company's folders stay out.
 */
export async function snapshotUploads(
  db: Database,
  storageDir: string,
  now: Date,
): Promise<number> {
  const target = join(backupFolders(storageDir).files, backupDay(now));
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true, mode: 0o700 });
  // Asked for each company's folder once it has been seen, so a demo started meanwhile counts too.
  const isDemo: LeftOut = async (folder) => {
    const [company] = await db
      .select({ isDemo: companies.isDemo })
      .from(companies)
      .where(eq(companies.id, folder));
    return company?.isDemo === true;
  };
  return snapshotFolder(join(storageDir, 'uploads'), target, isDemo);
}

const dayPattern = /^(\d{4}-\d{2}-\d{2})(?:\.jsonl\.gz\.enc(?:\.part)?)?$/;

/** Deletes backups more than 30 days old, and parts left by a stopped run. Returns how many went. */
export async function deleteOldBackups(storageDir: string, now: Date): Promise<number> {
  const oldest = backupDay(new Date(now.getTime() - backupDays * 24 * 60 * 60_000));
  const folders = backupFolders(storageDir);
  let deleted = 0;
  for (const folder of [folders.db, folders.files]) {
    const names = await readdir(folder).catch((error: unknown) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    });
    for (const name of names) {
      const day = dayPattern.exec(name)?.[1];
      const stalePart = name.endsWith('.part') && day !== backupDay(now);
      if (day === undefined || (day >= oldest && !stalePart)) continue;
      await rm(join(folder, name), { recursive: true, force: true });
      deleted += 1;
    }
  }
  return deleted;
}
