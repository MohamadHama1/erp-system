// LOG-2: log lines Hostinger can read, with secrets redacted, no query strings, no bodies.
import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { describe, expect, it } from 'vitest';
import { csrfHeaders } from '../../tests/setup/csrf.ts';
import { buildApp } from './app.ts';
import { loadConfig } from './config/env.ts';
import { loggerOptions, maskEmail, pathOnly } from './logger.ts';

const config = loadConfig({ NODE_ENV: 'test' });
const sentinel = 'SENTINEL-s3cr3t-9b2e';

async function appWithCapturedLogs(
  level = 'info',
): Promise<{ app: FastifyInstance; lines: string[] }> {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      lines.push(chunk.toString('utf8'));
      callback();
    },
  });
  const app = await buildApp(config, { logger: { ...loggerOptions(level), stream } });
  return { app, lines };
}

describe('log format', () => {
  it('writes JSON lines with timestamp, a text level and message', async () => {
    const { app, lines } = await appWithCapturedLogs();
    app.log.info('probe line');
    await app.close();

    const entry = JSON.parse(lines.find((l) => l.includes('probe line')) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(entry).toMatchObject({ level: 'info', message: 'probe line' });
    expect(Number.isNaN(Date.parse(String(entry.timestamp)))).toBe(false);
  });

  it('drops lines below the configured level', async () => {
    const { app, lines } = await appWithCapturedLogs('info');
    app.log.debug('debug detail');
    await app.close();
    expect(lines.some((l) => l.includes('debug detail'))).toBe(false);
  });
});

describe('redaction (LOG-2)', () => {
  it('censors secrets at the top level and nested', async () => {
    const { app, lines } = await appWithCapturedLogs();
    app.log.info(
      {
        password: sentinel,
        user: { token: sentinel, profile: { backupCode: sentinel } },
        headers: { authorization: `Bearer ${sentinel}`, cookie: `sid=${sentinel}` },
        safe: 'visible',
      },
      'redaction probe',
    );
    await app.close();

    const line = lines.find((l) => l.includes('redaction probe')) ?? '';
    expect(line).not.toContain(sentinel);
    expect(line).toContain('[REDACTED]');
    expect(line).toContain('visible');
  });

  it('logs one line per request with the path but no query string, headers or body', async () => {
    const { app, lines } = await appWithCapturedLogs();
    app.post('/api/test/echo', { config: { access: 'public' } }, () => ({ ok: true }));
    await app.inject({
      method: 'GET',
      url: `/api/health?token=${sentinel}&reset=${sentinel}`,
      headers: { authorization: `Bearer ${sentinel}`, cookie: `sid=${sentinel}` },
    });
    await app.inject({
      method: 'POST',
      url: '/api/test/echo',
      headers: await csrfHeaders(app, config.appOrigin),
      payload: { password: sentinel },
    });
    await app.close();

    const all = lines.join('\n');
    expect(all).not.toContain(sentinel);
    expect(all).toContain('GET /api/health 200');
    expect(all).toContain('POST /api/test/echo 200');
  });
});

describe('helpers', () => {
  it.each([
    ['maria.svensson@example.se', 'm***@example.se'],
    ['a@b.de', 'a***@b.de'],
    ['not-an-email', '***'],
    ['@example.com', '***'],
    ['someone@', '***'],
  ])('maskEmail(%s) → %s', (input, output) => {
    expect(maskEmail(input)).toBe(output);
  });

  it.each([
    ['/api/reset?token=abc', '/api/reset'],
    ['/invite#token=abc', '/invite'],
    ['/plain', '/plain'],
  ])('pathOnly(%s) → %s', (input, output) => {
    expect(pathOnly(input)).toBe(output);
  });
});
