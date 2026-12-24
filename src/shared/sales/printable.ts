// Which characters a PDF can show (SPEC-sales §9, T44). A PDF/A has its fonts inside, and ours, Noto
// Sans Regular and Bold, have Latin, Greek and Cyrillic letters. Anything else would print as an empty
// box, so a document with such a character can't go out. The form says so while someone types, and the
// server has the final say (INP-1).
import type { DocumentLine } from './document.ts';
import type { PrintedBuyer, PrintedSeller } from './printed.ts';

/**
 * The characters both fonts have (data/fonts), as ranges of code points. A test compares them with the
 * files, so another version of the fonts can't be used without changing this.
 */
const ranges =
  '20-7e a0-377 37a-37f 384-38a 38c 38e-3a1 3a3-3e1 3f0-52f 10fb 1ab0-1ac0 1ac5 1ac7-1ace ' +
  '1c80-1c88 1d00-1df9 1dfb-1f15 1f18-1f1d 1f20-1f45 1f48-1f4d 1f50-1f57 1f59 1f5b 1f5d ' +
  '1f5f-1f7d 1f80-1fb4 1fb6-1fc4 1fc6-1fd3 1fd6-1fdb 1fdd-1fef 1ff2-1ff4 1ff6-1ffe ' +
  '2000-2064 2066-2071 2074-208e 2090-209c 20a0-20c0 20f0 2100-215f 2183-2184 2189 2212 ' +
  '25cc 2c60-2c7f 2de0-2e5d a640-a69f a700-a7ca a7d0-a7d1 a7d3 a7d5-a7d9 a7f2-a7ff a92e ' +
  'ab30-ab6b fb00-fb06 fe00 fe20-fe2f feff fffc-fffd 10780-10785 10787-107b0 107b2-107ba ' +
  '1df00-1df1e';

/** The code points of the characters a PDF can show. */
export const printableCharacters = (): number[] =>
  ranges.split(' ').flatMap((range) => {
    const [first = 0, last = first] = range.split('-').map((code) => parseInt(code, 16));
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });

const printable = new Set([
  ...printableCharacters(),
  // Neither is drawn: a line break starts another line, and a tab is a gap.
  ...['\n', '\t'].map((mark) => mark.charCodeAt(0)),
]);
/** The mark that says how to draw the sign before it, which a phone adds to some. It isn't drawn. */
const isStyleMark = (code: number) => code >= 0xfe00 && code <= 0xfe0f;

function printsAll(text: string): boolean {
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (!printable.has(code) && !isStyleMark(code)) return false;
  }
  return true;
}

/** How many of them are named: enough to find them by. */
const maxNamed = 10;
const signs = new Intl.Segmenter('en', { granularity: 'grapheme' });

/**
 * The signs in a text that a PDF can't show, each named once, in the order they come, with a space
 * between them: letters of a word side by side would read as another word.
 */
export function unprintableIn(text: string): string {
  // Nearly every text prints, and looking for its signs takes ten times as long.
  if (printsAll(text)) return '';
  const found = new Set<string>();
  for (const { segment } of signs.segment(text)) {
    if (!printsAll(segment)) found.add(segment);
    if (found.size === maxNamed) break;
  }
  return [...found].join(' ');
}

/** A field with signs a PDF can't show, and the page it's on: the document's, or a side's own. */
export type Unprintable = { readonly characters: string } & (
  | { readonly on: 'document'; readonly field: 'reference' | 'text' }
  | {
      readonly on: 'document';
      readonly field: 'description' | 'exemptReason';
      /** Counted from 1. */
      readonly line: number;
    }
  | { readonly on: 'customer'; readonly field: AddressField }
  | {
      readonly on: 'company';
      readonly field:
        | AddressField
        | 'seat'
        | 'registerCourt'
        | 'registerNumber'
        | 'directors'
        | 'supervisoryChair';
    }
);

const addressFields = ['name', 'street', 'street2', 'postalCode', 'city'] as const;
type AddressField = (typeof addressFields)[number];

/** Everything someone typed that the document prints and the PDF can't show, by its field. */
export function unprintable({
  seller,
  buyer,
  lines,
  reference,
  text,
}: {
  readonly seller: Pick<PrintedSeller, AddressField | 'register'>;
  readonly buyer: Pick<PrintedBuyer, AddressField> | null;
  readonly lines: readonly Pick<DocumentLine, 'description' | 'exemptReason'>[];
  readonly reference: string | null;
  readonly text: string | null;
}): Unprintable[] {
  const found: Unprintable[] = [];
  const check = (value: string | null | undefined, where: (characters: string) => Unprintable) => {
    const characters = unprintableIn(value ?? '');
    if (characters !== '') found.push(where(characters));
  };
  lines.forEach((of, index) => {
    for (const field of ['description', 'exemptReason'] as const) {
      check(of[field], (characters) => ({ on: 'document', field, line: index + 1, characters }));
    }
  });
  check(reference, (characters) => ({ on: 'document', field: 'reference', characters }));
  check(text, (characters) => ({ on: 'document', field: 'text', characters }));
  for (const field of addressFields) {
    check(buyer?.[field], (characters) => ({ on: 'customer', field, characters }));
  }
  for (const field of addressFields) {
    check(seller[field], (characters) => ({ on: 'company', field, characters }));
  }
  const { register } = seller;
  for (const [field, value] of [
    ['seat', register?.seat],
    ['registerCourt', register?.court],
    ['registerNumber', register?.number],
    ['directors', register?.directors.join(' ')],
    ['supervisoryChair', register?.supervisoryChair],
  ] as const) {
    check(value, (characters) => ({ on: 'company', field, characters }));
  }
  return found;
}
