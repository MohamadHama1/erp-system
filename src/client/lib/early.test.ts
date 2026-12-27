// The answers public/early.js asked for before the app's code was there (SPEC-platform §8.7).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from './api.ts';
import { forgetEarly } from './early.ts';

const path = '/api/c/nordvik-lund/session';
const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('the early answers', () => {
  const asked: string[] = [];
  const window: { erpEarly?: Record<string, Promise<Response>> } = {};

  beforeEach(() => {
    asked.length = 0;
    window.erpEarly = {};
    vi.stubGlobal('window', window);
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve(answer(200, { from: 'the network' }));
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are used by the first request for the same address, and only by that one', async () => {
    window.erpEarly = { [path]: Promise.resolve(answer(200, { from: 'early' })) };
    expect(await api.get(path)).toEqual({ from: 'early' });
    expect(asked).toEqual([]);
    expect(await api.get(path)).toEqual({ from: 'the network' });
    expect(asked).toEqual([path]);
  });

  it('keep their error, so an ended session is one here too', async () => {
    window.erpEarly = {
      [path]: Promise.resolve(answer(401, { error: { code: 'UNAUTHENTICATED' } })),
    };
    await expect(api.get(path)).rejects.toThrow(new ApiError(401, 'UNAUTHENTICATED'));
    expect(asked).toEqual([]);
  });

  it('are asked for again when the early request never arrived', async () => {
    window.erpEarly = { [path]: Promise.reject(new TypeError('offline')) };
    expect(await api.get(path)).toEqual({ from: 'the network' });
  });

  it('are only for the same address, and only for reading', async () => {
    window.erpEarly = { [path]: Promise.resolve(answer(200, { from: 'early' })) };
    expect(await api.get(`${path}?x=1`)).toEqual({ from: 'the network' });
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      return Promise.resolve(
        url === '/api/csrf-token'
          ? answer(200, { token: 't' })
          : new Response(null, { status: 204 }),
      );
    });
    await api.delete(path);
    expect(asked).toEqual([`${path}?x=1`, '/api/csrf-token', path]);
  });

  it('are gone once forgotten, as when it turned out that nobody is signed in', async () => {
    window.erpEarly = { [path]: Promise.resolve(answer(200, { from: 'early' })) };
    forgetEarly();
    expect(await api.get(path)).toEqual({ from: 'the network' });
  });

  it("don't have to be there at all", async () => {
    delete window.erpEarly;
    forgetEarly();
    expect(await api.get(path)).toEqual({ from: 'the network' });
  });
});
