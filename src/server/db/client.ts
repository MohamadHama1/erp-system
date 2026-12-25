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
  /** A connection of its own that reads every value exactly, for the nightly dump (§9). */
  exactConnection: () => Promise<mysql.Connection>;
  close(): Promise<void>;
}

/**
 * Connects so every value reads back exactly as stored: dates and big numbers as text, not
 * JavaScript numbers or Dates. The backup and the restore use it (SPEC-privacy §9).
 */
export function connectExactly(login: DatabaseConfig): Promise<mysql.Connection> {
  return mysql.createConnection({
    host: login.host,
    port: login.port,
    user: login.user,
    password: login.password,
    database: login.name,
    connectTimeout: 5_000,
    timezone: 'Z',
    charset: 'utf8mb4',
    dateStrings: true,
    supportBigNumbers: true,
    bigNumberStrings: true,
    multipleStatements: false,
  });
}

export function createDatabase(config: DatabaseConfig): DatabaseHandle {
  const pool = mysql.createPool({
    host: config.host,
    port: config.port,
    user: config.user,
    password: config.password,
    database: config.name,
    connectionLimit: 5, // shared hosting: keep it small
    // Questions that wait for a connection. One page or save asks up to about five, so this is many
    // people in the same moment, answered within a second. Past it, fail instead of queueing forever.
    queueLimit: 500,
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
    exactConnection: () => connectExactly(config),
    async close() {
      await pool.end();
    },
  };
}
