// The operator's alerts (LOG-3, SPEC-identity "T24: design", part 3):
// - 20 or more refused sign-ins from one IP in 5 minutes (a wrong password or code, or the sign-in
//   limit): at most once an hour per IP.
// - 10 or more 5xx answers in 5 minutes: at most once an hour.
// They go to OPS_ALERT_EMAIL, in English like the app log, and the app log gets a line either way:
// without OPS_ALERT_EMAIL (allowed outside production) that line is the alert.
// Counts live in memory, in 5-minute windows (repeat-counter.ts). The app runs as one process, so
// a restart only delays an alert. Memory is bounded: past 10,000 IPs the counts start again.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Mailer } from '../mail/mailer.ts';
import { createRepeatCounter } from './repeat-counter.ts';
import {
  attachSecurityLog,
  logSecurityEvent,
  maskEmail,
  type SecurityEventRecord,
} from './events.ts';

export const opsWindowMs = 5 * 60_000;
export const opsQuietMs = 60 * 60_000;
export const refusedSignInsToAlert = 20;
export const serverErrorsToAlert = 10;
const ipsKept = 10_000;

/** The limits on the sign-in routes: the password step and the code step (T19, T20). */
const signInLimits = new Set(['sign-in', 'sign-in-2fa']);

/** A wrong password or code, or the sign-in limit. */
export function isRefusedSignIn(record: Pick<SecurityEventRecord, 'event' | 'details'>): boolean {
  switch (record.event) {
    case 'login_failed':
    case 'login_throttled':
    case 'two_factor_failed':
      return true;
    case 'rate_limit_exceeded':
      return signInLimits.has(String(record.details.limit));
    default:
      return false;
  }
}

/** Which operator alert was sent, as `alert_sent` records it. */
export type OpsAlertKind = 'ops-sign-ins' | 'ops-errors';

interface OpsEmail {
  subject: string;
  text: string;
}

export function opsSignInsEmail(details: { ip: string; count: number; minutes: number }): OpsEmail {
  return {
    subject: 'ERP System: many refused sign-ins from one address',
    text: `${details.count} sign-ins from ${details.ip} were refused in the last ${details.minutes} minutes: wrong passwords or codes, or the sign-in limit.

The security_events table has each one. The next alert for this address comes in an hour at the earliest.`,
  };
}

export function opsErrorsEmail(details: { count: number; minutes: number }): OpsEmail {
  return {
    subject: 'ERP System: server errors',
    text: `The server answered ${details.count} requests with an error (5xx) in the last ${details.minutes} minutes. The app log has the details.

The next alert comes in an hour at the earliest.`,
  };
}

/** True if `key` may alert at `at`: its last alert was over an hour ago. Then that's now. */
function createQuietHour(): (key: string, at: number) => boolean {
  const lastAlert = new Map<string, number>();
  return (key, at) => {
    const last = lastAlert.get(key);
    if (last !== undefined && at - last < opsQuietMs) return false;
    if (lastAlert.size >= ipsKept) lastAlert.clear();
    lastAlert.set(key, at);
    return true;
  };
}

export interface OpsAlertOptions {
  /** OPS_ALERT_EMAIL. Without it, the alerts go to the app log only. */
  to: string | undefined;
  mailer: Mailer | undefined;
  /** The clock. Tests move it; everywhere else it's the real time. */
  now?: () => Date;
}

/** Watches every request's security events and answers. buildApp calls it after the security log. */
export function registerOpsAlerts(app: FastifyInstance, options: OpsAlertOptions): void {
  const now = options.now ?? (() => new Date());
  const { to, mailer } = options;
  const counts = createRepeatCounter(opsWindowMs, ipsKept);
  const mayAlert = createQuietHour();
  const pending = new Set<Promise<void>>();

  function send(request: FastifyRequest, kind: OpsAlertKind, email: OpsEmail): void {
    request.log.error({ opsAlert: kind }, `operator alert: ${email.subject}`);
    if (to === undefined || mailer === undefined) return;
    const sending: Promise<void> = mailer
      .send({ to, ...email })
      .catch((error: unknown) => {
        const code = (error as { code?: string }).code ?? 'unknown';
        request.log.error({ mailError: code, opsAlert: kind }, 'mail: operator alert not sent');
      })
      .finally(() => pending.delete(sending));
    pending.add(sending);
    // Not a company's event, even when the request is from someone signed in.
    logSecurityEvent(request, 'alert_sent', 'succeeded', {
      companyId: null,
      alert: kind,
      email: maskEmail(to),
    });
  }

  const minutes = opsWindowMs / 60_000;

  /** Counts one more: true at `limit` or over in the window, unless this key alerted within the hour. */
  function reaches(key: string, limit: number): boolean {
    const at = now().getTime();
    return counts.hit(key, at) >= limit && mayAlert(key, at);
  }

  app.addHook('onRequest', (request, _reply, done) => {
    attachSecurityLog(request, (record) => {
      if (isRefusedSignIn(record) && reaches(`sign-in ${record.ip}`, refusedSignInsToAlert)) {
        const email = opsSignInsEmail({ ip: record.ip, count: refusedSignInsToAlert, minutes });
        send(request, 'ops-sign-ins', email);
      }
    });
    done();
  });

  app.addHook('onResponse', (request, reply, done) => {
    if (reply.statusCode >= 500 && reaches('5xx', serverErrorsToAlert)) {
      send(request, 'ops-errors', opsErrorsEmail({ count: serverErrorsToAlert, minutes }));
    }
    done();
  });

  app.addHook('onClose', async () => {
    await Promise.allSettled(pending);
  });
}
