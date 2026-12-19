// RATE-1 behaviour, counted in memory (the database store has its own tests in rate-limit.db.test.ts).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { memoryStore } from '../../../tests/setup/rate-limit.ts';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config/env.ts';
import { loggerOptions } from '../logger.ts';
import { deriveKey } from './keys.ts';
import { bucketFor, generalLimit, strictLimit } from './rate-limit.ts';

const config = { ...loadConfig({ NODE_ENV: 'test' }), trustProxyHops: 1 };
const hashKey = deriveKey(config.cookieSecret, 'rate-limit-bucket');
let app: FastifyInstance | undefined;
const logLines: string[] = [];

afterEach(async () => {
  await app?.close();
  app = undefined;
  logLines.length = 0;
});

async function start(
  register?: (a: FastifyInstance) => void,
  clientDir?: string,
): Promise<FastifyInstance> {
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      logLines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const built = await buildApp(config, {
    logger: { ...loggerOptions('info'), stream },
    rateLimitStore: memoryStore(),
    ...(clientDir ? { clientDir } : {}),
  });
  register?.(built);
  await built.ready();
  return built;
}

/** A request from a given client IP, as Hostinger delivers it (rightmost X-Forwarded-For). */
function from(ip: string, url = '/api/health') {
  return {
    method: 'GET' as const,
    url,
    remoteAddress: '127.0.0.1',
    headers: { 'x-forwarded-for': ip },
  };
}

describe('general limit: 100 requests per minute per IP (RATE-1)', () => {
  it('lets 100 through and answers the 101st with 429 and Retry-After', async () => {
    app = await start();
    for (let i = 1; i <= generalLimit.max; i++) {
      const res = await app.inject(from('203.0.113.7'));
      expect(res.statusCode, `request ${i}`).toBe(200);
    }
    const blocked = await app.inject(from('203.0.113.7'));
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json()).toMatchObject({
      error: { code: 'RATE_LIMITED', message: 'Too many requests' },
    });
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(blocked.headers['x-ratelimit-limit']).toBe('100');
    expect(blocked.headers['x-ratelimit-remaining']).toBe('0');
    // Like every other answer, the 429 carries the request ID and security headers.
    expect(blocked.headers['x-request-id']).toBeDefined();
    expect(blocked.headers['content-security-policy']).toContain("default-src 'self'");
  });

  it('counts each client separately', async () => {
    app = await start();
    for (let i = 0; i < generalLimit.max; i++) await app.inject(from('203.0.113.7'));
    expect((await app.inject(from('203.0.113.7'))).statusCode).toBe(429);
    expect((await app.inject(from('198.51.100.20'))).statusCode).toBe(200);
  });

  it('counts a whole IPv6 /64 as one client, so rotating addresses does not help', async () => {
    app = await start();
    for (let i = 0; i < generalLimit.max; i++) {
      await app.inject(from(`2001:db8:aaaa:bbbb::${(i + 1).toString(16)}`));
    }
    expect((await app.inject(from('2001:db8:aaaa:bbbb:ffff::1'))).statusCode).toBe(429);
    expect((await app.inject(from('2001:db8:aaaa:cccc::1'))).statusCode).toBe(200); // another /64
  });

  it('counts 404s and rejected writes too', async () => {
    app = await start();
    for (let i = 0; i < generalLimit.max / 2; i++)
      await app.inject(from('203.0.113.9', '/api/nope'));
    for (let i = 0; i < generalLimit.max / 2; i++) {
      await app.inject({ ...from('203.0.113.9', '/api/csrf-token'), method: 'POST' });
    }
    expect((await app.inject(from('203.0.113.9'))).statusCode).toBe(429);
  });

  it('logs the limit being hit as a security event (LOG-1)', async () => {
    app = await start();
    for (let i = 0; i <= generalLimit.max; i++) await app.inject(from('203.0.113.7'));
    const events = logLines
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .filter((entry) => entry.securityEvent === 'rate_limit_exceeded');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      outcome: 'blocked',
      ip: '203.0.113.7',
      limit: 'all', // which limit was hit (LOG-1, T24)
      message: 'security: rate_limit_exceeded (blocked) GET /api/health',
    });
  });
});

describe('stricter limits for single routes', () => {
  it('a route can set its own lower limit on top of the general one', async () => {
    app = await start((a) => {
      a.get(
        '/api/test/login-like',
        { config: { access: 'public', rateLimit: strictLimit('login', 3, 60_000, hashKey) } },
        () => ({ ok: true }),
      );
    });
    for (let i = 0; i < 3; i++) {
      expect((await app.inject(from('203.0.113.7', '/api/test/login-like'))).statusCode).toBe(200);
    }
    expect((await app.inject(from('203.0.113.7', '/api/test/login-like'))).statusCode).toBe(429);
    // The general limit for other routes isn't used up.
    expect((await app.inject(from('203.0.113.7'))).statusCode).toBe(200);
  });
});

describe('buckets never contain the IP address (COMPLIANCE.md §1)', () => {
  it('is a keyed hash, stable per client and different per scope', () => {
    const bucket = bucketFor('all', '203.0.113.7', hashKey);
    expect(bucket).toMatch(/^all:[0-9a-f]{32}$/);
    expect(bucket).not.toContain('203.0.113.7');
    expect(bucketFor('all', '203.0.113.7', hashKey)).toBe(bucket);
    expect(bucketFor('login', '203.0.113.7', hashKey)).toMatch(/^login:[0-9a-f]{32}$/);
    expect(bucketFor('login', '203.0.113.7', hashKey)).not.toBe(bucket);
    expect(bucketFor('all', '203.0.113.8', hashKey)).not.toBe(bucket);
    // A different secret gives different buckets, so the hashes can't be looked up elsewhere.
    expect(
      bucketFor('all', '203.0.113.7', deriveKey('another-secret'.repeat(3), 'rate-limit-bucket')),
    ).not.toBe(bucket);
  });
});

describe('built static files are not counted (owner-approved, 29 November 2026)', () => {
  // A built client: content-hashed assets, a root file, and the HTML page.
  const clientDir = mkdtempSync(join(tmpdir(), 'erp-client-'));
  mkdirSync(join(clientDir, 'assets'));
  writeFileSync(join(clientDir, 'assets', 'index-abc123.js'), 'console.log(1);');
  writeFileSync(join(clientDir, 'theme-init.js'), '(function () {})();');
  writeFileSync(join(clientDir, 'index.html'), '<!doctype html><title>t</title>');
  writeFileSync(join(clientDir, 'website.html'), '<!doctype html><title>w</title>');
  writeFileSync(join(clientDir, '.env'), 'SECRET=never-served');
  afterAll(() => rmSync(clientDir, { recursive: true, force: true }));

  const hit = async (a: FastifyInstance, times: number, request: InjectOptions) => {
    let last = 0;
    for (let i = 0; i < times; i++) last = (await a.inject(request)).statusCode;
    return last;
  };

  it('serves built files beyond the limit, and leaves the API budget untouched', async () => {
    app = await start(undefined, clientDir);
    expect(await hit(app, 150, from('198.51.100.20', '/assets/index-abc123.js'))).toBe(200);
    expect(await hit(app, 30, from('198.51.100.20', '/theme-init.js?v=2'))).toBe(200);
    expect(
      (await app.inject({ ...from('198.51.100.20', '/theme-init.js'), method: 'HEAD' })).statusCode,
    ).toBe(200);
    expect(await hit(app, generalLimit.max, from('198.51.100.20'))).toBe(200);
    expect((await app.inject(from('198.51.100.20'))).statusCode).toBe(429);
  });

  it.each([
    ['the HTML page', '/'],
    ['the website page by its file name', '/website.html'],
    ['an app route served as the HTML page', '/customers/42'],
    ['a missing file', '/assets/missing-file.js'],
    ['a dotfile', '/.env'],
    ['a different spelling of a built file', '/Theme-Init.js'],
    ['a doubled slash', '/assets//index-abc123.js'],
  ])('still counts %s', async (_name, url) => {
    app = await start(undefined, clientDir);
    expect(await hit(app, generalLimit.max, from('198.51.100.21', url))).not.toBe(429);
    expect((await app.inject(from('198.51.100.21', url))).statusCode).toBe(429);
  });

  it('still counts writes aimed at a built file', async () => {
    app = await start(undefined, clientDir);
    const post: InjectOptions = {
      ...from('198.51.100.22', '/assets/index-abc123.js'),
      method: 'POST',
    };
    expect(await hit(app, generalLimit.max, post)).not.toBe(429);
    expect((await app.inject(post)).statusCode).toBe(429);
  });
});

describe('a shared store is required (RATE-1)', () => {
  it.each(['development', 'production'] as const)(
    'buildApp refuses to start in %s without one',
    async (nodeEnv) => {
      await expect(buildApp({ ...config, nodeEnv })).rejects.toThrow(/shared rate-limit store/);
    },
  );
});
