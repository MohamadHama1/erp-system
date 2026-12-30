// Two-factor authentication (SPEC-identity §8, "T20: design and threat model"): the code step of
// sign-in, setting 2FA up, re-authentication and new backup codes. Better Auth's 2FA plugin checks
// every code; these routes add the workspace, CSRF (SES-3), rate limits (RATE-1), generic answers
// and security events (LOG-1), and never log a code or key (LOG-2).
import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import {
  setupConfirmBody,
  twoFactorCodeBody,
  workspaceParams,
  type BackupCodesInfo,
  type TwoFactorSetupInfo,
} from '../../../shared/identity/session.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { sessions, twoFactors, verifications } from '../../db/schema/index.ts';
import { sendError } from '../../http/errors.ts';
import { noBody, type ZodTypeProvider } from '../../http/validation.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { deriveKey } from '../../security/keys.ts';
import { sessionLimit, strictLimit } from '../../security/rate-limit.ts';
import {
  authHeaders,
  inWorkspace,
  sessionCookieName,
  twoFactorCookieName,
  type Auth,
} from './auth.ts';
import type { Alerts } from './alerts.ts';
import { normalizeBackupCode } from './backup-codes.ts';
import { browserSession } from './browser-session.ts';
import { requireRecentReauth } from './reauth.ts';
import { findWorkspace, sendSession } from './session-routes.ts';
import type { RecordSignInPlace } from './sign-in-places.ts';
import { createStepCleanup } from './sign-in-steps.ts';
import { signedIn } from './tenant.ts';
import type { TwoFactorSetup } from './two-factor.ts';

const minute = 60_000;

/** The plugin's longest lock, for a `Retry-After` when the row can't be read. */
const lockMs = 15 * minute;

export interface TwoFactorRouteOptions {
  auth: Auth;
  config: AppConfig;
  db: Database;
  now: () => Date;
  setup: TwoFactorSetup;
  /** Notes an Owner's device and country, and alerts them to a new one (LOG-3, T24). */
  signInPlace: RecordSignInPlace;
  /** The person hears when 10 wrong codes lock their two-step sign-in (LOG-3, T24). */
  alerts: Alerts;
}

type Method = 'totp' | 'backup-code';

/** What a failed code check means for the person: the plugin's error code, sorted. */
type CodeFailure = 'wrong-code' | 'step-ended' | 'locked' | 'not-set-up';

function codeFailure(error: unknown): CodeFailure | undefined {
  if (!isAPIError(error)) return undefined;
  const code = (error.body as { code?: unknown } | undefined)?.code;
  switch (code) {
    case 'INVALID_CODE':
    case 'INVALID_BACKUP_CODE':
      return 'wrong-code';
    case 'INVALID_TWO_FACTOR_COOKIE':
    case 'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE':
      return 'step-ended';
    case 'ACCOUNT_TEMPORARILY_LOCKED':
      return 'locked';
    case 'TOTP_NOT_ENABLED':
    case 'BACKUP_CODES_NOT_ENABLED':
    case 'TWO_FACTOR_NOT_ENABLED':
      return 'not-set-up';
    default:
      return undefined;
  }
}

/** Checks one code with the plugin, for the pending step or for the session in `headers`. */
function checkCode(auth: Auth, method: Method, code: string, headers: Headers) {
  return method === 'totp'
    ? auth.api.verifyTOTP({ body: { code }, headers, returnHeaders: true })
    : auth.api.verifyBackupCode({
        body: { code: normalizeBackupCode(code) },
        headers,
        returnHeaders: true,
      });
}

export function registerTwoFactorRoutes(app: FastifyInstance, options: TwoFactorRouteOptions) {
  const { auth, config, db, now, setup, signInPlace, alerts } = options;
  const routes = app.withTypeProvider<ZodTypeProvider>();
  const bucketKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');
  const cookieName = sessionCookieName(config);
  const stepCookieName = twoFactorCookieName(config);
  const clearExpiredSteps = createStepCleanup(db);
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: config.nodeEnv === 'production',
  } as const;

  /** The person behind this pending step, if it can tell. */
  async function stepPersonOf(request: FastifyRequest): Promise<string | undefined> {
    const signed = request.cookies[stepCookieName];
    if (signed === undefined) return undefined;
    const identifier = signed.slice(0, Math.max(0, signed.lastIndexOf('.')));
    const [step] = await db
      .select({ userId: verifications.value })
      .from(verifications)
      .where(eq(verifications.identifier, identifier))
      .limit(1);
    return step?.userId;
  }

  /** When the plugin's lock on someone ends, if they're locked. */
  async function lockEndOf(userId: string | undefined): Promise<Date | undefined> {
    if (userId === undefined) return undefined;
    const [row] = await db
      .select({ lockedUntil: twoFactors.lockedUntil })
      .from(twoFactors)
      .where(eq(twoFactors.userId, userId))
      .limit(1);
    return row?.lockedUntil ?? undefined;
  }

  const lockEndsFor = async (request: FastifyRequest) => lockEndOf(await stepPersonOf(request));

  /**
   * The 10th wrong code in a row at sign-in locks 2FA, and is still answered as a wrong code: when
   * a wrong code leaves the person locked, it was that one, so they hear about it once a lock
   * (LOG-3). Wrong codes when confirming an action don't count toward the lock: that route has its
   * own limit, 10 tries per session in 15 minutes.
   */
  async function alertIfLocked(
    request: FastifyRequest,
    userId: string | undefined,
    company: { id: string; name: string },
  ): Promise<void> {
    const until = await lockEndOf(userId);
    if (userId === undefined || until === undefined || until.getTime() <= Date.now()) return;
    await alerts.twoFactorLocked(request, {
      userId,
      companyId: company.id,
      companyName: company.name,
      minutes: lockMs / minute,
    });
  }

  function sendLocked(request: FastifyRequest, reply: FastifyReply, until: Date | undefined) {
    const waitMs = until === undefined ? lockMs : until.getTime() - Date.now();
    void reply.header('retry-after', Math.max(1, Math.ceil(waitMs / 1000)));
    return sendError(request, reply, 429, { code: 'TWO_FACTOR_LOCKED' });
  }

  // The second step of sign-in: the code from the app, or a backup code (§7, step 2.3).
  routes.post(
    '/api/c/:workspace/session/2fa',
    {
      config: {
        access: 'public',
        rateLimit: strictLimit('sign-in-2fa', 10, 15 * minute, bucketKey),
      },
      schema: { params: workspaceParams, body: twoFactorCodeBody },
    },
    async (request, reply) => {
      const company = await findWorkspace(db, request.params.workspace);
      if (company === undefined) {
        return sendError(request, reply, 404, { code: 'WORKSPACE_NOT_FOUND' });
      }
      const { method, code } = request.body;
      const stepEnded = () => {
        void reply.clearCookie(stepCookieName, cookieOptions);
        return sendError(request, reply, 401, { code: 'TWO_FACTOR_EXPIRED' });
      };
      if (request.cookies[stepCookieName] === undefined) return stepEnded();
      await clearExpiredSteps();

      const browser = await browserSession(auth, db, request, reply, cookieName);
      const outcome = await inWorkspace(company.id, async (scope) => {
        try {
          // Only the step's cookie: with the browser's session, the plugin would check the code
          // against that session's person instead of starting a new one.
          const headers = authHeaders(request, stepCookieName);
          const result = await checkCode(auth, method, code, headers);
          return { ok: true as const, result };
        } catch (error) {
          if (scope.refusedAsNonMember) return { ok: false as const, failure: 'step-ended' };
          const failure = codeFailure(error);
          if (failure === undefined) throw error;
          return { ok: false as const, failure };
        }
      });

      if (!outcome.ok) {
        if (outcome.failure === 'locked') {
          logSecurityEvent(request, 'two_factor_locked', 'blocked', { companyId: company.id });
          return sendLocked(request, reply, await lockEndsFor(request));
        }
        logSecurityEvent(request, 'two_factor_failed', 'failed', {
          companyId: company.id,
          method,
          reason: outcome.failure,
        });
        if (outcome.failure === 'wrong-code') {
          await alertIfLocked(request, await stepPersonOf(request), company);
          return sendError(request, reply, 401, { code: 'INVALID_CODE' });
        }
        return stepEnded();
      }

      const { user } = outcome.result.response;
      await browser.replaceWith(outcome.result.headers);
      logSecurityEvent(request, 'login_succeeded', 'succeeded', {
        userId: user.id,
        companyId: company.id,
        method,
      });
      await signInPlace(request, reply, { userId: user.id, company });
      return sendSession(
        reply,
        db,
        { userId: user.id, name: user.name, email: user.email, twoFactorEnabled: true },
        company,
      );
    },
  );

  // Setup, step 1: a new key, as a QR code and as text. Only while 2FA is off.
  routes.post(
    '/api/c/:workspace/two-factor/setup',
    {
      config: { access: 'two-factor-setup', notInDemo: true },
      schema: { params: workspaceParams, body: noBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      if (me.twoFactorEnabled) {
        return sendError(request, reply, 409, { code: 'TWO_FACTOR_ALREADY_ON' });
      }
      const started = await setup.start({ id: me.userId, email: me.email });
      if (started.status === 'already-on') {
        return sendError(request, reply, 409, { code: 'TWO_FACTOR_ALREADY_ON' });
      }
      void reply.header('cache-control', 'no-store');
      return { uri: started.uri, secret: started.secret } satisfies TwoFactorSetupInfo;
    },
  );

  // Setup, step 2: the first code turns 2FA on, replaces the session and gives the backup codes.
  routes.post(
    '/api/c/:workspace/two-factor/setup/confirm',
    {
      config: { access: 'two-factor-setup', notInDemo: true },
      schema: { params: workspaceParams, body: setupConfirmBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      if (me.twoFactorEnabled) {
        return sendError(request, reply, 409, { code: 'TWO_FACTOR_ALREADY_ON' });
      }
      const outcome = await inWorkspace(me.companyId, async () => {
        try {
          const headers = authHeaders(request, cookieName);
          return {
            ok: true as const,
            result: await checkCode(auth, 'totp', request.body.code, headers),
          };
        } catch (error) {
          const failure = codeFailure(error);
          if (failure !== 'wrong-code' && failure !== 'not-set-up') throw error;
          return { ok: false as const, failure };
        }
      });
      if (!outcome.ok) {
        if (outcome.failure === 'not-set-up') {
          return sendError(request, reply, 409, { code: 'TWO_FACTOR_SETUP_NOT_STARTED' });
        }
        logSecurityEvent(request, 'two_factor_failed', 'failed', {
          userId: me.userId,
          companyId: me.companyId,
          method: 'totp',
          reason: 'setup',
        });
        return sendError(request, reply, 422, { code: 'INVALID_CODE' });
      }

      // The plugin turned 2FA on and replaced the session: its new cookie goes to the browser.
      for (const cookie of outcome.result.headers.getSetCookie()) {
        void reply.header('set-cookie', cookie);
      }
      const backupCodes = await setup.replaceBackupCodes(me.userId);
      logSecurityEvent(request, 'two_factor_enabled', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
      });
      void reply.header('cache-control', 'no-store');
      return { backupCodes } satisfies BackupCodesInfo;
    },
  );

  // Re-authentication (ADM-2): a code again, before a destructive action.
  routes.post(
    '/api/c/:workspace/reauth',
    {
      config: {
        access: 'authenticated',
        notInDemo: true,
        rateLimit: sessionLimit('reauth', 10, 15 * minute, bucketKey, cookieName),
      },
      schema: { params: workspaceParams, body: twoFactorCodeBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      const { method, code } = request.body;
      try {
        await checkCode(auth, method, code, authHeaders(request, cookieName));
      } catch (error) {
        if (codeFailure(error) !== 'wrong-code') throw error;
        logSecurityEvent(request, 'reauth_failed', 'failed', {
          userId: me.userId,
          companyId: me.companyId,
          method,
        });
        return sendError(request, reply, 422, { code: 'INVALID_CODE' });
      }
      const at = now();
      await me.company
        .update(sessions)
        .set({ reauthenticatedAt: at, updatedAt: at })
        .where(eq(sessions.id, me.sessionId));
      logSecurityEvent(request, 'reauthenticated', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
        method,
      });
      return reply.code(204).send();
    },
  );

  // New backup codes, replacing the old set. Only just after re-authentication (§8).
  routes.post(
    '/api/c/:workspace/two-factor/backup-codes',
    {
      config: { access: 'authenticated', notInDemo: true },
      schema: { params: workspaceParams, body: noBody },
    },
    async (request, reply) => {
      const me = signedIn(request);
      if (!(await requireRecentReauth(request, reply, me, now()))) return reply;
      const backupCodes = await setup.replaceBackupCodes(me.userId);
      logSecurityEvent(request, 'backup_codes_regenerated', 'succeeded', {
        userId: me.userId,
        companyId: me.companyId,
      });
      void reply.header('cache-control', 'no-store');
      return { backupCodes } satisfies BackupCodesInfo;
    },
  );
}
