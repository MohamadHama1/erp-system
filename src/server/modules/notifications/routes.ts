// The notification routes (SPEC-notifications §6–7, T26). Every one is the signed-in person's own,
// in their own company: each query has the company (through the scope, TEN-1) and the person, so
// there's no way to ask for anyone else's, and another person's or company's ID answers 404.
// - The count is passive: the browser polls it every minute, so it checks the session without
//   moving its last-seen time, and a tab left open still signs out when idle (SES-2).
// - The list resolves labels at view time, with each module's access check (§4).
// The global CSRF and Origin checks apply to the two writes (SES-3).
import { and, count, desc, eq, isNull, lt, or } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { workspaceParams } from '../../../shared/identity/session.ts';
import {
  notificationCursor,
  notificationListQuery,
  notificationPageSize,
  notificationParams,
  parseNotificationCursor,
  type NotificationPage,
  type UnreadCount,
} from '../../../shared/notifications/types.ts';
import { notifications } from '../../db/schema/index.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { signedIn } from '../identity/tenant.ts';
import { resolveRows, type NotificationSources } from './resolve.ts';

export interface NotificationRouteOptions {
  sources: NotificationSources;
  now: () => Date;
}

export function registerNotificationRoutes(
  app: FastifyInstance,
  { sources, now }: NotificationRouteOptions,
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const access = 'authenticated';

  routes.get(
    '/api/c/:workspace/notifications/count',
    { config: { access, passive: true }, schema: { params: workspaceParams } },
    async (request, reply) => {
      const me = signedIn(request);
      const [row] = await me.company
        .select({ unread: count() })
        .from(notifications)
        .where(and(eq(notifications.userId, me.userId), isNull(notifications.readAt)));
      void reply.header('cache-control', 'no-store');
      return { unread: row?.unread ?? 0 } satisfies UnreadCount;
    },
  );

  routes.get(
    '/api/c/:workspace/notifications',
    {
      config: { access },
      schema: { params: workspaceParams, querystring: notificationListQuery },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const { before } = request.query;
      const after =
        before === undefined
          ? undefined
          : (() => {
              const start = parseNotificationCursor(before);
              return or(
                lt(notifications.updatedAt, start.at),
                and(eq(notifications.updatedAt, start.at), lt(notifications.id, start.id)),
              );
            })();
      const rows = await me.company
        .select()
        .from(notifications)
        .where(and(eq(notifications.userId, me.userId), after))
        .orderBy(desc(notifications.updatedAt), desc(notifications.id))
        .limit(notificationPageSize + 1);
      const page = rows.slice(0, notificationPageSize);
      const items = await resolveRows(me.company, me, page, sources);
      const last = items.at(-1);
      void reply.header('cache-control', 'no-store');
      return {
        items,
        next:
          rows.length > notificationPageSize && last !== undefined
            ? notificationCursor(last)
            : null,
      } satisfies NotificationPage;
    },
  );

  routes.post(
    '/api/c/:workspace/notifications/:id/read',
    { config: { access }, schema: { params: notificationParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      const mine = and(
        eq(notifications.id, request.params.id),
        eq(notifications.userId, me.userId),
      );
      const [found] = await me.company
        .select({ readAt: notifications.readAt })
        .from(notifications)
        .where(mine)
        .limit(1);
      if (found === undefined) return sendError(request, reply, 404);
      if (found.readAt === null) {
        await me.company
          .update(notifications)
          .set({ readAt: now() })
          .where(and(mine, isNull(notifications.readAt)));
      }
      return reply.code(204).send();
    },
  );

  routes.post(
    '/api/c/:workspace/notifications/read-all',
    { config: { access }, schema: { params: workspaceParams, body: noBody } },
    async (request, reply) => {
      const me = signedIn(request);
      await me.company
        .update(notifications)
        .set({ readAt: now() })
        .where(and(eq(notifications.userId, me.userId), isNull(notifications.readAt)));
      return reply.code(204).send();
    },
  );
}
