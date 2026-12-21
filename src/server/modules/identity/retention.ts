// What identity deletes once its time is up (SPEC-identity §2 "Retention", SPEC-privacy §10). The
// daily job (T30) runs each step in every company; each returns how many rows went.
import { and, isNull, lt, or } from 'drizzle-orm';
import { deleteOldRows } from '../../db/batches.ts';
import type { Database } from '../../db/client.ts';
import {
  invitations,
  knownDevices,
  loginThrottles,
  ownerCountries,
  passwordResetTokens,
  sessions,
  signupRequests,
  verifications,
} from '../../db/schema/index.ts';
import { invitationRetentionMs } from './invitations.ts';
import { deviceDays } from './sign-in-places.ts';
import { forgetAfterMs } from './throttle.ts';

export type IdentityRetentionStep =
  | 'sessions'
  | 'sign-in-steps'
  | 'sign-up-requests'
  | 'reset-links'
  | 'invitations'
  | 'sign-in-throttles'
  | 'devices-and-countries';

export function identityRetention(
  db: Database,
): Record<IdentityRetentionStep, (now: Date) => Promise<number>> {
  const before = (now: Date, ms: number) => new Date(now.getTime() - ms);
  return {
    // Past Better Auth's 12-hour cap. The guard ends idle ones on their next request anyway.
    sessions: (now) => deleteOldRows(db, sessions, [sessions.id], lt(sessions.expiresAt, now)),
    // The step between password and code, 10 minutes.
    'sign-in-steps': (now) =>
      deleteOldRows(db, verifications, [verifications.id], lt(verifications.expiresAt, now)),
    'sign-up-requests': (now) =>
      deleteOldRows(db, signupRequests, [signupRequests.id], lt(signupRequests.expiresAt, now)),
    'reset-links': (now) =>
      deleteOldRows(
        db,
        passwordResetTokens,
        [passwordResetTokens.id],
        lt(passwordResetTokens.expiresAt, now),
      ),
    // Used, withdrawn or run out more than 30 days ago.
    invitations: (now) => {
      const cutoff = before(now, invitationRetentionMs);
      return deleteOldRows(
        db,
        invitations,
        [invitations.id],
        or(
          lt(invitations.acceptedAt, cutoff),
          lt(invitations.revokedAt, cutoff),
          lt(invitations.expiresAt, cutoff),
        ),
      );
    },
    // 24 hours after the last failure, once no wait is still running.
    'sign-in-throttles': (now) =>
      deleteOldRows(
        db,
        loginThrottles,
        [loginThrottles.key],
        and(
          lt(loginThrottles.lastFailureAt, before(now, forgetAfterMs)),
          or(isNull(loginThrottles.blockedUntil), lt(loginThrottles.blockedUntil, now)),
        ),
      ),
    // An Owner's devices and countries unused for 400 days.
    'devices-and-countries': async (now) => {
      const cutoff = before(now, deviceDays * 24 * 60 * 60_000);
      return (
        (await deleteOldRows(
          db,
          knownDevices,
          [knownDevices.id],
          lt(knownDevices.lastSeenAt, cutoff),
        )) +
        (await deleteOldRows(
          db,
          ownerCountries,
          [ownerCountries.id],
          lt(ownerCountries.lastSeenAt, cutoff),
        ))
      );
    },
  };
}
