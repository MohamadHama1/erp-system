// Database connection (SPEC-platform §6). One mysql2 pool per process, used through Drizzle.
// All queries go through Drizzle's query builder or its sql`` template, which sends values as
// parameters. SQL is never built from strings (INP-3, enforced by ESLint).
import { drizzle, type MySql2Database } from 'drizzle-orm/mysql2';
import mysql from 'mysql2/promise';
import type { DatabaseConfig } from '../config/env.ts';
import * as schema from './schema/index.ts';

export type Database = MySql2Database<typeof schema>;

export interface DatabaseHandle {
  db: Database;
  /** Resolves when the database answers, rejects when it doesn't (used by /api/health). */
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function createDatabase(config: DatabaseConfig): DatabaseHandle {
  const pool = mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.name,
    connectionLimit: 5, // shared hosting: keep it small
    queueLimit: 50, // fail fast instead of queueing forever under load
    connectTimeout: 5_000,
    timezone: 'Z', // all DATETIME values are UTC
    charset: 'utf8mb4',
    multipleStatements: false, // one statement per query, so injected `; DROP …` can't run
  });

  return {
    db: drizzle(pool, { schema, mode: 'default' }),
    async ping() {
      await pool.query('SELECT 1');
    },
    async close() {
      await pool.end();
    },
  };
}
