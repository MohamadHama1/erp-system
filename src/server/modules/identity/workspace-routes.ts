// Step 1 of sign-in, the workspace, and "Forgot your workspace?" (SPEC-identity §7, T19). Both
// public and rate limited (RATE-1). Workspace addresses are public, like a URL, so step 1 says
// whether one exists. The reminder always answers the same, whether or not the email has an
// account (AUTH-5).
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  workspaceParams,
  workspaceReminderBody,
  type WorkspaceInfo,
} from '../../../shared/identity/session.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { companies, memberships, users } from '../../db/schema/index.ts';
import { sendError } from '../../http/errors.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent, maskEmail } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { overLimitFor, strictLimit } from '../../security/rate-limit.ts';
import type { Deliver } from './delivery.ts';
import { workspaceReminderEmail } from './emails.ts';
import { findWorkspace } from './session-routes.ts';

const minute = 60_000;
const hour = 60 * minute;

export interface WorkspaceRouteOptions {
  config: AppConfig;
  db: Database;
  now: () => Date;
  delivererFor: (request: FastifyRequest) => Deliver;
}

export function registerWorkspaceRoutes(
  app: FastifyInstance,
  { config, db, now, delivererFor }: WorkspaceRouteOptions,
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');

  routes.get(
    '/api/c/:workspace',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('workspace-step', 30, minute, bucketKey),
      },
      schema: { params: workspaceParams },
    },
    async (request, reply): Promise<WorkspaceInfo> => {
      const company = await findWorkspace(db, request.params.workspace);
      if (company === undefined) {
        return sendError(request, reply, 404, { code: 'WORKSPACE_NOT_FOUND' });
      }
      return { slug: company.slug, name: company.name };
    },
  );

  routes.post(
    '/api/workspace-reminder',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('workspace-reminder', 10, hour, bucketKey),
      },
      schema: { body: workspaceReminderBody },
    },
    async (request, reply) => {
      const { email, language } = request.body;
      const waitMs = await overLimitFor(
        db,
        {
          scope: 'workspace-reminder-email',
          value: email,
          max: 3,
          timeWindow: hour,
          hashKey: bucketKey,
        },
        now(),
      );
      if (waitMs !== undefined) {
        logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', {
          limit: 'workspace-reminder-email',
        });
        void reply.header('retry-after', Math.ceil(waitMs / 1000));
        return sendError(request, reply, 429);
      }

      // One query whether or not the email has an account, so both answers take the same time.
      const rows = await db
        .select({ name: users.name, workspace: companies.slug, companyName: companies.name })
        .from(users)
        .innerJoin(memberships, eq(memberships.userId, users.id))
        .innerJoin(companies, eq(companies.id, memberships.companyId))
        .where(and(eq(users.email, email), eq(memberships.status, 'active')))
        .orderBy(companies.name);
      const [first] = rows;
      if (first !== undefined) {
        const workspaces = rows.map((row) => ({
          name: row.companyName,
          link: `${config.appOrigin}/c/${row.workspace}/login`,
        }));
        delivererFor(request)({
          to: email,
          ...workspaceReminderEmail(language, first.name, workspaces),
        });
      }
      logSecurityEvent(request, 'workspace_reminder_requested', 'succeeded', {
        email: maskEmail(email),
        workspaces: rows.length,
      });
      return reply.code(202).send({ status: 'check-email' });
    },
  );
}
