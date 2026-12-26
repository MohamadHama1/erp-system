// The calendar's routes (SPEC-calendar §11, T47).
// - Everyone reads the calendar (`calendar:read`). Who may change an appointment depends on who is on
//   it (§4), which the store checks: a refusal is 403 and not 404, as everyone can see it anyway, and
//   it goes in the security log.
// - Addresses hold IDs, codes and days only, never a name or a title (LOG-2).
// Everything goes through the company scope (TEN-1), and the global CSRF and Origin checks cover the
// writes (SES-3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  appointmentBody,
  appointmentParams,
  appointmentSaveBody,
  calendarQuery,
  type Appointment,
  type CalendarDays,
  type CalendarPeople,
} from '../../../shared/calendar/appointment.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import { cannotBeChosen } from '../../../shared/tasks/project.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { signedIn } from '../identity/tenant.ts';
import {
  createAppointments,
  type AppointmentProblem,
  type AppointmentResult,
  type AppointmentSources,
} from './appointments.ts';
import { createCalendar } from './range.ts';

export type CalendarRouteOptions = AppointmentSources & { now: () => Date };

function refuse(request: FastifyRequest, reply: FastifyReply, problem: AppointmentProblem) {
  if (typeof problem === 'object') {
    return 'conflicts' in problem
      ? sendError(request, reply, 409, { code: 'CONFLICTS', details: problem.conflicts })
      : sendError(request, reply, 422, { fields: { [`body.${problem.field}`]: problem.reason } });
  }
  switch (problem) {
    case 'not-found':
      return sendError(request, reply, 404);
    case 'not-theirs':
      logSecurityEvent(request, 'access_denied', 'blocked', { reason: 'appointment-not-theirs' });
      return sendError(request, reply, 403);
    case 'changed-meanwhile':
      return sendError(request, reply, 409, { code: 'CHANGED_MEANWHILE' });
    case 'no-such-customer':
      return sendError(request, reply, 422, { fields: { 'body.customerId': cannotBeChosen } });
    case 'no-such-person':
      return sendError(request, reply, 422, { fields: { 'body.personIds': cannotBeChosen } });
  }
}

export function registerCalendarRoutes(app: FastifyInstance, options: CalendarRouteOptions): void {
  const { now, ...sources } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const calendar = createCalendar(sources.names);
  const appointments = createAppointments(sources);
  const read = 'calendar:read';
  const write = 'calendar:write';

  /** The appointment as it is now, or what stood in the way of the change. */
  async function answer(
    request: FastifyRequest,
    reply: FastifyReply,
    result: AppointmentResult,
  ): Promise<Appointment | FastifyReply> {
    if (typeof result === 'string' || !('id' in result)) return refuse(request, reply, result);
    const me = signedIn(request);
    const found = await appointments.one(me.company, me, result.id, now());
    if (found === undefined) return refuse(request, reply, 'not-found');
    void reply.header('cache-control', 'no-store');
    return found;
  }

  routes.get(
    '/api/c/:workspace/calendar',
    { config: { access: read }, schema: { params: workspaceParams, querystring: calendarQuery } },
    async (request, reply) => {
      const me = signedIn(request);
      const days = await calendar.days(me.company, me, request.query, now());
      if (days === undefined) {
        return sendError(request, reply, 422, { fields: { 'querystring.who': cannotBeChosen } });
      }
      void reply.header('cache-control', 'no-store');
      return days satisfies CalendarDays;
    },
  );

  routes.get(
    '/api/c/:workspace/calendar/people',
    { config: { access: read }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await calendar.people(me.company, me)) satisfies CalendarPeople;
    },
  );

  routes.get(
    '/api/c/:workspace/appointments/:id',
    { config: { access: read }, schema: { params: appointmentParams } },
    (request, reply) => answer(request, reply, { id: request.params.id }),
  );

  routes.post(
    '/api/c/:workspace/appointments',
    { config: { access: write }, schema: { params: workspaceParams, body: appointmentBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const created = await appointments.create(me.companyId, me, request.body, now());
      return answer(request, reply.code(201), created);
    },
  );

  routes.put(
    '/api/c/:workspace/appointments/:id',
    { config: { access: write }, schema: { params: appointmentParams, body: appointmentSaveBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const { updatedAt, ...details } = request.body;
      const saved = await appointments.save(me.companyId, request.params.id, details, {
        by: me,
        basedOn: new Date(updatedAt),
        now: now(),
      });
      return answer(request, reply, saved);
    },
  );

  routes.delete(
    '/api/c/:workspace/appointments/:id',
    { config: { access: write }, schema: { params: appointmentParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const removed = await appointments.remove(me.companyId, request.params.id, {
        by: me,
        now: now(),
      });
      if (typeof removed === 'string' || !('id' in removed)) return refuse(request, reply, removed);
      return reply.code(204).send();
    },
  );
}
