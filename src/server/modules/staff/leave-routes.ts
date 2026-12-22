// The leave routes (SPEC-staff §11, T35). `:id` is the leave's own ID.
// - Everyone asks for their own leave (`leave:request`): whose it is comes from the session. Managers
//   and Owners decide (`leave:approve`), and the store checks whose leave each of them reaches.
// - Out of reach is 404, like one that doesn't exist (ADM-1).
// - Each change names what it was based on, and is 409 when that's no longer so.
// - The type, the comment and the note are only ever in a body: never in an address, a log line or an
//   error (LOG-2). Refusals name a field and a code.
// Everything goes through the company scope (TEN-1), and the global CSRF and Origin checks cover the
// writes (SES-3). Export and deletion are `privacy`'s, and retention is the daily job's.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { can } from '../../../shared/identity/permissions.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import {
  cancelBody,
  decisionBody,
  lastDayBody,
  leaveBody,
  leaveListQuery,
  leaveParams,
  type LeaveFormContext,
  type LeaveDetail,
  type LeavePage,
} from '../../../shared/staff/leave.ts';
import type { AppConfig } from '../../config/env.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { createFieldCipher } from '../../security/field-crypto.ts';
import { signedIn } from '../identity/tenant.ts';
import { createLeaveStore, type LeaveRefusal, type LeaveStoreOptions } from './leave.ts';

export interface LeaveRouteOptions extends Omit<LeaveStoreOptions, 'cipher'> {
  config: Pick<AppConfig, 'dataKey'>;
  now: () => Date;
}

const problems: Record<Extract<LeaveRefusal, string>, { status: number; code?: string }> = {
  'not-found': { status: 404 },
  forbidden: { status: 403 },
  'changed-meanwhile': { status: 409, code: 'CHANGED_MEANWHILE' },
  overlaps: { status: 409, code: 'LEAVE_OVERLAPS' },
};

export function registerLeaveRoutes(app: FastifyInstance, options: LeaveRouteOptions): void {
  const { config, now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const store = createLeaveStore({ ...sources, cipher: createFieldCipher(config.dataKey) });
  const access = 'leave:request';
  const approve = 'leave:approve';

  function refuse(request: FastifyRequest, reply: FastifyReply, refusal: LeaveRefusal) {
    if (typeof refusal === 'object') {
      return sendError(request, reply, 422, {
        fields: { [`body.${refusal.field}`]: refusal.code },
      });
    }
    const { status, ...extra } = problems[refusal];
    return sendError(request, reply, status, extra);
  }

  /** The leave as the person asking sees it now. */
  async function show(
    request: FastifyRequest,
    reply: FastifyReply,
    id: string,
  ): Promise<LeaveDetail | FastifyReply> {
    const me = signedIn(request);
    const leave = await store.one(me.company, me, id, now());
    if (leave === undefined) return sendError(request, reply, 404);
    void reply.header('cache-control', 'no-store');
    return leave;
  }

  routes.get(
    '/api/c/:workspace/leave',
    { config: { access }, schema: { params: workspaceParams, querystring: leaveListQuery } },
    async (request, reply) => {
      const me = signedIn(request);
      if (request.query.view === 'team' && !can(me.role, approve)) {
        // The team's leave needs its own permission, so it's refused as the access guard does.
        logSecurityEvent(request, 'access_denied', 'blocked', { permission: approve });
        return sendError(request, reply, 403);
      }
      void reply.header('cache-control', 'no-store');
      return (await store.page(me.company, me, request.query)) satisfies LeavePage;
    },
  );

  routes.get(
    '/api/c/:workspace/leave/new',
    { config: { access }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const context = await store.forForm(me.company, me, now());
      if (context === undefined) return sendError(request, reply, 404);
      void reply.header('cache-control', 'no-store');
      return context satisfies LeaveFormContext;
    },
  );

  routes.get(
    '/api/c/:workspace/leave/:id',
    { config: { access }, schema: { params: leaveParams } },
    (request, reply) => show(request, reply, request.params.id),
  );

  routes.post(
    '/api/c/:workspace/leave',
    { config: { access }, schema: { params: workspaceParams, body: leaveBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const sent = await store.send(me.companyId, me.userId, request.body, now());
      if (typeof sent === 'string' || !('id' in sent)) return refuse(request, reply, sent);
      return show(request, reply.code(201), sent.id);
    },
  );

  routes.post(
    '/api/c/:workspace/leave/:id/decision',
    { config: { access: approve }, schema: { params: leaveParams, body: decisionBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      const result = await store.decide(me.companyId, me.userId, id, request.body, now());
      return result === 'done' ? show(request, reply, id) : refuse(request, reply, result);
    },
  );

  routes.post(
    '/api/c/:workspace/leave/:id/cancel',
    { config: { access }, schema: { params: leaveParams, body: cancelBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      const result = await store.cancel(me.companyId, me.userId, id, request.body.status, now());
      return result === 'done' ? show(request, reply, id) : refuse(request, reply, result);
    },
  );

  routes.post(
    '/api/c/:workspace/leave/:id/last-day',
    { config: { access }, schema: { params: leaveParams, body: lastDayBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { id } = request.params;
      const result = await store.moveLastDay(me.companyId, me.userId, id, request.body, now());
      return result === 'done' ? show(request, reply, id) : refuse(request, reply, result);
    },
  );
}
