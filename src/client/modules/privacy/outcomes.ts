// What deleting a person does, grouped as the deletion page shows it (SPEC-privacy §6, step 2):
// deleted, then anonymised, then kept, each in the same table order every time, whichever module
// described it first. A group with nothing in it isn't shown.
import {
  personalTables,
  type KeptBecause,
  type Outcome,
  type PersonalTable,
} from '../../../shared/privacy/api.ts';

export interface OutcomeLine {
  readonly table: PersonalTable;
  readonly rows: number;
}

export interface KeptLine extends OutcomeLine {
  readonly until: string;
  readonly why: KeptBecause;
}

export interface GroupedOutcomes {
  readonly deleted: readonly OutcomeLine[];
  readonly anonymised: readonly OutcomeLine[];
  readonly kept: readonly KeptLine[];
}

const order = (line: OutcomeLine) => personalTables.indexOf(line.table);
const byTable = (a: OutcomeLine, b: OutcomeLine) => order(a) - order(b);

export function groupOutcomes(outcomes: readonly Outcome[]): GroupedOutcomes {
  const deleted: OutcomeLine[] = [];
  const anonymised: OutcomeLine[] = [];
  const kept: KeptLine[] = [];
  for (const outcome of outcomes) {
    if (outcome.rows <= 0) continue;
    const line = { table: outcome.table, rows: outcome.rows };
    if (outcome.action === 'deleted') deleted.push(line);
    else if (outcome.action === 'anonymised') anonymised.push(line);
    else kept.push({ ...line, until: outcome.until, why: outcome.why });
  }
  return {
    deleted: deleted.sort(byTable),
    anonymised: anonymised.sort(byTable),
    kept: kept.sort(byTable),
  };
}

/** A YYYY-MM-DD day as the reader writes dates, without shifting it by their time zone. */
export function formatDay(day: string, language: string): string {
  const [year, month, date] = day.split('-').map(Number);
  if (year === undefined || month === undefined || date === undefined) return day;
  const at = new Date(Date.UTC(year, month - 1, date));
  if (Number.isNaN(at.getTime())) return day;
  return new Intl.DateTimeFormat(language, { dateStyle: 'long', timeZone: 'UTC' }).format(at);
}
