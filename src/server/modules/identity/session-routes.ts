// Sign-in, "who am I" and logout (SPEC-identity §7, T19). Sign-in is public and rate limited
// (RATE-1); the other two pass the session guard, even before 2FA is set up. The global CSRF and
// Origin checks apply to the write routes (SES-3). From T20, someone with 2FA on gets a pending
// step instead of a session: the code comes next (two-factor-routes.ts). From T21, someone with an
// account can join a workspace through an invitation link by signing in with it (§9).
import { isAPIError } from 'better-auth/api';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  signInBody,
  workspaceParams,
  type SecondStepNeeded,
  type SessionInfo,
} from '../../../shared/identity/session.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { companies, memberships, sessions, users } from '../../db/schema/index.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent, maskEmail } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { strictLimit } from '../../security/rate-limit.ts';
import {
  authHeaders,
  inWorkspace,
  sessionCookieName,
  twoFactorCookieName,
  type Auth,
  type SignInInvitation,
} from './auth.ts';
import { browserSession } from './browser-session.ts';
import type { Deliver } from './delivery.ts';
import { loginSlowdownEmail } from './emails.ts';
import { claimInvitation, invitationForSignIn } from './invitations.ts';
import { signedIn } from './tenant.ts';
import { throttleAfterFailures, type LoginThrottle } from './throttle.ts';

const minute = 60_000;

export interface SessionRouteOptions {
  auth: Auth;
  config: AppConfig;
  db: Database;
  now: () => Date;
  throttle: LoginThrottle;
  delivererFor: (request: FastifyRequest) => Deliver;
}

/**
 * The invitation a sign-in carries, if any: undefined for none, or `invalid` (after logging it and
 * answering 410) when the token isn't a usable invitation to this workspace.
 */
export async function signInInvitation(
  request: FastifyRequest,
  reply: FastifyReply,
  db: Database,
  token: string | undefined,
  companyId: string,
  now: Date,
): Promise<SignInInvitation | undefined | 'invalid'> {
  if (token === undefined) return undefined;
  const invitation = await invitationForSignIn(db, token, companyId, now);
  if (invitation !== undefined) return invitation;
  logSecurityEvent(request, 'invitation_link_invalid', 'failed', { step: 'sign-in', companyId });
  await sendError(request, reply, 410, { code: 'LINK_INVALID' });
  return 'invalid';
}

/**
 * A session has just started through an invitation (`joining`): the invitation is used up and the
 * membership added. If that fails (revoked or used meanwhile), the new session is deleted before
 * its cookie goes anywhere, and the answer is 410. True when the route may carry on.
 */
export async function finishJoining(
  request: FastifyRequest,
  reply: FastifyReply,
  db: Database,
  joined: { invitation: SignInInvitation; userId: string; companyId: string; sessionToken: string },
  now: Date,
): Promise<boolean> {
  if (await claimInvitation(db, joined.invitation.id, joined.userId, now)) {
    logSecurityEvent(request, 'invitation_accepted', 'succeeded', {
      userId: joined.userId,
      companyId: joined.companyId,
      account: 'existing',
    });
    return true;
  }
  await db.delete(sessions).where(eq(sessions.token, joined.sessionToken));
  logSecurityEvent(request, 'invitation_link_invalid', 'failed', {
    step: 'join',
    userId: joined.userId,
    companyId: joined.companyId,
  });
  await sendError(request, reply, 410, { code: 'LINK_INVALID' });
  return false;
}

/** The company behind a workspace address, or undefined. */
export async function findWorkspace(db: Database, slug: string) {
  const [company] = await db
    .select({
      id: companies.id,
      slug: companies.slug,
      name: companies.name,
      country: companies.country,
    })
    .from(companies)
    .where(eq(companies.slug, slug))
    .limit(1);
  return company;
}

export function registerSessionRoutes(app: FastifyInstance, options: SessionRouteOptions): void {
  const { auth, config, db, now, throttle, delivererFor } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');
  const cookieName = sessionCookieName(config);
  const stepCookieName = twoFactorCookieName(config);

  routes.post(
    '/api/c/:workspace/session',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('sign-in', 10, 15 * minute, bucketKey),
      },
      schema: { params: workspaceParams, body: signInBody },
    },
    async (request, reply) => {
      const company = await findWorkspace(db, request.params.workspace);
      if (company === undefined)
        return sendError(request, reply, 404, { code: 'WORKSPACE_NOT_FOUND' });
      const { email, password, language } = request.body;
      const invitation = await signInInvitation(
        request,
        reply,
        db,
        request.body.invitation,
        company.id,
        now(),
      );
      if (invitation === 'invalid') return reply;

      // The account slowdown (RATE-1): the same for every email, known or not (AUTH-5). The try
      // counts as a failure from here until the password proves right.
      const attempt = await throttle.begin(email);
      if (attempt.blocked) {
        logSecurityEvent(request, 'login_throttled', 'blocked', { email: maskEmail(email) });
        void reply.header('retry-after', Math.ceil(attempt.retryAfterMs / 1000));
        return sendError(request, reply, 429);
      }

      const browser = await browserSession(auth, db, request, reply, cookieName);

      const outcome = await inWorkspace(
        company.id,
        async (scope) => {
          try {
            const result = await auth.api.signInEmail({
              body: { email, password },
              headers: authHeaders(request, cookieName),
              returnHeaders: true,
            });
            return { ok: true as const, result, joining: scope.joining };
          } catch (error) {
            if (isAPIError(error) && error.statusCode === 401) {
              return {
                ok: false as const,
                reason: scope.refusedAsNonMember ? 'not-a-member' : 'credentials',
              };
            }
            throw error;
          }
        },
        invitation,
      );

      // One answer for a wrong password, an unknown email and a non-member (AUTH-5).
      if (!outcome.ok) {
        logSecurityEvent(request, 'login_failed', 'failed', {
          email: maskEmail(email),
          companyId: company.id,
          reason: outcome.reason,
          failures: attempt.failures,
        });
        // The slowdown has just started: the account's owner hears about it, if there is one.
        if (attempt.failures === throttleAfterFailures) {
          const [person] = await db
            .select({ name: users.name, email: users.email })
            .from(users)
            .where(eq(users.email, email))
            .limit(1);
          if (person !== undefined) {
            delivererFor(request)({
              to: person.email,
              ...loginSlowdownEmail(language, person.name),
            });
          }
        }
        return sendError(request, reply, 401, { code: 'INVALID_CREDENTIALS' });
      }
      await throttle.reset(email);

      const { response, headers } = outcome.result;
      if ('twoFactorRedirect' in response) {
        // 2FA is on: the plugin has swapped the session for a pending step. Only its cookie goes
        // to the browser, so a session the browser already had stays until the code is right.
        for (const cookie of headers.getSetCookie()) {
          if (cookie.startsWith(`${stepCookieName}=`)) void reply.header('set-cookie', cookie);
        }
        logSecurityEvent(request, 'two_factor_challenged', 'succeeded', {
          email: maskEmail(email),
          companyId: company.id,
        });
        void reply.header('cache-control', 'no-store');
        return { next: 'two-factor' } satisfies SecondStepNeeded;
      }

      const { user } = response;
      if (outcome.joining && invitation !== undefined) {
        const joined = { invitation, userId: user.id, companyId: company.id };
        const sessionToken = response.token;
        if (!(await finishJoining(request, reply, db, { ...joined, sessionToken }, now()))) {
          return reply;
        }
      }
      await browser.replaceWith(headers);
      logSecurityEvent(request, 'login_succeeded', 'succeeded', {
        userId: user.id,
        companyId: company.id,
        method: 'password',
      });
      return sendSession(
        reply,
        db,
        { userId: user.id, name: user.name, email: user.email, twoFactorEnabled: false },
        company,
      );
    },
  );

  routes.get(
    '/api/c/:workspace/session',
    { config: { access: 'two-factor-setup' }, schema: { params: workspaceParams } },
    (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      const info: SessionInfo = {
        user: { id: me.userId, name: me.name, email: me.email },
        role: me.role,
        workspace: { slug: me.workspace, name: me.companyName, country: me.country },
        twoFactorEnabled: me.twoFactorEnabled,
      };
      return info;
    },
  );

  routes.delete(
    '/api/c/:workspace/session',
    { config: { access: 'two-factor-setup' }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      await me.company.delete(sessions).where(eq(sessions.id, me.sessionId));
      void reply.clearCookie(cookieName, {
        path: '/',
        httpOnly: true,
        sameSite: 'strict',
        secure: config.nodeEnv === 'production',
      });
      logSecurityEvent(request, 'logout', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
      });
      return reply.code(204).send();
    },
  );
}

/** The session the browser now has, as "who am I" would answer it. Shared with the 2FA step. */
export async function sendSession(
  reply: FastifyReply,
  db: Database,
  user: { userId: string; name: string; email: string; twoFactorEnabled: boolean },
  company: { id: string; slug: string; name: string; country: 'SE' | 'DE' },
): Promise<SessionInfo> {
  const [membership] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.companyId, company.id), eq(memberships.userId, user.userId)))
    .limit(1);
  if (membership === undefined) throw new Error('signed in without a membership');
  void reply.header('cache-control', 'no-store');
  return {
    user: { id: user.userId, name: user.name, email: user.email },
    role: membership.role,
    workspace: { slug: company.slug, name: company.name, country: company.country },
    twoFactorEnabled: user.twoFactorEnabled,
  };
}
