// T04: health check, 404s, SPA fallback, static files and generic errors (SPEC-platform §5.3, §5.4, SEC-3, SEC-4).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { loadConfig } from './config/env.ts';

const config = loadConfig({ NODE_ENV: 'test' });
import { isAppRoute } from './http/errors.ts';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const html = { accept: 'text/html,application/xhtml+xml' };

let clientDir: string;
let app: FastifyInstance;

beforeAll(async () => {
  // A fake built client, including files that must never be served.
  clientDir = mkdtempSync(join(tmpdir(), 'erp-client-'));
  mkdirSync(join(clientDir, 'assets'));
  writeFileSync(join(clientDir, 'index.html'), '<!doctype html><div id="root"></div>');
  writeFileSync(join(clientDir, 'website.html'), '<!doctype html><main class="copy"></main>');
  writeFileSync(join(clientDir, 'assets', 'app-abc123.js'), 'console.log(1)');
  // The build's compressed copies (scripts/precompress.ts) of the website and of a script.
  writeFileSync(
    join(clientDir, 'website.html.br'),
    brotliCompressSync('<!doctype html><main class="copy"></main>'),
  );
  writeFileSync(join(clientDir, 'assets', 'app-abc123.js.gz'), gzipSync('console.log(1)'));
  writeFileSync(join(clientDir, '.env'), 'DB_PASSWORD=should-never-be-served');

  app = await buildApp(config, { clientDir });
  app.get('/api/test/crash', { config: { access: 'public' } }, () => {
    throw new Error('connect failed: password=hunter2 at /srv/app/src/server/db.ts:12');
  });
  app.get('/api/test/bad', { config: { access: 'public' } }, () => {
    throw Object.assign(new Error('column "secret_col" is invalid'), { statusCode: 400 });
  });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  rmSync(clientDir, { recursive: true, force: true });
});

describe('GET /api/health', () => {
  it('answers ok as JSON', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('application/json');
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('returns a fresh request ID and ignores one sent by the client', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { 'x-request-id': 'attacker-chosen-id' },
    });
    expect(res.headers['x-request-id']).toMatch(uuid);
  });
});

describe('API 404s (SEC-3)', () => {
  it.each([
    ['GET', '/api/does-not-exist'],
    ['POST', '/api/health'],
    ['GET', '/api'],
  ] as const)('%s %s gives a generic JSON 404', async (method, url) => {
    const res = await app.inject({ method, url, headers: html });
    expect(res.statusCode).toBe(404);
    const body = res.json<{ error: { code: string; message: string; requestId: string } }>();
    expect(body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Not found', requestId: res.headers['x-request-id'] },
    });
    expect(res.body).not.toMatch(/stack|at |\.ts|\.js/);
  });
});

describe('The website (SPEC-website §10.1)', () => {
  it.each(['/', '/?lang=sv&country=DE', '/?calm'])('serves the website for %s', async (url) => {
    const res = await app.inject({ method: 'GET', url, headers: html });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toContain('<main class="copy">');
    expect(res.body).not.toContain('<div id="root">');
  });

  it('serves it to any client, as the start page always was', async () => {
    const res = await app.inject({ method: 'GET', url: '/', headers: { accept: '*/*' } });
    expect(res.statusCode).toBe(200);
    expect(res.body).toContain('<main class="copy">');
  });
});

describe('Compressed files (SPEC-website §7)', () => {
  it('sends the compressed copy of a page to a client that accepts it', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/',
      headers: { ...html, 'accept-encoding': 'gzip, deflate, br' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-encoding']).toBe('br');
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers.vary).toContain('accept-encoding');
    expect(brotliDecompressSync(res.rawPayload).toString()).toContain('<main class="copy">');
  });

  it('sends the compressed copy of an asset, with its own type and caching', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/assets/app-abc123.js',
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.headers['content-type']).toContain('javascript');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(gunzipSync(res.rawPayload).toString()).toBe('console.log(1)');
  });

  it('sends the plain file to a client that accepts no compression, and says it varies', async () => {
    const res = await app.inject({ method: 'GET', url: '/', headers: html });
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.headers.vary).toContain('accept-encoding');
    expect(res.body).toContain('<main class="copy">');
  });

  it('never compresses an API response, which can carry secrets beside what the client sent (BREACH)', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/health',
      headers: { 'accept-encoding': 'gzip, deflate, br' },
    });
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.json()).toEqual({ status: 'ok' });
  });

  it('falls back to the plain file when there is no copy in the encoding asked for', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/assets/app-abc123.js',
      headers: { 'accept-encoding': 'br' },
    });
    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.body).toBe('console.log(1)');
  });
});

describe('SPA fallback', () => {
  it.each(['/login', '/customers', '/customers/42/edit'])('serves the app for %s', async (url) => {
    const res = await app.inject({ method: 'GET', url, headers: html });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.body).toContain('<div id="root">');
  });

  it('does not serve the app to requests that do not accept HTML', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/customers/42',
      headers: { accept: '*/*' },
    });
    expect(res.statusCode).toBe(404);
  });

  it('does not serve the app for POST requests', async () => {
    const res = await app.inject({ method: 'POST', url: '/customers', headers: html });
    expect(res.statusCode).toBe(404);
  });
});

describe('Exposed files (SEC-4)', () => {
  it.each([
    '/.env',
    '/%2Eenv',
    '/.git/config',
    '/package.json',
    '/backup.zip',
    '/src/server/index.ts',
    '/assets/app-abc123.js.map',
  ])('%s is a 404, never the app or a file', async (url) => {
    const res = await app.inject({ method: 'GET', url, headers: html });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('should-never-be-served');
    expect(res.body).not.toContain('<div id="root">');
  });

  it('a directory gives a generic error, never a file listing', async () => {
    const res = await app.inject({ method: 'GET', url: '/assets/', headers: html });
    expect([403, 404]).toContain(res.statusCode);
    expect(res.json()).toMatchObject({ error: { requestId: res.headers['x-request-id'] } });
    expect(res.body).not.toContain('app-abc123.js');
  });

  it('serves hashed assets with long-term caching', async () => {
    const res = await app.inject({ method: 'GET', url: '/assets/app-abc123.js' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
  });
});

describe('Generic errors (SEC-3)', () => {
  it('a crash gives a generic 500 with no internals', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/test/crash' });
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: {
        code: 'INTERNAL',
        message: 'Something went wrong',
        requestId: res.headers['x-request-id'],
      },
    });
    expect(res.body).not.toMatch(/hunter2|password|\/srv|\.ts|stack/);
  });

  it('a client error keeps its status but hides the library message', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/test/bad' });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'BAD_REQUEST', message: 'Bad request' } });
    expect(res.body).not.toContain('secret_col');
  });
});

describe('Without a built client (API only)', () => {
  it('page routes give a JSON 404 instead of crashing', async () => {
    const apiOnly = await buildApp(config, { clientDir: join(clientDir, 'missing') });
    const res = await apiOnly.inject({ method: 'GET', url: '/customers', headers: html });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
    await apiOnly.close();
  });
});

describe('isAppRoute', () => {
  it.each([
    ['/', true],
    ['/customers/42', true],
    ['/api/health', false],
    ['/api', false],
    ['/.env', false],
    ['/assets', false],
    ['/assets/app.js', false],
    ['/a/b.c/d', false],
    ['/%E0%A4%A', false], // malformed encoding
  ])('%s → %s', (path, expected) => {
    expect(isAppRoute(path)).toBe(expected);
  });
});
