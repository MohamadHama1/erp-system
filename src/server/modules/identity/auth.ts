// Better Auth, set up as SPEC-identity §3 and "T19: design and threat model" describe. Its HTTP
// handler is never mounted: our routes call auth.api.* on the server, so CSRF, rate limits, the
// workspace check, generic errors and security events stay in one place.
import { AsyncLocalStorage } from 'node:async_hooks';
import { betterAuth, type BetterAuthPlugin } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { and, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import {
  accounts,
  memberships,
  sessions,
  twoFactors,
  users,
  verifications,
} from '../../db/schema/index.ts';
import { deriveKey } from '../../security/keys.ts';
import { backupCodeCount, createBackupCodeCipher } from './backup-codes.ts';
import { hashPassword, verifyPassword } from './passwords.ts';

/** Better Auth's hard cap on a session, and the users' total limit (SES-2). */
export const sessionMaxAgeMs = 12 * 60 * 60 * 1000;

/** `__Host-erp_session` in production, `erp_session` over plain HTTP locally (like the CSRF cookie). */
export function sessionCookieName(config: AppConfig): string {
  return config.nodeEnv === 'production' ? '__Host-erp_session' : 'erp_session';
}

/**
 * The cookie that holds the step between password and code (T20): `__Host-erp_2fa` in production.
 * It's never a session: only the 2FA step reads it.
 */
export function twoFactorCookieName(config: AppConfig): string {
  return config.nodeEnv === 'production' ? '__Host-erp_2fa' : 'erp_2fa';
}

/** Better Auth's secret: it signs its cookies and encrypts TOTP keys. Derived, never the root. */
export function authSecret(config: Pick<AppConfig, 'cookieSecret'>): string {
  return deriveKey(config.cookieSecret, 'auth').toString('hex');
}

/** The pending 2FA step lasts 10 minutes (SPEC-identity §7). */
export const twoFactorStepMs = 10 * 60 * 1000;

/** The only header Better Auth reads the client IP from. Our code sets it; a client's never arrives. */
const clientIpHeader = 'x-erp-client-ip';

/**
 * The headers Better Auth gets for one request: the session cookie (and, for the 2FA step only, the
 * 2FA cookie), the user agent and the IP as Fastify sees it. Nothing else the client sent is passed
 * on, so a forged `X-Forwarded-For` can't end up in the sessions table.
 */
export function authHeaders(
  request: FastifyRequest,
  cookieName: string,
  stepCookieName?: string,
): Headers {
  const headers = new Headers();
  const cookies = [cookieName, ...(stepCookieName === undefined ? [] : [stepCookieName])]
    .map((name) => [name, request.cookies[name]] as const)
    .filter((pair): pair is readonly [string, string] => pair[1] !== undefined)
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`);
  if (cookies.length > 0) headers.set('cookie', cookies.join('; '));
  headers.set('user-agent', (request.headers['user-agent'] ?? '').slice(0, 255));
  headers.set(clientIpHeader, request.ip);
  return headers;
}

/** A usable invitation to this workspace, for someone who already has an account (T21). */
export interface SignInInvitation {
  readonly id: string;
  readonly email: string;
}

interface SignInContext {
  readonly companyId: string;
  readonly invitation: SignInInvitation | undefined;
  /** Set by the session hook when the password was right but there's no active membership. */
  refusedAsNonMember: boolean;
  /** Set by the session hook when the session starts through the invitation, with no membership yet. */
  joining: boolean;
}

const signInContext = new AsyncLocalStorage<SignInContext>();

export interface SignInScope {
  /** Whether the session hook refused because the person isn't an active member. */
  readonly refusedAsNonMember: boolean;
  /**
   * Whether the session started through the invitation, before any membership: the route must
   * use the invitation up (claimInvitation) or delete the session. The guard refuses it until then.
   */
  readonly joining: boolean;
}

/**
 * Runs `work` (a call to auth.api.signInEmail) for one workspace. Better Auth's session hook reads
 * the company from here: without it, no session is created at all. With `invitation`, someone who
 * isn't a member yet may start a session, if the invitation is for their email and they have no
 * membership there at all (a switched-off member stays switched off).
 */
export async function inWorkspace<T>(
  companyId: string,
  work: (scope: SignInScope) => Promise<T>,
  invitation?: SignInInvitation,
): Promise<T> {
  const context: SignInContext = {
    companyId,
    invitation,
    refusedAsNonMember: false,
    joining: false,
  };
  return signInContext.run(context, () => work(context));
}

/** Whether this person may start a session through the invitation: their email, no membership. */
async function mayJoin(db: Database, context: SignInContext, userId: string): Promise<boolean> {
  if (context.invitation === undefined) return false;
  const [person] = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  if (person?.email !== context.invitation.email) return false;
  const [membership] = await db
    .select({ id: memberships.id })
    .from(memberships)
    .where(and(eq(memberships.companyId, context.companyId), eq(memberships.userId, userId)))
    .limit(1);
  return membership === undefined;
}

/**
 * Starts a session for someone our own code has just proven, without a password: the new Owner,
 * after following the single-use sign-up link (§6). Better Auth's HTTP handler is never mounted,
 * so this can only be called through auth.api from our routes. It runs inside `inWorkspace`, so
 * the session hook still checks the membership and stamps the company. It refuses anyone who has
 * 2FA on, so it can never skip the code (T20).
 */
const verifiedSessions = {
  id: 'erp-verified-sessions',
  endpoints: {
    startVerifiedSession: createAuthEndpoint(
      '/erp/verified-session',
      { method: 'POST', body: z.object({ userId: z.uuid() }) },
      async (ctx) => {
        const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
        if (user === null || (user as { twoFactorEnabled?: unknown }).twoFactorEnabled !== false) {
          throw new APIError('UNAUTHORIZED');
        }
        const session = await ctx.context.internalAdapter.createSession(user.id);
        if (session === null) throw new APIError('UNAUTHORIZED');
        await setSessionCookie(ctx, { session, user });
        return ctx.json({ userId: user.id });
      },
    ),
  },
} satisfies BetterAuthPlugin;

export interface AuthOptions {
  config: AppConfig;
  db: Database;
  now: () => Date;
}

export function createAuth({ config, db, now }: AuthOptions) {
  const production = config.nodeEnv === 'production';
  const cookieAttributes = {
    secure: production,
    httpOnly: true,
    sameSite: 'strict',
    path: '/',
  } as const;
  return betterAuth({
    appName: 'ERP System',
    baseURL: config.appOrigin,
    trustedOrigins: [config.appOrigin],
    secret: authSecret(config),
    database: drizzleAdapter(db, {
      provider: 'mysql',
      schema: {
        user: users,
        account: accounts,
        session: sessions,
        verification: verifications,
        twoFactor: twoFactors,
      },
    }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // company sign-up is our own flow (§6)
      minPasswordLength: 12,
      maxPasswordLength: 128,
      password: {
        hash: hashPassword,
        verify: ({ hash, password }) => verifyPassword(hash, password),
      },
    },
    session: {
      expiresIn: sessionMaxAgeMs / 1000,
      disableSessionRefresh: true, // our guard handles idle time; the 12 hours never extend
      cookieCache: { enabled: false }, // the cache once let 2FA be skipped (fixed in 1.4.9)
      additionalFields: {
        companyId: { type: 'string', required: true, input: false },
        lastSeenAt: { type: 'date', required: true, input: false },
        reauthenticatedAt: { type: 'date', required: false, input: false },
      },
    },
    databaseHooks: {
      session: {
        create: {
          // Every session belongs to one workspace, and only to an active member of it (TEN-1).
          before: async (session) => {
            const context = signInContext.getStore();
            if (context === undefined) return false;
            const [membership] = await db
              .select({ id: memberships.id })
              .from(memberships)
              .where(
                and(
                  eq(memberships.companyId, context.companyId),
                  eq(memberships.userId, session.userId),
                  eq(memberships.status, 'active'),
                ),
              )
              .limit(1);
            if (membership === undefined) {
              if (!(await mayJoin(db, context, session.userId))) {
                context.refusedAsNonMember = true;
                return false;
              }
              context.joining = true;
            }
            const at = now();
            return {
              data: {
                ...session,
                companyId: context.companyId,
                lastSeenAt: at,
                createdAt: at,
                updatedAt: at,
                expiresAt: new Date(at.getTime() + sessionMaxAgeMs),
              },
            };
          },
        },
      },
    },
    plugins: [
      verifiedSessions,
      // TOTP for everyone (AUTH-4, §8). Setup and new backup codes are our own (two-factor.ts),
      // because its endpoints for them ask for the password again; it checks every code.
      twoFactor({
        issuer: 'ERP System',
        totpOptions: { digits: 6, period: 30 },
        backupCodeOptions: {
          amount: backupCodeCount,
          storeBackupCodes: createBackupCodeCipher(deriveKey(config.cookieSecret, 'backup-codes')),
        },
        accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 15 * 60 },
        twoFactorCookieMaxAge: twoFactorStepMs / 1000,
      }),
    ],
    rateLimit: { enabled: false }, // our database limiter covers every route (§13)
    telemetry: { enabled: false },
    logger: { level: 'error' },
    advanced: {
      // Its secure prefix is __Secure-, so it's off and the cookie is named and flagged here (SES-1).
      useSecureCookies: false,
      defaultCookieAttributes: cookieAttributes,
      cookies: {
        session_token: { name: sessionCookieName(config), attributes: cookieAttributes },
        two_factor: { name: twoFactorCookieName(config), attributes: cookieAttributes },
      },
      database: { generateId: 'uuid' },
      ipAddress: { ipAddressHeaders: [clientIpHeader] },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
