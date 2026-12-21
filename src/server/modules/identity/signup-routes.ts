// Sign-up routes (SPEC-identity §6, §13). All public. Each has its own rate limit (RATE-1), and the
// global CSRF and Origin checks still apply to the write routes (SES-3).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  signupRequestBody,
  signupVerifyBody,
  type WorkspaceStatus,
} from '../../../shared/identity/signup.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import type { Mailer } from '../../mail/mailer.ts';
import { logSecurityEvent, maskEmail } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { strictLimit } from '../../security/rate-limit.ts';
import { authHeaders, inWorkspace, sessionCookieName, type Auth } from './auth.ts';
import { browserSession } from './browser-session.ts';
import { createDelivery } from './delivery.ts';
import { startSignup, verifySignup, workspaceStatus } from './signup.ts';
import { formTokenAge, issueFormToken } from './tokens.ts';
import type { RecordSignInPlace } from './sign-in-places.ts';

/** A person needs at least this long to fill the form in; bots are faster (§6). */
export const minimumFillTimeMs = 3_000;
/** A form handed out longer ago than this must be reloaded. */
export const maximumFormAgeMs = 2 * 60 * 60 * 1000;

const minute = 60_000;
const hour = 60 * minute;

export interface SignupRouteOptions {
  auth: Auth;
  config: AppConfig;
  db: Database;
  mailer: Mailer;
  now: () => Date;
  /** Emails still being sent, so the app can wait for them when it closes. */
  pending: Set<Promise<void>>;
  /** Notes an Owner's device and country, and alerts them to a new one (LOG-3, T24). */
  signInPlace: RecordSignInPlace;
}

export function registerSignupRoutes(app: FastifyInstance, options: SignupRouteOptions): void {
  const { auth, config, db, mailer, now, pending, signInPlace } = options;
  const cookieName = sessionCookieName(config);
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const formKey = deriveKey(config.cookieSecret, 'signup-form');
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');

  /** Sends without waiting, so the response time doesn't depend on the mail server (AUTH-5). */
  const delivererFor = createDelivery(mailer, pending);

  routes.get('/api/signup/form', { config: { access: 'public' } }, (_request, reply) => {
    void reply.header('cache-control', 'no-store');
    return { formToken: issueFormToken(formKey, now().getTime()) };
  });

  routes.get(
    '/api/workspaces/available',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('workspace-check', 30, minute, bucketKey),
      },
      schema: { querystring: z.object({ address: z.string().max(64) }).strict() },
    },
    async (request): Promise<{ status: WorkspaceStatus }> => ({
      status: await workspaceStatus(db, request.query.address, now()),
    }),
  );

  routes.post(
    '/api/signup',
    {
      config: { access: 'public', rateLimit: strictLimit('signup', 5, hour, bucketKey) },
      schema: { body: signupRequestBody },
    },
    async (request, reply) => {
      const { website, formToken, ...input } = request.body;
      const age = formTokenAge(formKey, formToken, now().getTime());
      if (age !== undefined && age > maximumFormAgeMs) {
        return sendError(request, reply, 422, { fields: { 'body.formToken': 'expired' } });
      }
      // A filled-in hidden field, a form sent within seconds, or a forged timer: answered like a
      // real sign-up, so a bot learns nothing, but nothing is stored or sent.
      if (website !== '' || age === undefined || age < minimumFillTimeMs) {
        logSecurityEvent(request, 'signup_blocked', 'blocked', {
          reason: website !== '' ? 'honeypot' : age === undefined ? 'form-token' : 'too-fast',
        });
        return reply.code(202).send({ status: 'check-email' });
      }

      const result = await startSignup(
        { db, appOrigin: config.appOrigin, deliver: delivererFor(request) },
        input,
        now(),
      );
      if (!result.ok) return sendError(request, reply, 422, { fields: result.fields });
      logSecurityEvent(request, 'signup_requested', 'succeeded', {
        email: maskEmail(input.email),
        result: result.outcome,
      });
      return reply.code(202).send({ status: 'check-email' });
    },
  );

  routes.post(
    '/api/signup/verify',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('signup-verify', 10, 15 * minute, bucketKey),
      },
      schema: { body: signupVerifyBody },
    },
    async (request, reply) => {
      const browser = await browserSession(auth, db, request, reply, cookieName);
      const result = await verifySignup(db, request.body.token, now());
      if (!result.ok) {
        logSecurityEvent(request, 'signup_link_invalid', 'failed', { reason: result.reason });
        return result.reason === 'workspace-taken'
          ? sendError(request, reply, 409, { code: 'WORKSPACE_TAKEN' })
          : sendError(request, reply, 410, { code: 'LINK_INVALID' });
      }
      logSecurityEvent(request, 'signup_completed', 'succeeded', {
        userId: result.userId,
        companyId: result.companyId,
      });

      // The new Owner is signed in (§6): the single-use link proved the email, and the password
      // was set with the form. If that fails, the company still exists and the login page works.
      try {
        const started = await inWorkspace(result.companyId, () =>
          auth.api.startVerifiedSession({
            body: { userId: result.userId },
            headers: authHeaders(request, cookieName),
            returnHeaders: true,
          }),
        );
        await browser.replaceWith(started.headers);
        logSecurityEvent(request, 'login_succeeded', 'succeeded', {
          userId: result.userId,
          companyId: result.companyId,
          method: 'signup-link',
        });
        await signInPlace(request, reply, {
          userId: result.userId,
          company: { id: result.companyId, slug: result.workspace, name: result.companyName },
        });
      } catch (error) {
        request.log.error({ err: error }, 'could not sign the new Owner in');
      }
      return reply.code(201).send({ workspace: result.workspace, companyName: result.companyName });
    },
  );
}
