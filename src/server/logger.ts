// Log options (SPEC-platform §5.6, LOG-2).
// - JSON lines with `timestamp`, a text `level` and `message`, the shape Hostinger's log reader understands.
// - Secrets are redacted wherever they appear in a logged object.
// - One line per request, with the path but never the query string: reset and invite tokens travel in URLs.
// - Bodies are never logged.
import type { FastifyInstance, FastifyServerOptions } from 'fastify';

export type LoggerOptions = Exclude<FastifyServerOptions['logger'], boolean | undefined>;

const secretKeys = [
  'password',
  'newPassword',
  'currentPassword',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  'apiKey',
  'totp',
  'totpCode',
  'backupCode',
  'cookie',
  'authorization',
];

/** Each secret key at the top level and two levels down, plus the usual header locations. */
export const redactPaths = [
  ...secretKeys,
  ...secretKeys.map((key) => `*.${key}`),
  ...secretKeys.map((key) => `*.*.${key}`),
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  'headers["x-csrf-token"]',
  'headers["set-cookie"]',
];

export function loggerOptions(level: string): LoggerOptions {
  return {
    level,
    messageKey: 'message',
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: { level: (label: string) => ({ level: label }) },
    redact: { paths: redactPaths, censor: '[REDACTED]' },
  };
}

/** `m***@example.com`. Use whenever an email has to appear in a log (LOG-2). */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1) return '***';
  return `${email[0]}***@${email.slice(at + 1)}`;
}

/** The URL path without its query string or fragment. */
export function pathOnly(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? '/';
}

/** One line per finished request. The request ID comes from the request's child logger. */
export function registerRequestLogging(app: FastifyInstance): void {
  app.addHook('onResponse', (request, reply, done) => {
    const path = pathOnly(request.url);
    const ms = Math.round(reply.elapsedTime);
    request.log.info(
      { method: request.method, path, statusCode: reply.statusCode, ms, ip: request.ip },
      `${request.method} ${path} ${reply.statusCode} ${ms}ms`,
    );
    done();
  });
}
