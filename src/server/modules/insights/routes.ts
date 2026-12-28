// The routes of insights (SPEC-insights §9): the dashboard (T53).
// - Anyone signed in may ask. What's in the answer follows from the session alone: nothing but the
//   workspace goes in, and a part the role may not see is missing (ADM-1, INP-1).
// - Nothing is cached, and nothing goes in the address or the logs but the workspace (LOG-2).
import type { FastifyInstance } from 'fastify';
import { workspaceParams } from '../../../shared/identity/session.ts';
import type { Dashboard } from '../../../shared/insights/dashboard.ts';
import { noQuery, type ZodTypeProvider } from '../../http/validation.ts';
import type { Names } from '../identity/named-members.ts';
import { signedIn } from '../identity/tenant.ts';
import { readDashboard } from './dashboard.ts';

export function registerInsightsRoutes(
  app: FastifyInstance,
  { names, now }: { names: Names; now: () => Date },
): void {
  app.withTypeProvider<ZodTypeProvider>().get(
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
}
