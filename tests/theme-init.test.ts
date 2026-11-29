// public/theme-init.js runs before React and can't import TypeScript, so it repeats the preference
// rules. This test runs it in a sandbox with a fake browser and checks it reaches exactly the same
// result as src/client/lib/preferences.ts, for valid, missing, tampered and blocked storage.
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import {
  directionOf,
  languages,
  readPreferences,
  resolveMode,
  storageKeys,
  themes,
} from '../src/client/lib/preferences.ts';
import { designs } from '../src/client/styles/designs.ts';

const script = readFileSync(new URL('../public/theme-init.js', import.meta.url), 'utf8');

interface Environment {
  stored: Record<string, string> | 'blocked';
  browserLanguages: string[];
  systemDark: boolean;
}

function runThemeInit({ stored, browserLanguages, systemDark }: Environment) {
  const attributes: Record<string, string> = {};
  const classes = new Set<string>(['dark']); // stale class from an earlier visit must be removed
  const root = {
    setAttribute: (name: string, value: string) => {
      attributes[name] = value;
    },
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
    },
  };
  const localStorage = {
    getItem: (key: string) => {
      if (stored === 'blocked') throw new Error('SecurityError');
      return stored[key] ?? null;
    },
  };
  runInNewContext(script, {
    window: { localStorage, matchMedia: () => ({ matches: systemDark }) },
    navigator: { languages: browserLanguages, language: browserLanguages[0] },
    document: { documentElement: root },
  });
  return { ...attributes, dark: classes.has('dark') };
}

function expected({ stored, browserLanguages, systemDark }: Environment) {
  const storage = stored === 'blocked' ? undefined : { getItem: (k: string) => stored[k] ?? null };
  const preferences = readPreferences(storage, browserLanguages);
  return {
    'data-design': preferences.design,
    lang: preferences.language,
    dir: directionOf(preferences.language),
    dark: resolveMode(preferences.theme, systemDark) === 'dark',
  };
}

describe('public/theme-init.js', () => {
  it('lists the same designs, themes and languages as the app', () => {
    const list = (name: string) => {
      const match = new RegExp(`var ${name} = (\\[[^\\]]*\\]);`).exec(script);
      return JSON.parse((match?.[1] ?? '[]').replaceAll("'", '"')) as string[];
    };
    expect(list('designs')).toEqual([...designs]);
    expect(list('themes')).toEqual([...themes]);
    expect(list('languages')).toEqual([...languages]);
  });

  const cases: [string, Environment][] = [
    ['nothing saved, light system', { stored: {}, browserLanguages: ['en-GB'], systemDark: false }],
    ['nothing saved, dark system', { stored: {}, browserLanguages: ['de-DE'], systemDark: true }],
    [
      'saved preferences',
      {
        stored: {
          [storageKeys.design]: 'sky',
          [storageKeys.theme]: 'dark',
          [storageKeys.language]: 'ar',
        },
        browserLanguages: ['sv-SE'],
        systemDark: false,
      },
    ],
    [
      'explicit light beats a dark system',
      { stored: { [storageKeys.theme]: 'light' }, browserLanguages: ['sv'], systemDark: true },
    ],
    [
      'tampered values',
      {
        stored: {
          [storageKeys.design]: 'x" onload="alert(1)',
          [storageKeys.theme]: 'neon',
          [storageKeys.language]: 'fr',
        },
        browserLanguages: ['fr-FR', 'ar-EG'],
        systemDark: false,
      },
    ],
    ['blocked storage', { stored: 'blocked', browserLanguages: ['nl'], systemDark: false }],
  ];

  it.each(cases)('%s: same result as preferences.ts', (_name, environment) => {
    expect(runThemeInit(environment)).toEqual(expected(environment));
  });
});
