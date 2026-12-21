// Key parity (T10): every language has exactly the keys English has, no value is empty, and every
// {{placeholder}} in English appears in each translation too. It covers the app's text, the
// website's (SPEC-website §10.4) and the legal pages' (SPEC-privacy §8.1).
import { describe, expect, it } from 'vitest';
import legalAr from '../legal/locales/ar.json';
import legalDe from '../legal/locales/de.json';
import legalEn from '../legal/locales/en.json';
import legalSv from '../legal/locales/sv.json';
import { languages } from '../lib/preferences.ts';
import websiteAr from '../website/locales/ar.json';
import websiteDe from '../website/locales/de.json';
import websiteEn from '../website/locales/en.json';
import websiteSv from '../website/locales/sv.json';
import ar from './ar.json';
import de from './de.json';
import en from './en.json';
import sv from './sv.json';

type Locales = Record<(typeof languages)[number], unknown>;

const locales: Locales = { en, sv, de, ar };
const websiteLocales: Locales = { en: websiteEn, sv: websiteSv, de: websiteDe, ar: websiteAr };
const legalLocales: Locales = { en: legalEn, sv: legalSv, de: legalDe, ar: legalAr };

function flatten(value: unknown, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  if (typeof value === 'string') {
    out.set(prefix, value);
    return out;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      for (const [k, v] of flatten(child, prefix ? `${prefix}.${key}` : key)) out.set(k, v);
    }
  }
  return out;
}

const placeholders = (text: string) =>
  [...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();

describe.each([
  ['the app', locales],
  ['the website', websiteLocales],
  ['the legal pages', legalLocales],
])('translations of %s', (_name, set) => {
  const englishKeys = flatten(set.en);

  it('cover every supported language', () => {
    expect(Object.keys(set).sort()).toEqual([...languages].sort());
  });

  it.each(languages)('%s has exactly the English keys', (language) => {
    expect([...flatten(set[language]).keys()].sort()).toEqual([...englishKeys.keys()].sort());
  });

  it.each(languages)('%s has no empty values and keeps every placeholder', (language) => {
    for (const [key, text] of flatten(set[language])) {
      expect(text.trim(), key).not.toBe('');
      expect(placeholders(text), key).toEqual(placeholders(englishKeys.get(key) ?? ''));
    }
  });
});

describe('translations of the app', () => {
  it('names each language in that language, the same in every locale', () => {
    for (const language of languages) {
      expect(flatten(locales[language]).get('platform.languages.sv')).toBe('Svenska');
      expect(flatten(locales[language]).get('platform.languages.ar')).toBe('العربية');
    }
  });
});
