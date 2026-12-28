// public/early.js runs before the app's code and can't import TypeScript. This test runs it in a
// sandbox with a fake browser, for every kind of address, and checks what it asks for (SPEC-platform
// §8.7). What it asks for has to be what the app asks for itself: e2e/shell.spec.ts checks that it's
// used, and asked for only once.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { languages } from '../src/client/lib/preferences.ts';

const script = readFileSync(new URL('../public/early.js', import.meta.url), 'utf8');

interface Link {
  rel?: string;
  href?: string;
  crossOrigin?: string;
}

/** The texts' files, as the build writes them on the script's tag. */
const texts = Object.fromEntries(
  languages.map((language) => [language, `/assets/${language}-Ab1_-9.js`]),
);

function run(
  pathname: string,
  {
    language = 'en',
    files = texts,
    answers = () => Promise.resolve('an answer'),
  }: {
    language?: string;
    files?: Record<string, string>;
    answers?: () => Promise<unknown>;
  } = {},
) {
  const asked: { url: string; init: unknown }[] = [];
  const links: Link[] = [];
  const window: { erpEarly?: Record<string, Promise<unknown>> } = {};
  runInNewContext(script, {
    window,
    location: { pathname },
    document: {
      documentElement: { lang: language },
      currentScript: { dataset: files },
      createElement: () => ({}),
      head: { appendChild: (link: Link) => links.push(link) },
    },
    fetch: (url: string, init: unknown) => {
      asked.push({ url, init });
      return answers();
    },
  });
  return { asked, links, early: window.erpEarly ?? {} };
}

describe('public/early.js', () => {
  const init = { credentials: 'same-origin', headers: { accept: 'application/json' } };

  it.each(['/c/nordvik-lund/tasks', '/c/abc/customers/42'])(
    'asks for the session at once on %s, a page inside a workspace',
    (pathname) => {
      const { asked, early } = run(pathname);
      const url = `/api/c/${pathname.split('/')[2]}/session`;
      expect(asked).toEqual([{ url, init }]);
      expect(Object.keys(early)).toEqual([url]);
    },
  );

  it.each(['/c/nordvik-lund', '/c/nordvik-lund/'])(
    'asks for what the dashboard shows too on %s, the first page after signing in',
    (pathname) => {
      const { asked, early } = run(pathname);
      const urls = ['/api/c/nordvik-lund/session', '/api/c/nordvik-lund/dashboard'];
      expect(asked).toEqual(urls.map((url) => ({ url, init })));
      expect(Object.keys(early)).toEqual(urls);
    },
  );

  it.each([
    '/login',
    '/login/forgot',
    '/signup',
    '/invite',
    '/password-reset',
    '/c',
    '/c/',
    '/customers',
  ])('asks for nothing on %s, outside a workspace', (pathname) => {
    expect(run(pathname).asked).toEqual([]);
  });

  it.each(['/c/nordvik-lund/login', '/c/nordvik-lund/login/', '/c/nordvik-lund/login/code'])(
    'asks for nothing on %s: nobody is signed in yet',
    (pathname) => {
      expect(run(pathname).asked).toEqual([]);
    },
  );

  // An address can hold anything (GEN-1). Only one that can be a workspace's goes into a request.
  it.each([
    '/c/ab',
    `/c/${'a'.repeat(41)}`,
    '/c/Nordvik-Lund',
    '/c/nordvik%2Flund',
    '/c/..%2F..%2Fadmin/tasks',
    '/c/nordvik lund',
    '/c/nordvik?x=1',
    '/c//nordvik-lund',
    '//evil.example/c/nordvik-lund',
  ])('asks for nothing on %s, which holds no workspace', (pathname) => {
    expect(run(pathname).asked).toEqual([]);
  });

  it("doesn't leave a failed request unhandled: the app asks again on its own", async () => {
    const unhandled: unknown[] = [];
    const note = (reason: unknown) => unhandled.push(reason);
    process.on('unhandledRejection', note);
    run('/c/nordvik-lund', { answers: () => Promise.reject(new TypeError('offline')) });
    await new Promise((done) => setTimeout(done, 20));
    process.off('unhandledRejection', note);
    expect(unhandled).toEqual([]);
  });

  it.each(languages)('starts loading the texts of %s, and of no other language', (language) => {
    const { links } = run('/login', { language });
    expect(links).toEqual([
      { rel: 'modulepreload', href: `/assets/${language}-Ab1_-9.js`, crossOrigin: '' },
    ]);
  });

  it('leaves the texts to the app when the page names no files, as in development', () => {
    expect(run('/c/nordvik-lund', { files: {} }).links).toEqual([]);
  });
});
