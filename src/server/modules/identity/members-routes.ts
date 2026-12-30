// The Owner's members routes (SPEC-identity §9, "T21: design and threat model", and "T23: design"
// for resetting a lost 2FA). Every one needs `members:manage`, which only the Owner holds, and a
// session with 2FA on (ADM-2). Inviting an Owner, changing a role, switching an account off or on,
// and resetting someone's 2FA need a code confirmed in the last 5 minutes too. Everything goes through the company scope (TEN-1): another company's members and
// invitations answer 404. The global CSRF and Origin checks apply to the write routes (SES-3).
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  inviteBody,
  memberParams,
  roleChangeBody,
  statusChangeBody,
  twoFactorResetBody,
  type MembersInfo,
} from '../../../shared/identity/members.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { memberships, type Role } from '../../db/schema/index.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent, maskEmail } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { overLimitFor } from '../../security/rate-limit.ts';
import type { Alerts } from './alerts.ts';
import type { Deliver } from './delivery.ts';
import { invitationEmail, twoFactorResetEmail, type EmailLanguage } from './emails.ts';
import {
  createInvitation,
  findOpenInvitation,
  listInvitations,
  resendInvitation,
  revokeInvitation,
} from './invitations.ts';
import {
  changeMember,
  listMembers,
  resetMemberTwoFactor,
  type ChangeResult,
  type MemberChange,
} from './members.ts';
import { requireRecentReauth } from './reauth.ts';
import { forgetSignInPlaces } from './sign-in-places.ts';
import { signedIn, type RequestIdentity } from './tenant.ts';

const hour = 60 * 60_000;
/** Invitations and resends per company, so the app can't be used to send bulk email (RATE-1). */
export const invitationsPerHour = 20;

export interface MemberRouteOptions {
  config: AppConfig;
  db: Database;
  now: () => Date;
  delivererFor: (request: FastifyRequest) => Deliver;
  /** Every Owner hears when someone becomes or stops being an Owner (LOG-3, T24). */
  alerts: Alerts;
}

export function registerMemberRoutes(app: FastifyInstance, options: MemberRouteOptions): void {
  const { config, db, now, delivererFor, alerts } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');
  const access = 'members:manage';

  /** False, having answered 429, when the company has sent its invitations for this hour. */
  async function withinInvitationLimit(
    request: FastifyRequest,
    reply: FastifyReply,
    companyId: string,
    at: Date,
  ): Promise<boolean> {
    const waitMs = await overLimitFor(
      db,
      {
        scope: 'invitations',
        value: companyId,
        max: invitationsPerHour,
        timeWindow: hour,
        hashKey: bucketKey,
      },
      at,
    );
    if (waitMs === undefined) return true;
    logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', {
      companyId,
      limit: 'invitations',
    });
    void reply.header('retry-after', Math.max(1, Math.ceil(waitMs / 1000)));
    await sendError(request, reply, 429);
    return false;
  }

  function sendInvitation(
    request: FastifyRequest,
    to: string,
    details: { language: EmailLanguage; role: Role; token: string; inviterName: string },
    companyName: string,
  ) {
    delivererFor(request)({
      to,
      ...invitationEmail(details.language, {
        inviterName: details.inviterName,
        companyName,
        role: details.role,
        link: `${config.appOrigin}/invite#${details.token}`,
      }),
    });
  }

  routes.get(
    '/api/c/:workspace/members',
    { config: { access }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const [members, invitations] = await Promise.all([
        listMembers(me.company, db),
        listInvitations(me.company, db, now()),
      ]);
      void reply.header('cache-control', 'no-store');
      return { members, invitations } satisfies MembersInfo;
    },
  );

  routes.post(
    '/api/c/:workspace/invitations',
    {
      config: { access, notInDemo: true },
      schema: { params: workspaceParams, body: inviteBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const { email, role, language } = request.body;
      const at = now();
      // Inviting an Owner grants admin rights (ADM-2): a code first.
      if (role === 'owner' && !(await requireRecentReauth(request, reply, me, at))) return reply;
      if (!(await withinInvitationLimit(request, reply, me.companyId, at))) return reply;
      const result = await createInvitation(
        me.company,
        db,
        { email, role, language, invitedBy: { id: me.userId, name: me.name } },
        at,
      );
      if (!result.ok) return sendError(request, reply, 409, { code: 'ALREADY_MEMBER' });
      sendInvitation(
        request,
        email,
        { language, role, token: result.token, inviterName: me.name },
        me.companyName,
      );
      logSecurityEvent(request, 'invitation_sent', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
        invitationId: result.invitation.id,
        email: maskEmail(email),
        role,
      });
      if (role === 'owner') {
        await alerts.ownerChange(request, {
          ...ownerAlertOf(me),
          change: { kind: 'invited', email },
        });
      }
      return reply.code(201).send(result.invitation);
    },
  );

  routes.post(
    '/api/c/:workspace/invitations/:id/resend',
    { config: { access, notInDemo: true }, schema: { params: memberParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      const open = await findOpenInvitation(me.company, request.params.id);
      if (open === undefined) return sendError(request, reply, 404);
      if (open.role === 'owner' && !(await requireRecentReauth(request, reply, me, at))) {
        return reply;
      }
      if (!(await withinInvitationLimit(request, reply, me.companyId, at))) return reply;
      const resent = await resendInvitation(me.company, db, open.id, at);
      if (resent === undefined) return sendError(request, reply, 404);
      sendInvitation(
        request,
        resent.row.email,
        {
          language: resent.row.language,
          role: resent.row.role,
          token: resent.token,
          // An inviter since deleted: the Owner resending it.
          inviterName: resent.invitation.invitedBy ?? me.name,
        },
        me.companyName,
      );
      logSecurityEvent(request, 'invitation_resent', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
        invitationId: open.id,
        email: maskEmail(open.email),
      });
      // A new link to become an Owner went out: the Owners hear about it as they did the first.
      if (open.role === 'owner') {
        await alerts.ownerChange(request, {
          ...ownerAlertOf(me),
          change: { kind: 'invited', email: resent.row.email },
        });
      }
      return resent.invitation;
    },
  );

  routes.delete(
    '/api/c/:workspace/invitations/:id',
    { config: { access }, schema: { params: memberParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const revoked = await revokeInvitation(me.company, request.params.id, now());
      if (revoked === undefined) return sendError(request, reply, 404);
      logSecurityEvent(request, 'invitation_revoked', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
        invitationId: revoked.id,
        email: maskEmail(revoked.email),
      });
      return reply.code(204).send();
    },
  );

  /** What every Owner alert says about the company and who acted. */
  function ownerAlertOf(me: RequestIdentity) {
    return {
      companyId: me.companyId,
      companyName: me.companyName,
      workspace: me.workspace,
      actorName: me.name,
    };
  }

  /** A role or status change: 404 for no such member here, then a code, then the change. */
  async function change(
    request: FastifyRequest,
    reply: FastifyReply,
    me: RequestIdentity & { company: ReturnType<typeof signedIn>['company'] },
    membershipId: string,
    wanted: MemberChange,
  ) {
    const at = now();
    if ((await me.company.count(memberships, eq(memberships.id, membershipId))) === 0) {
      return sendError(request, reply, 404);
    }
    if (!(await requireRecentReauth(request, reply, me, at))) return reply;
    const result: ChangeResult = await changeMember(
      me.company,
      db,
      { actorUserId: me.userId, membershipId, change: wanted },
      at,
    );
    if (!result.ok) {
      if (result.reason === 'not-found') return sendError(request, reply, 404);
      if (result.reason === 'own') {
        logSecurityEvent(request, 'access_denied', 'blocked', {
          userId: me.userId,
          companyId: me.companyId,
          reason: 'own-membership',
        });
        return sendError(request, reply, 403, { code: 'CANNOT_CHANGE_OWN' });
      }
      // No longer an active Owner by the time the change was made (another Owner got there first).
      logSecurityEvent(request, 'access_denied', 'blocked', {
        userId: me.userId,
        companyId: me.companyId,
        reason: 'no-longer-owner',
      });
      return sendError(request, reply, 403);
    }
    const { member, before, changed } = result;
    if (changed) {
      const who = { userId: me.userId, companyId: me.companyId, memberId: member.userId };
      const alert = { ...ownerAlertOf(me), personId: member.userId };
      if ('role' in wanted) {
        logSecurityEvent(request, 'role_changed', 'succeeded', {
          ...who,
          from: before.role,
          to: member.role,
        });
        if (member.role === 'owner') {
          await alerts.ownerChange(request, {
            ...alert,
            change: { kind: 'promoted', person: member.name },
          });
        } else if (before.role === 'owner') {
          await forgetSignInPlaces(db, member.userId);
          await alerts.ownerChange(request, {
            ...alert,
            change: { kind: 'demoted', person: member.name, role: member.role },
          });
        }
      } else {
        logSecurityEvent(
          request,
          member.status === 'disabled' ? 'member_disabled' : 'member_enabled',
          'succeeded',
          who,
        );
        if (member.role === 'owner') {
          const kind = member.status === 'disabled' ? 'switched-off' : 'switched-on';
          await alerts.ownerChange(request, { ...alert, change: { kind, person: member.name } });
        }
      }
    }
    return member;
  }

  routes.post(
    '/api/c/:workspace/members/:id/role',
    { config: { access }, schema: { params: memberParams, body: roleChangeBody } },
    (request, reply) =>
      change(request, reply, signedIn(request), request.params.id, { role: request.body.role }),
  );

  routes.post(
    '/api/c/:workspace/members/:id/status',
    { config: { access }, schema: { params: memberParams, body: statusChangeBody } },
    (request, reply) =>
      change(request, reply, signedIn(request), request.params.id, {
        status: request.body.status,
      }),
  );

  routes.post(
    '/api/c/:workspace/members/:id/two-factor-reset',
    { config: { access }, schema: { params: memberParams, body: twoFactorResetBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const at = now();
      if ((await me.company.count(memberships, eq(memberships.id, request.params.id))) === 0) {
        return sendError(request, reply, 404);
      }
      if (!(await requireRecentReauth(request, reply, me, at))) return reply;
      const result = await resetMemberTwoFactor(
        db,
        me.companyId,
        { actorUserId: me.userId, membershipId: request.params.id },
        at,
      );
      if (!result.ok) {
        switch (result.reason) {
          case 'not-found':
            return sendError(request, reply, 404);
          case 'two-factor-off':
            return sendError(request, reply, 409, { code: 'TWO_FACTOR_OFF' });
          case 'own':
            logSecurityEvent(request, 'access_denied', 'blocked', { reason: 'own-membership' });
            return sendError(request, reply, 403, { code: 'CANNOT_CHANGE_OWN' });
          case 'not-owner':
            logSecurityEvent(request, 'access_denied', 'blocked', { reason: 'no-longer-owner' });
            return sendError(request, reply, 403);
        }
      }
      const { member, sessionsEnded } = result;
      delivererFor(request)({
        to: member.email,
        ...twoFactorResetEmail(request.body.language, {
          name: member.name,
          ownerName: me.name,
          companyName: me.companyName,
          resetLink: `${config.appOrigin}/login/reset`,
        }),
      });
      logSecurityEvent(request, 'two_factor_reset', 'succeeded', {
        memberId: member.userId,
        sessionsEnded,
      });
      void reply.header('cache-control', 'no-store');
      return member;
    },
  );
}
