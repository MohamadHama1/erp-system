import { describe, expect, it } from 'vitest';
import { firstNoticeLanguage, noticeSectionIds } from './notice.ts';

describe('the language the staff notice opens in (SPEC-privacy §8.2)', () => {
  it('is the reader’s, when it’s the company’s country’s language', () => {
    expect(firstNoticeLanguage('sv', ['sv', 'en'])).toBe('sv');
    expect(firstNoticeLanguage('de', ['de', 'en'])).toBe('de');
  });

  it('is English for everyone else, Arabic speakers included', () => {
    expect(firstNoticeLanguage('ar', ['sv', 'en'])).toBe('en');
    expect(firstNoticeLanguage('en', ['de', 'en'])).toBe('en');
    // A Swedish reader at a German company.
    expect(firstNoticeLanguage('sv', ['de', 'en'])).toBe('en');
  });
});

describe('the notice’s sections', () => {
  it('are each named once, prefixed by the module that keeps the data', () => {
    expect(new Set(noticeSectionIds).size).toBe(noticeSectionIds.length);
    for (const id of noticeSectionIds) expect(id).toMatch(/^[a-z]+\.[a-z]+$/);
  });
});
