// The routes of insights (SPEC-insights §9): the dashboard (T53) and the reports (T54).
// - Anyone signed in may ask for the dashboard: a part the role may not see is missing. The reports
//   need `finance:read`, which an Employee doesn't have (ADM-1).
// - What's in an answer follows from the session alone: nothing but the workspace goes in (INP-1).
// - Nothing is cached, and nothing goes in the address or the logs but the workspace (LOG-2).
import type { FastifyInstance } from 'fastify';
import { workspaceParams } from '../../../shared/identity/session.ts';
import type { Dashboard } from '../../../shared/insights/dashboard.ts';
import type { Reports } from '../../../shared/insights/reports.ts';
import { noQuery, type ZodTypeProvider } from '../../http/validation.ts';
import { todayAt } from '../company/today.ts';
import type { Names } from '../identity/named-members.ts';
import { signedIn } from '../identity/tenant.ts';
import { readDashboard } from './dashboard.ts';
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
}
