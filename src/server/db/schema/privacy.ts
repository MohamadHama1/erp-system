// What privacy keeps for itself (SPEC-privacy §7, §11, §12, T28 and T30).
// - `retired_workspaces`: a deleted company's workspace address, reserved for 90 days, so nobody
//   can take it at once and receive the old company's bookmarks and links. Only the address's
//   skeleton is kept, which covers its look-alikes too, and nothing about the company or a person.
//   Identity's availability check reads it; the daily job (T30) deletes rows once they're free.
// - `job_runs`: one row per run of the daily job (T30): when, how it ended, and what each step did.
//   Step names and counts only, never personal data.
import { datetime, index, json, mysqlEnum, mysqlTable, varchar } from 'drizzle-orm/mysql-core';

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

export const jobOutcomes = ['running', 'succeeded', 'failed'] as const;
export type JobOutcome = (typeof jobOutcomes)[number];

/** What one step of a run did: rows or files deleted or written, or why it failed (no data). */
export interface JobStepResult {
  readonly step: string;
  readonly ok: boolean;
  readonly count: number;
  /** A short error code or name, never a message that could hold data. */
  readonly error?: string;
}

export const jobRuns = mysqlTable(
  'job_runs',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    /** Which job: `daily` for now. */
    name: varchar('name', { length: 40 }).notNull(),
    startedAt: datetime('started_at', { mode: 'date', fsp: 3 }).notNull(),
    finishedAt: datetime('finished_at', { mode: 'date', fsp: 3 }),
    outcome: mysqlEnum('outcome', jobOutcomes).notNull(),
    steps: json('steps').$type<JobStepResult[]>().notNull(),
  },
  (table) => [index('job_runs_name_started_at_idx').on(table.name, table.startedAt)],
);
