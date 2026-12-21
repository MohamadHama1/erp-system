// The session guard (SPEC-identity §7, T19): runs on every non-public route. It finds the session
// from its signed cookie, checks the membership, the time limits (SES-2) and that the workspace in
// the URL is the session's own (TEN-1), then gives the route who is asking and the company scope.
// From T20 it also needs 2FA to be on, except on the 2FA setup routes (AUTH-4, ADM-2). From T26 a
// passive route checks all of that without counting as activity.
import { and, eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { companies, memberships, sessions, type Role } from '../../db/schema/index.ts';
import type { Authenticate } from '../../http/access.ts';
import { sendError } from '../../http/errors.ts';
import { logSecurityEvent, setSecurityActor } from '../../security/events.ts';
import { authHeaders, sessionCookieName, type Auth } from './auth.ts';
import { forCompany, type CompanyScope } from './scope.ts';

/** Who is asking, for a request that passed the guard. */
export interface RequestIdentity {
  readonly sessionId: string;
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly role: Role;
  readonly companyId: string;
  readonly workspace: string;
  readonly companyName: string;
  readonly country: 'SE' | 'DE';
  /** Always true on routes other than `two-factor-setup`: the guard refuses the rest. */
  readonly twoFactorEnabled: boolean;
  /** When this session last confirmed a 2FA code again, for destructive actions (ADM-2). */
  readonly reauthenticatedAt: Date | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the session guard; null on public routes. Read it through `signedIn(request)`. */
    identity: RequestIdentity | null;
    /** The company scope for the session's company (TEN-1); null on public routes. */
    company: CompanyScope | null;
  }
  interface FastifyContextConfig {
    /**
     * A route that checks the session without counting as activity, such as the notification
     * count the browser polls every minute (SPEC-notifications §6): it never moves the session's
     * last-seen time, so a tab left open still signs out when it's idle (SES-2).
     */
    passive?: true;
  }
}

const minute = 60_000;
const hour = 60 * minute;

/** SES-2: the Owner is the admin (§2, assumption 2). */
export const sessionLimits: Readonly<Record<Role, { idleMs: number; totalMs: number }>> = {
  owner: { idleMs: 15 * minute, totalMs: 8 * hour },
  manager: { idleMs: 30 * minute, totalMs: 12 * hour },
  employee: { idleMs: 30 * minute, totalMs: 12 * hour },
};

/** lastSeenAt is written at most this often, so a busy page doesn't write on every request. */
export const lastSeenIntervalMs = minute;

export interface SessionTimes {
  readonly createdAt: Date;
  readonly lastSeenAt: Date;
  readonly expiresAt: Date;
}

/** Whether a session is still within its limits at `now`, for a member with `role`. */
export function sessionTimeCheck(
  session: SessionTimes,
  role: Role,
  now: Date,
): 'ok' | 'expired' | 'idle' {
  const at = now.getTime();
  const limits = sessionLimits[role];
  if (at >= session.expiresAt.getTime()) return 'expired';
  if (at >= session.createdAt.getTime() + limits.totalMs) return 'expired';
  if (at >= session.lastSeenAt.getTime() + limits.idleMs) return 'idle';
  return 'ok';
}

/** The identity of a request that passed the guard. Throws on a public route: a bug, never a 401. */
export function signedIn(request: FastifyRequest): RequestIdentity & { company: CompanyScope } {
  if (!request.identity || !request.company) {
    throw new Error('signedIn() on a route the session guard didn’t check');
  }
  return { ...request.identity, company: request.company };
}

export type SessionRefusal =
  'no-session' | 'membership' | 'expired' | 'idle' | 'other-workspace' | 'two-factor-required';

export interface SessionGuardOptions {
  auth: Auth;
  config: AppConfig;
  db: Database;
  now: () => Date;
}

export function createSessionGuard({ auth, config, db, now }: SessionGuardOptions): Authenticate {
  const cookieName = sessionCookieName(config);
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: config.nodeEnv === 'production',
  } as const;

  async function refuse(
    request: FastifyRequest,
    reply: FastifyReply,
    reason: SessionRefusal,
    { clearCookie, userId }: { clearCookie: boolean; userId?: string },
  ): Promise<false> {
    if (reason !== 'no-session' || request.cookies[cookieName] !== undefined) {
      logSecurityEvent(request, 'session_refused', 'blocked', {
        reason,
        ...(userId === undefined ? {} : { userId }),
      });
    }
    if (clearCookie && request.cookies[cookieName] !== undefined) {
      void reply.clearCookie(cookieName, cookieOptions);
    }
    await sendError(request, reply, 401);
    return false;
  }

  return async (request, reply) => {
    if (request.cookies[cookieName] === undefined) {
      return refuse(request, reply, 'no-session', { clearCookie: false });
    }
    const found = await auth.api.getSession({ headers: authHeaders(request, cookieName) });
    if (found === null) return refuse(request, reply, 'no-session', { clearCookie: true });
    const { session, user } = found;
    const scope = forCompany(db, session.companyId);
    const end = () => scope.delete(sessions).where(eq(sessions.id, session.id));

    const [member] = await db
      .select({
        role: memberships.role,
        status: memberships.status,
        workspace: companies.slug,
        companyName: companies.name,
        country: companies.country,
      })
      .from(memberships)
      .innerJoin(companies, eq(companies.id, memberships.companyId))
      .where(and(eq(memberships.companyId, session.companyId), eq(memberships.userId, user.id)))
      .limit(1);
    if (member === undefined || member.status !== 'active') {
      await end();
      return refuse(request, reply, 'membership', { clearCookie: true, userId: user.id });
    }

    const at = now();
    const times = sessionTimeCheck(session, member.role, at);
    if (times !== 'ok') {
      await end();
      return refuse(request, reply, times, { clearCookie: true, userId: user.id });
    }

    // A session for another workspace is still valid in its own, so it's refused but kept.
    const { workspace } = request.params as { workspace?: unknown };
    if (workspace !== member.workspace) {
      return refuse(request, reply, 'other-workspace', { clearCookie: false, userId: user.id });
    }

    const passive = request.routeOptions.config.passive === true;
    if (!passive && at.getTime() - session.lastSeenAt.getTime() >= lastSeenIntervalMs) {
      await scope
        .update(sessions)
        .set({ lastSeenAt: at, updatedAt: at })
        .where(eq(sessions.id, session.id));
    }

    // Until 2FA is on, the session reaches only the setup routes (AUTH-4, ADM-2).
    const twoFactorEnabled = user.twoFactorEnabled === true;
    if (!twoFactorEnabled && request.routeOptions.config.access !== 'two-factor-setup') {
      logSecurityEvent(request, 'session_refused', 'blocked', {
        reason: 'two-factor-required' satisfies SessionRefusal,
        userId: user.id,
      });
      await sendError(request, reply, 403, { code: 'TWO_FACTOR_REQUIRED' });
      return false;
    }

    request.identity = {
      sessionId: session.id,
      userId: user.id,
      name: user.name,
      email: user.email,
      role: member.role,
      companyId: session.companyId,
      workspace: member.workspace,
      companyName: member.companyName,
      country: member.country,
      twoFactorEnabled,
      reauthenticatedAt: session.reauthenticatedAt ?? null,
    };
    request.company = scope;
    setSecurityActor(request, { userId: user.id, companyId: session.companyId });
    return true;
  };
}
