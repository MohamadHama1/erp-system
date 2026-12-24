// Searching text columns. The search names its collation rather than using the database's default,
// which differs between servers, as the orders do (alphabet.ts).
import { sql, type SQL } from 'drizzle-orm';
import type { MySqlColumn } from 'drizzle-orm/mysql-core';

/** Matches without capitals and accents: "muller" is "Müller" and "Malmo" is "Malmö". */
export function contains(text: MySqlColumn | SQL, looked: string): SQL {
  return sql`${text} collate utf8mb4_unicode_520_ci like ${`%${escapeLike(looked)}%`} escape '!'`;
}

/** The text with LIKE's own signs made ordinary, so `%` finds only names with a % in them. */
export function escapeLike(text: string): string {
  return text.replace(/[!%_]/g, '!$&');
}
