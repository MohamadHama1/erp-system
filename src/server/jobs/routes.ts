// POST /api/jobs/daily (SPEC-privacy §11, option A): hPanel's cron starts the daily job here, with
// JOBS_TOKEN as a bearer token. The token is the only way in: no session, no cookie, so the CSRF
// check doesn't apply (access 'job').
// - The token is checked in constant time in preParsing: after every onRequest hook, so the rate
//   limit (10 calls an hour per IP) has counted the call, and before the body is read.
// - Without it the hook fails with a 404, which the app's error handler answers with the same body as
//   an address that doesn't exist, and the refusal is logged. The handler never runs. The code is
//   public, so this isn't hiding the route; it gives scanners nothing.
// - The answer carries step names, counts and error codes only.
//
// POST /api/jobs/demo-cleanup (SPEC-website §9.3, T24d) works the same way: every 10 minutes it
// deletes the demo companies whose two hours are over. The two share the limit: 7 calls an hour.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, preParsingHookHandler } from 'fastify';
import type { AppConfig } from '../config/env.ts';
import { sendError } from '../http/errors.ts';
import { noBody } from '../http/validation.ts';
import { logSecurityEvent } from '../security/events.ts';
import { strictLimit } from '../security/rate-limit.ts';
import { JobAlreadyRunning, type DailyRun } from './daily.ts';

const hour = 60 * 60_000;
export const jobCallsPerHour = 10;

const digest = (value: string) => createHash('sha256').update(value, 'utf8').digest();

/** Whether `header` is `Bearer <token>`, compared in constant time. False without a token. */
export function bearerMatches(header: string | undefined, token: string | undefined): boolean {
  if (token === undefined || header === undefined) return false;
  const given = /^Bearer (\S{1,512})$/.exec(header)?.[1];
  if (given === undefined) return false;
  return timingSafeEqual(digest(given), digest(token));
}

export function registerJobRoutes(
  app: FastifyInstance,
  options: {
    config: Pick<AppConfig, 'jobsToken'>;
    bucketKey: Buffer;
    runDaily: (request: FastifyRequest) => Promise<DailyRun>;
    /** Deletes the demo companies whose time is over, and says how many. */
    cleanUpDemos: (request: FastifyRequest) => Promise<number>;
  },
): void {
  const { config, bucketKey, runDaily, cleanUpDemos } = options;
  const needsToken: preParsingHookHandler = (request, _reply, payload, done) => {
    const header = request.headers.authorization;
    if (bearerMatches(header, config.jobsToken)) {
      done(null, payload);
      return;
    }
    logSecurityEvent(request, 'job_trigger_refused', 'blocked', {
      reason: header === undefined ? 'no-token' : 'wrong-token',
    });
    done(Object.assign(new Error('no job token'), { statusCode: 404 }));
  };
  const job = {
    config: {
      access: 'job' as const,
      rateLimit: strictLimit('jobs', jobCallsPerHour, hour, bucketKey),
    },
    schema: { body: noBody },
    preParsing: needsToken,
  };

  app.post('/api/jobs/demo-cleanup', job, async (request, reply) => {
    const deleted = await cleanUpDemos(request);
    void reply.header('cache-control', 'no-store');
    return { deleted };
  });

  app.post('/api/jobs/daily', job, async (request, reply) => {
    try {
      const run = await runDaily(request);
      void reply.header('cache-control', 'no-store');
      return {
        outcome: run.outcome,
        steps: run.steps,
        ...(run.missedSince ? { missedSince: run.missedSince.toISOString() } : {}),
      };
    } catch (error) {
      if (error instanceof JobAlreadyRunning) {
        return sendError(request, reply, 409, { code: 'JOB_RUNNING' });
      }
      throw error;
    }
  });
}
