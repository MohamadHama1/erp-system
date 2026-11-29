// Applying migrations (SPEC-platform §6, DB-1). Only the migration user can change the schema.
// The running app never receives these credentials: they're read by scripts/db-migrate.ts and the
// test setup, not by loadConfig().
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/mysql2';
import { migrate } from 'drizzle-orm/mysql2/migrator';
import mysql from 'mysql2/promise';
import { ConfigError, type DatabaseConfig } from '../config/env.ts';

/** migrations/ at the project root, from src/server/db (dev) and dist/server/db (production). */
export const migrationsFolder = fileURLToPath(new URL('../../../migrations', import.meta.url));

const identifier = /^[A-Za-z0-9_]{1,80}$/;

/**
 * The migration login for the app database, or for the test database with `target: 'test'`.
 * Errors name the variables and never print values (SEC-2).
 */
export function migrationLogin(
  env: Readonly<Record<string, string | undefined>>,
  target: 'app' | 'test',
): DatabaseConfig {
  const nameKey = target === 'test' ? 'DB_TEST_NAME' : 'DB_NAME';
  const checks: [key: string, valid: (value: string) => boolean, expected: string][] = [
    [nameKey, (v) => identifier.test(v), 'letters, digits and underscores'],
    ['DB_MIGRATION_USER', (v) => identifier.test(v), 'letters, digits and underscores'],
    ['DB_MIGRATION_PASSWORD', (v) => /^\S{32,}$/.test(v), 'at least 32 characters (DB-2)'],
  ];
  const problems: string[] = [];
  for (const [key, valid, expected] of checks) {
    const value = env[key]?.trim();
    if (!value) problems.push(`missing ${key}`);
    else if (!valid(value)) problems.push(`invalid ${key} (expected ${expected})`);
  }
  const port = Number(env.DB_PORT ?? 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) problems.push('invalid DB_PORT');
  if (target === 'test' && env[nameKey] && !env[nameKey].endsWith('_test')) {
    problems.push(`invalid ${nameKey} (must end with _test, so tests can never touch real data)`);
  }
  if (problems.length > 0) throw new ConfigError(problems);

  return {
    host: env.DB_HOST?.trim() || '127.0.0.1',
    port,
    name: env[nameKey]?.trim() ?? '',
    user: env.DB_MIGRATION_USER?.trim() ?? '',
    password: env.DB_MIGRATION_PASSWORD?.trim() ?? '',
  };
}

export async function runMigrations(login: DatabaseConfig): Promise<void> {
  const connection = await mysql.createConnection({
    host: login.host,
    port: login.port,
    user: login.user,
    password: login.password,
    database: login.name,
    timezone: 'Z',
    multipleStatements: false,
  });
  try {
    await migrate(drizzle(connection), { migrationsFolder });
  } finally {
    await connection.end();
  }
}
