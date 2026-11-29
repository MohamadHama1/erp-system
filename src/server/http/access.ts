// Deny by default (SPEC-platform §5.2, groundwork for ADM-1).
// 1. Every route must declare `config.access`, or the app refuses to start.
// 2. Until identity exists (T19, T23), any route that isn't public answers 401.
//    identity replaces this check with real session and permission checks.
import type { FastifyInstance } from 'fastify';
import { sendError } from './errors.ts';

/** `'public'`, `'authenticated'`, or a permission such as `'customers:read'` (from identity). */
export type RouteAccess = 'public' | 'authenticated' | `${string}:${string}`;

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess;
  }
}

const accessPattern = /^(public|authenticated|[a-z][a-z-]*:[a-z][a-z-]*)$/;

/** Startup check: call before any route is added. */
export function requireAccessDeclarations(app: FastifyInstance): void {
  app.addHook('onRoute', (route) => {
    const access: unknown = route.config?.access;
    if (typeof access !== 'string' || !accessPattern.test(access)) {
      const methods = Array.isArray(route.method) ? route.method.join(',') : route.method;
      throw new Error(
        `Route ${methods} ${route.url} must declare config.access as 'public', 'authenticated' ` +
          `or a permission like 'customers:read' (SPEC-platform §5.2)`,
      );
    }
  });
}

/** Request check: call after the security headers, so a 401 carries them too. */
export function registerAccessGuard(app: FastifyInstance): void {
  app.addHook('onRequest', async (request, reply) => {
    if (request.is404) return; // no route matched: the 404 handler answers
    if (request.routeOptions.config.access !== 'public') {
      return sendError(request, reply, 401);
    }
  });
}
