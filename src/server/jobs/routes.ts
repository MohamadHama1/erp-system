// POST /api/jobs/daily (SPEC-privacy §11, option A): hPanel's cron starts the daily job here, with
// JOBS_TOKEN as a bearer token. The token is the only way in: no session, no cookie, so the CSRF
// check doesn't apply (access 'job').
// - The token is checked in constant time in preParsing: after every onRequest hook, so the rate
//   limit (10 calls an hour per IP) has counted the call, and before the body is read.
// - Without it the hook fails with a 404, which the app's error handler answers with the same body as
//   an address that doesn't exist, and the refusal is logged. The handler never runs. The code is
//   public, so this isn't hiding the route; it gives scanners nothing.
// - The answer carries step names, counts and error codes only.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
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
    runDaily: () => Promise<DailyRun>;
  },
): void {
  const { config, bucketKey, runDaily } = options;
  app.post(
    '/api/jobs/daily',
    {
      config: {
        access: 'job',
        rateLimit: strictLimit('jobs', jobCallsPerHour, hour, bucketKey),
      },
      schema: { body: noBody },
      preParsing: (request, _reply, payload, done) => {
        const header = request.headers.authorization;
        if (bearerMatches(header, config.jobsToken)) {
          done(null, payload);
          return;
        }
        logSecurityEvent(request, 'job_trigger_refused', 'blocked', {
          reason: header === undefined ? 'no-token' : 'wrong-token',
        });
        done(Object.assign(new Error('no job token'), { statusCode: 404 }));
      },
    },
    async (request, reply) => {
      try {
        const run = await runDaily();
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
    },
  );
}
