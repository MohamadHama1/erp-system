// What privacy keeps for itself (SPEC-privacy §7, §12, T28).
// - `retired_workspaces`: a deleted company's workspace address, reserved for 90 days, so nobody
//   can take it at once and receive the old company's bookmarks and links. Only the address's
//   skeleton is kept, which covers its look-alikes too, and nothing about the company or a person.
//   Identity's availability check reads it; the daily job (T30) deletes rows once they're free.
import { datetime, index, mysqlTable, varchar } from 'drizzle-orm/mysql-core';

export const retiredWorkspaces = mysqlTable(
  'retired_workspaces',
  {
    /** What the address looks like (identity's workspaceSkeleton), as companies.slug_skeleton. */
    slugSkeleton: varchar('slug_skeleton', { length: 40 }).primaryKey(),
    /** From then on, the address can be taken again. */
    freeFrom: datetime('free_from', { mode: 'date', fsp: 3 }).notNull(),
  },
  (table) => [index('retired_workspaces_free_from_idx').on(table.freeFrom)],
);
