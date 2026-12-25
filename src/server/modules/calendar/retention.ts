// Appointments are deleted two years after they end (SPEC-calendar §9, T47): a longer list of where
// someone was, and when, would be a record of a person's movements.
// The daily job (SPEC-privacy §10) runs across every company, so this is the one file of the module
// that reaches the database directly (eslint.config.js lists it): that way it only ever deletes rows
// past their time. Who was on one goes with it.
import { lt } from 'drizzle-orm';
import { keptYears } from '../../../shared/calendar/period.ts';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { appointments } from '../../db/schema/index.ts';

/** Deletes every appointment that ended more than two years ago, and says how many. */
export function deleteExpiredAppointments(db: Database, now: Date): Promise<number> {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - keptYears);
  return deleteOldRows(db, appointments, [appointments.id], lt(appointments.endsAt, cutoff));
}
