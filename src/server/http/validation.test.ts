// INP-1: every route validates its input with a Zod schema, bad input gets 422 with field codes,
// bodies are capped at 1 MB, and submitted values are never echoed back.
import { Writable } from 'node:stream';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { csrfHeaders } from '../../../tests/setup/csrf.ts';
import { buildApp } from '../app.ts';
import { loadConfig } from '../config/env.ts';
import { loggerOptions } from '../logger.ts';
import { repeatedInput } from './errors.ts';
import { fieldErrors, noBody, type ZodTypeProvider } from './validation.ts';

const config = loadConfig({ NODE_ENV: 'test' });
const sentinel = 'SENTINEL-<script>-4c1d';
let app: FastifyInstance;
let browser: Record<string, string>; // Origin, CSRF cookie and token, as a real browser sends them

beforeAll(async () => {
  app = await buildApp(config);
  const typed = app.withTypeProvider<ZodTypeProvider>();
  typed.post(
    '/api/test/items/:projectId',
    {
      config: { access: 'public' },
      schema: {
        params: z.strictObject({ projectId: z.coerce.number().int().positive() }),
        querystring: z.strictObject({ notify: z.enum(['yes', 'no']).optional() }),
        body: z.strictObject({
          name: z.string().min(1).max(10),
          quantity: z.number().int().min(1),
        }),
      },
    },
    (request) => ({
      projectId: request.params.projectId,
      name: request.body.name,
      quantity: request.body.quantity,
    }),
  );
  typed.post('/api/test/ping', { config: { access: 'public' }, schema: { body: noBody } }, () => ({
    ok: true,
  }));
  await app.ready();
  browser = await csrfHeaders(app, config.appOrigin);
});

afterAll(async () => {
  await app.close();
});

function post(body: unknown, url = '/api/test/items/7') {
  return app.inject({
    method: 'POST',
    url,
    headers: browser,
    payload: body as Record<string, unknown>,
  });
}

describe('validation (INP-1)', () => {
  it('a route that reads no body refuses one sent anyway (security pass 1)', async () => {
    const none = await app.inject({ method: 'POST', url: '/api/test/ping', headers: browser });
    expect(none.statusCode).toBe(200);
    for (const body of [{}, { role: 'owner' }]) {
      const sent = await post(body, '/api/test/ping');
      expect(sent.statusCode, JSON.stringify(body)).toBe(422);
      expect(sent.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    }
  });

  it('passes valid input to the handler as parsed values', async () => {
    const res = await post({ name: 'Bolts', quantity: 3 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ projectId: 7, name: 'Bolts', quantity: 3 });
  });

  it.each([
    ['a missing field', { name: 'Bolts' }, { 'body.quantity': 'invalid_type' }],
    ['a field that is too long', { name: 'x'.repeat(11), quantity: 1 }, { 'body.name': 'too_big' }],
    ['the wrong type', { name: 'Bolts', quantity: '3' }, { 'body.quantity': 'invalid_type' }],
    [
      'an extra field',
      { name: 'Bolts', quantity: 1, isAdmin: true },
      { body: 'unrecognized_keys' },
    ],
  ])('rejects %s with 422 and a field code', async (_label, body, fields) => {
    const res = await post(body);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({
      error: {
        code: 'VALIDATION_FAILED',
        message: 'Some fields are invalid',
        requestId: res.headers['x-request-id'],
        fields,
      },
    });
  });

  it('validates params and the query string too', async () => {
    expect((await post({ name: 'a', quantity: 1 }, '/api/test/items/abc')).json()).toMatchObject({
      error: { fields: { 'params.projectId': 'invalid_type' } },
    });
    expect(
      (await post({ name: 'a', quantity: 1 }, '/api/test/items/7?notify=maybe')).json(),
    ).toMatchObject({ error: { fields: { 'querystring.notify': 'invalid_value' } } });
  });

  it('gives a custom check’s reason code, but never a message that could hold input', () => {
    const schema = z.object({
      vat: z.string().superRefine((_value, context) => {
        context.addIssue({ code: 'custom', message: 'check-digit' });
      }),
      name: z.string().refine(() => false),
      note: z.string().superRefine((value, context) => {
        context.addIssue({ code: 'custom', message: `bad ${value}` });
      }),
    });
    const result = schema.safeParse({ vat: 'x', name: 'y', note: sentinel });
    if (result.success) throw new Error('expected a failure');
    expect(fieldErrors(result.error, 'body')).toEqual({
      'body.vat': 'check-digit',
      'body.name': 'custom',
      'body.note': 'custom',
    });
  });

  it('never echoes the submitted value back', async () => {
    const res = await post({ name: sentinel, quantity: sentinel, [sentinel]: sentinel });
    expect(res.statusCode).toBe(422);
    expect(res.body).not.toContain('SENTINEL');
  });
});

describe('body limits and malformed bodies', () => {
  it('rejects a body over 1 MB with 413', async () => {
    const res = await post({ name: 'x'.repeat(2 * 1024 * 1024), quantity: 1 });
    expect(res.statusCode).toBe(413);
    expect(res.json()).toMatchObject({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request too large' },
    });
  });

  it('rejects malformed JSON with a generic 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/test/items/7',
      headers: { ...browser, 'content-type': 'application/json' },
      payload: `{"name": "${sentinel}", `,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: { code: 'BAD_REQUEST', message: 'Bad request' } });
    expect(res.body).not.toContain('SENTINEL');
  });
});

describe('repeated validation failures from one IP (LOG-1, T24)', () => {
  it('logs one event when an IP reaches 20 rejected inputs within 5 minutes', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString('utf8'));
        callback();
      },
    });
    const own = await buildApp(config, { logger: { ...loggerOptions('info'), stream } });
    own.withTypeProvider<ZodTypeProvider>().get(
      '/api/test/number',
      {
        config: { access: 'public' },
        schema: { querystring: z.strictObject({ n: z.coerce.number().int() }) },
      },
      () => ({ ok: true }),
    );
    await own.ready();
    const bad = (ip: string) =>
      own.inject({ method: 'GET', url: '/api/test/number?n=x', remoteAddress: ip });
    const events = () =>
      lines.filter((l) => l.includes('"securityEvent":"validation_failed_repeatedly"'));

    for (let i = 1; i < repeatedInput.max; i += 1)
      expect((await bad('203.0.113.50')).statusCode).toBe(422);
    expect(events()).toHaveLength(0);
    await bad('203.0.113.50');
    expect(events()).toHaveLength(1);
    expect(events()[0]).toContain('"ip":"203.0.113.50"');
    // More from the same IP in the same window, and fewer from another, add nothing.
    for (let i = 0; i < 10; i += 1) await bad('203.0.113.50');
    for (let i = 1; i < repeatedInput.max; i += 1) await bad('203.0.113.51');
    await own.close();
    expect(events()).toHaveLength(1);
  });
});
