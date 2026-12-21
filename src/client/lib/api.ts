// The browser's API client (SPEC-platform §8.5). Same-origin cookies only, JSON in and out, the
// CSRF token on every write request (SES-3), and errors as a typed ApiError that forms can show
// next to the right field. It never logs request or response bodies. A file, such as the company
// logo (T27), goes as itself with its own type, never inside JSON.

export class ApiError extends Error {
  readonly status: number;
  /** The server's error code, such as `VALIDATION_FAILED`, or `UNKNOWN` without a JSON body. */
  readonly code: string;
  /** Field codes for a 422: `{ "body.password": "breached" }`. */
  readonly fields: Readonly<Record<string, string>>;
  readonly retryAfterSeconds: number | undefined;

  constructor(
    status: number,
    code: string,
    fields: Readonly<Record<string, string>> = {},
    retryAfterSeconds?: number,
  ) {
    super(`API error ${status} ${code}`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

interface ErrorBody {
  error?: { code?: unknown; fields?: unknown };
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
  );
}

export function createApiClient(fetchImpl: FetchLike = (url, init) => fetch(url, init)) {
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

  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    retried = false,
  ): Promise<T> {
    const write = method !== 'GET';
    const headers = new Headers({ accept: 'application/json' });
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
    if (response.ok) {
      return (response.status === 204 ? undefined : await response.json()) as T;
    }
    const error = await toApiError(response);
    // The token expired or the cookie went missing: get a new one and try once more.
    if (error.code === 'CSRF_INVALID' && write && !retried) {
      csrfToken = undefined;
      return request<T>(method, path, body, true);
    }
    throw error;
  }

  return {
    get: <T>(path: string) => request<T>('GET', path),
    /** A POST with no body sends no Content-Type, as for actions like starting 2FA setup. */
    post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
    put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
    /** Sends a file as the body, with its own type, such as `image/png`. */
    putFile: <T>(path: string, file: Blob) => request<T>('PUT', path, file),
    delete: <T = void>(path: string) => request<T>('DELETE', path),
  };
}

export const api = createApiClient();
