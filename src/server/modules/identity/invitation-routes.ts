// The invitation link (SPEC-identity §9, "T21: design and threat model"). Both routes are public and
// rate limited per IP (RATE-1); the global CSRF and Origin checks apply (SES-3). The token comes
// from the link's #fragment in the request body, so it's never in a URL or a log (LOG-2).
// Someone who already has an account joins through sign-in instead (session-routes.ts and
// two-factor-routes.ts take the token as an extra field).
import type { FastifyInstance } from 'fastify';
import {
  acceptInvitationBody,
  invitationLookupBody,
  type InvitationAccepted,
} from '../../../shared/identity/members.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { strictLimit } from '../../security/rate-limit.ts';
import { authHeaders, inWorkspace, sessionCookieName, type Auth } from './auth.ts';
import { browserSession } from './browser-session.ts';
import { acceptAsNewPerson, lookUpInvitation } from './invitations.ts';
import type { RecordSignInPlace } from './sign-in-places.ts';

const minute = 60_000;

export interface InvitationRouteOptions {
  auth: Auth;
  config: AppConfig;
  db: Database;
  now: () => Date;
  /** Notes an Owner's device and country, and alerts them to a new one (LOG-3, T24). */
  signInPlace: RecordSignInPlace;
}

export function registerInvitationRoutes(
  app: FastifyInstance,
  options: InvitationRouteOptions,
): void {
  const { auth, config, db, now, signInPlace } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');
  const cookieName = sessionCookieName(config);

  routes.post(
    '/api/invitations/lookup',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('invitation-lookup', 10, 15 * minute, bucketKey),
      },
      schema: { body: invitationLookupBody },
    },
    async (request, reply) => {
      const info = await lookUpInvitation(db, request.body.token, now());
      if (info === undefined) {
        logSecurityEvent(request, 'invitation_link_invalid', 'failed', { step: 'lookup' });
        return sendError(request, reply, 410, { code: 'LINK_INVALID' });
      }
      void reply.header('cache-control', 'no-store');
      return info;
    },
  );

  routes.post(
    '/api/invitations/accept',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('invitation-accept', 10, 15 * minute, bucketKey),
      },
      schema: { body: acceptInvitationBody },
    },
    async (request, reply) => {
      const browser = await browserSession(auth, db, request, reply, cookieName);
      const result = await acceptAsNewPerson(db, request.body, now());
      if (!result.ok) {
        if (result.reason === 'password') {
          return sendError(request, reply, 422, { fields: { 'body.password': result.problem } });
        }
        if (result.reason === 'account-exists') {
          return sendError(request, reply, 409, { code: 'ACCOUNT_EXISTS' });
        }
        logSecurityEvent(request, 'invitation_link_invalid', 'failed', { step: 'accept' });
        return sendError(request, reply, 410, { code: 'LINK_INVALID' });
      }
      logSecurityEvent(request, 'invitation_accepted', 'succeeded', {
        userId: result.userId,
        companyId: result.companyId,
        role: result.role,
        account: 'new',
      });

      // Signed in at once, as after sign-up (§6): the single-use link proved the email, and the
      // password was just set. 2FA setup comes next. If this fails, the login page still works.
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
          method: 'invitation-link',
        });
        await signInPlace(request, reply, {
          userId: result.userId,
          company: { id: result.companyId, slug: result.workspace, name: result.companyName },
        });
      } catch (error) {
        request.log.error({ err: error }, 'could not sign the new member in');
      }
      return reply.code(201).send({
        workspace: result.workspace,
        companyName: result.companyName,
      } satisfies InvitationAccepted);
    },
  );
}
