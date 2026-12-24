import { describe, expect, it } from 'vitest';
import { documentWords, quantityText } from './document-text.ts';
import { units } from './lines.ts';
import { documentLanguages } from './quote.ts';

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
      const written = { ...words, vatOn: words.vatOn('25%', '100.00') };
      for (const word of Object.values(written)) expect(word).not.toBe('');
      for (const unit of units) expect(quantityText(2000, unit, language)).toMatch(/^2\u00a0\S/);
    }
  });

  it('says what each rate of VAT is taken on', () => {
    expect(documentWords.en.vatOn('25%', '7,624.00')).toBe('VAT 25% on 7,624.00');
    expect(documentWords.sv.vatOn('25 %', '7 624,00')).toBe('Moms 25 % på 7 624,00');
    expect(documentWords.de.vatOn('19 %', '762,40')).toBe('USt. 19 % auf 762,40');
  });
});
