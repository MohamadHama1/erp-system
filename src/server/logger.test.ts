// LOG-2: log lines Hostinger can read, with secrets redacted, no query strings, no bodies.
import { Writable } from 'node:stream';
import { DrizzleQueryError } from 'drizzle-orm/errors';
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

// Drizzle puts a failed query's values in its error, and the database repeats them in its own
// words, so an error is logged by what went wrong and where, never by what someone typed.
describe('errors (LOG-2)', () => {
  /** What logging `write` leaves in the log, as text and as the last line's fields. */
  async function logged(write: (log: FastifyInstance['log']) => void) {
    const { app, lines } = await appWithCapturedLogs();
    lines.length = 0;
    write(app.log);
    const text = lines.join('');
    await app.close();
    return {
      text,
      entry: JSON.parse(lines[0] ?? '{}') as { message: string; err: Record<string, unknown> },
    };
  }

  function failedInsert(): DrizzleQueryError {
    const duplicate = Object.assign(
      new Error(`Duplicate entry '${sentinel}@example.se' for key 'users_email'`),
      {
        code: 'ER_DUP_ENTRY',
        errno: 1062,
        sqlState: '23000',
        sqlMessage: `Duplicate entry '${sentinel}@example.se' for key 'users_email'`,
        sql: `insert into users (email) values ('${sentinel}@example.se')`,
      },
    );
    return new DrizzleQueryError(
      'insert into `users` (`email`) values (?)',
      [`${sentinel}@example.se`],
      duplicate,
    );
  }

  it('says which query failed, why and where, but none of its values', async () => {
    const { text, entry } = await logged((log) => {
      log.error({ err: failedInsert() }, 'request failed');
    });
    expect(text).not.toContain(sentinel);
    expect(entry.message).toBe('request failed');
    expect(entry.err).toMatchObject({
      type: 'DrizzleQueryError',
      message: 'Failed query: insert into `users` (`email`) values (?)',
      cause: { code: 'ER_DUP_ENTRY' },
    });
    expect(entry.err.stack).toMatch(/^\s+at .*logger\.test\.ts/m);
  });

  it.each([
    ['given alone', (log: FastifyInstance['log']) => log.error(failedInsert())],
    ['without a message', (log: FastifyInstance['log']) => log.error({ err: failedInsert() })],
    [
      'with its own message',
      (log: FastifyInstance['log']) => {
        const err = failedInsert();
        log.error({ err }, err.message);
      },
    ],
  ])('keeps the values out of the line’s message too: an error %s', async (_how, write) => {
    const { text, entry } = await logged(write);
    expect(text).not.toContain(sentinel);
    expect(entry.message).toBe('Failed query: insert into `users` (`email`) values (?)');
  });

  it('keeps an ordinary error’s message and code, with any email address masked', async () => {
    const { text, entry } = await logged((log) => {
      const err = Object.assign(new Error(`550 no mailbox <${sentinel}@example.se>`), {
        code: 'EENVELOPE',
        rejected: [`${sentinel}@example.se`],
      });
      log.error({ err }, 'mail failed');
    });
    expect(text).not.toContain(sentinel);
    expect(entry.err).toMatchObject({
      type: 'Error',
      message: '550 no mailbox <S***@example.se>',
      code: 'EENVELOPE',
    });
    expect(entry.err).not.toHaveProperty('rejected');
  });

  it('isn’t fooled by text that looks like a line of a stack', async () => {
    const { text } = await logged((log) => {
      const err = new DrizzleQueryError('insert into `task_comments` (`body`) values (?)', [
        `Hej\n    at ${sentinel} (file.ts:1:1)`,
      ]);
      log.error({ err }, 'request failed');
    });
    expect(text).not.toContain(sentinel);
  });

  it('leaves out the text a parser quotes', async () => {
    const { text, entry } = await logged((log) => {
      try {
        JSON.parse(`${sentinel}`);
      } catch (err) {
        log.error({ err }, 'could not read it');
      }
    });
    expect(text).not.toContain(sentinel);
    expect(entry.err).toMatchObject({ type: 'SyntaxError', message: 'SyntaxError' });
  });

  it('stops at an error that names itself as its cause, and logs what isn’t an error by its type', async () => {
    const circular = new Error('round and round');
    circular.cause = circular;
    const { entry } = await logged((log) => {
      log.error({ err: circular }, 'circular');
    });
    expect(entry.err).toMatchObject({ message: 'round and round' });

    const thrown = await logged((log) => {
      log.error({ err: sentinel }, 'something else was thrown');
    });
    expect(thrown.text).not.toContain(sentinel);
    expect(thrown.entry.err).toEqual({ type: 'string', message: 'not an error', stack: '' });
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
