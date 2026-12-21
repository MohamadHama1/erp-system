// `pnpm setup:local`, local development only (SPEC-platform §6, DB-1, DB-2).
// Creates the erp_dev and erp_test databases and two least-privilege users:
//   erp_app      SELECT, INSERT, UPDATE, DELETE only: what the running app uses
//   erp_migrate  schema rights too: used only by `pnpm db:migrate` and the test setup. TRIGGER is
//                for the security log's lock (LOG-4, T24), which erp_app can't remove.
// Also generates the local COOKIE_SECRET (T08) and DATA_KEY (T27) if .env doesn't have them.
// Secrets are random, written to the gitignored .env and never printed.
// Safe to run again: existing values in .env are kept and re-applied.
// Needs the local MariaDB root login from T01: %USERPROFILE%\.erp-dev\root.cnf (or ERP_ROOT_CNF).
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import mysql from 'mysql2/promise';

const databases = ['erp_dev', 'erp_test'] as const;
const hosts = ['localhost', '127.0.0.1'] as const;
// Fixed SQL strings (INP-3): database, user and host go in as ?? / ? parameters.
const appGrant = 'GRANT SELECT, INSERT, UPDATE, DELETE ON ??.* TO ?@?';
const migrateGrant =
  'GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES, TRIGGER ON ??.* TO ?@?';

function readOptionFile(path: string): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^\s*([a-z_-]+)\s*=\s*(.*?)\s*$/i.exec(line);
    if (match?.[1] && match[2] !== undefined) values[match[1]] = match[2];
  }
  return values;
}

function readEnvFile(path: string): Map<string, string> {
  const values = new Map<string, string>();
  if (!existsSync(path)) return values;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (match?.[1]) values.set(match[1], match[2] ?? '');
  }
  return values;
}

/** 40 characters from [A-Za-z0-9], from a cryptographic source (DB-2: at least 32). */
function newPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  const bytes = randomBytes(40);
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('');
}

/** Sets KEY=value lines in .env, keeping every other line and comment as it was. */
function writeEnv(path: string, updates: Record<string, string>): void {
  const source = existsSync(path)
    ? readFileSync(path, 'utf8')
    : readFileSync(join(process.cwd(), '.env.example'), 'utf8');
  const lines = source.split(/\r?\n/);
  const remaining = new Map(Object.entries(updates));
  const out = lines.map((line) => {
    const key = /^([A-Z0-9_]+)=/.exec(line)?.[1];
    if (key !== undefined && remaining.has(key)) {
      const value = remaining.get(key) ?? '';
      remaining.delete(key);
      return `${key}=${value}`;
    }
    return line;
  });
  for (const [key, value] of remaining) out.push(`${key}=${value}`);
  writeFileSync(path, `${out.join('\n').trimEnd()}\n`, { mode: 0o600 });
}

async function main(): Promise<void> {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('setup:local is for local development only.');
  }
  const rootFile = process.env.ERP_ROOT_CNF ?? join(homedir(), '.erp-dev', 'root.cnf');
  if (!existsSync(rootFile)) throw new Error(`MariaDB root option file not found: ${rootFile}`);
  const root = readOptionFile(rootFile);

  const envPath = join(process.cwd(), '.env');
  const env = readEnvFile(envPath);
  const appPassword = env.get('DB_PASSWORD') || newPassword();
  const migratePassword = env.get('DB_MIGRATION_PASSWORD') || newPassword();
  const cookieSecret = env.get('COOKIE_SECRET') || randomBytes(32).toString('base64url');
  // The field encryption key (DB-3). Kept once made: a new one couldn't read what the old one wrote.
  const dataKey = env.get('DATA_KEY') || randomBytes(32).toString('base64');
  // The Origin check (T08) needs the address the Vite dev server really uses.
  const appOrigin =
    !env.get('APP_ORIGIN') || env.get('APP_ORIGIN') === 'http://localhost:5173'
      ? 'http://127.0.0.1:5173'
      : (env.get('APP_ORIGIN') ?? '');

  const connection = await mysql.createConnection({
    host: root.host ?? '127.0.0.1',
    port: Number(root.port ?? 3306),
    user: root.user ?? 'root',
    password: root.password,
  });

  try {
    for (const name of databases) {
      await connection.query(
        'CREATE DATABASE IF NOT EXISTS ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',
        [name],
      );
    }
    for (const [user, password, grant] of [
      ['erp_app', appPassword, appGrant],
      ['erp_migrate', migratePassword, migrateGrant],
    ] as const) {
      for (const host of hosts) {
        await connection.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [
          user,
          host,
          password,
        ]);
        await connection.query('ALTER USER ?@? IDENTIFIED BY ?', [user, host, password]);
        // Start from nothing, then grant only what this user needs, only on these databases.
        await connection.query('REVOKE ALL PRIVILEGES, GRANT OPTION FROM ?@?', [user, host]);
        for (const name of databases) {
          await connection.query(grant, [name, user, host]);
        }
      }
    }
    await connection.query('FLUSH PRIVILEGES');
  } finally {
    await connection.end();
  }

  writeEnv(envPath, {
    DB_HOST: '127.0.0.1',
    DB_PORT: '3306',
    DB_NAME: 'erp_dev',
    DB_TEST_NAME: 'erp_test',
    DB_USER: 'erp_app',
    DB_PASSWORD: appPassword,
    DB_MIGRATION_USER: 'erp_migrate',
    DB_MIGRATION_PASSWORD: migratePassword,
    COOKIE_SECRET: cookieSecret,
    DATA_KEY: dataKey,
    APP_ORIGIN: appOrigin,
  });

  console.log('Databases: erp_dev, erp_test');
  console.log('erp_app:     SELECT, INSERT, UPDATE, DELETE');
  console.log(
    'erp_migrate: SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP, INDEX, REFERENCES, TRIGGER',
  );
  console.log('Passwords, COOKIE_SECRET and DATA_KEY written to .env (not printed).');
}

main().catch((error: unknown) => {
  console.error('setup:local failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
