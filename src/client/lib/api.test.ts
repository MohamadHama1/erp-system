// The browser's API client (SPEC-platform §8.5).
import { describe, expect, it } from 'vitest';
import { ApiError, asksForCode, createApiClient } from './api.ts';

interface Call {
  url: string;
  init: RequestInit;
}

/** A fake fetch that answers from a list, and records what was sent. */
function fakeFetch(responses: (() => Response)[]) {
  const calls: Call[] = [];
  const fetchImpl = (url: string, init: RequestInit = {}) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected request to ${url}`);
    return Promise.resolve(next());
  };
  return { calls, fetchImpl };
}

const json =
  (status: number, body: unknown, headers: Record<string, string> = {}) =>
  () =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json', ...headers },
    });
const csrf = (token: string) => json(200, { token });
const header = (call: Call | undefined, name: string) => new Headers(call?.init.headers).get(name);

describe('createApiClient', () => {
  it('sends GET without a CSRF token, same-origin cookies only, and returns the JSON', async () => {
    const { calls, fetchImpl } = fakeFetch([json(200, { status: 'free' })]);
    const api = createApiClient(fetchImpl);
    expect(await api.get('/api/workspaces/available?address=abc')).toEqual({ status: 'free' });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init.credentials).toBe('same-origin');
    expect(header(calls[0], 'x-csrf-token')).toBeNull();
  });

  it('fetches the CSRF token once and sends it on every write request', async () => {
    const { calls, fetchImpl } = fakeFetch([
      csrf('t1'),
      json(202, { ok: 1 }),
      json(201, { ok: 2 }),
    ]);
    const api = createApiClient(fetchImpl);
    await api.post('/api/one', { a: 1 });
    await api.post('/api/two', { b: 2 });
    expect(calls.map((call) => call.url)).toEqual(['/api/csrf-token', '/api/one', '/api/two']);
    expect(header(calls[1], 'x-csrf-token')).toBe('t1');
    expect(header(calls[2], 'x-csrf-token')).toBe('t1');
    expect(header(calls[1], 'content-type')).toBe('application/json');
    expect(calls[1]?.init.body).toBe('{"a":1}');
  });

  it('gets a new token and retries once when the token was refused', async () => {
    const refused = json(403, { error: { code: 'CSRF_INVALID', message: 'x', requestId: 'r' } });
    const { calls, fetchImpl } = fakeFetch([csrf('old'), refused, csrf('new'), json(202, {})]);
    await createApiClient(fetchImpl).post('/api/signup', {});
    expect(header(calls[3], 'x-csrf-token')).toBe('new');
  });

  it('gives up after one retry', async () => {
    const refused = json(403, { error: { code: 'CSRF_INVALID', message: 'x', requestId: 'r' } });
    const { fetchImpl } = fakeFetch([csrf('a'), refused, csrf('b'), refused]);
    await expect(createApiClient(fetchImpl).post('/api/signup', {})).rejects.toMatchObject({
      status: 403,
      code: 'CSRF_INVALID',
    });
  });

  it('turns an error answer into an ApiError with the field codes', async () => {
    const body = { error: { code: 'VALIDATION_FAILED', fields: { 'body.password': 'breached' } } };
    const { fetchImpl } = fakeFetch([csrf('t'), json(422, body)]);
    const error = await createApiClient(fetchImpl)
      .post('/api/signup', {})
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: 'VALIDATION_FAILED',
      fields: { 'body.password': 'breached' },
    });
  });

  it('reads Retry-After on 429', async () => {
    const { fetchImpl } = fakeFetch([
      json(429, { error: { code: 'RATE_LIMITED' } }, { 'retry-after': '120' }),
    ]);
    await expect(createApiClient(fetchImpl).get('/api/x')).rejects.toMatchObject({
      status: 429,
      retryAfterSeconds: 120,
    });
  });

  it('copes with an error that has no JSON body', async () => {
    const { fetchImpl } = fakeFetch([() => new Response('Bad gateway', { status: 502 })]);
    await expect(createApiClient(fetchImpl).get('/api/x')).rejects.toMatchObject({
      status: 502,
      code: 'UNKNOWN',
    });
  });

  it('sends DELETE with the CSRF token and returns nothing for a 204', async () => {
    const { calls, fetchImpl } = fakeFetch([
      csrf('t-1'),
      () => new Response(null, { status: 204 }),
    ]);
    const api = createApiClient(fetchImpl);
    expect(await api.delete('/api/c/nordvik-lund/session')).toBeUndefined();
    expect(calls[1]?.init.method).toBe('DELETE');
    expect(header(calls[1], 'x-csrf-token')).toBe('t-1');
    expect(header(calls[1], 'content-type')).toBeNull();
  });

  it('takes a file back from a POST, with the server’s name for it (T28)', async () => {
    const zip = () =>
      new Response(new Uint8Array([0x50, 0x4b, 3, 4]), {
        status: 200,
        headers: {
          'content-type': 'application/zip',
          'content-disposition': 'inline; filename="erp-system-acme-company-2026-12-21.zip"',
        },
      });
    const { calls, fetchImpl } = fakeFetch([csrf('t1'), zip]);
    const api = createApiClient(fetchImpl);
    const got = await api.postForFile('/api/export', { scope: 'company' }, 'export.zip');
    expect(got.name).toBe('erp-system-acme-company-2026-12-21.zip');
    expect(new Uint8Array(await got.file.arrayBuffer())).toEqual(
      new Uint8Array([0x50, 0x4b, 3, 4]),
    );
    expect(header(calls[1], 'x-csrf-token')).toBe('t1');
    expect(calls[1]?.init.body).toBe('{"scope":"company"}');
  });

  it('gets a file with a plain GET, such as an invoice’s PDF (T44)', async () => {
    const pdf = () =>
      new Response(new Uint8Array([0x25, 0x50, 0x44, 0x46]), {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-disposition': 'attachment; filename="Faktura-F-2026-0001.pdf"',
        },
      });
    const damaged = json(500, { error: { code: 'PDF_DAMAGED', message: 'x', requestId: 'r' } });
    const { calls, fetchImpl } = fakeFetch([pdf, damaged]);
    const api = createApiClient(fetchImpl);
    const got = await api.getFile('/api/c/acme/invoices/1/pdf', 'invoices.pdf');
    expect(got?.name).toBe('Faktura-F-2026-0001.pdf');
    expect(await got?.file.text()).toBe('%PDF');
    // It changes nothing, so it needs no CSRF token.
    expect(calls).toHaveLength(1);
    expect(calls[0]?.init.method).toBe('GET');
    await expect(api.getFile('/api/c/acme/invoices/1/pdf', 'invoices.pdf')).rejects.toMatchObject({
      status: 500,
      code: 'PDF_DAMAGED',
    });
  });

  it('hands over no empty file when a download manager took the answer over', async () => {
    const taken = () => new Response(null, { status: 204 });
    const { fetchImpl } = fakeFetch([taken, csrf('t1'), taken]);
    const api = createApiClient(fetchImpl);
    expect(await api.getFile('/api/c/acme/invoices/1/pdf', 'invoices.pdf')).toBeUndefined();
    // An export that came to nothing isn't one: the data may be deleted next.
    await expect(api.postForFile('/api/export', {}, 'export.zip')).rejects.toThrow('no file');
  });

  it('keeps its own name for a file the server named oddly, and turns an error into an ApiError', async () => {
    const odd = () =>
      new Response('x', {
        status: 200,
        headers: { 'content-disposition': 'inline; filename="../../evil.exe"' },
      });
    const reauth = json(403, { error: { code: 'REAUTH_REQUIRED', message: 'x', requestId: 'r' } });
    const { fetchImpl } = fakeFetch([csrf('t1'), odd, reauth]);
    const api = createApiClient(fetchImpl);
    expect((await api.postForFile('/api/export', {}, 'export.zip')).name).toBe('export.zip');
    await expect(api.postForFile('/api/export', {}, 'export.zip')).rejects.toMatchObject({
      status: 403,
      code: 'REAUTH_REQUIRED',
    });
  });

  it('sends PUT as JSON, and a file as itself with its own type (T27)', async () => {
    const { calls, fetchImpl } = fakeFetch([
      csrf('t-1'),
      json(200, { ok: true }),
      json(200, { logo: 'abc' }),
    ]);
    const api = createApiClient(fetchImpl);
    await api.put('/api/c/nordvik-lund/company', { city: 'Malmö' });
    expect(calls[1]?.init.method).toBe('PUT');
    expect(header(calls[1], 'content-type')).toBe('application/json');
    expect(calls[1]?.init.body).toBe('{"city":"Malmö"}');

    const logo = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    expect(await api.putFile('/api/c/nordvik-lund/company/logo', logo)).toEqual({ logo: 'abc' });
    expect(header(calls[2], 'content-type')).toBe('image/png');
    expect(header(calls[2], 'x-csrf-token')).toBe('t-1');
    expect(calls[2]?.init.body).toBe(logo);
  });
});

describe('an action that needs a code first (ADM-2)', () => {
  it('is known by the server’s answer, a demo company’s refusal included (T24d)', () => {
    expect(asksForCode(new ApiError(403, 'REAUTH_REQUIRED'))).toBe(true);
    expect(asksForCode(new ApiError(403, 'DEMO_COMPANY'))).toBe(true);
    expect(asksForCode(new ApiError(403, 'FORBIDDEN'))).toBe(false);
    expect(asksForCode(new Error('REAUTH_REQUIRED'))).toBe(false);
  });
});
