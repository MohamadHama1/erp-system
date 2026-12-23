// Sorting names in the reader's alphabet, in the database. The collations are named rather than left
// to the database's default, which differs between servers. Both are constants, picked by the
// reader's language (INP-3), and exist in every MariaDB and MySQL version the app could meet at the
// host.
import { sql, type SQL } from 'drizzle-orm';
import type { MySqlColumn } from 'drizzle-orm/mysql-core';

/** å, ä and ö come last in Swedish, and with a and o elsewhere. */
export function inAlphabet(column: MySqlColumn, language: string): SQL {
  return language === 'sv'
    ? sql`${column} collate utf8mb4_swedish_ci`
    : sql`${column} collate utf8mb4_unicode_520_ci`;
}
