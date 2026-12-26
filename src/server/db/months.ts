// Calendar months in a query (T51).
import { sql, type SQL } from 'drizzle-orm';
import type { MySqlColumn } from 'drizzle-orm/mysql-core';

/** The month of a day column, `2026-12`: for selecting it and for grouping by it. */
export const monthOf = (day: MySqlColumn): SQL<string> => sql<string>`date_format(${day}, '%Y-%m')`;
