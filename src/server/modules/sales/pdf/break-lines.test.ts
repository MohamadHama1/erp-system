import { describe, expect, it } from 'vitest';
import { breakLines } from './break-lines.ts';

/** Every sign is one wide, so a width is a number of signs. */
const broken = (text: string, width: number) => breakLines(text, width, (part) => part.length);

describe('breaking a text into lines (§9)', () => {
  it('breaks between words, and leaves no space at the end of a line', () => {
    expect(broken('Montering av kök och badrum', 14)).toEqual(['Montering av', 'kök och badrum']);
    expect(broken('kort', 14)).toEqual(['kort']);
  });

  it('keeps the breaks and the blank lines someone typed', () => {
    expect(broken('Tack!\n\nVi hörs', 20)).toEqual(['Tack!', '', 'Vi hörs']);
  });

  it('breaks after a hyphen between letters, but not inside a number', () => {
    expect(broken('Installations-material', 15)).toEqual(['Installations-', 'material']);
    expect(broken('Order 2027-0001', 12)).toEqual(['Order', '2027-0001']);
  });

  it('keeps a number and its unit together', () => {
    expect(broken('Arbete 10\u00a0000,00\u00a0kr', 14)).toEqual([
      'Arbete',
      '10\u00a0000,00\u00a0kr',
    ]);
  });

  it('cuts a word that’s wider than the line, never inside a letter with its accent', () => {
    expect(broken('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
    expect(broken('se abcdefghij nu', 4)).toEqual(['se', 'abcd', 'efgh', 'ij', 'nu']);
    expect(broken('ae\u0323\u0302i', 2)).toEqual(['a', 'e\u0323\u0302', 'i']);
  });

  it('always gets on, even when not one letter fits', () => {
    expect(broken('abc', 0)).toEqual(['a', 'b', 'c']);
  });

  it('takes a tab as a gap', () => {
    expect(broken('a\tb', 10)).toEqual(['a    b']);
  });
});
