// Re-authentication (ADM-2, SPEC-identity §8): destructive actions need a code confirmed on this
// session within the last 5 minutes. New backup codes use it (T20), and so do inviting an Owner,
// changing a role and switching an account off or on (T21).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendError } from '../../http/errors.ts';
import { logSecurityEvent } from '../../security/events.ts';
import type { RequestIdentity } from './tenant.ts';

/** How long a confirmed code counts for (§8). */
export const reauthWindowMs = 5 * 60_000;

type Asking = Pick<RequestIdentity, 'userId' | 'companyId' | 'reauthenticatedAt'>;

/**
 * True when this session confirmed a code in the last 5 minutes. Otherwise it answers 403
 * `REAUTH_REQUIRED`, logs it, and returns false: the route must stop there.
 */
export async function requireRecentReauth(
  request: FastifyRequest,
  reply: FastifyReply,
  me: Asking,
  now: Date,
): Promise<boolean> {
  const confirmedAt = me.reauthenticatedAt?.getTime();
  if (confirmedAt !== undefined && now.getTime() - confirmedAt < reauthWindowMs) return true;
  logSecurityEvent(request, 'reauth_required', 'blocked', {
    userId: me.userId,
    companyId: me.companyId,
  });
  await sendError(request, reply, 403, { code: 'REAUTH_REQUIRED' });
  return false;
}
