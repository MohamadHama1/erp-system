// The staff routes (SPEC-staff §11, T34). `:id` is the membership's ID, as on the members page.
// - Everyone reads what's within their reach: an Owner all profiles, a Manager their team's and
//   their own, an Employee their own. Out of reach is 404, like one that doesn't exist (ADM-1).
// - One profile comes with its leave balance (§7, T36); the list doesn't.
// - Owners change profiles and the adjustment of a leave year (`staff:manage`), and each change is in
//   the security log by the names of its fields, never their values (LOG-1, LOG-2).
// - Everyone changes their own phone number and nothing else: whose it is comes from the session.
// Everything goes through the company scope (TEN-1), and the global CSRF and Origin checks cover the
// writes (SES-3). Export and deletion are `privacy`'s.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { memberParams } from '../../../shared/identity/members.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import {
  adjustmentBody,
  balanceQuery,
  noSuchYear,
  personBalance,
  type StaffMember,
} from '../../../shared/staff/balance.ts';
import {
  belowMinimum,
  notAManager,
  ownPhoneBody,
  staffProfileBody,
  type StaffList,
  type StaffProfile,
} from '../../../shared/staff/profile.ts';
import type { AppConfig } from '../../config/env.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { readHolidaySettings } from '../company/holiday-settings.ts';
import { todayAt } from '../company/today.ts';
import { signedIn } from '../identity/tenant.ts';
import { adjustmentWriter, balanceReader, type AdjustProblem } from './balances.ts';
import { createStaffProfiles, type SaveProblem } from './profiles.ts';

export type StaffRouteOptions = Parameters<typeof createStaffProfiles>[0] & {
  config: Pick<AppConfig, 'dataKey'>;
  now: () => Date;
};

const problems: Record<
  SaveProblem | AdjustProblem,
  { status: number; code?: string; fields?: Record<string, string> }
> = {
  'not-found': { status: 404 },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
  'below-minimum': { status: 422, fields: { 'body.leaveHalfDays': belowMinimum } },
  'not-a-manager': { status: 422, fields: { 'body.managerId': notAManager } },
  'no-such-year': { status: 422, fields: { 'body.year': noSuchYear } },
};

export function registerStaffRoutes(app: FastifyInstance, options: StaffRouteOptions): void {
  const { config, now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const profiles = createStaffProfiles(sources);
  const readBalances = balanceReader(createFieldCipher(config.dataKey));
  const adjust = adjustmentWriter(sources.transaction);
  const read = 'staff:read';
  const manage = 'staff:manage';

  /** A profile with its balance for the leave year asked for, or for this one (T36). */
  async function withBalance(
    request: FastifyRequest,
    reply: FastifyReply,
    id: string,
    year: number | undefined,
  ): Promise<StaffMember | FastifyReply> {
    const me = signedIn(request);
    const profile = await profiles.one(me.company, me, id);
    if (profile === undefined) return sendError(request, reply, 404);
    const today = todayAt(me.country, now());
    const holidaysOf = { country: me.country, ...(await readHolidaySettings(me.company)) };
    const { balances } = await readBalances(me.company, profile, holidaysOf, today);
    const balance = personBalance(balances, year, today);
    if (balance === undefined) {
      return sendError(request, reply, 422, { fields: { 'querystring.year': noSuchYear } });
    }
    void reply.header('cache-control', 'no-store');
    return { ...profile, balance };
  }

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
    { config: { access: read }, schema: { params: memberParams, querystring: balanceQuery } },
    (request, reply) => withBalance(request, reply, request.params.id, request.query.year),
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
    '/api/c/:workspace/staff/:id/adjustment',
    { config: { access: manage }, schema: { params: memberParams, body: adjustmentBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      const saved = await adjust(me.companyId, id, request.body, now());
      if (typeof saved === 'string') {
        const { status, ...extra } = problems[saved];
        return sendError(request, reply, status, extra);
      }
      if (saved.changed) {
        logSecurityEvent(request, 'staff_profile_updated', 'succeeded', {
          companyId: me.companyId,
          memberId: saved.userId,
          fields: 'leaveAdjustment',
        });
      }
      return withBalance(request, reply, id, request.body.year);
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
