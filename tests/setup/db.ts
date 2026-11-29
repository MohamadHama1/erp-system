// Shared helpers for database tests (SPEC-platform §6). Tests only ever touch a database whose
// name ends in _test: migrationLogin() refuses anything else.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { loadConfig, type DatabaseConfig } from '../../src/server/config/env.ts';
import { migrationLogin } from '../../src/server/db/migrations.ts';

const envFile = fileURLToPath(new URL('../../.env', import.meta.url));

/** Loads .env once, without overriding variables that are already set (e.g. in CI). */
export function loadTestEnv(): void {
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  if (!process.env.DB_TEST_NAME || !process.env.DB_MIGRATION_PASSWORD) {
    throw new Error(
      'Database tests need a test database. Run `pnpm setup:local` (see SPEC-platform §6), ' +
        'or set DB_TEST_NAME and the DB_* logins.',
    );
  }
}

/** The app's own login (data rights only), pointed at the test database. */
export function testAppLogin(): DatabaseConfig {
  loadTestEnv();
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'test',
    DB_NAME: process.env.DB_TEST_NAME,
  });
  if (!config.database) throw new Error('DB_USER and DB_PASSWORD are needed for database tests');
  return config.database;
}

/** The migration login for the test database (schema rights). */
export function testMigrateLogin(): DatabaseConfig {
  loadTestEnv();
  return migrationLogin(process.env, 'test');
}

async function withConnection<T>(
  login: DatabaseConfig,
  run: (connection: mysql.Connection) => Promise<T>,
): Promise<T> {
  const connection = await mysql.createConnection({
    host: login.host,
    port: login.port,
    user: login.user,
    password: login.password,
    database: login.name,
  });
  try {
    return await run(connection);
  } finally {
    await connection.end();
  }
}

async function tableNames(connection: mysql.Connection, database: string): Promise<string[]> {
  const [rows] = await connection.query<mysql.RowDataPacket[]>(
    'SELECT table_name AS name FROM information_schema.tables WHERE table_schema = ?',
    [database],
  );
  return rows.map((row) => String(row.name));
}

/** Drops every table, including the migration history, so migrations run from scratch. */
export async function dropAllTables(login: DatabaseConfig): Promise<void> {
  if (!login.name.endsWith('_test'))
    throw new Error('refusing to drop tables outside a _test database');
  await withConnection(login, async (connection) => {
    // Tables refer to each other (foreign keys), so they're dropped with the checks off, for this
    // connection only.
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of await tableNames(connection, login.name)) {
      await connection.query('DROP TABLE ??', [table]);
    }
  });
}

/** Empties every table except the migration history. */
export async function truncateAllTables(login: DatabaseConfig): Promise<void> {
  if (!login.name.endsWith('_test'))
    throw new Error('refusing to truncate outside a _test database');
  await withConnection(login, async (connection) => {
    // MariaDB won't truncate a table that a foreign key points to, so the checks are off here too.
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const table of await tableNames(connection, login.name)) {
      if (table !== '__drizzle_migrations') await connection.query('TRUNCATE TABLE ??', [table]);
    }
  });
}

/** Total rows across all tables except the migration history: 0 means nothing was left behind. */
export async function countAllRows(login: DatabaseConfig): Promise<number> {
  return withConnection(login, async (connection) => {
    let total = 0;
    for (const table of await tableNames(connection, login.name)) {
      if (table === '__drizzle_migrations') continue;
      const [rows] = await connection.query<mysql.RowDataPacket[]>('SELECT COUNT(*) AS n FROM ??', [
        table,
      ]);
      total += Number(rows[0]?.n ?? 0);
    }
    return total;
  });
}
