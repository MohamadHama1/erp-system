// Security events (LOG-1): one structured line per event, with the event name, outcome, client IP,
// user agent and request ID. The message also says what happened, because Hostinger's log API only
// shows the message (T05). From T24 each event is also stored in the security log table, through
// the writer security-log.ts attaches to every request.
// LOG-2: an event's details keep only the allowlisted keys below, with emails masked again and
// text cut short, in the app log line and the table alike.
import type { FastifyRequest } from 'fastify';
import type { SecurityEvent, SecurityOutcome } from '../../shared/security-events.ts';
import { pathOnly } from '../logger.ts';

export {
  securityEventNames,
  type SecurityEvent,
  type SecurityOutcome,
} from '../../shared/security-events.ts';

/** Keys an event's details may have (LOG-2). Anything else is dropped before it's logged or stored. */
export const detailKeys = [
  'account',
  'alert',
  /** The random ID of a customer who was exported or deleted, never their name (T32). */
  'customerId',
  /** The random ID of a quote or an invoice, never its number (SPEC-sales §17). */
  'documentId',
  'email',
  /** The random ID of an expense, never its supplier (SPEC-finance §15). */
  'expenseId',
  'failures',
  /** The names of the fields that changed, never their values (SPEC-company §9.3). */
  'fields',
  'from',
  'invitationId',
  'limit',
  'method',
  'permission',
  'reason',
  'result',
  'role',
  /** An export's scope: `company`, `member` or `customer` (SPEC-privacy §5.3). */
  'scope',
  'sessionsEnded',
  'step',
  'to',
  'workspaces',
] as const;

type DetailKey = (typeof detailKeys)[number];

/**
 * What an event may say. `userId` (who acted), `companyId` and `memberId` (whom it was about) go to
 * their own columns, and win over the person the session check set.
 */
export type SecurityDetails = Partial<Record<DetailKey, string | number>> & {
  userId?: string;
  /** null: no company's event, even when someone signed in made the request (the operator's alerts). */
  companyId?: string | null;
  memberId?: string;
};

/** Longest text kept in a detail (LOG-2). */
export const detailTextLimit = 100;

/** The allowlisted details only: emails masked again, text cut short, odd values dropped. */
export function cleanDetails(details: SecurityDetails): Record<string, string | number> {
  const clean: Record<string, string | number> = {};
  const given = details as Record<string, unknown>;
  for (const key of detailKeys) {
    const value = given[key];
    if (typeof value === 'number' && Number.isFinite(value)) clean[key] = value;
    if (typeof value !== 'string') continue;
    // maskEmail leaves an already masked address as it is.
    clean[key] = (key === 'email' ? maskEmail(value) : value).slice(0, detailTextLimit);
  }
  return clean;
}

/** One stored row of the security log, as security-log.ts writes it. */
export interface SecurityEventRecord {
  event: SecurityEvent;
  outcome: SecurityOutcome;
  companyId: string | null;
  userId: string | null;
  targetUserId: string | null;
  ip: string;
  userAgent: string;
  requestId: string;
  method: string;
  path: string;
  details: Record<string, string | number>;
}

export type SecurityEventWriter = (record: SecurityEventRecord) => void;

// Set for each request by security-log.ts and ops-alerts.ts, so this module needs no database.
const writers = new WeakMap<FastifyRequest, SecurityEventWriter[]>();

/**
 * Called for every request by the security log, which stores its events through `write`, and by
 * the operator's alerts, which count them.
 */
export function attachSecurityLog(request: FastifyRequest, write: SecurityEventWriter): void {
  writers.set(request, [...(writers.get(request) ?? []), write]);
}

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
  details: SecurityDetails = {},
): void {
  const path = pathOnly(request.url);
  const actor = actors.get(request);
  const userId = details.userId ?? actor?.userId;
  const companyId =
    details.companyId === null ? undefined : (details.companyId ?? actor?.companyId);
  const targetUserId = details.memberId;
  const clean = cleanDetails(details);
  const userAgent = (request.headers['user-agent'] ?? '').slice(0, 200);
  request.log.warn(
    {
      securityEvent: event,
      outcome,
      method: request.method,
      path,
      ip: request.ip,
      userAgent,
      ...(userId === undefined ? {} : { userId }),
      ...(companyId === undefined ? {} : { companyId }),
      ...(targetUserId === undefined ? {} : { memberId: targetUserId }),
      ...clean,
    },
    `security: ${event} (${outcome}) ${request.method} ${path}`,
  );
  const record: SecurityEventRecord = {
    event,
    outcome,
    companyId: companyId ?? null,
    userId: userId ?? null,
    targetUserId: targetUserId ?? null,
    ip: request.ip,
    userAgent,
    requestId: String(request.id),
    method: request.method.slice(0, 10),
    path: path.slice(0, 200),
    details: clean,
  };
  for (const write of writers.get(request) ?? []) write(record);
}
