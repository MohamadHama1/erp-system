// Password reset (SPEC-identity §9, "T22: design and threat model"). All three routes are public,
// outside the workspace path (a password is the person's, not a company's), and rate limited
// (RATE-1); the global CSRF and Origin checks apply (SES-3). Asking for a link always answers the
// same, and does the same work for every email before answering (AUTH-5). The token comes from
// the link's #fragment in the request body, so it's never in a URL or a log (LOG-2).
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  passwordResetCompleteBody,
  passwordResetLookupBody,
  passwordResetRequestBody,
  type PasswordResetDone,
  type PasswordResetInfo,
} from '../../../shared/identity/password-reset.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { users } from '../../db/schema/index.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent, maskEmail } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { overLimitFor, strictLimit } from '../../security/rate-limit.ts';
import type { AfterAnswer, Deliver } from './delivery.ts';
import { passwordChangedEmail, passwordResetEmail } from './emails.ts';
import { issueResetLink, lookUpResetLink, resetPassword } from './password-reset.ts';
import type { LoginThrottle } from './throttle.ts';

const minute = 60_000;
const hour = 60 * minute;

export interface PasswordResetRouteOptions {
  config: AppConfig;
  db: Database;
  now: () => Date;
  throttle: LoginThrottle;
  delivererFor: (request: FastifyRequest) => Deliver;
  afterAnswerFor: (request: FastifyRequest) => AfterAnswer;
}

export function registerPasswordResetRoutes(
  app: FastifyInstance,
  options: PasswordResetRouteOptions,
): void {
  const { config, db, now, throttle, delivererFor, afterAnswerFor } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');

  routes.post(
    '/api/password-reset',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('password-reset', 10, hour, bucketKey),
      },
      schema: { body: passwordResetRequestBody },
    },
    async (request, reply) => {
      const { email, language } = request.body;
      const waitMs = await overLimitFor(
        db,
        {
          scope: 'password-reset-email',
          value: email,
          max: 3,
          timeWindow: hour,
          hashKey: bucketKey,
        },
        now(),
      );
      if (waitMs !== undefined) {
        logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', {
          scope: 'password-reset-email',
        });
        void reply.header('retry-after', Math.ceil(waitMs / 1000));
        return sendError(request, reply, 429);
      }

      // One read, whether or not the email has an account. The link is made after the answer.
      const [person] = await db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);
      if (person !== undefined) {
        const deliver = delivererFor(request);
        afterAnswerFor(request)(async () => {
          const token = await issueResetLink(db, person.id, now());
          deliver({
            to: email,
            ...passwordResetEmail(language, {
              name: person.name,
              link: `${config.appOrigin}/password-reset#${token}`,
            }),
          });
        });
      }
      logSecurityEvent(request, 'password_reset_requested', 'succeeded', {
        email: maskEmail(email),
      });
      return reply.code(202).send({ status: 'check-email' });
    },
  );

  routes.post(
    '/api/password-reset/lookup',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('password-reset-lookup', 10, 15 * minute, bucketKey),
      },
      schema: { body: passwordResetLookupBody },
    },
    async (request, reply): Promise<PasswordResetInfo> => {
      const found = await lookUpResetLink(db, request.body.token, now());
      if (found === undefined) {
        logSecurityEvent(request, 'password_reset_link_invalid', 'failed', { step: 'lookup' });
        return sendError(request, reply, 410, { code: 'LINK_INVALID' });
      }
      void reply.header('cache-control', 'no-store');
      return found;
    },
  );

  routes.post(
    '/api/password-reset/complete',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('password-reset-complete', 10, 15 * minute, bucketKey),
      },
      schema: { body: passwordResetCompleteBody },
    },
    async (request, reply): Promise<PasswordResetDone> => {
      const result = await resetPassword(db, request.body, now());
      if (!result.ok) {
        if (result.reason === 'password') {
          return sendError(request, reply, 422, { fields: { 'body.password': result.problem } });
        }
        logSecurityEvent(request, 'password_reset_link_invalid', 'failed', { step: 'complete' });
        return sendError(request, reply, 410, { code: 'LINK_INVALID' });
      }
      // The person who reset their password is often the one who was slowed down at sign-in, and
      // nobody else knows the new password. A convenience: the change has happened either way.
      await throttle.reset(result.email).catch((error: unknown) => {
        request.log.error({ err: error }, 'could not clear the sign-in slowdown after a reset');
      });
      delivererFor(request)({
        to: result.email,
        ...passwordChangedEmail(request.body.language, {
          name: result.name,
          resetLink: `${config.appOrigin}/login/reset`,
        }),
      });
      logSecurityEvent(request, 'password_reset_completed', 'succeeded', {
        userId: result.userId,
        sessionsEnded: result.sessionsEnded,
      });
      void reply.header('cache-control', 'no-store');
      return { workspaces: result.workspaces };
    },
  );
}
