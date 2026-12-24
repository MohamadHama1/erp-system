// The lines of a quote (SPEC-sales §4, T42): the two worked examples and the exempt one to the öre
// and the cent, every limit one step past it, and what keeps a document from going out.
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../jurisdiction/types.ts';
import {
  basisPointsOf,
  lineBody,
  lineGaps,
  maxQuantity,
  maxTotal,
  maxUnitPrice,
  ratesFor,
  totalsOf,
  type LineDetails,
  type LineInput,
  type VatContext,
} from './lines.ts';

const on = '2027-01-13' as IsoDate;
const sweden: VatContext = { country: 'SE', smallBusinessExempt: false, on };
const germany: VatContext = { country: 'DE', smallBusinessExempt: false, on };

const line = (over: Partial<LineInput> = {}): LineInput => ({
  description: 'Consulting',
  quantity: 1000,
  unit: 'hour',
  unitPrice: 85_000,
  vatRate: 'standard',
  exemptReason: null,
  ...over,
});
const details = (over: Partial<LineInput> = {}): LineDetails => lineBody.parse(line(over));

/** The first thing wrong with a line, as `field code`. */
function refused(over: Partial<Record<keyof LineInput, unknown>>, extra: object = {}) {
  const result = lineBody.safeParse({ ...line(), ...over, ...extra });
  if (result.success) return null;
  const issue = result.error.issues[0];
  return `${issue?.path.join('.') ?? ''} ${issue?.code ?? ''}`;
}

describe('the worked examples (§4)', () => {
  it('adds up the Swedish one: 25 % and 12 %', () => {
    const totals = totalsOf(
      [
        details({ quantity: 7500, unitPrice: 85_000 }),
        details({ quantity: 1000, unitPrice: 124_900, unit: 'piece' }),
        details({ quantity: 3000, unitPrice: 14_550, unit: 'piece', vatRate: 'reduced' }),
      ],
      sweden,
    );
    expect(totals).toEqual({
      lineNets: [637_500, 124_900, 43_650],
      perRate: [
        { basisPoints: 2500, net: 762_400, vat: 190_600 },
        { basisPoints: 1200, net: 43_650, vat: 5238 },
      ],
      net: 806_050,
      vat: 195_838,
      total: 1_001_888,
    });
  });

  it('adds up the German one: 19 % and 7 %', () => {
    const totals = totalsOf(
      [
        details({ quantity: 7500, unitPrice: 8500 }),
        details({ quantity: 1000, unitPrice: 12_490, unit: 'piece' }),
        details({ quantity: 3000, unitPrice: 1455, unit: 'piece', vatRate: 'reduced' }),
      ],
      germany,
    );
    expect(totals).toEqual({
      lineNets: [63_750, 12_490, 4365],
      perRate: [
        { basisPoints: 1900, net: 76_240, vat: 14_486 },
        { basisPoints: 700, net: 4365, vat: 306 },
      ],
      net: 80_605,
      vat: 14_792,
      total: 95_397,
    });
  });

  it('adds no VAT with the small-business exemption, whatever rate a line still has', () => {
    const exempt = { ...germany, smallBusinessExempt: true };
    for (const vatRate of ['standard', null] as const) {
      const totals = totalsOf([details({ quantity: 7500, unitPrice: 8500, vatRate })], exempt);
      expect(totals).toMatchObject({ net: 63_750, vat: 0, total: 63_750 });
    }
  });
});

describe('a line', () => {
  it('is taken at each limit', () => {
    expect(refused({ description: 'x'.repeat(500) })).toBeNull();
    expect(refused({ quantity: 1 })).toBeNull();
    expect(refused({ quantity: maxQuantity })).toBeNull();
    expect(refused({ unitPrice: maxUnitPrice })).toBeNull();
    expect(refused({ unitPrice: -maxUnitPrice })).toBeNull();
    expect(refused({ unitPrice: 0 })).toBeNull();
    expect(refused({ vatRate: null })).toBeNull();
    expect(refused({ vatRate: 'exempt', exemptReason: 'x'.repeat(200) })).toBeNull();
  });

  it.each([
    ['an empty description', { description: '  ' }, 'description'],
    ['501 characters', { description: 'x'.repeat(501) }, 'description'],
    ['no quantity', { quantity: 0 }, 'quantity'],
    ['a quantity below zero', { quantity: -1000 }, 'quantity'],
    ['a part of a thousandth', { quantity: 1.5 }, 'quantity'],
    ['one thousandth too many', { quantity: maxQuantity + 1 }, 'quantity'],
    ['one öre too much', { unitPrice: maxUnitPrice + 1 }, 'unitPrice'],
    ['one öre too much off', { unitPrice: -maxUnitPrice - 1 }, 'unitPrice'],
    ['a part of an öre', { unitPrice: 10.5 }, 'unitPrice'],
    ['an unknown unit', { unit: 'parsec' }, 'unit'],
    ['an unknown rate', { vatRate: 'none' }, 'vatRate'],
    ['the exempt rate without a reason', { vatRate: 'exempt' }, 'exemptReason'],
    [
      'a reason of 201 characters',
      { vatRate: 'exempt', exemptReason: 'x'.repeat(201) },
      'exemptReason',
    ],
  ])('refuses %s', (_name, over, field) => {
    expect(refused(over)).toMatch(new RegExp(`^${field} `));
  });

  it.each(['basisPoints', 'net', 'vat', 'total', 'percentage'])(
    'refuses %s from the browser (INP-4)',
    (field) => {
      expect(refused({}, { [field]: 1 })).toBe(' unrecognized_keys');
    },
  );

  it('keeps its reason only at the exempt rate', () => {
    expect(details({ vatRate: 'standard', exemptReason: 'Left over' }).exemptReason).toBeNull();
    expect(details({ vatRate: 'exempt', exemptReason: ' § 4 ' }).exemptReason).toBe('§ 4');
  });
});

describe('the rates to choose from', () => {
  it('are the country’s on that day', () => {
    const percent = (country: 'SE' | 'DE', day: string) =>
      ratesFor({ country, on: day as IsoDate }).map((rate) => [rate.id, rate.basisPoints]);
    expect(percent('DE', on)).toEqual([
      ['standard', 1900],
      ['reduced', 700],
      ['exempt', 0],
    ]);
    // Sweden halved the rate on food for a while.
    expect(percent('SE', '2026-03-31')).toContainEqual(['food', 1200]);
    expect(percent('SE', on)).toContainEqual(['food', 600]);
  });

  it('are nothing for a line without one, or with one the country doesn’t have', () => {
    expect(basisPointsOf({ vatRate: 'reduced-low' }, sweden)).toBe(600);
    expect(basisPointsOf({ vatRate: 'reduced-low' }, germany)).toBeNull();
    expect(basisPointsOf({ vatRate: null }, germany)).toBeNull();
    expect(basisPointsOf({ vatRate: null }, { ...germany, smallBusinessExempt: true })).toBe(0);
  });
});

describe('before a document can go out', () => {
  const gaps = (lines: LineDetails[], context = sweden) => lineGaps(lines, context);

  it('needs a line', () => {
    expect(gaps([])).toEqual(['lines']);
  });

  it('needs a rate on every line, unless the company is exempt', () => {
    const lines = [details(), details({ vatRate: null })];
    expect(gaps(lines)).toEqual(['vatRates']);
    expect(gaps(lines, { ...sweden, smallBusinessExempt: true })).toEqual([]);
    // Written while the company was in Sweden.
    expect(gaps([details({ vatRate: 'food' })], germany)).toEqual(['vatRates']);
  });

  it('needs something to pay', () => {
    expect(gaps([details({ unitPrice: 0 })])).toEqual(['total']);
    expect(gaps([details(), details({ unitPrice: -85_000 })])).toEqual(['total']);
    expect(gaps([details({ unitPrice: 1 })])).toEqual([]);
  });

  it('takes a discount, but not one larger than what it’s taken off', () => {
    const work = details({ unitPrice: 100_000 });
    expect(gaps([work, details({ unitPrice: -50_000 })])).toEqual([]);
    expect(gaps([work, details({ unitPrice: -1, vatRate: 'reduced' })])).toEqual(['rateBelowZero']);
  });

  it('takes a total of 999,999,999.99 and not an öre more', () => {
    const most = { vatRate: 'exempt', exemptReason: 'x', quantity: 100_000 } as const;
    const nine = details({ ...most, unitPrice: maxUnitPrice });
    // 100 × 9,999,999.99 is 999,999,999.00: 0.99 below the most.
    const lines = [nine, details({ ...most, quantity: 1000, unitPrice: 99 })];
    expect(totalsOf(lines, sweden)?.total).toBe(maxTotal);
    expect(gaps(lines)).toEqual([]);
    const more = [nine, details({ ...most, quantity: 1000, unitPrice: 100 })];
    expect(totalsOf(more, sweden)).toBeUndefined();
    expect(gaps(more)).toEqual(['total']);
  });

  it('refuses amounts too large to add up exactly', () => {
    const huge = details({ quantity: maxQuantity, unitPrice: maxUnitPrice });
    expect(gaps(Array.from({ length: 100 }, () => huge))).toEqual(['total']);
  });
});
