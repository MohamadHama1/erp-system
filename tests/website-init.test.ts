// public/website-init.js runs before the website's main script and can't import TypeScript, so it
// repeats the language rule. This test runs it in a sandbox with a fake browser and checks it reaches
// the same language as src/client/website/params.ts, and that it chooses the world or the calm
// version as SPEC-website §3.5 says.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { languages } from '../src/client/lib/preferences.ts';
import { chooseLanguage, readAddress } from '../src/client/website/params.ts';

const script = readFileSync(new URL('../public/website-init.js', import.meta.url), 'utf8');

interface Browser {
  search?: string;
  stored?: Record<string, string> | 'blocked';
  browserLanguages?: string[];
  reducedMotion?: boolean;
  saveData?: boolean;
  webgl2?: boolean;
}

function runInit({
  search = '',
  stored = {},
  browserLanguages = ['en-GB'],
  reducedMotion = false,
  saveData = false,
  webgl2 = true,
}: Browser) {
  const attributes: Record<string, string> = {};
  const classes = new Set<string>();
  const timers: { callback: () => void; ms: number }[] = [];
  const window = {
    location: { search },
    URLSearchParams,
    localStorage: {
      getItem: (key: string) => {
        if (stored === 'blocked') throw new Error('SecurityError');
        return stored[key] ?? null;
      },
    },
    matchMedia: (query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' && reducedMotion,
    }),
    setTimeout: (callback: () => void, ms: number) => timers.push({ callback, ms }),
    ...(webgl2 ? { WebGL2RenderingContext: class {} } : {}),
  };
  runInNewContext(script, {
    window,
    navigator: {
      languages: browserLanguages,
      language: browserLanguages[0],
      connection: { saveData },
    },
    document: {
      documentElement: {
        setAttribute: (name: string, value: string) => (attributes[name] = value),
        classList: {
          add: (name: string) => classes.add(name),
          remove: (name: string) => classes.delete(name),
        },
      },
    },
  });
  /** Runs the timers due by `ms` after the script ran. */
  const runTimers = (ms = Infinity) => {
    for (const timer of timers) if (timer.ms <= ms) timer.callback();
  };
  return { attributes, classes, runTimers };
}

describe('website-init.js', () => {
  const cases: Browser[] = [
    {},
    { search: '?lang=ar' },
    { search: '?lang=xx', stored: { 'erp.language': 'de' } },
    { search: '?lang=sv', stored: { 'erp.language': 'de' } },
    { stored: { 'erp.language': '<img src=x>' }, browserLanguages: ['sv-SE'] },
    { stored: 'blocked', browserLanguages: ['fr-FR', 'de-AT'] },
    { browserLanguages: ['fr-FR'] },
    { browserLanguages: [] },
  ];

  it.each(cases)('chooses the same language as params.ts for %j', (browser) => {
    const { attributes } = runInit(browser);
    const stored = browser.stored === 'blocked' ? null : (browser.stored?.['erp.language'] ?? null);
    const expected = chooseLanguage(
      readAddress(browser.search ?? '', ''),
      stored,
      browser.browserLanguages ?? ['en-GB'],
    );
    expect(attributes.lang).toBe(expected);
    expect(attributes.dir).toBe(expected === 'ar' ? 'rtl' : 'ltr');
  });

  it('marks the page as having script', () => {
    expect(runInit({}).classes.has('js')).toBe(true);
  });

  it.each(languages.filter((language) => language !== 'en'))(
    'hides the text while %s loads, and shows it after 4 seconds at the latest',
    (language) => {
      const { classes, runTimers } = runInit({ search: `?lang=${language}` });
      expect(classes.has('is-translating')).toBe(true);
      runTimers(3999);
      expect(classes.has('is-translating')).toBe(true);
      runTimers(4000);
      expect(classes.has('is-translating')).toBe(false);
    },
  );

  it('never waits for a translation of the English text', () => {
    expect(runInit({}).classes.has('is-translating')).toBe(false);
  });

  it.each(languages)(
    'hides the %s text until its fonts load, and shows it after 3 seconds at the latest',
    (language) => {
      const { classes, runTimers } = runInit({ search: `?lang=${language}` });
      expect(classes.has('is-loading-fonts')).toBe(true);
      runTimers(2999);
      expect(classes.has('is-loading-fonts')).toBe(true);
      runTimers(3000);
      expect(classes.has('is-loading-fonts')).toBe(false);
    },
  );

  it('turns the 3D world on when the browser can run it', () => {
    expect(runInit({}).classes.has('world')).toBe(true);
  });

  it.each([
    ['the visitor asks for less motion', { reducedMotion: true }],
    ['the browser asks to save data', { saveData: true }],
    ['the address asks for the calm version', { search: '?calm' }],
    ['the browser has no WebGL2', { webgl2: false }],
  ] as const)('gives the calm version when %s', (_reason, browser) => {
    expect(runInit(browser).classes.has('world')).toBe(false);
  });
});
