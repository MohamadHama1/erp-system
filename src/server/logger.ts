// Log options (SPEC-platform §5.6, LOG-2).
// - JSON lines with `timestamp`, a text `level` and `message`, the shape Hostinger's log reader understands.
// - Secrets are redacted wherever they appear in a logged object.
// - One line per request, with the path but never the query string: reset and invite tokens travel in URLs.
// - Bodies are never logged.
// - Errors are logged by what failed and where, never by the values they hold (loggedError).
import { DrizzleQueryError } from 'drizzle-orm/errors';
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

/** What the log keeps of an error. */
export interface LoggedError {
  [key: string]: unknown; // Fastify's type for it
  type: string;
  message: string;
  code?: string;
  stack: string;
  cause?: LoggedError;
}

/** Long enough for every query the app asks. It also bounds the search for email addresses. */
const messageLimit = 2_000;
const emailAddress = /[^\s<>"'`,;:()]+@[^\s<>"'`,;:()]+/g;

/** An error's message, or what replaces it when it can repeat what someone typed. */
function safeMessage(error: Error): string {
  // Drizzle's message lists every value of the query, so only the query is kept: it has a `?` for
  // each of them (INP-3).
  if (error instanceof DrizzleQueryError) return `Failed query: ${error.query}`;
  // The database quotes the value it refused, and JSON.parse the text it couldn't read. The code,
  // or the type, says what went wrong.
  if ('sqlState' in error || error instanceof SyntaxError) return codeOf(error) ?? error.name;
  return error.message;
}

function codeOf(error: Error): string | undefined {
  const { code } = error as { code?: unknown };
  return typeof code === 'string' ? code : undefined;
}

/** Where it was thrown. A stack starts with the message, whose lines could look like its own. */
function framesOf({ stack = '', message }: Error): string {
  const start = stack.indexOf(message);
  return stack
    .slice(start === -1 ? 0 : start + message.length)
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n');
}

/**
 * An error as it may be logged (LOG-2): what failed, why and where, and what caused it, but no
 * value from a query, no email address, and none of the other fields a library adds to its errors.
 */
export function loggedError(error: unknown, depth = 0): LoggedError {
  if (!(error instanceof Error)) {
    return { type: typeof error, message: 'not an error', stack: '' };
  }
  const code = codeOf(error);
  return {
    type: error.constructor.name,
    message: safeMessage(error).slice(0, messageLimit).replace(emailAddress, maskEmail),
    ...(code === undefined ? {} : { code }),
    stack: framesOf(error),
    ...(error.cause === undefined || depth >= 4
      ? {}
      : { cause: loggedError(error.cause, depth + 1) }),
  };
}

export function loggerOptions(level: string): LoggerOptions {
  return {
    level,
    messageKey: 'message',
    timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
    formatters: { level: (label: string) => ({ level: label }) },
    redact: { paths: redactPaths, censor: '[REDACTED]' },
    serializers: { err: (error: unknown) => loggedError(error) },
    hooks: {
      // An error logged without a message of its own would lend the line its message, as it is.
      logMethod(args, method) {
        const [first, message, ...rest] = args as [unknown, unknown?, ...unknown[]];
        const error = first instanceof Error ? first : (first as { err?: unknown } | null)?.err;
        const borrowed =
          error instanceof Error && (message === undefined || message === error.message);
        method.apply(
          this,
          borrowed ? ([first, loggedError(error).message, ...rest] as typeof args) : args,
        );
      },
    },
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
