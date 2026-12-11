// The Owner's security log (SPEC-identity §11, "T24: design", part 2): their company's stored
// security events, newest first, 50 at a time, filtered by person, event and time. Read only.
// - Owners only (`security-log:read`), who have 2FA; the guard checks both.
// - Rows come through the company scope, so another company's events, and events before sign-in
//   (no company), never appear (TEN-1).
// - Names are given only for members of this company, and each event shows only the details
//   `shownDetails` allows it.
import { and, desc, eq, gte, inArray, lt, or, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  cursorOf,
  parseCursor,
  securityLogPageSize,
  securityLogQuery,
  shownDetails,
  type LogPerson,
  type SecurityLogEntry,
  type SecurityLogPage,
  type ShownDetail,
} from '../../../shared/identity/security-log.ts';
import { workspaceParams } from '../../../shared/identity/session.ts';
import type { SecurityEvent, SecurityOutcome } from '../../../shared/security-events.ts';
import type { Database } from '../../db/client.ts';
import { memberships, securityEvents, users } from '../../db/schema/index.ts';
import type { ZodTypeProvider } from '../../http/validation.ts';
import type { CompanyScope } from './scope.ts';
import { signedIn } from './tenant.ts';

export interface SecurityLogRouteOptions {
  db: Database;
}

/** The names of the people among `ids` who are members of this company, and no one else's. */
async function namesInCompany(
  scope: CompanyScope,
  db: Database,
  ids: readonly string[],
): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const members = await scope
    .select({ userId: memberships.userId })
    .from(memberships)
    .where(inArray(memberships.userId, [...ids]));
  if (members.length === 0) return new Map();
  const people = await db
    .select({ id: users.id, name: users.name })
    .from(users)
    .where(
      inArray(
        users.id,
        members.map((member) => member.userId),
      ),
    );
  return new Map(people.map((person) => [person.id, person.name]));
}

/** Only the details this event shows the Owner. */
function shown(
  event: SecurityEvent,
  details: Record<string, string | number>,
): SecurityLogEntry['details'] {
  const allowed: readonly ShownDetail[] = shownDetails[event] ?? [];
  const kept: SecurityLogEntry['details'] = {};
  for (const key of allowed) {
    const value = details[key];
    if (value !== undefined) kept[key] = value;
  }
  return kept;
}

export function registerSecurityLogRoutes(
  app: FastifyInstance,
  { db }: SecurityLogRouteOptions,
): void {
  const routes = app.withTypeProvider<ZodTypeProvider>();

  routes.get(
    '/api/c/:workspace/security-log',
    {
      config: { access: 'security-log:read' },
      schema: { params: workspaceParams, querystring: securityLogQuery },
    },
    async (request, reply): Promise<SecurityLogPage> => {
      const me = signedIn(request);
      const { person, event, from, to, before } = request.query;
      const conditions: (SQL | undefined)[] = [];
      if (person !== undefined) {
        conditions.push(
          or(eq(securityEvents.userId, person), eq(securityEvents.targetUserId, person)),
        );
      }
      if (event !== undefined) conditions.push(eq(securityEvents.event, event));
      if (from !== undefined) conditions.push(gte(securityEvents.createdAt, new Date(from)));
      if (to !== undefined) conditions.push(lt(securityEvents.createdAt, new Date(to)));
      if (before !== undefined) {
        const start = parseCursor(before);
        conditions.push(
          or(
            lt(securityEvents.createdAt, start.at),
            and(eq(securityEvents.createdAt, start.at), lt(securityEvents.id, start.id)),
          ),
        );
      }

      const rows = await me.company
        .select()
        .from(securityEvents)
        .where(and(...conditions))
        .orderBy(desc(securityEvents.createdAt), desc(securityEvents.id))
        .limit(securityLogPageSize + 1);
      const page = rows.slice(0, securityLogPageSize);

      const ids = new Set<string>();
      for (const row of page) {
        if (row.userId !== null) ids.add(row.userId);
        if (row.targetUserId !== null) ids.add(row.targetUserId);
      }
      const names = await namesInCompany(me.company, db, [...ids]);
      const personOf = (id: string | null): LogPerson | null =>
        id === null ? null : { id, name: names.get(id) ?? null };

      const events = page.map((row): SecurityLogEntry => ({
        id: row.id,
        at: row.createdAt.toISOString(),
        event: row.event as SecurityEvent,
        outcome: row.outcome as SecurityOutcome,
        actor: personOf(row.userId),
        subject: personOf(row.targetUserId),
        ip: row.ip,
        userAgent: row.userAgent,
        details: shown(row.event as SecurityEvent, row.details),
      }));
      const last = events.at(-1);
      void reply.header('cache-control', 'no-store');
      return {
        events,
        next: rows.length > securityLogPageSize && last !== undefined ? cursorOf(last) : null,
      };
    },
  );
}
