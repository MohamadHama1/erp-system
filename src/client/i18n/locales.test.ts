// Key parity (T10): every language has exactly the keys English has, no value is empty, and every
// {{placeholder}} in English appears in each translation too.
import { describe, expect, it } from 'vitest';
import { languages } from '../lib/preferences.ts';
import ar from './ar.json';
import de from './de.json';
import en from './en.json';
import sv from './sv.json';

const locales: Record<(typeof languages)[number], unknown> = { en, sv, de, ar };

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
const english = flatten(en);

describe('translations', () => {
  it('cover every supported language', () => {
    expect(Object.keys(locales).sort()).toEqual([...languages].sort());
  });

  it.each(languages)('%s has exactly the English keys', (language) => {
    expect([...flatten(locales[language]).keys()].sort()).toEqual([...english.keys()].sort());
  });

  it.each(languages)('%s has no empty values and keeps every placeholder', (language) => {
    for (const [key, text] of flatten(locales[language])) {
      expect(text.trim(), key).not.toBe('');
      expect(placeholders(text), key).toEqual(placeholders(english.get(key) ?? ''));
    }
  });

  it('names each language in that language, the same in every locale', () => {
    for (const language of languages) {
      expect(flatten(locales[language]).get('platform.languages.sv')).toBe('Svenska');
      expect(flatten(locales[language]).get('platform.languages.ar')).toBe('العربية');
    }
  });
});
