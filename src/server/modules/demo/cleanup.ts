// Deleting demo companies whose two hours are over (SPEC-website §9.3): the same deletion as an
// Owner deleting their company (SPEC-privacy §7), without the code and the emails. Their security
// events stay for 90 days (LOG-4).
//
// It runs every 10 minutes, from hPanel's cron (jobs/routes.ts), and in the nightly job as well, in
// case the other one has stopped. Either way a demo's session ends on time: the session guard sees
// to that.
import type { Demos } from '../identity/demo.ts';
import { CompanyGoneError } from '../privacy/types.ts';

export interface DemoCleanup {
  readonly demos: Pick<Demos, 'ended'>;
  /** Deletes a company with everything in it. Returns what failed after the rows were gone. */
  readonly erase: (companyId: string, now: Date) => Promise<{ leftovers: unknown[] }>;
  readonly log: { error(details: object, message: string): void };
}

/**
 * Deletes them, the oldest first, and returns how many went. One that fails doesn't keep the rest:
 * its error is thrown once they're done, so the job says it failed.
 */
export async function deleteEndedDemos(
  { demos, erase, log }: DemoCleanup,
  now: Date,
  onDeleted: (companyId: string) => void,
): Promise<number> {
  let deleted = 0;
  const failures: unknown[] = [];
  for (const companyId of await demos.ended(now)) {
    try {
      const { leftovers } = await erase(companyId, now);
      for (const leftover of leftovers) {
        log.error({ err: leftover }, 'a deleted demo company’s files were left behind');
      }
      deleted += 1;
      onDeleted(companyId);
    } catch (error) {
      // The other job got to it first.
      if (error instanceof CompanyGoneError) continue;
      log.error({ err: error }, 'a demo company could not be deleted');
      failures.push(error);
    }
  }
  if (failures.length > 0) throw failures[0];
  return deleted;
}
