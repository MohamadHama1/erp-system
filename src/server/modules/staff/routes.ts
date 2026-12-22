// The staff routes (SPEC-staff §11, T34). `:id` is the membership's ID, as on the members page.
// - Everyone reads what's within their reach: an Owner all profiles, a Manager their team's and
//   their own, an Employee their own. Out of reach is 404, like one that doesn't exist (ADM-1).
// - Owners change profiles (`staff:manage`), and each change is in the security log by the names of
//   its fields, never their values (LOG-1, LOG-2).
// - Everyone changes their own phone number and nothing else: whose it is comes from the session.
// Everything goes through the company scope (TEN-1), and the global CSRF and Origin checks cover the
// writes (SES-3). Export and deletion are `privacy`'s.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { memberParams } from '../../../shared/identity/members.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import {
  belowMinimum,
  notAManager,
  ownPhoneBody,
  staffProfileBody,
  type StaffList,
  type StaffProfile,
} from '../../../shared/staff/profile.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { signedIn } from '../identity/tenant.ts';
import { createStaffProfiles, type SaveProblem } from './profiles.ts';

export type StaffRouteOptions = Parameters<typeof createStaffProfiles>[0] & { now: () => Date };

const problems: Record<
  SaveProblem,
  { status: number; code?: string; fields?: Record<string, string> }
> = {
  'not-found': { status: 404 },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
  'below-minimum': { status: 422, fields: { 'body.leaveHalfDays': belowMinimum } },
  'not-a-manager': { status: 422, fields: { 'body.managerId': notAManager } },
};

export function registerStaffRoutes(app: FastifyInstance, options: StaffRouteOptions): void {
  const { now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const profiles = createStaffProfiles(sources);
  const read = 'staff:read';
  const manage = 'staff:manage';

  function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    profile: StaffProfile | undefined,
  ): StaffProfile | FastifyReply {
    if (profile === undefined) return sendError(request, reply, 404);
    void reply.header('cache-control', 'no-store');
    return profile;
  }

  routes.get(
    '/api/c/:workspace/staff',
    { config: { access: read }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return { people: await profiles.list(me.company, me) } satisfies StaffList;
    },
  );

  routes.get(
    '/api/c/:workspace/staff/:id',
    { config: { access: read }, schema: { params: memberParams } },
    async (request, reply) => {
      const me = signedIn(request);
      return answer(request, reply, await profiles.one(me.company, me, request.params.id));
    },
  );

  routes.put(
    '/api/c/:workspace/staff/:id',
    { config: { access: manage }, schema: { params: memberParams, body: staffProfileBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      const { updatedAt, ...details } = request.body;
      const saved = await profiles.save(me.companyId, id, details, {
        basedOn: updatedAt === null ? null : new Date(updatedAt),
        now: now(),
      });
      if (typeof saved === 'string') {
        const { status, ...extra } = problems[saved];
        return sendError(request, reply, status, extra);
      }
      if (saved.changed.length > 0) {
        logSecurityEvent(request, 'staff_profile_updated', 'succeeded', {
          companyId: me.companyId,
          memberId: saved.userId,
          fields: saved.changed.join(','),
        });
      }
      return answer(request, reply, await profiles.one(me.company, me, id));
    },
  );

  routes.put(
    '/api/c/:workspace/staff/me/phone',
    { config: { access: read }, schema: { params: workspaceParams, body: ownPhoneBody } },
    async (request, reply) => {
      const me = signedIn(request);
      await profiles.savePhone(me.companyId, me.userId, request.body.phone, now());
      return answer(request, reply, await profiles.own(me.company, me));
    },
  );
}
