// POST /api/demo (SPEC-website §9.3, T24d): makes the visitor a demo company of their own and signs
// them in as its Owner. Public, so it's limited twice (RATE-1): 3 an hour per IP, and 50 demo
// companies at once. Over either it answers 429, and `demo_refused` says which one it was.
import type { FastifyInstance } from 'fastify';
import { demoBody } from '../../../shared/identity/demo.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { strictLimit } from '../../security/rate-limit.ts';
import type { StartDemoSession } from '../identity/demo-session.ts';
import type { Demos } from '../identity/demo.ts';
import { fillDemoCompany, type FillSources } from './fill.ts';

const minute = 60_000;
/** Demos one IP can start in an hour. */
export const demosPerHour = 3;
/** How long to wait when all 50 are taken: the clean-up runs this often. */
const retryAfterSeconds = (10 * minute) / 1000;

export interface DemoRouteOptions {
  readonly bucketKey: Buffer;
  readonly demos: Demos;
  readonly startSession: StartDemoSession;
  readonly sources: FillSources;
  readonly erase: (companyId: string, now: Date) => Promise<unknown>;
  readonly now: () => Date;
}

/** Runs one at a time, in turn: filling a demo is a second or two of steady work. */
function inTurn(): <T>(work: () => Promise<T>) => Promise<T> {
  let last: Promise<unknown> = Promise.resolve();
  return (work) => {
    const mine = last.then(work);
    last = mine.catch(() => undefined);
    return mine;
  };
}

export function registerDemoRoutes(app: FastifyInstance, options: DemoRouteOptions): void {
  const { bucketKey, demos, startSession, sources, erase, now } = options;
  const takeTurns = inTurn();

  app.withTypeProvider<ZodTypeProvider>().post(
    '/api/demo',
    {
      config: {
        access: 'public',
        rateLimit: {
          ...strictLimit('demo', demosPerHour, 60 * minute, bucketKey),
          onExceeded: (request) =>
            logSecurityEvent(request, 'demo_refused', 'blocked', { limit: 'per-hour' }),
        },
      },
      schema: { body: demoBody },
    },
    async (request, reply) => {
      const at = now();
      const demo = await demos.open(request.body.country, at);
      if (demo === undefined) {
        logSecurityEvent(request, 'demo_refused', 'blocked', { limit: 'at-once' });
        void reply.header('retry-after', retryAfterSeconds);
        return sendError(request, reply, 429);
      }
      try {
        await takeTurns(() => fillDemoCompany(sources, demo, at));
      } catch (error) {
        // Half a company is no use to anyone. If this fails too, the clean-up takes it in two hours.
        await erase(demo.companyId, at).catch((failure: unknown) => {
          request.log.error({ err: failure }, 'an unfinished demo company was left behind');
        });
        throw error;
      }
      const session = await startSession(request, reply, demo, at);
      logSecurityEvent(request, 'demo_started', 'succeeded', {
        userId: demo.ownerId,
        companyId: demo.companyId,
      });
      return reply.code(201).send(session);
    },
  );
}
