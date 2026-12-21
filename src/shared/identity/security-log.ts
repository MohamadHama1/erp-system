// The Owner's security log page (SPEC-identity §11, "T24: design", part 2), shared by the browser
// and the server: the filters it sends, the page of events it gets back, and which details each
// event shows. The server checks the filters again (INP-1) and reads only the Owner's company.
import { z } from 'zod';
import {
  securityEventNames,
  type SecurityEvent,
  type SecurityOutcome,
} from '../security-events.ts';

/** Events per page, newest first. */
export const securityLogPageSize = 50;

/** Where the next page starts: the last event's time in ms, a dot, and its ID. */
const cursor = z.string().regex(/^\d{1,15}\.[0-9a-f-]{36}$/);

export const securityLogQuery = z
  .object({
    /** Events by this person, or about them. */
    person: z.uuid().optional(),
    event: z.enum(securityEventNames).optional(),
    /** From this instant, included. The browser turns the Owner's local dates into instants. */
    from: z.iso.datetime().optional(),
    /** Up to this instant, not included. */
    to: z.iso.datetime().optional(),
    before: cursor.optional(),
  })
  .strict();

export function cursorOf(entry: Pick<SecurityLogEntry, 'at' | 'id'>): string {
  return `${new Date(entry.at).getTime()}.${entry.id}`;
}

export function parseCursor(value: string): { at: Date; id: string } {
  const dot = value.indexOf('.');
  return { at: new Date(Number(value.slice(0, dot))), id: value.slice(dot + 1) };
}

/** Someone in the Owner's company. `name` is empty for someone no longer in it. */
export interface LogPerson {
  id: string;
  name: string | null;
}

export interface SecurityLogEntry {
  id: string;
  /** ISO 8601, UTC. */
  at: string;
  event: SecurityEvent;
  outcome: SecurityOutcome;
  /** Who acted, when known. */
  actor: LogPerson | null;
  /** Whom it was about, such as the member whose role changed. */
  subject: LogPerson | null;
  ip: string;
  userAgent: string;
  /** Only the details this event shows (`shownDetails`). */
  details: Partial<Record<ShownDetail, string | number>>;
}

export interface SecurityLogPage {
  events: SecurityLogEntry[];
  /** The cursor for "Show older", or null when there's nothing older. */
  next: string | null;
}

export type ShownDetail =
  | 'alert'
  | 'email'
  | 'from'
  | 'limit'
  | 'method'
  | 'permission'
  | 'role'
  | 'scope'
  | 'sessionsEnded'
  | 'to';

/**
 * The details an Owner sees for each event. Anything else stays in the operator's view only. A
 * failed sign-in shows the masked email typed, never its reason: the reason can say the password
 * was right for an account in another company (TEN-1).
 */
export const shownDetails: Partial<Record<SecurityEvent, readonly ShownDetail[]>> = {
  login_failed: ['email'],
  login_throttled: ['email'],
  login_succeeded: ['method'],
  two_factor_challenged: ['email'],
  two_factor_failed: ['method'],
  reauth_failed: ['method'],
  access_denied: ['permission'],
  rate_limit_exceeded: ['limit'],
  invitation_sent: ['email', 'role'],
  invitation_resent: ['email', 'role'],
  invitation_revoked: ['email', 'role'],
  invitation_accepted: ['role'],
  role_changed: ['from', 'to'],
  two_factor_reset: ['sessionsEnded'],
  password_reset_completed: ['sessionsEnded'],
  alert_sent: ['alert', 'email'],
  privacy_exported: ['scope'],
  // The deleted person's masked email: their name is gone with their account.
  privacy_person_deleted: ['email'],
};
