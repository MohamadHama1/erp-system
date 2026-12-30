// The browser's API client (SPEC-platform §8.5). Same-origin cookies only, JSON in and out, the
// CSRF token on every write request (SES-3), and errors as a typed ApiError that forms can show
// next to the right field. It never logs request or response bodies. A file, such as the company
// logo (T27), goes as itself with its own type, never inside JSON. A file can come back too, such
// as a data export (T28): as a Blob, with the name the server gave it.

import { takeEarly } from './early.ts';

export class ApiError extends Error {
  readonly status: number;
  /** The server's error code, such as `VALIDATION_FAILED`, or `UNKNOWN` without a JSON body. */
  readonly code: string;
  /** Field codes for a 422: `{ "body.password": "breached" }`. */
  readonly fields: Readonly<Record<string, string>>;
  readonly retryAfterSeconds: number | undefined;
  /** What a refusal is about, for the few codes that say more, such as `CONFLICTS` (T47). */
  readonly details: unknown;

  constructor(
    status: number,
    code: string,
    fields: Readonly<Record<string, string>> = {},
    retryAfterSeconds?: number,
    details?: unknown,
  ) {
    super(`API error ${status} ${code}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfterSeconds = retryAfterSeconds;
    this.details = details;
  }
}

/**
 * Whether the server wants a code from an authenticator app first (ADM-2). In a demo company it
 * refuses instead, since nobody there has one; the code form then says so (SPEC-website §9.3).
 */
export const asksForCode = (error: unknown): boolean =>
  error instanceof ApiError && (error.code === 'REAUTH_REQUIRED' || error.code === 'DEMO_COMPANY');

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

interface ErrorBody {
  error?: { code?: unknown; fields?: unknown; details?: unknown };
}

async function toApiError(response: Response): Promise<ApiError> {
  let body: ErrorBody = {};
  try {
    body = (await response.json()) as ErrorBody;
  } catch {
    // Not JSON, e.g. a proxy's error page.
  }
  const code = typeof body.error?.code === 'string' ? body.error.code : 'UNKNOWN';
  const fields =
    typeof body.error?.fields === 'object' && body.error.fields !== null
      ? (body.error.fields as Record<string, string>)
      : {};
  const retryAfter = Number(response.headers.get('retry-after'));
  return new ApiError(
    response.status,
    code,
    fields,
    Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    body.error?.details,
  );
}

/** Uses what was asked for before the app's code was here (early.ts), and asks for the rest. */
const fetchOnce: FetchLike = (url, init) => {
  const ask = () => fetch(url, init);
  const early = init?.method === 'GET' ? takeEarly(url) : undefined;
  return early?.catch(ask) ?? ask(); // one that never arrived is asked for again
};

export function createApiClient(fetchImpl: FetchLike = fetchOnce) {
  let csrfToken: Promise<string> | undefined;

  function token(): Promise<string> {
    csrfToken ??= fetchImpl('/api/csrf-token', { credentials: 'same-origin' })
      .then(async (response) => {
        if (!response.ok) throw await toApiError(response);
        return ((await response.json()) as { token: string }).token;
      })
      .catch((error: unknown) => {
        csrfToken = undefined; // try again next time
        throw error;
      });
    return csrfToken;
  }

  async function send(
    method: string,
    path: string,
    body?: unknown,
    accept = 'application/json',
    retried = false,
  ): Promise<Response> {
    const write = method !== 'GET';
    const headers = new Headers({ accept });
    const file = body instanceof Blob ? body : undefined;
    if (file !== undefined) headers.set('content-type', file.type);
    else if (body !== undefined) headers.set('content-type', 'application/json');
    if (write) headers.set('x-csrf-token', await token());

    let sent: { body?: BodyInit } = {};
    if (file !== undefined) sent = { body: file };
    else if (body !== undefined) sent = { body: JSON.stringify(body) };
    const response = await fetchImpl(path, {
      method,
      headers,
      credentials: 'same-origin',
      ...sent,
    });
    if (response.ok) return response;
    const error = await toApiError(response);
    // The token expired or the cookie went missing: get a new one and try once more.
    if (error.code === 'CSRF_INVALID' && write && !retried) {
      csrfToken = undefined;
      return send(method, path, body, accept, true);
    }
    throw error;
  }

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await send(method, path, body);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }

  /**
   * A request whose answer is a file: its bytes, and the name the server gave it. Our server never
   * answers these with nothing, but a download manager on the computer can: it takes the file over,
   * and hands the page an empty 204.
   */
  async function requestFile(
    method: 'GET' | 'POST',
    path: string,
    body: unknown,
    fallbackName: string,
  ) {
    const response = await send(method, path, body, 'application/octet-stream, application/json');
    if (response.status === 204) return undefined;
    const disposition = response.headers.get('content-disposition') ?? '';
    const named = /filename="([A-Za-z0-9._-]+)"/.exec(disposition)?.[1];
    return { file: await response.blob(), name: named ?? fallbackName };
  }

  return {
    get: <T>(path: string) => request<T>('GET', path),
    /** A file, such as an invoice's PDF (T44). Undefined when a download manager is saving it. */
    getFile: (path: string, fallbackName: string) =>
      requestFile('GET', path, undefined, fallbackName),
    /** A POST with no body sends no Content-Type, as for actions like starting 2FA setup. */
    post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
    put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
    /** Sends a file as the body, with its own type, such as `image/png`. */
    putFile: <T>(path: string, file: Blob) => request<T>('PUT', path, file),
    delete: <T = void>(path: string) => request<T>('DELETE', path),
    /** Sends JSON and takes a file back, such as a data export (T28). */
    postForFile: async (path: string, body: unknown, fallbackName: string) => {
      const got = await requestFile('POST', path, body, fallbackName);
      // Someone may delete the data once it's exported, so an empty file isn't an export.
      if (got === undefined) throw new Error('the answer has no file');
      return got;
    },
  };
}

export const api = createApiClient();
