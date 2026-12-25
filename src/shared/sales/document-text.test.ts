import { describe, expect, it } from 'vitest';
import { bankText, documentWords, periodText, quantityText, termsText } from './document-text.ts';
import { units } from './lines.ts';
import { documentLanguages } from './document.ts';

const seen = (text: string) => text.replace(/[\u00a0\u202f]/g, ' ');

describe('the words a document prints (§3, §4)', () => {
  it('counts in the document’s language', () => {
    expect(seen(quantityText(7500, 'hour', 'en'))).toBe('7.5 h');
    expect(seen(quantityText(7500, 'hour', 'sv'))).toBe('7,5 tim');
    expect(seen(quantityText(1000, 'day', 'de'))).toBe('1 Tag');
    expect(seen(quantityText(3000, 'day', 'de'))).toBe('3 Tage');
    expect(seen(quantityText(1000, 'piece', 'en'))).toBe('1 pc');
    expect(seen(quantityText(1_249_000, 'm2', 'de'))).toBe('1.249 m²');
    expect(seen(quantityText(1000, 'flat', 'sv'))).toBe('1 fast pris');
  });

  it('has every word and every unit in all three', () => {
    for (const language of documentLanguages) {
      const words = documentWords[language];
      expect(Object.keys(words).sort()).toEqual(Object.keys(documentWords.en).sort());
      const written = {
        ...words,
        vatOn: words.vatOn('25%', '100.00'),
        ofDay: words.ofDay('F-1', '1 May'),
        pageOf: words.pageOf(1, 2),
      };
      for (const word of Object.values(written)) expect(word).not.toBe('');
      expect(written.pageOf).toMatch(/^\S+ 1 \S+ 2$/);
      for (const unit of units) expect(quantityText(2000, unit, language)).toMatch(/^2\u00a0\S/);
    }
  });

  it('writes one day, or from one to another (§5)', () => {
    expect(periodText('2026-12-18', '2026-12-18', 'en')).toBe('18 December 2026');
    expect(seen(periodText('2026-12-01', '2026-12-18', 'en'))).toMatch(/^1.{1,3}18 December 2026$/);
    expect(seen(periodText('2026-11-28', '2026-12-18', 'sv'))).toMatch(
      /^28 november.+18 december 2026$/,
    );
    expect(seen(periodText('2026-12-31', '2027-01-02', 'de'))).toMatch(
      /^31\. Dezember 2026.+2\. Januar 2027$/,
    );
  });

  it('says how long there is to pay (§5)', () => {
    expect(seen(termsText(30, 'en'))).toBe('30 days');
    expect(seen(termsText(1, 'sv'))).toBe('1 dag');
    expect(seen(termsText(14, 'de'))).toBe('14 Tage');
    for (const language of documentLanguages) expect(termsText(0, language)).not.toMatch(/\d/);
  });

  it('writes the accounts as banks do, and only the ones there are (§5)', () => {
    const none = { bankgiro: null, plusgiro: null, iban: null, bic: null };
    expect(bankText({ ...none, bankgiro: '991-2346', plusgiro: '123456-6' })).toEqual([
      ['Bankgiro', '991-2346'],
      ['Plusgiro', '123456-6'],
    ]);
    // The example IBAN of the German central bank, 22 characters.
    expect(bankText({ ...none, iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' })).toEqual([
      ['IBAN', 'DE89 3704 0044 0532 0130 00'],
      ['BIC', 'COBADEFFXXX'],
    ]);
    // No space at the end of one whose length is a multiple of four.
    expect(bankText({ ...none, iban: 'SE4550000000058398257466' })[0]?.[1]).toMatch(/ 7466$/);
    expect(bankText(none)).toEqual([]);
  });

  it('says what each rate of VAT is taken on', () => {
    expect(documentWords.en.vatOn('25%', '7,624.00')).toBe('VAT 25% on 7,624.00');
    expect(documentWords.sv.vatOn('25 %', '7 624,00')).toBe('Moms 25 % på 7 624,00');
    expect(documentWords.de.vatOn('19 %', '762,40')).toBe('USt. 19 % auf 762,40');
  });
});
