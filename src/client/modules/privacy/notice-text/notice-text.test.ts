// The staff notice's words (SPEC-privacy §8.2, T29): every section a module can name has words in
// English, Swedish and German, none is left empty or untranslated, and each legal basis cites the
// GDPR article it rests on (§16: "every handler's sections exist in both languages").
import { describe, expect, it } from 'vitest';
import { countryCodes } from '../../../../shared/jurisdiction/index.ts';
import { noticeSectionIds } from '../../../../shared/privacy/notice.ts';
import de from './de.ts';
import en from './en.ts';
import sv from './sv.ts';
import { partFor, type NoticeText } from './types.ts';

const texts = { en, sv, de } as const;

/** Every piece of text in a language's notice, by its path, with sample company names filled in. */
function wordsOf(text: NoticeText): Map<string, string> {
  const words = new Map<string, string>();
  const walk = (value: unknown, path: string) => {
    if (typeof value === 'string') words.set(path, value);
    else if (typeof value === 'function') {
      words.set(path, (value as (company: string) => string)('Nordvik & Lund AB'));
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, inner] of Object.entries(value)) walk(inner, `${path}.${key}`);
    }
  };
  walk(text, text.language);
  return words;
}

describe('the staff notice’s words', () => {
  it.each(Object.entries(texts))(
    '%s has words for every section, in each country',
    (code, text) => {
      expect(text.language).toBe(code);
      expect(Object.keys(text.sections.parts).sort()).toEqual([...noticeSectionIds].sort());
      for (const id of noticeSectionIds) {
        for (const country of countryCodes) {
          const part = partFor(text.sections.parts[id], country);
          for (const field of ['title', 'what', 'why', 'basis', 'kept'] as const) {
            expect([id, country, field, part[field].trim().length > 0]).toEqual([
              id,
              country,
              field,
              true,
            ]);
          }
          expect([id, part.basis]).toEqual([
            id,
            expect.stringMatching(/\d\s?\(?\d\)?\s?\(?\w\)?|6\.1 \w|Abs\. 1 lit\. \w/),
          ]);
        }
      }
    },
  );

  it('leaves nothing in Swedish or German as it is in English, but names', () => {
    const english = wordsOf(en);
    for (const text of [sv, de]) {
      for (const [path, words] of wordsOf(text)) {
        const same = english.get(path.replace(/^\w+/, 'en'));
        if (path.endsWith('.language') || path.endsWith('.name')) continue;
        expect([path, words]).not.toEqual([path, same]);
      }
    }
  });

  it('puts the company’s name in the sentences that need it', () => {
    for (const text of Object.values(texts)) {
      expect(text.intro('Nordvik & Lund AB')).toContain('Nordvik & Lund AB');
      expect(text.controller.text('Nordvik & Lund AB')).toContain('Nordvik & Lund AB');
      expect(text.processor.text('Nordvik & Lund AB')).toContain('Nordvik & Lund AB');
    }
  });

  it('tells each country’s staff only what its company details can hold', () => {
    // Only a German GmbH or UG names its managing directors (SPEC-company §3).
    expect(partFor(en.sections.parts['company.details'], 'SE').what).not.toMatch(/director/);
    expect(partFor(en.sections.parts['company.details'], 'DE').what).toMatch(/managing director/);
    expect(partFor(sv.sections.parts['company.details'], 'SE').what).not.toMatch(/verkställande/);
    expect(partFor(de.sections.parts['company.details'], 'DE').what).toMatch(/Geschäftsführer/);
  });

  it('names each language in its own words, for the switch', () => {
    expect([en.name, sv.name, de.name]).toEqual(['English', 'Svenska', 'Deutsch']);
  });
});
