// Request pipeline basics (SPEC-platform §5): trusted client IP, no CORS, limits, path traversal.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, limits } from '../app.ts';
import { loadConfig } from '../config/env.ts';

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function appWithIpRoute(trustProxyHops: number): Promise<FastifyInstance> {
  const config = { ...loadConfig({ NODE_ENV: 'test' }), trustProxyHops };
  const built = await buildApp(config);
  built.get('/api/test/ip', { config: { access: 'public' } }, (request) => ({ ip: request.ip }));
  await built.ready();
  return built;
}

describe('client IP (RATE-1, Hostinger facts in SPEC-platform §10)', () => {
  it('with 1 trusted hop, uses the rightmost X-Forwarded-For entry and ignores forged ones', async () => {
    app = await appWithIpRoute(1);
    // What Hostinger delivers when a visitor forges X-Forwarded-For (seen live in T05).
    const res = await app.inject({
      method: 'GET',
      url: '/api/test/ip',
      remoteAddress: '127.0.0.1',
      headers: {
        'x-forwarded-for': '1.2.3.4, 83.253.89.167, 1.2.3.4, 83.253.89.167,83.253.89.167',
        forwarded: 'for=9.9.9.9',
      },
    });
    expect(res.json()).toEqual({ ip: '83.253.89.167' });
  });

  it('with 0 trusted hops, ignores X-Forwarded-For completely', async () => {
    app = await appWithIpRoute(0);
    const res = await app.inject({
      method: 'GET',
      url: '/api/test/ip',
      remoteAddress: '127.0.0.1',
      headers: { 'x-forwarded-for': '1.2.3.4' },
    });
    expect(res.json()).toEqual({ ip: '127.0.0.1' });
  });
});

describe('CORS (HDR-3)', () => {
  it('answers no CORS headers to another origin, including preflight', async () => {
    app = await buildApp(loadConfig({ NODE_ENV: 'test' }));
    const simple = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { origin: 'https://evil.example' },
    });
    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/health',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
      },
    });
    for (const res of [simple, preflight]) {
      expect(Object.keys(res.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    }
    expect(preflight.statusCode).toBe(404);
  });
});

describe('limits (§5.7, INP-1)', () => {
  it('caps bodies at 1 MB and requests at 30 s', async () => {
    app = await buildApp(loadConfig({ NODE_ENV: 'test' }));
    expect(app.initialConfig.bodyLimit).toBe(1_048_576);
    expect(app.server.requestTimeout).toBe(30_000);
    expect(app.server.keepAliveTimeout).toBe(5_000);
    expect(limits.bodyLimit).toBe(1_048_576);
  });
});

describe('path traversal (SEC-4)', () => {
  it.each([
    '/..%2f..%2fpackage.json',
    '/assets/..%2f..%2f..%2fpackage.json',
    '/%2e%2e/%2e%2e/package.json',
    '/....//....//package.json',
  ])('%s never serves a file from outside dist/client', async (url) => {
    const clientDir = mkdtempSync(join(tmpdir(), 'erp-traversal-'));
    writeFileSync(join(clientDir, 'index.html'), '<div id="root"></div>');
    try {
      app = await buildApp(loadConfig({ NODE_ENV: 'test' }), { clientDir });
      const res = await app.inject({ method: 'GET', url, headers: { accept: 'text/html' } });
      expect([400, 403, 404]).toContain(res.statusCode);
      expect(res.body).not.toContain('"packageManager"');
    } finally {
      rmSync(clientDir, { recursive: true, force: true });
    }
  });
});
