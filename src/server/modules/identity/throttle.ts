// The account slowdown (RATE-1, SPEC-identity §13 and T19 design). Failed sign-ins are counted per
// email typed, by a keyed hash, whether or not an account has it, so the slowdown says nothing
// about which emails exist (AUTH-5). From the 5th failure, each further try waits: 30 seconds,
// doubling each time, up to 15 minutes. A slowdown, not a lockout: the right password still works
// once the wait is over.
import { eq, lt } from 'drizzle-orm';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import { loginThrottles } from '../../db/schema/index.ts';
import { keyedHash } from '../../security/keys.ts';

/** Failures before the slowdown starts, and before the account's owner is emailed. */
export const throttleAfterFailures = 5;
const firstWaitMs = 30_000;
const longestWaitMs = 15 * 60_000;
/** A row with no failure for this long is forgotten, and deleted. */
export const forgetAfterMs = 24 * 60 * 60_000;

/** How long the next try waits after `failures` failures in a row. */
export function waitAfter(failures: number): number {
  if (failures < throttleAfterFailures) return 0;
  return Math.min(firstWaitMs * 2 ** (failures - throttleAfterFailures), longestWaitMs);
}

export type SignInTry =
  { blocked: true; retryAfterMs: number } | { blocked: false; failures: number };

export interface LoginThrottle {
  /**
   * Starts a sign-in try for `email`. While a wait is on, the try is refused. Otherwise it's
   * counted as a failure at once, before the password is checked, so tries made at the same moment
   * can't all get past the count. A correct password then resets it.
   */
  begin(email: string): Promise<SignInTry>;
  /** A correct sign-in: the count starts again. */
  reset(email: string): Promise<void>;
}

/** The row of failures for `email`: a keyed hash, so the address isn't stored. */
export function throttleKeyFor(key: Buffer, email: string): string {
  return keyedHash(key, email.trim().toLowerCase());
}

export function createLoginThrottle(db: Database, key: Buffer, now: () => Date): LoginThrottle {
  const keyFor = (email: string) => throttleKeyFor(key, email);
  let counted = 0;

  return {
    async begin(email) {
      const at = now();
      const rowKey = keyFor(email);
      const attempt = await db.transaction(async (tx): Promise<SignInTry> => {
        // The row exists from here on, locked to this try until the transaction ends: an upsert
        // takes that lock even when it changes nothing, so tries made at the same moment wait
        // their turn here. (A locking read of a missing row would deadlock them instead.) The
        // FOR UPDATE below only states the lock this try already holds.
        await tx
          .insert(loginThrottles)
          .values({ key: rowKey, failures: 0, lastFailureAt: at, blockedUntil: null })
          .onDuplicateKeyUpdate({ set: { key: rowKey } });
        const [row] = await tx
          .select()
          .from(loginThrottles)
          .where(eq(loginThrottles.key, rowKey))
          .for('update');
        if (row === undefined) throw new Error('the login throttle row is missing');

        const waitMs = (row.blockedUntil?.getTime() ?? 0) - at.getTime();
        if (waitMs > 0) return { blocked: true, retryAfterMs: waitMs };

        const forgotten = at.getTime() - row.lastFailureAt.getTime() >= forgetAfterMs;
        const failures = (forgotten ? 0 : row.failures) + 1;
        const wait = waitAfter(failures);
        await tx
          .update(loginThrottles)
          .set({
            failures,
            lastFailureAt: at,
            blockedUntil: wait > 0 ? new Date(at.getTime() + wait) : null,
          })
          .where(eq(loginThrottles.key, rowKey));
        return { blocked: false, failures };
      });

      counted += 1;
      if (counted % 50 === 0) {
        await deleteOldRows(
          db,
          loginThrottles,
          [loginThrottles.key],
          lt(loginThrottles.lastFailureAt, new Date(at.getTime() - forgetAfterMs)),
        );
      }
      return attempt;
    },

    async reset(email) {
      await db.delete(loginThrottles).where(eq(loginThrottles.key, keyFor(email)));
    },
  };
}
