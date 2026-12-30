// One error format for every response, with generic messages only (SPEC-platform §5.3, SEC-3).
// Details such as stack traces and library messages go to the log, never to the client.
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { logSecurityEvent } from '../security/events.ts';
import { createRepeatCounter } from '../security/repeat-counter.ts';
import { ZodError, fieldErrors } from './validation.ts';

const codeByStatus: Readonly<Record<number, string>> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  410: 'GONE',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'VALIDATION_FAILED',
  429: 'RATE_LIMITED',
  500: 'INTERNAL',
  503: 'SERVICE_UNAVAILABLE',
};

const messageByCode: Readonly<Record<string, string>> = {
  BAD_REQUEST: 'Bad request',
  UNAUTHENTICATED: 'Not signed in',
  FORBIDDEN: 'Not allowed',
  CSRF_INVALID: 'Please reload and try again',
  NOT_FOUND: 'Not found',
  CONFLICT: 'Conflict',
  GONE: 'No longer available',
  LINK_INVALID: 'This link has expired or was already used',
  WORKSPACE_TAKEN: 'That workspace address has been taken',
  TWO_FACTOR_REQUIRED: 'Set up two-step sign-in first',
  TWO_FACTOR_EXPIRED: 'Sign in again',
  TWO_FACTOR_LOCKED: 'Too many wrong codes. Try again later',
  TWO_FACTOR_ALREADY_ON: 'Two-step sign-in is already on',
  TWO_FACTOR_SETUP_NOT_STARTED: 'Start two-step sign-in setup first',
  INVALID_CODE: 'That code didn’t work',
  REAUTH_REQUIRED: 'Confirm it’s you first',
  DEMO_COMPANY: 'A demo company can’t do this',
  DEMO_UPLOADS_FULL: 'A demo company has no room for more files',
  ALREADY_MEMBER: 'That person is already a member',
  CANNOT_CHANGE_OWN: 'You can’t change your own membership',
  CANNOT_DELETE_OWN: 'You can’t delete yourself',
  TWO_FACTOR_OFF: 'Two-step sign-in is already off',
  ACCOUNT_EXISTS: 'That email already has an account',
  COUNTRY_LOCKED: 'The country can no longer change',
  NUMBERING_LOCKED: 'This number pattern can no longer change',
  CUSTOMER_ARCHIVED: 'Restore this customer before changing them',
  LEAVE_OVERLAPS: 'There’s already leave on some of these days',
  CHANGED_MEANWHILE: 'Someone else changed this in the meantime',
  ALREADY_ISSUED: 'It was already sent and can no longer change',
  CUSTOMER_DELETED: 'This customer was deleted',
  NOT_READY: 'Some details are still missing',
  CONFLICTS: 'Someone isn’t free then',
  PDF_DAMAGED: 'This PDF’s file was changed or is missing',
  EXPENSE_LOCKED: 'This expense’s status doesn’t allow that',
  RECEIPT_DAMAGED: 'This receipt’s file was changed or is missing',
  RECEIPTS_FULL: 'There’s no room for more receipts',
  PAYLOAD_TOO_LARGE: 'Request too large',
  VALIDATION_FAILED: 'Some fields are invalid',
  RATE_LIMITED: 'Too many requests',
  INTERNAL: 'Something went wrong',
  SERVICE_UNAVAILABLE: 'Temporarily unavailable',
  JOB_RUNNING: 'The job is already running',
};

/** Statuses passed through as they are. Every other 5xx becomes a plain 500. */
const passThrough5xx: ReadonlySet<number> = new Set([503]);

const csrfErrorCodes: ReadonlySet<string> = new Set([
  'FST_CSRF_MISSING_SECRET',
  'FST_CSRF_INVALID_TOKEN',
]);

export interface ErrorBody {
  error: {
    code: string;
    message: string;
    requestId: string;
    fields?: Record<string, string>;
    /** What the page needs to say why, where a code isn't enough: whom an appointment clashes for. */
    details?: object;
  };
}

/** Sends the standard error body. Unknown 4xx statuses use `BAD_REQUEST`, anything else `INTERNAL`. */
export function sendError(
  request: FastifyRequest,
  reply: FastifyReply,
  status: number,
  extra: { fields?: Record<string, string>; code?: string; details?: object } = {},
): FastifyReply {
  const safeStatus = status >= 400 && status < 600 ? status : 500;
  const code =
    extra.code ?? codeByStatus[safeStatus] ?? (safeStatus < 500 ? 'BAD_REQUEST' : 'INTERNAL');
  const { fields, details } = extra;
  const body: ErrorBody = {
    error: {
      code,
      message: messageByCode[code] ?? 'Error',
      requestId: request.id,
      ...(fields ? { fields } : {}),
      ...(details ? { details } : {}),
    },
  };
  return reply.code(safeStatus).type('application/json; charset=utf-8').send(body);
}

/** True for paths the React app handles: not `/api` or `/assets`, and no segment containing a dot. */
export function isAppRoute(rawPath: string): boolean {
  let path: string;
  try {
    path = decodeURIComponent(rawPath);
  } catch {
    return false;
  }
  for (const reserved of ['/api', '/assets']) {
    if (path === reserved || path.startsWith(`${reserved}/`)) return false;
  }
  return path.split('/').every((segment) => !segment.includes('.'));
}

/** LOG-1's "repeated validation failures from one IP": 20 rejected inputs within 5 minutes. */
export const repeatedInput = { max: 20, windowMs: 5 * 60_000 } as const;

export function registerErrorHandling(app: FastifyInstance, clientDir: string | undefined): void {
  const rejectedInput = createRepeatCounter(repeatedInput.windowMs);
  app.setErrorHandler((error: FastifyError, request, reply) => {
    // Schema validation failed (INP-1): 422 with field codes, never the submitted values.
    if (error instanceof ZodError) {
      const context = (error as FastifyError).validationContext;
      request.log.info({ status: 422 }, 'request rejected: validation failed');
      // LOG-1: repeated validation failures from one IP, logged once when they reach the threshold.
      if (rejectedInput.hit(request.ip, Date.now()) === repeatedInput.max) {
        logSecurityEvent(request, 'validation_failed_repeatedly', 'blocked', {
          failures: repeatedInput.max,
        });
      }
      return sendError(request, reply, 422, { fields: fieldErrors(error, context) });
    }

    // CSRF token missing or wrong (SES-3): the client fetches a new token and retries once.
    if (csrfErrorCodes.has(error.code)) {
      logSecurityEvent(request, 'csrf_rejected', 'blocked', { reason: error.code });
      return sendError(request, reply, 403, { code: 'CSRF_INVALID' });
    }

    const status =
      error.statusCode !== undefined && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) {
      request.log.error({ err: error }, 'request failed');
      if (error.name === 'RateLimitStoreUnavailable') {
        // Fail closed (§7): no counting, no request.
        logSecurityEvent(request, 'rate_limit_store_unavailable', 'failed');
      }
    } else {
      request.log.info({ errCode: error.code, status }, 'request rejected');
    }
    return sendError(request, reply, status < 500 || passThrough5xx.has(status) ? status : 500);
  });

  // `/api/*` gets a JSON 404. Page routes without a dot get the React app, so client-side routing works.
  app.setNotFoundHandler((request, reply) => {
    const path = request.url.split('?')[0] ?? '/';
    const acceptsHtml = (request.headers.accept ?? '').includes('text/html');
    if (clientDir !== undefined && request.method === 'GET' && acceptsHtml && isAppRoute(path)) {
      return reply.header('cache-control', 'no-cache').sendFile('index.html');
    }
    return sendError(request, reply, 404);
  });
}
