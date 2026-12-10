// Test helper: what a real browser sends on a write request after fetching a CSRF token (SES-3):
// the app's Origin, the CSRF cookie, and the x-csrf-token header. Long test files pass their own
// address, so fetching tokens doesn't use up the general limit for 127.0.0.1.
import type { FastifyInstance } from 'fastify';

export async function csrfHeaders(
  app: FastifyInstance,
  origin: string,
  remoteAddress?: string,
): Promise<Record<string, string>> {
  const res = await app.inject({
    method: 'GET',
    url: '/api/csrf-token',
    ...(remoteAddress === undefined ? {} : { remoteAddress }),
  });
  const { token } = res.json<{ token: string }>();
  const setCookie = res.headers['set-cookie'];
  const cookies = (Array.isArray(setCookie) ? setCookie : [setCookie ?? ''])
    .map((header) => header.split(';')[0] ?? '')
    .filter(Boolean)
    .join('; ');
  return { origin, cookie: cookies, 'x-csrf-token': token };
}
