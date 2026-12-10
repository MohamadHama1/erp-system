// Starting a session in a browser (SPEC-identity §7): one workspace per browser (§2, assumption 4),
// so the session a browser already had ends once its new one has started. Shared by sign-in and
// the sign-up link.
import { eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Database } from '../../db/client.ts';
import { sessions } from '../../db/schema/index.ts';
import { authHeaders, type Auth } from './auth.ts';

export interface BrowserSession {
  /** Ends the browser's previous session, if any, and sends the new session cookie. */
  replaceWith(newSessionHeaders: Headers): Promise<void>;
}

/**
 * Reads the browser's current session first (checked by its signature), so a failed sign-in
 * leaves it alone and a successful one ends it.
 */
export async function browserSession(
  auth: Auth,
  db: Database,
  request: FastifyRequest,
  reply: FastifyReply,
  cookieName: string,
): Promise<BrowserSession> {
  const previous =
    request.cookies[cookieName] === undefined
      ? null
      : await auth.api.getSession({ headers: authHeaders(request, cookieName) });
  return {
    async replaceWith(newSessionHeaders) {
      if (previous !== null) await db.delete(sessions).where(eq(sessions.id, previous.session.id));
      for (const cookie of newSessionHeaders.getSetCookie()) {
        void reply.header('set-cookie', cookie);
      }
    },
  };
}
