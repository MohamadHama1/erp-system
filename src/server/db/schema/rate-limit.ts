// System table for rate limiting (SPEC-platform §7, RATE-1). Created in T07 as the first migration,
// and used by the limiter in T08. One of the few tables without company_id: limits apply before
// anyone is known to belong to a company. Listed in COMPLIANCE.md.
import { datetime, index, int, mysqlTable, primaryKey, varchar } from 'drizzle-orm/mysql-core';

export const rateLimitCounters = mysqlTable(
  'rate_limit_counters',
  {
    /** What is being counted, e.g. a hashed client IP plus the route group. Never a raw secret. */
    bucket: varchar('bucket', { length: 191 }).notNull(),
    windowStart: datetime('window_start', { mode: 'date', fsp: 3 }).notNull(),
    hits: int('hits', { unsigned: true }).notNull().default(0),
    /** When this row can be deleted. The cleanup step removes expired rows. */
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.bucket, table.windowStart] }),
    index('rate_limit_counters_expires_at_idx').on(table.expiresAt),
  ],
);
