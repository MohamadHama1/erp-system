import { describe, expect, it } from 'vitest';
import { getJurisdiction } from '../jurisdiction/index.ts';
import {
  formatNumber,
  numberingPattern,
  parsePattern,
  restartsEachYear,
  type PatternProblem,
} from './numbering.ts';

const issueOf = (input: string): string | undefined =>
  numberingPattern.safeParse(input).error?.issues[0]?.message;

describe('number patterns', () => {
  it('make the next number from the year and the counter', () => {
    expect(formatNumber('F-{YYYY}-{0001}', { year: 2027, counter: 1 })).toBe('F-2027-0001');
    expect(formatNumber('RE{YYYY}/{000001}', { year: 2027, counter: 42 })).toBe('RE2027/000042');
    expect(formatNumber('{001}', { year: 2027, counter: 7 })).toBe('007');
    expect(formatNumber('A.{00001}_x', { year: 2027, counter: 3 })).toBe('A.00003_x');
  });

  it('print a counter wider than its token in full', () => {
    expect(formatNumber('F-{0001}', { year: 2027, counter: 12_345 })).toBe('F-12345');
  });

  it("accept each country's defaults", () => {
    for (const code of ['SE', 'DE'] as const) {
      const { numbering } = getJurisdiction(code);
      expect(parsePattern(numbering.quote).ok).toBe(true);
      expect(parsePattern(numbering.invoice).ok).toBe(true);
    }
  });

  it.each<[string, PatternProblem]>([
    ['', 'length'],
    [`${'A'.repeat(25)}{0001}`, 'length'],
    ['F {0001}', 'characters'],
    ['F-{YYYY}-{0001}<b>', 'characters'],
    ['Ö-{0001}', 'characters'],
    ['F-{01}', 'characters'],
    ['F-{0000001}', 'characters'],
    ['F-{0002}', 'characters'],
    ['F-{yyyy}-{0001}', 'characters'],
    ['F-{YYYY}', 'counter'],
    ['F-{0001}-{0001}', 'counter'],
    ['{YYYY}-{YYYY}-{0001}', 'year'],
  ])('refuse %j (%s)', (pattern, problem) => {
    expect(parsePattern(pattern)).toEqual({ ok: false, problem });
    expect(issueOf(pattern)).toBe(problem);
  });

  it('are trimmed by the schema', () => {
    expect(numberingPattern.parse('  F-{0001} ')).toBe('F-{0001}');
  });

  it('restart the counter each year only with {YYYY}', () => {
    expect(restartsEachYear('F-{YYYY}-{0001}')).toBe(true);
    expect(restartsEachYear('F-{0001}')).toBe(false);
  });

  it('refuse to format an invalid pattern', () => {
    expect(() => formatNumber('F', { year: 2027, counter: 1 })).toThrow(RangeError);
  });
});
