import { describe, expect, it } from 'vitest';
import { assertIsoDate, inForce, isIsoDate } from './dated.ts';
import type { Dated, IsoDate } from './types.ts';

describe('isIsoDate', () => {
  it.each(['2026-11-29', '2024-02-29', '2025-12-31', '2026-01-01'])('accepts %s', (text) => {
    expect(isIsoDate(text)).toBe(true);
  });

  it.each([
    ['an empty string', ''],
    ['no zero padding', '2026-1-5'],
    ['a time part', '2026-11-29T00:00'],
    ['slashes', '2026/11/29'],
    ['month 13', '2026-13-01'],
    ['month 0', '2026-00-10'],
    ['30 February', '2026-02-30'],
    ['29 February outside a leap year', '2025-02-29'],
    ['a year before 100', '0050-06-01'],
  ])('rejects %s', (_, text) => {
    expect(isIsoDate(text)).toBe(false);
  });
});

describe('assertIsoDate', () => {
  it('passes a calendar date', () => {
    expect(() => assertIsoDate('2026-11-29')).not.toThrow();
  });

  it('throws a RangeError that does not repeat the input', () => {
    expect(() => assertIsoDate('2026-02-30')).toThrow(RangeError);
    expect(() => assertIsoDate('2026-02-30')).toThrow(/^(?!.*2026-02-30)/);
  });
});

describe('inForce', () => {
  const source = { title: 'Example', url: 'https://example.org', checked: '2026-11-29' } as const;
  const entries: Dated<string>[] = [
    { value: 'old', validFrom: '2020-01-01', validTo: '2025-12-31', source },
    { value: 'new', validFrom: '2026-01-01', source },
  ];
  const valuesOn = (on: IsoDate) => inForce(entries, on).map((entry) => entry.value);

  it('includes both the first and the last day', () => {
    expect(valuesOn('2020-01-01')).toEqual(['old']);
    expect(valuesOn('2025-12-31')).toEqual(['old']);
    expect(valuesOn('2026-01-01')).toEqual(['new']);
  });

  it('leaves out an entry that has not started yet', () => {
    expect(valuesOn('2019-12-31')).toEqual([]);
  });

  it('keeps an entry with no end date in force', () => {
    expect(valuesOn('2099-12-31')).toEqual(['new']);
  });

  it('throws on a date that is not YYYY-MM-DD, instead of comparing strings wrongly', () => {
    // The IsoDate type accepts this ('1' is a number), so only the runtime check catches it.
    expect(() => valuesOn('2026-1-5')).toThrow(RangeError);
  });
});
