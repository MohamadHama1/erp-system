// The security log's writer (LOG-1, LOG-4, SPEC-identity §11 and "T24: design"). Every security
// event logged for a request is also stored in `security_events`:
// - The answer waits for the request's events, so a client never sees an outcome whose event is
//   missing. If the database refuses, the app log keeps the line and says so, and the answer still
//   goes out: the log mustn't take the app down.
// - Refused requests can come in floods, so the noisy events store at most one row per event, IP,
//   person and minute. The app log keeps every line.
// - Events older than 90 days are deleted by the daily job (T30, SPEC-privacy §10). The table's
//   triggers refuse any other delete, and every update (migration 0007).
import { randomUUID } from 'node:crypto';
import { lt, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { deleteOldRows } from '../db/batches.ts';
import type { Database } from '../db/client.ts';
import { errorCode } from '../db/error-code.ts';
import { securityEvents } from '../db/schema/index.ts';
import { attachSecurityLog, type SecurityEvent, type SecurityEventRecord } from './events.ts';

export interface SecurityLogOptions {
  db: Database;
  /** The clock for `created_at`. Tests move it; everywhere else it's the real time. */
  now?: () => Date;
}

/** Events a client can cause over and over, so each is stored once per IP, person and minute. */
export const noisyEvents: ReadonlySet<SecurityEvent> = new Set<SecurityEvent>([
  'rate_limit_exceeded',
  'csrf_rejected',
  'origin_rejected',
  'access_denied',
  'session_refused',
  'reauth_required',
  'demo_refused',
]);

/** Most keys the flood guard remembers before it starts again. */
const floodGuardKeys = 10_000;

/** True the first time a key is seen in a minute. Memory is bounded: past the cap it starts again. */
export function createFloodGuard(): (key: string, at: Date) => boolean {
  const seen = new Map<string, number>();
  return (key, at) => {
    const minute = Math.floor(at.getTime() / 60_000);
    if (seen.get(key) === minute) return false;
    if (seen.size >= floodGuardKeys) seen.clear();
    seen.set(key, minute);
    return true;
  };
}

/**
 * Deletes events more than 90 days old, by the database's own clock, so the triggers agree with
 * the cutoff. Returns how many went.
 */
export function deleteExpiredSecurityEvents(db: Database): Promise<number> {
  return deleteOldRows(
    db,
    securityEvents,
    [securityEvents.id],
    lt(securityEvents.createdAt, sql`UTC_TIMESTAMP(3) - INTERVAL 90 DAY`),
  );
}

/** Stores every request's security events. buildApp calls it before any other hook. */
export function registerSecurityLog(app: FastifyInstance, options: SecurityLogOptions): void {
  const { db } = options;
  const now = options.now ?? (() => new Date());
  const firstThisMinute = createFloodGuard();
  const pending = new Set<Promise<void>>();
  const byRequest = new WeakMap<FastifyRequest, Promise<void>[]>();

  function store(request: FastifyRequest, record: SecurityEventRecord): void {
    const at = now();
    const key = `${record.event}|${record.ip}|${record.userId ?? ''}`;
    if (noisyEvents.has(record.event) && !firstThisMinute(key, at)) return;
    const writing: Promise<void> = db
      .insert(securityEvents)
      .values({ ...record, id: randomUUID(), createdAt: at })
      .then(
        () => undefined,
        (error: unknown) => {
          request.log.error(
            { securityEvent: record.event, dbError: errorCode(error) ?? 'unknown' },
            `security event not stored: ${record.event}`,
          );
        },
      )
      .finally(() => pending.delete(writing));
    pending.add(writing);
    const writes = byRequest.get(request) ?? [];
    writes.push(writing);
    byRequest.set(request, writes);
  }

  app.addHook('onRequest', (request, _reply, done) => {
    attachSecurityLog(request, (record) => store(request, record));
    done();
  });

  // The answer waits for its events. Each write already handles its own failure.
  app.addHook('onSend', async (request, _reply, payload) => {
    const writes = byRequest.get(request);
    if (writes !== undefined) await Promise.all(writes);
    return payload;
  });

  app.addHook('onClose', async () => {
    await Promise.allSettled(pending);
  });
}
