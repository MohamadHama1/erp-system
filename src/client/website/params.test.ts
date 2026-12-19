// The address values (SPEC-website §3.4, §8.3, §10.4): only allowed ones are used.
import { describe, expect, it } from 'vitest';
import { asStop, chooseCountry, chooseLanguage, readAddress } from './params.ts';

describe('readAddress', () => {
  it('reads the allowed values', () => {
    expect(readAddress('?lang=sv&country=DE&calm', '#invoices')).toEqual({
      language: 'sv',
      country: 'DE',
      calm: true,
      stop: 'invoices',
    });
  });

  it('gives nothing for an empty address', () => {
    expect(readAddress('', '')).toEqual({ calm: false });
  });

  it.each([
    ['?lang=fr', ''],
    ['?lang=SV', ''],
    ['?lang=en-GB', ''],
    ['?lang=<script>alert(1)</script>', ''],
    ['?country=se', ''],
    ['?country=FR', ''],
    ['?country=SE%22onmouseover%3D', ''],
    ['', '#nowhere'],
    ['', '#invoices"><img src=x>'],
    ['', '#__proto__'],
    ['', '#constructor'],
    ['', 'invoices'],
  ])('ignores %s %s', (search, hash) => {
    expect(readAddress(search, hash)).toEqual({ calm: false });
  });

  it('takes only the first of a repeated value', () => {
    expect(readAddress('?lang=ar&lang=de', '').language).toBe('ar');
  });
});

describe('chooseLanguage', () => {
  it('takes ?lang= over a saved choice and the browser', () => {
    expect(chooseLanguage({ calm: false, language: 'ar' }, 'de', ['sv-SE'])).toBe('ar');
  });

  it('then the saved choice, then the browser, then English', () => {
    expect(chooseLanguage({ calm: false }, 'de', ['sv-SE'])).toBe('de');
    expect(chooseLanguage({ calm: false }, null, ['fr-FR', 'sv-SE'])).toBe('sv');
    expect(chooseLanguage({ calm: false }, null, ['fr-FR'])).toBe('en');
  });

  it('ignores a tampered saved value', () => {
    expect(chooseLanguage({ calm: false }, '<b>x</b>', ['de-AT'])).toBe('de');
  });
});

describe('chooseCountry', () => {
  it('takes ?country= first', () => {
    expect(chooseCountry({ calm: false, country: 'SE' }, 'de')).toBe('SE');
  });

  it('is Germany for a German reader and Sweden for everyone else', () => {
    expect(chooseCountry({ calm: false }, 'de')).toBe('DE');
    for (const language of ['en', 'sv', 'ar'] as const) {
      expect(chooseCountry({ calm: false }, language)).toBe('SE');
    }
  });
});

describe('asStop', () => {
  it('accepts a stop id and nothing else', () => {
    expect(asStop('rules')).toBe('rules');
    expect(asStop('Rules')).toBeUndefined();
    expect(asStop(undefined)).toBeUndefined();
  });
});
