// HDR-1 and HDR-2: every response carries the security headers from SPEC-platform §5.1,
// including errors, the React app and static files.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config/env.ts';

const config = loadConfig({ NODE_ENV: 'test' });

const expected: Record<string, string> = {
  'content-security-policy':
    "default-src 'self';script-src 'self';style-src 'self';img-src 'self' data:;font-src 'self';" +
    "connect-src 'self';object-src 'none';base-uri 'self';form-action 'self';frame-ancestors 'none';" +
    'upgrade-insecure-requests',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

let clientDir: string;
let app: FastifyInstance;

beforeAll(async () => {
  clientDir = mkdtempSync(join(tmpdir(), 'erp-headers-'));
  mkdirSync(join(clientDir, 'assets'));
  writeFileSync(join(clientDir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(clientDir, 'assets', 'app-abc123.js'), 'console.log(1)');
  app = await buildApp(config, { clientDir });
  app.get('/api/test/crash', { config: { access: 'public' } }, () => {
    throw new Error('boom');
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  rmSync(clientDir, { recursive: true, force: true });
});

describe('security headers (HDR-1, HDR-2)', () => {
  it.each([
    ['the API', '/api/health', 'application/json'],
    ['an API 404', '/api/nope', 'application/json'],
    ['a server error', '/api/test/crash', 'application/json'],
    ['the React app', '/customers/42', 'text/html'],
    ['a static asset', '/assets/app-abc123.js', '*/*'],
    ['a blocked file', '/.env', 'text/html'],
  ])('are on %s', async (_label, url, accept) => {
    const res = await app.inject({ method: 'GET', url, headers: { accept } });
    for (const [name, value] of Object.entries(expected)) {
      expect(res.headers[name], name).toBe(value);
    }
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['access-control-allow-origin']).toBeUndefined(); // HDR-3: no CORS
  });
});

describe('search engines (ADM-2)', () => {
  it.each([
    ['the API', '/api/health', 'application/json'],
    ['an API 404', '/api/nope', 'application/json'],
    ['a server error', '/api/test/crash', 'application/json'],
    ['the members page', '/c/nordvik-lund/settings/members', 'text/html'],
    ['a workspace’s dashboard', '/c/nordvik-lund', 'text/html'],
    ['a workspace page', '/c/nordvik-lund/invoices/F-2026-0047', 'text/html'],
  ])('are told not to index %s', async (_label, url, accept) => {
    const res = await app.inject({ method: 'GET', url, headers: { accept } });
    expect(res.headers['x-robots-tag']).toBe('noindex');
  });

  it.each([
    ['the start page', '/'],
    ['the sign-in page', '/login'],
    ['the sign-up page', '/signup'],
    ['a static asset', '/assets/app-abc123.js'],
    ['a path that only starts like a workspace', '/cases'],
  ])('may index %s', async (_label, url) => {
    const res = await app.inject({ method: 'GET', url });
    expect(res.headers['x-robots-tag']).toBeUndefined();
  });
});
