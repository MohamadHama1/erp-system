// The routes of insights (SPEC-insights §9): the dashboard (T53), the reports (T54) and a customer's
// history (T55).
// - Anyone signed in may ask for the dashboard: a part the role may not see is missing. The reports
//   need `finance:read`, which an Employee doesn't have (ADM-1). Whoever may open a customer may open
//   their history, without the quotes and invoices if the role may not see those.
// - What's in an answer follows from the session: nothing goes in but the workspace, and for a history
//   the customer's ID and a page mark (INP-1).
// - Nothing is cached, and nothing else goes in the address or the logs (LOG-2).
import type { FastifyInstance } from 'fastify';
import { customerParams } from '../../../shared/customers/customer.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import type { Dashboard } from '../../../shared/insights/dashboard.ts';
import { historyQuery, type CustomerHistory } from '../../../shared/insights/history.ts';
import type { Reports } from '../../../shared/insights/reports.ts';
import { sendError } from '../../http/errors.ts';
import { noQuery, type ZodTypeProvider } from '../../http/validation.ts';
import { todayAt } from '../company/today.ts';
import type { Names } from '../identity/named-members.ts';
import { signedIn } from '../identity/tenant.ts';
import { readDashboard } from './dashboard.ts';
import { readHistory } from './history.ts';
import { readReports } from './reports.ts';

export function registerInsightsRoutes(
  app: FastifyInstance,
  { names, now }: { names: Names; now: () => Date },
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/api/c/:workspace/dashboard',
    {
      config: { access: 'authenticated' },
      schema: { params: workspaceParams, querystring: noQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await readDashboard(me.company, me, names, now())) satisfies Dashboard;
    },
  );

  routes.get(
    '/api/c/:workspace/reports',
    {
      config: { access: 'finance:read' },
      schema: { params: workspaceParams, querystring: noQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      void reply.header('cache-control', 'no-store');
      return (await readReports(me.company, todayAt(me.country, now()))) satisfies Reports;
    },
  );

  routes.get(
    '/api/c/:workspace/customers/:id/history',
    {
      config: { access: 'customers:read' },
      schema: { params: customerParams, querystring: historyQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const history = await readHistory(me.company, me, names, {
        customerId: request.params.id,
        before: request.query.before,
        now: now(),
      });
      if (history === undefined) return sendError(request, reply, 404);
      void reply.header('cache-control', 'no-store');
      return history satisfies CustomerHistory;
    },
  );
}
