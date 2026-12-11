// SES-3: write requests need a valid CSRF token AND a matching Origin. Failures are 403 and logged.
import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { csrfHeaders } from '../../../tests/setup/csrf.ts';
import { memoryStore } from '../../../tests/setup/rate-limit.ts';
import { buildApp } from '../app.ts';
import { loadConfig, type AppConfig } from '../config/env.ts';
import { loggerOptions } from '../logger.ts';
import type { Database } from '../db/client.ts';

const config = loadConfig({ NODE_ENV: 'test' });
const logLines: string[] = [];
let app: FastifyInstance;
let handlerRuns = 0;

async function appWith(appConfig: AppConfig): Promise<FastifyInstance> {
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const built = await buildApp(appConfig, { logger: { ...loggerOptions('info'), stream } });
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE'] as const) {
    built.route({
      method,
      url: '/api/test/change',
      config: { access: 'public' },
      handler: () => {
        handlerRuns += 1;
        return { changed: true };
      },
    });
  }
  built.get('/api/test/read', { config: { access: 'public' } }, () => ({ read: true }));
  await built.ready();
  return built;
}

beforeAll(async () => {
  app = await appWith(config);
});

afterAll(async () => {
  await app.close();
});

function setCookies(res: { headers: Record<string, unknown> }): string[] {
  const header = res.headers['set-cookie'];
  if (Array.isArray(header)) return header as string[];
  return typeof header === 'string' ? [header] : [];
}

describe('GET /api/csrf-token', () => {
  it('returns a token and sets an HttpOnly, SameSite=Strict, signed cookie, not cached', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/csrf-token' });
    expect(res.statusCode).toBe(200);
    expect(res.json<{ token: string }>().token).toMatch(/^\S{20,}$/);
    expect(res.headers['cache-control']).toBe('no-store');
    const [cookie] = setCookies(res);
    expect(cookie).toMatch(/^csrf=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it('in production uses the __Host- prefix and Secure', async () => {
    const prod = await buildApp(
      { ...config, nodeEnv: 'production' },
      // Production needs a security log; this request logs no event, so it's never written to.
      { rateLimitStore: memoryStore(), securityLog: { db: {} as Database } },
    );
    const res = await prod.inject({ method: 'GET', url: '/api/csrf-token' });
    await prod.close();
    const [cookie] = setCookies(res);
    expect(cookie).toMatch(/^__Host-csrf=/);
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toMatch(/Domain=/i);
  });
});

describe('write requests (SES-3)', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'] as const)(
    '%s passes with the right Origin, cookie and token',
    async (method) => {
      const headers = await csrfHeaders(app, config.appOrigin);
      const res = await app.inject({ method, url: '/api/test/change', headers });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ changed: true });
    },
  );

  it('passes without Origin when the browser says Sec-Fetch-Site: same-origin', async () => {
    const rest: Record<string, string> = await csrfHeaders(app, config.appOrigin);
    delete rest.origin;
    const res = await app.inject({
      method: 'POST',
      url: '/api/test/change',
      headers: { ...rest, 'sec-fetch-site': 'same-origin' },
    });
    expect(res.statusCode).toBe(200);
  });

  describe('is refused with 403', () => {
    it.each([
      ['a missing token', { 'x-csrf-token': undefined }, 'CSRF_INVALID'],
      ['a wrong token', { 'x-csrf-token': 'not-the-token' }, 'CSRF_INVALID'],
      ['a missing CSRF cookie', { cookie: undefined }, 'CSRF_INVALID'],
      ['a tampered CSRF cookie', { cookie: 'csrf=forged.value' }, 'CSRF_INVALID'],
      ["another site's Origin", { origin: 'https://evil.example' }, 'FORBIDDEN'],
      ['a lookalike Origin', { origin: `${config.appOrigin}.evil.example` }, 'FORBIDDEN'],
      ['Origin: null', { origin: 'null' }, 'FORBIDDEN'],
      ['no Origin and no Sec-Fetch-Site', { origin: undefined }, 'FORBIDDEN'],
      [
        'no Origin and a cross-site Sec-Fetch-Site',
        { origin: undefined, 'sec-fetch-site': 'cross-site' },
        'FORBIDDEN',
      ],
    ] as const)('%s', async (_label, change, code) => {
      const headers: Record<string, string | undefined> = {
        ...(await csrfHeaders(app, config.appOrigin)),
        ...change,
      };
      for (const key of Object.keys(headers)) if (headers[key] === undefined) delete headers[key];
      const before = handlerRuns;
      const res = await app.inject({
        method: 'POST',
        url: '/api/test/change',
        headers: headers as Record<string, string>,
      });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ error: { code, requestId: res.headers['x-request-id'] } });
      expect(handlerRuns).toBe(before); // the handler never ran
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
    });
  });

  it('logs every rejection as a security event (LOG-1)', async () => {
    logLines.length = 0;
    await app.inject({ method: 'POST', url: '/api/test/change' }); // no Origin at all
    await app.inject({
      method: 'POST',
      url: '/api/test/change',
      headers: { origin: config.appOrigin },
    }); // right Origin, no token
    const events = logLines.map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(events).toContainEqual(
      expect.objectContaining({
        securityEvent: 'origin_rejected',
        outcome: 'blocked',
        message: 'security: origin_rejected (blocked) POST /api/test/change',
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({ securityEvent: 'csrf_rejected', outcome: 'blocked' }),
    );
    for (const event of events.filter((e) => e.securityEvent)) {
      expect(event).toHaveProperty('ip');
      expect(event).toHaveProperty('reqId');
      expect(event).toHaveProperty('userAgent');
      expect(event).toHaveProperty('timestamp');
    }
  });
});

describe('read requests', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'] as const)('%s needs no token or Origin', async (method) => {
    const res = await app.inject({
      method,
      url: method === 'OPTIONS' ? '/api/nope' : '/api/test/read',
    });
    expect(res.statusCode).not.toBe(403);
  });
});
