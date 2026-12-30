// What a request in a demo company needs beyond the ordinary (SPEC-website §9.3, T24d): the session
// it starts with, and the limit on what may be added to it.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { demoEnd, demoLifetimeMs, demoUploads } from '../../../shared/identity/demo.ts';
import type { SessionInfo } from '../../../shared/identity/session.ts';
import type { AppConfig } from '../../config/env.ts';
import type { Database } from '../../db/client.ts';
import { sendError } from '../../http/errors.ts';
import { logSecurityEvent } from '../../security/events.ts';
import { overLimitFor } from '../../security/rate-limit.ts';
import { authHeaders, inWorkspace, sessionCookieName, type Auth } from './auth.ts';
import { browserSession } from './browser-session.ts';
import type { OpenedDemo } from './demo.ts';
import type { RequestIdentity } from './tenant.ts';

export type StartDemoSession = (
  request: FastifyRequest,
  reply: FastifyReply,
  demo: OpenedDemo,
  startedAt: Date,
) => Promise<SessionInfo>;

/**
 * Signs whoever started the demo in as its Owner, without a password or 2FA (AUTH-4's exception).
 * A new session (SES-1), for this company only. The one the browser had ends, as with any sign-in.
 */
export function createDemoSession({
  auth,
  config,
  db,
}: {
  auth: Auth;
  config: AppConfig;
  db: Database;
}): StartDemoSession {
  const cookieName = sessionCookieName(config);
  return async (request, reply, demo, startedAt) => {
    const browser = await browserSession(auth, db, request, reply, cookieName);
    const started = await inWorkspace(demo.companyId, () =>
      auth.api.startVerifiedSession({
        body: { userId: demo.ownerId },
        headers: authHeaders(request, cookieName),
        returnHeaders: true,
      }),
    );
    await browser.replaceWith(started.headers);
    void reply.header('cache-control', 'no-store');
    return {
      user: { id: demo.ownerId, name: demo.owner.name, email: demo.owner.email },
      role: 'owner',
      workspace: { slug: demo.workspace, name: demo.name, country: demo.country },
      twoFactorEnabled: false,
      demoEndsAt: demoEnd(startedAt).toISOString(),
    };
  };
}

export type RoomForUpload = (
  request: FastifyRequest,
  reply: FastifyReply,
  me: Pick<RequestIdentity, 'companyId' | 'demoEndsAt'>,
  file: { bytes: number; at: Date },
) => Promise<boolean>;

/**
 * Whether this company may keep one more file. Always true outside a demo company, which takes 10
 * files of at most 2 MB in its two hours (RATE-1). When it may not, it has answered already.
 */
export function createRoomForUpload(db: Database, hashKey: Buffer): RoomForUpload {
  return async (request, reply, { companyId, demoEndsAt }, { bytes, at }) => {
    if (demoEndsAt === null) return true;
    if (bytes > demoUploads.maxBytes) {
      await sendError(request, reply, 422, { fields: { body: 'demo-size' } });
      return false;
    }
    const over = await overLimitFor(
      db,
      {
        scope: 'demo-uploads',
        value: companyId,
        max: demoUploads.max,
        timeWindow: {
          from: new Date(demoEndsAt.getTime() - demoLifetimeMs),
          until: demoEndsAt,
        },
        hashKey,
      },
      at,
    );
    if (over === undefined) return true;
    logSecurityEvent(request, 'rate_limit_exceeded', 'blocked', { limit: 'demo-uploads' });
    await sendError(request, reply, 409, { code: 'DEMO_UPLOADS_FULL' });
    return false;
  };
}
