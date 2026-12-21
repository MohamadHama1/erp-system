import { describe, expect, it } from 'vitest';
import { formatDay } from './dates.ts';

describe('formatDay', () => {
  it('writes a day as the reader writes dates, on the same day everywhere', () => {
    expect(formatDay('2027-03-21', 'en')).toBe('March 21, 2027');
    expect(formatDay('2027-03-21', 'en-GB')).toBe('21 March 2027');
    expect(formatDay('2027-03-21', 'sv')).toBe('21 mars 2027');
    expect(formatDay('2027-03-21', 'de')).toBe('21. März 2027');
    // The website's Arabic keeps Latin digits.
    expect(formatDay('2027-03-21', 'ar-u-nu-latn')).toBe('21 مارس 2027');
  });

  it('leaves what isn’t a day as it is', () => {
    expect(formatDay('not a day', 'en')).toBe('not a day');
    expect(formatDay('2027-13-45', 'en')).toBe('2027-13-45');
  });
});
