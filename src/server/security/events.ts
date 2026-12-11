// Security events (LOG-1): one structured line per event, with the event name, outcome, client IP,
// user agent and request ID. The message also says what happened, because Hostinger's log API only
// shows the message (T05). From T24 the same events also go to the database security log.
import type { FastifyRequest } from 'fastify';
import { pathOnly } from '../logger.ts';

export type SecurityEvent =
  | 'rate_limit_exceeded'
  | 'rate_limit_store_unavailable'
  | 'csrf_rejected'
  | 'origin_rejected'
  // Company sign-up (SPEC-identity §6, T18)
  | 'signup_requested'
  | 'signup_blocked'
  | 'signup_completed'
  | 'signup_link_invalid'
  // Sign-in and sessions (SPEC-identity §7, T19)
  | 'login_succeeded'
  | 'login_failed'
  | 'login_throttled'
  | 'logout'
  | 'session_refused'
  | 'workspace_reminder_requested'
  // Two-factor authentication and re-authentication (SPEC-identity §8, T20)
  | 'two_factor_challenged'
  | 'two_factor_failed'
  | 'two_factor_locked'
  | 'two_factor_enabled'
  | 'reauthenticated'
  | 'reauth_failed'
  | 'reauth_required'
  | 'backup_codes_regenerated'
  // Permissions (SPEC-identity §10, from T21)
  | 'access_denied'
  // Invitations and members (SPEC-identity §9, T21)
  | 'invitation_sent'
  | 'invitation_resent'
  | 'invitation_revoked'
  | 'invitation_accepted'
  | 'invitation_link_invalid'
  | 'role_changed'
  | 'member_disabled'
  | 'member_enabled'
  // Resetting a member's lost 2FA (SPEC-identity "T23: design")
  | 'two_factor_reset'
  // Password reset (SPEC-identity §9, T22)
  | 'password_reset_requested'
  | 'password_reset_completed'
  | 'password_reset_link_invalid';

export type SecurityOutcome = 'succeeded' | 'blocked' | 'failed';

/**
 * An email address as logs may show it (LOG-2): the first character, then `***`, then the domain.
 * `anna.berg@example.com` becomes `a***@example.com`. Anything that isn't an address becomes `***`.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return '***';
  return `${email[0]}***${email.slice(at)}`;
}

/** Who a request is from, once the session check knows (identity, T19). */
interface SecurityActor {
  userId: string;
  companyId: string;
}

// Kept beside the request rather than on it, so this platform code needs nothing from identity.
const actors = new WeakMap<FastifyRequest, SecurityActor>();

/**
 * Called by the session check once it knows who is signed in. Every security event logged for the
 * request after that says who, the access guard's refusals included (LOG-1).
 */
export function setSecurityActor(request: FastifyRequest, actor: SecurityActor): void {
  actors.set(request, actor);
}

export function logSecurityEvent(
  request: FastifyRequest,
  event: SecurityEvent,
  outcome: SecurityOutcome,
  details: Record<string, string | number> = {},
): void {
  const path = pathOnly(request.url);
  request.log.warn(
    {
      securityEvent: event,
      outcome,
      method: request.method,
      path,
      ip: request.ip,
      userAgent: (request.headers['user-agent'] ?? '').slice(0, 200),
      ...actors.get(request),
      ...details,
    },
    `security: ${event} (${outcome}) ${request.method} ${path}`,
  );
}
