// The characters a PDF can show (SPEC-sales §9, T44): the list the browser checks with is the one the
// two fonts have. Everyone here is made up.
import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';
import { countries } from '../customers/countries.ts';
import { countryName } from '../customers/address.ts';
import { documentLanguages } from './document.ts';
import { documentWords, periodText, quantityText, termsText } from './document-text.ts';
import { units } from './lines.ts';
import { printableCharacters, unprintable, unprintableIn } from './printable.ts';

/** What a font file has a drawing for, by the library that puts it in the PDF. */
function drawnBy(font: string): Set<number> {
  const pdf = new PDFDocument({ font: `data/fonts/${font}` }) as unknown as {
    _font: { font: { characterSet: number[] } };
  };
  return new Set(pdf._font.font.characterSet);
}

const nobody = {
  name: 'Lindholm Bygg AB',
  street: null,
  street2: null,
  postalCode: null,
  city: null,
  country: 'SE',
};
const clean = {
  seller: { ...nobody, name: 'Nordvik & Lund AB', register: null },
  buyer: nobody,
  lines: [{ description: 'Konsulttimmar', exemptReason: null }],
  reference: null,
  text: null,
};

describe('the characters a PDF can show (§9)', () => {
  it('are the ones both fonts have, but control characters', () => {
    const regular = drawnBy('NotoSans-Regular.ttf');
    const bold = drawnBy('NotoSans-Bold.ttf');
    const inBoth = [...regular].filter((code) => bold.has(code) && code >= 0x20);
    expect(new Set(printableCharacters())).toEqual(new Set(inBoth));
    expect(inBoth.length).toBeGreaterThan(2900);
  });

  it('cover Latin, Greek and Cyrillic, line breaks and tabs', () => {
    expect(unprintableIn('Åäö ß ẞ Žluťoučký Ελλάδα Київ łódź İstanbul\n\t€ ½ m² № – “”')).toBe('');
  });

  it('cover everything the app itself writes on a document', () => {
    for (const language of documentLanguages) {
      const { vatOn, ofDay, pageOf, ...words } = documentWords[language];
      const written = [
        ...Object.values(words),
        vatOn(new Intl.NumberFormat(language, { style: 'percent' }).format(0.25), '−1 000,00'),
        ofDay('F-2027-0001', '13'),
        pageOf(1, 2),
        ...units.map((unit) => quantityText(1_234_567, unit, language)),
        periodText('2026-12-28', '2027-01-14', language),
        periodText('2027-01-01', '2027-01-14', language),
        termsText(0, language),
        termsText(30, language),
        ...['SEK', 'EUR'].map((currency) =>
          new Intl.NumberFormat(language, { style: 'currency', currency }).format(-1234567.89),
        ),
        ...countries.map((code) => countryName(code, language)),
      ];
      expect(written.filter((text) => unprintableIn(text) !== '')).toEqual([]);
    }
  });

  it('leave out the rest, each named once and in order', () => {
    expect(unprintableIn('Bygg 🙂 och محمد 🙂 → m')).toBe('🙂 م ح د →');
  });

  it('don’t stumble over the invisible mark a phone adds to a sign', () => {
    expect(unprintableIn('© ©\ufe0f')).toBe('');
  });
});

describe('what a PDF can’t show, by its field (§9)', () => {
  it('is nothing for a document in ordinary letters', () => {
    expect(unprintable(clean)).toEqual([]);
    expect(unprintable({ ...clean, buyer: null, lines: [] })).toEqual([]);
  });

  it('names the document’s own fields, and which line it is', () => {
    const lines = [
      ...clean.lines,
      { description: 'Målning 🎨', exemptReason: 'Undantag →' },
      { description: '漢字', exemptReason: null },
    ];
    expect(unprintable({ ...clean, lines, reference: 'Villa ✓', text: 'شكرا' })).toEqual([
      { on: 'document', field: 'description', line: 2, characters: '🎨' },
      { on: 'document', field: 'exemptReason', line: 2, characters: '→' },
      { on: 'document', field: 'description', line: 3, characters: '漢 字' },
      { on: 'document', field: 'reference', characters: '✓' },
      { on: 'document', field: 'text', characters: 'ش ك ر ا' },
    ]);
  });

  it('names the customer’s and the company’s fields, for the page that fixes them', () => {
    const buyer = { ...nobody, name: 'محمد', city: 'مالمو' };
    const register = {
      seat: '東京',
      court: 'Amtsgericht 京',
      number: 'HRB ①',
      directors: ['Greta Bergmann', '王'],
      supervisoryChair: '李',
    };
    const seller = { ...nobody, name: 'Bergmann 🔧', street2: '→ 2', register };
    expect(unprintable({ ...clean, seller, buyer })).toEqual([
      { on: 'customer', field: 'name', characters: 'م ح د' },
      { on: 'customer', field: 'city', characters: 'م ا ل و' },
      { on: 'company', field: 'name', characters: '🔧' },
      { on: 'company', field: 'street2', characters: '→' },
      { on: 'company', field: 'seat', characters: '東 京' },
      { on: 'company', field: 'registerCourt', characters: '京' },
      { on: 'company', field: 'registerNumber', characters: '①' },
      { on: 'company', field: 'directors', characters: '王' },
      { on: 'company', field: 'supervisoryChair', characters: '李' },
    ]);
  });
});
