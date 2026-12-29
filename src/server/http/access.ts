// Deny by default (SPEC-platform §5.2, groundwork for ADM-1).
// 1. Every route must declare `config.access`, or the app refuses to start.
// 2. Every route that isn't public needs a session, checked by identity's session guard (T19).
//    Without identity (API tests with no database), they all answer 401. From T20 the guard also
//    needs 2FA to be on, except on `two-factor-setup` routes (AUTH-4, ADM-2).
// 3. Routes that need a permission get through only when the signed-in role holds it, as identity's
//    permission matrix says (src/shared/identity/permissions.ts, T23). Without identity, or for a
//    permission nobody holds, they answer 403, and the refusal is logged with who asked (LOG-1).
// 4. `job` routes take no session and no cookie: the route checks its own token before anything
//    else, and answers 404 without it (the daily job, SPEC-privacy §11, T30).
// 5. A refused request is never handed back to Fastify, so its route can't run, whatever happens to
//    the connection meanwhile (T55).
// tests/access.db.test.ts walks every route with every role (ADM-1…3).
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { logSecurityEvent } from '../security/events.ts';
import { sendError } from './errors.ts';

/**
 * `'public'`; `'job'`, a scheduled job's call with its own token and no session or cookie;
 * `'two-factor-setup'`, a session that may still be setting up 2FA; `'authenticated'`, a session
 * with 2FA on; or a permission such as `'customers:read'` (from identity, T23).
 */
export type RouteAccess =
  'public' | 'job' | 'two-factor-setup' | 'authenticated' | `${string}:${string}`;

/** One route, as the route sweeps see it (TEN-1 in tests/tenancy.db.test.ts, ADM-1 in T23). */
export interface RouteEntry {
  methods: string[];
  url: string;
  access: RouteAccess;
  /** The route's Zod schemas, by the part of the request they parse (INP-1's sweep). */
  inputs: Readonly<Partial<Record<'params' | 'querystring' | 'body', unknown>>>;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess;
  }
  interface FastifyInstance {
    /** Every route the app has, so tests can check each one. A copy: changing it changes nothing. */
    readonly routeInventory: readonly RouteEntry[];
  }
}

const accessPattern = /^(public|job|two-factor-setup|authenticated|[a-z][a-z-]*:[a-z][a-z-]*)$/;

/** Startup check: call before any route is added. Also keeps the route inventory. */
export function requireAccessDeclarations(app: FastifyInstance): void {
  const inventory: RouteEntry[] = [];
  app.decorate('routeInventory', {
    getter: () => Object.freeze([...inventory]),
  });
  app.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? [...route.method] : [route.method];
    const access: unknown = route.config?.access;
    if (typeof access !== 'string' || !accessPattern.test(access)) {
      throw new Error(
        `Route ${methods.join(',')} ${route.url} must declare config.access as 'public', 'job', ` +
          `'two-factor-setup', 'authenticated' or a permission like 'customers:read' ` +
          `(SPEC-platform §5.2)`,
      );
    }
    const { params, querystring, body } = route.schema ?? {};
    const inputs = Object.fromEntries(
      Object.entries({ params, querystring, body }).filter(([, schema]) => schema !== undefined),
    );
    inventory.push({ methods, url: route.url, access: access as RouteAccess, inputs });
  });
}

/**
 * Checks the session for a request to a non-public route. True lets it through; false means it has
 * already answered (401).
 */
export type Authenticate = (request: FastifyRequest, reply: FastifyReply) => Promise<boolean>;

/** Whether the request's signed-in role holds `permission`. Runs only after the session check. */
export type Authorize = (request: FastifyRequest, permission: string) => boolean;

/** Request check: call after the security headers, so a 401 carries them too. */
export function registerAccessGuard(
  app: FastifyInstance,
  authenticate?: Authenticate,
  authorize?: Authorize,
): void {
  /** Whether the request may go on. If not, it has been answered. */
  async function passes(request: FastifyRequest, reply: FastifyReply): Promise<boolean> {
    if (request.is404) return true; // no route matched: the 404 handler answers
    const access = request.routeOptions.config.access;
    if (access === 'public' || access === 'job') return true;
    if (authenticate === undefined) {
      void sendError(request, reply, 401);
      return false;
    }
    if (!(await authenticate(request, reply))) return false;
    if (access === 'authenticated' || access === 'two-factor-setup') return true;
    // Deny by default: only a permission the role holds lets the request through (ADM-1).
    if (access !== undefined && authorize?.(request, access) === true) return true;
    logSecurityEvent(request, 'access_denied', 'blocked', { permission: access ?? 'none' });
    void sendError(request, reply, 403);
    return false;
  }

  // With `done`, and not as an async hook. Once an async hook ends, Fastify goes on to the route
  // unless the answer has been written. A refusal is only written once its security event is stored,
  // and a caller who hangs up before that ended the hook, so the route ran after all. A refusal
  // never calls `done`.
  app.addHook('onRequest', (request, reply, done) => {
    passes(request, reply).then((passed) => {
      if (passed) done();
    }, done);
  });
}
