// Rate limiting (SPEC-platform §7, RATE-1).
// - Counters live in MariaDB (rate_limit_counters), so they survive restarts and are shared by
//   every process. The in-memory store is only for tests without a database.
// - Fails closed: if the counters can't be read, the request is refused with 503.
// - Client IPs are never stored: the bucket key is a keyed hash of the IP (COMPLIANCE.md §1).
//   IPv6 addresses are grouped by /64, so one visitor can't rotate addresses to dodge the limit.
import fastifyRateLimit, {
  normalizeIP,
  type FastifyRateLimitStore,
  type FastifyRateLimitStoreCtor,
  type RateLimitOptions,
} from '@fastify/rate-limit';
import { and, eq, lt, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { deleteOldRows } from '../db/batches.ts';
import type { Database } from '../db/client.ts';
import { rateLimitCounters } from '../db/schema/index.ts';
import { logSecurityEvent } from './events.ts';
import { keyedHash } from './keys.ts';

/** RATE-1 "everything else": 100 requests per minute per IP. */
export const generalLimit = { max: 100, timeWindow: 60_000 } as const;

/** Thrown when the counters can't be reached. Its 503 status makes the request fail closed. */
export class RateLimitStoreUnavailable extends Error {
  readonly statusCode = 503;

  constructor(cause: unknown) {
    super('rate limit store unavailable', { cause });
    this.name = 'RateLimitStoreUnavailable';
  }
}

/** A bucket like `all:3f9a…`: the scope plus a keyed hash of the client's IP (or /64 for IPv6). */
export function bucketFor(scope: string, ip: string, hashKey: Buffer): string {
  return `${scope}:${keyedHash(hashKey, normalizeIP(ip, 64))}`;
}

/** Deletes counters whose window has ended. Runs every 100th count, and in the daily job (T30). */
export function deleteExpiredCounters(db: Database, now: Date): Promise<number> {
  return deleteOldRows(
    db,
    rateLimitCounters,
    [rateLimitCounters.bucket, rateLimitCounters.windowStart],
    lt(rateLimitCounters.expiresAt, now),
  );
}

/** A window of one's own, such as a demo company's two hours, rather than every hour's. */
export interface OneWindow {
  readonly from: Date;
  readonly until: Date;
}

/** Counts one hit in `bucket` for the window `current` falls in, and returns the window's count. */
async function countHit(
  db: Database,
  bucket: string,
  timeWindow: number | OneWindow,
  current: Date,
) {
  let windowStart: Date;
  let expiresAt: Date;
  if (typeof timeWindow === 'number') {
    windowStart = new Date(Math.floor(current.getTime() / timeWindow) * timeWindow);
    expiresAt = new Date(windowStart.getTime() + timeWindow);
  } else {
    ({ from: windowStart, until: expiresAt } = timeWindow);
  }

  // One atomic upsert per hit (§7), then read the count back.
  await db
    .insert(rateLimitCounters)
    .values({ bucket, windowStart, hits: 1, expiresAt })
    .onDuplicateKeyUpdate({ set: { hits: sql`${rateLimitCounters.hits} + 1` } });
  const [row] = await db
    .select({ hits: rateLimitCounters.hits })
    .from(rateLimitCounters)
    .where(
      and(eq(rateLimitCounters.bucket, bucket), eq(rateLimitCounters.windowStart, windowStart)),
    );
  return { current: row?.hits ?? 1, ttl: Math.max(0, expiresAt.getTime() - current.getTime()) };
}

/**
 * A limit on something other than the client's IP, such as an email address (RATE-1: "3 per hour
 * per email"). The value is only stored as a keyed hash. Over the limit, it gives the wait in ms.
 */
export async function overLimitFor(
  db: Database,
  { scope, value, max, timeWindow, hashKey }: PerValueLimit,
  now: Date,
): Promise<number | undefined> {
  const bucket = `${scope}:${keyedHash(hashKey, value)}`;
  const { current, ttl } = await countHit(db, bucket, timeWindow, now);
  return current > max ? ttl : undefined;
}

export interface PerValueLimit {
  scope: string;
  value: string;
  max: number;
  /** In ms, or one window of its own. */
  timeWindow: number | OneWindow;
  hashKey: Buffer;
}

/** A store class for @fastify/rate-limit, backed by the database. */
export function databaseStore(
  db: Database,
  now: () => Date = () => new Date(),
): FastifyRateLimitStoreCtor {
  let counted = 0;

  async function increment(bucket: string, timeWindow: number) {
    const current = now();
    const result = await countHit(db, bucket, timeWindow, current);
    counted += 1;
    if (counted % 100 === 0) await deleteExpiredCounters(db, current);
    return result;
  }

  return class DatabaseRateLimitStore implements FastifyRateLimitStore {
    incr(
      key: string,
      callback: (error: Error | null, result?: { current: number; ttl: number }) => void,
      timeWindow: number,
    ): void {
      increment(key, timeWindow).then(
        (result) => callback(null, result),
        (error: unknown) => callback(new RateLimitStoreUnavailable(error)),
      );
    }

    // The window length comes with every incr() call, so one store serves every route.
    child(): FastifyRateLimitStore {
      return this;
    }
  };
}

export interface RateLimitSetup {
  /** The shared store. Leave it out only in tests, which then count in memory. */
  store?: FastifyRateLimitStoreCtor;
  hashKey: Buffer;
  /** Requests the general limit doesn't count: app.ts passes exact GETs for built static files. */
  isExempt?: (request: FastifyRequest) => boolean;
}

/**
 * Registers the plugin and returns the general limiter as an onRequest hook. app.ts adds it after
 * the security headers, so 429 and 503 answers carry them, and before everything else, so every
 * request counts, including 404s and requests that fail CSRF or access checks.
 */
export async function registerRateLimit(
  app: FastifyInstance,
  { store, hashKey, isExempt }: RateLimitSetup,
): Promise<void> {
  await app.register(fastifyRateLimit, {
    global: false, // the general limit is the hook below; routes can add stricter ones
    ...(store ? { store } : {}),
    skipOnError: false, // fail closed (§7)
    keyGenerator: (request: FastifyRequest) => bucketFor('all', request.ip, hashKey),
    addHeadersOnExceeding: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
    },
    addHeaders: {
      'x-ratelimit-limit': true,
      'x-ratelimit-remaining': true,
      'x-ratelimit-reset': true,
      'retry-after': true,
    },
    errorResponseBuilder: (_request, context) =>
      Object.assign(new Error('rate limit exceeded'), { statusCode: context.statusCode }),
    // The bucket starts with the limit's name, such as `all:` or `login:` (LOG-1: which limit).
    onExceeded: (request, key) =>
      logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', {
        limit: key.split(':', 1)[0] ?? 'unknown',
      }),
  });

  // The plugin runs only one limiter per request. Routes with their own (stricter) limit get that
  // one instead of the general limit; every other route, and every 404, gets the general one.
  const general = app.rateLimit({ ...generalLimit });
  app.addHook('onRequest', async (request, reply) => {
    if (request.routeOptions.config.rateLimit) return;
    if (isExempt?.(request)) return;
    await general.call(app, request, reply);
  });
}

/**
 * A stricter limit for one route, e.g. login (RATE-1): `config: { rateLimit: strictLimit(...) }`.
 * It counts in its own bucket, instead of the general limit for that route.
 */
export function strictLimit(
  scope: string,
  max: number,
  timeWindow: number,
  hashKey: Buffer,
): RateLimitOptions {
  return {
    max,
    timeWindow,
    keyGenerator: (request: FastifyRequest) => bucketFor(scope, request.ip, hashKey),
  };
}

/**
 * A stricter limit per session, e.g. re-authentication (RATE-1, SPEC-identity §13): counted by a
 * keyed hash of the session cookie, or by IP when there isn't one (the guard then answers 401).
 */
export function sessionLimit(
  scope: string,
  max: number,
  timeWindow: number,
  hashKey: Buffer,
  cookieName: string,
): RateLimitOptions {
  return {
    max,
    timeWindow,
    keyGenerator: (request: FastifyRequest) => {
      const cookie = request.cookies[cookieName];
      if (cookie === undefined) return bucketFor(scope, request.ip, hashKey);
      return `${scope}:session:${keyedHash(hashKey, cookie)}`;
    },
  };
}
