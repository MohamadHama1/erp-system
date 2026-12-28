// Sign-ins waiting for their code (SPEC-identity §8). Better Auth's 2FA plugin keeps each one in
// `verifications`: a `2fa-…` row whose value is the person's ID, and a `2fa-attempts-…` row that
// counts the wrong codes.
//
// Everyone who is signing in has rows here, so a delete must never pass over them: the database
// locks each row it passes, and a sign-in that meets such a lock can end in a deadlock. The plugin
// takes that for a step that has ended, and the person's right code is refused. deleteOldRows reads
// the keys first, which locks nothing, then deletes only those rows.
import { inArray, lt } from 'drizzle-orm';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { verifications } from '../../db/schema/index.ts';

const cleanupEveryMs = 60_000;

/**
 * Ends these people's own waiting sign-ins. Call it after the commit of what ended them, such as a
 * password reset: then it also finds one that began while that ran.
 */
export async function endSignInSteps(db: Database, userIds: readonly string[]): Promise<void> {
  await deleteOldRows(
    db,
    verifications,
    [verifications.id],
    inArray(verifications.value, [...userIds]),
  );
}

/** Deletes the steps past their 10 minutes. The daily job does it too (T30). */
export function deleteExpiredSteps(db: Database, now: Date): Promise<number> {
  return deleteOldRows(db, verifications, [verifications.id], lt(verifications.expiresAt, now));
}

/**
 * The same at most once a minute, for the code step to call. It stands in for Better Auth's own
 * cleanup, which passes over live rows. By the computer's clock, as Better Auth sets their end.
 */
export function createStepCleanup(db: Database): () => Promise<void> {
  let next = 0;
  return async () => {
    if (Date.now() < next) return;
    next = Date.now() + cleanupEveryMs;
    await deleteExpiredSteps(db, new Date());
  };
}
