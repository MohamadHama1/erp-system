// The legal pages (SPEC-privacy §8.1): filled with CONTACT_EMAIL at startup, sent compressed when
// the browser accepts it, and the built files with their placeholder never sent as they are.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config/env.ts';
import { chooseEncoding, fillContactEmail, legalPages } from './legal.ts';
import { isBuiltLegalPage, listStaticFiles } from './static.ts';

const page = (name: string) =>
  `<!doctype html><title>${name}</title>` +
  '<a href="mailto:__CONTACT_EMAIL__" dir="ltr">__CONTACT_EMAIL__</a>';

/** A fake built client with the three pages. */
function fakeClient(pages: Partial<Record<string, string>> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'erp-legal-'));
  mkdirSync(join(dir, 'legal'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
  for (const name of legalPages) {
    const html = name in pages ? pages[name] : page(name);
    if (html !== undefined) writeFileSync(join(dir, 'legal', `${name}.html`), html);
  }
  writeFileSync(join(dir, 'legal', 'privacy.html.br'), 'the built copy');
  return dir;
}

const config = loadConfig({ NODE_ENV: 'test', CONTACT_EMAIL: 'privacy@erp.example.com' });

let clientDir: string;
let app: FastifyInstance;

beforeAll(async () => {
  clientDir = fakeClient();
  app = await buildApp(config, { clientDir });
  await app.ready();
});

afterAll(async () => {
  await app.close();
  rmSync(clientDir, { recursive: true, force: true });
});

describe('GET /legal/<page>', () => {
  it.each(legalPages)('serves %s with the contact address filled in', async (name) => {
    const res = await app.inject({ method: 'GET', url: `/legal/${name}` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(res.headers['cache-control']).toBe('no-cache');
    expect(res.headers.vary).toContain('accept-encoding');
    expect(res.body).toBe(
      `<!doctype html><title>${name}</title>` +
        '<a href="mailto:privacy@erp.example.com" dir="ltr">privacy@erp.example.com</a>',
    );
  });

  it('carries the security headers like every other page (HDR-1)', async () => {
    const res = await app.inject({ method: 'GET', url: '/legal/privacy' });
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sends Brotli, then gzip, to a browser that accepts them', async () => {
    const br = await app.inject({
      method: 'GET',
      url: '/legal/imprint',
      headers: { 'accept-encoding': 'gzip, deflate, br' },
    });
    expect(br.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(br.rawPayload).toString()).toContain('privacy@erp.example.com');

    const gzip = await app.inject({
      method: 'GET',
      url: '/legal/imprint',
      headers: { 'accept-encoding': 'gzip' },
    });
    expect(gzip.headers['content-encoding']).toBe('gzip');
    expect(gunzipSync(gzip.rawPayload).toString()).toContain('privacy@erp.example.com');
  });

  it('answers HEAD too', async () => {
    const res = await app.inject({ method: 'HEAD', url: '/legal/terms' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toBe('');
  });

  it.each([
    '/legal/privacy.html',
    '/legal/privacy.html.br',
    '/legal/%70rivacy.html',
    '/%6Cegal/privacy.html',
    '/LEGAL/privacy.html',
    '/assets/../legal/terms.html',
    '/assets/..%2Flegal/terms.html',
  ])('never sends the built file with its placeholder: %s', async (url) => {
    const res = await app.inject({ method: 'GET', url, headers: { accept: 'text/html' } });
    expect(res.statusCode).toBe(404);
    expect(res.body).not.toContain('__CONTACT_EMAIL__');
  });

  it('counts the pages toward the rate limit, like the other pages (RATE-1)', () => {
    expect([...listStaticFiles(clientDir)].filter((file) => file.startsWith('/legal'))).toEqual([]);
  });
});

describe('starting up', () => {
  it.each([
    ['a page is missing', { terms: undefined }],
    ['a page has no mailto placeholder', { imprint: '<!doctype html><p>No address</p>' }],
  ])('refuses to start when %s', async (_, pages) => {
    const dir = fakeClient(pages);
    try {
      await expect(buildApp(config, { clientDir: dir })).rejects.toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves no legal pages from a client folder without them (a test fixture)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'erp-legal-'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    const bare = await buildApp(config, { clientDir: dir });
    try {
      const res = await bare.inject({ method: 'GET', url: '/legal/privacy.html' });
      expect(res.statusCode).toBe(404);
    } finally {
      await bare.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('fillContactEmail', () => {
  it('percent-encodes the mailto link and escapes the text (INP-2)', () => {
    const html = page('x');
    expect(fillContactEmail(html, "o'neil&co?cc=x#y@example.com")).toBe(
      '<!doctype html><title>x</title>' +
        '<a href="mailto:o&#39;neil%26co%3Fcc%3Dx%23y@example.com" dir="ltr">' +
        'o&#39;neil&amp;co?cc=x#y@example.com</a>',
    );
  });

  it('refuses a page with no mailto placeholder', () => {
    expect(() => fillContactEmail('<p>__CONTACT_EMAIL__</p>', 'a@b.se')).toThrow(/mailto/);
  });
});

describe('chooseEncoding', () => {
  it.each([
    [undefined, undefined],
    ['', undefined],
    ['identity', undefined],
    ['gzip', 'gzip'],
    ['gzip, deflate, br, zstd', 'br'],
    ['br;q=0, gzip', 'gzip'],
    ['BR;Q=0.5', 'br'],
    ['br;q=0.0, gzip;q=0', undefined],
    ['br;q=abc', undefined],
    ['*', 'br'],
    ['*;q=0', undefined],
    ['gzip, *;q=0', 'gzip'],
  ])('%s gives %s', (header, expected) => {
    expect(chooseEncoding(header)).toBe(expected);
  });
});

describe('isBuiltLegalPage', () => {
  it.each([
    ['legal/privacy.html', true],
    ['./legal/privacy.html', true],
    ['assets/../legal/privacy.html', true],
    ['Legal/Privacy.HTML', true],
    ['legal\\privacy.html', true],
    ['assets/legal-abc.js', false],
    ['legalese.txt', false],
    ['website.html', false],
  ])('%s is %s', (file, expected) => {
    expect(isBuiltLegalPage(file)).toBe(expected);
  });
});
