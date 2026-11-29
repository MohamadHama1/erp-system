// Security events (LOG-1): one structured line per event, with the event name, outcome, client IP,
// user agent and request ID. The message also says what happened, because Hostinger's log API only
// shows the message (T05). From T24 the same events also go to the database security log.
import type { FastifyRequest } from 'fastify';
import { pathOnly } from '../logger.ts';

export type SecurityEvent =
  'rate_limit_exceeded' | 'rate_limit_store_unavailable' | 'csrf_rejected' | 'origin_rejected';

export function logSecurityEvent(
  request: FastifyRequest,
  event: SecurityEvent,
  outcome: 'blocked' | 'failed',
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
      ...details,
    },
    `security: ${event} (${outcome}) ${request.method} ${path}`,
  );
}
