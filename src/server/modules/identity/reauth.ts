// Re-authentication (ADM-2, SPEC-identity §8): destructive actions need a code confirmed on this
// session within the last 5 minutes. New backup codes use it (T20), and so do inviting an Owner,
// changing a role and switching an account off or on (T21). In a demo company nobody has a code to
// confirm, so none of it can be done there (T24d).
import type { FastifyReply, FastifyRequest } from 'fastify';
import { sendError } from '../../http/errors.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { refuseInDemo, type RequestIdentity } from './tenant.ts';

/** How long a confirmed code counts for (§8). */
export const reauthWindowMs = 5 * 60_000;

type Asking = Pick<RequestIdentity, 'userId' | 'companyId' | 'reauthenticatedAt' | 'demoEndsAt'>;

/**
 * True when this session confirmed a code in the last 5 minutes. Otherwise it answers 403
 * `REAUTH_REQUIRED` (`DEMO_COMPANY` in a demo company), logs it, and returns false: the route must
 * stop there.
 */
export async function requireRecentReauth(
  request: FastifyRequest,
  reply: FastifyReply,
  me: Asking,
  now: Date,
): Promise<boolean> {
  if (me.demoEndsAt !== null) {
    await refuseInDemo(request, reply);
    return false;
  }
  const confirmedAt = me.reauthenticatedAt?.getTime();
  if (confirmedAt !== undefined && now.getTime() - confirmedAt < reauthWindowMs) return true;
  logSecurityEvent(request, 'reauth_required', 'blocked', {
    userId: me.userId,
    companyId: me.companyId,
  });
  await sendError(request, reply, 403, { code: 'REAUTH_REQUIRED' });
  return false;
}
