// CSRF protection (SPEC-platform §5 steps 6 and 8, §7, SES-3).
// Every POST, PUT, PATCH and DELETE must pass two checks:
// 1. Origin: the Origin header equals APP_ORIGIN. Without an Origin header, Sec-Fetch-Site must say
//    same-origin. Anything else is refused.
// 2. Token: the x-csrf-token header matches the secret in the signed, HttpOnly CSRF cookie.
// GET, HEAD and OPTIONS never change data, so they're not checked (code review keeps it that way).
// Nor are `job` routes: a browser can't make them do anything, because they ignore cookies and
// sessions and need a token no page has (the daily job, SPEC-privacy §11).
import fastifyCookie from '@fastify/cookie';
import fastifyCsrfProtection from '@fastify/csrf-protection';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppConfig } from '../config/env.ts';
import { sendError } from '../http/errors.ts';
import { logSecurityEvent } from './events.ts';
import { deriveKey } from './keys.ts';

const safeMethods: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

export const csrfHeader = 'x-csrf-token';

/** `__Host-csrf` in production (needs Secure, Path=/ and no Domain), `csrf` over plain HTTP locally. */
export function csrfCookieName(config: AppConfig): string {
  return config.nodeEnv === 'production' ? '__Host-csrf' : 'csrf';
}

export function originAllowed(request: FastifyRequest, appOrigin: string): boolean {
  const origin = request.headers.origin;
  if (origin !== undefined) return origin === appOrigin;
  return request.headers['sec-fetch-site'] === 'same-origin';
}

export async function registerCsrf(app: FastifyInstance, config: AppConfig): Promise<void> {
  await app.register(fastifyCookie, { secret: deriveKey(config.cookieSecret, 'cookie-signing') });
  await app.register(fastifyCsrfProtection, {
    sessionPlugin: '@fastify/cookie',
    cookieKey: csrfCookieName(config),
    cookieOpts: {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: config.nodeEnv === 'production',
      signed: true,
    },
    // Only the header, never the body, so a form on another site can't supply it.
    getToken: (request) => {
      const token = request.headers[csrfHeader];
      return typeof token === 'string' ? token : undefined;
    },
    logLevel: 'debug', // our own security event is logged instead
  });

  app.addHook('onRequest', (request, reply, done) => {
    if (
      safeMethods.has(request.method) ||
      request.is404 ||
      request.routeOptions.config.access === 'job'
    ) {
      done();
      return;
    }
    if (!originAllowed(request, config.appOrigin)) {
      logSecurityEvent(request, 'origin_rejected', 'blocked');
      void sendError(request, reply, 403);
      return;
    }
    app.csrfProtection(request, reply, done);
  });

  // The client fetches a token once and sends it back as x-csrf-token on every write request.
  app.get('/api/csrf-token', { config: { access: 'public' } }, (_request, reply) => {
    void reply.header('cache-control', 'no-store');
    return { token: reply.generateCsrf() };
  });
}
