// Money and VAT math (SPEC-jurisdiction §4, INP-4). The worked examples are the spec's own.
import { describe, expect, it } from 'vitest';
import { countryCodes, getJurisdiction } from './index.ts';
import { calculateTotals, vatWithin, type LineInput, type Totals } from './money.ts';
import type { CountryCode, IsoDate, VatRateId } from './types.ts';

const taxed = { smallBusinessExempt: false } as const;
const exempt = { smallBusinessExempt: true } as const;

/** A line whose rate comes from the country's pack on the day of supply, as the server does it. */
function line(
  country: CountryCode,
  rateId: VatRateId,
  quantity: number,
  unitPrice: number,
  on: IsoDate = '2026-11-29',
): LineInput {
  const rate = getJurisdiction(country).vat.rate(rateId, on);
  if (!rate) throw new Error('No such rate on that date');
  return { quantity, unitPrice, basisPoints: rate.basisPoints };
}

const negated = (lines: LineInput[]) => lines.map((l) => ({ ...l, quantity: -l.quantity }));

const swedishExample = [
  line('SE', 'standard', 7500, 110_000), // 7.5 h × SEK 1,100.00 at 25%
  line('SE', 'reduced-low', 2000, 19_900), // 2 × SEK 199.00 at 6%
];
const germanExample = [
  line('DE', 'standard', 12_000, 9500), // 12 h × €95.00 at 19%
  line('DE', 'reduced', 1000, 2490), // 1 × €24.90 at 7%
];

describe('the worked examples (§4)', () => {
  it('Sweden: SEK 10,734.38', () => {
    expect(calculateTotals(swedishExample, taxed)).toEqual<Totals>({
      lineNets: [825_000, 39_800],
      perRate: [
        { basisPoints: 2500, net: 825_000, vat: 206_250 },
        { basisPoints: 600, net: 39_800, vat: 2388 },
      ],
      net: 864_800,
      vat: 208_638,
      total: 1_073_438,
    });
  });

  it('Germany: €1,383.24, with the 7% VAT of 1.743 rounded to 1.74', () => {
    expect(calculateTotals(germanExample, taxed)).toEqual<Totals>({
      lineNets: [114_000, 2490],
      perRate: [
        { basisPoints: 1900, net: 114_000, vat: 21_660 },
        { basisPoints: 700, net: 2490, vat: 174 },
      ],
      net: 116_490,
      vat: 21_834,
      total: 138_324,
    });
  });

  it('Kleinunternehmer: €1,140.00, with no VAT on any rate', () => {
    expect(calculateTotals([germanExample[0]!], exempt)).toEqual<Totals>({
      lineNets: [114_000],
      perRate: [{ basisPoints: 0, net: 114_000, vat: 0 }],
      net: 114_000,
      vat: 0,
      total: 114_000,
    });
  });

  it('rounding: 0.50 at 25% is 0.125 VAT, rounded half away from zero to 0.13', () => {
    const totals = calculateTotals([{ quantity: 1000, unitPrice: 50, basisPoints: 2500 }], taxed);
    expect(totals.perRate).toEqual([{ basisPoints: 2500, net: 50, vat: 13 }]);
    expect(totals.total).toBe(63);
  });

  it('cancellation: the Swedish example negated is SEK −10,734.38, to the öre', () => {
    expect(calculateTotals(negated(swedishExample), taxed)).toEqual<Totals>({
      lineNets: [-825_000, -39_800],
      perRate: [
        { basisPoints: 2500, net: -825_000, vat: -206_250 },
        { basisPoints: 600, net: -39_800, vat: -2388 },
      ],
      net: -864_800,
      vat: -208_638,
      total: -1_073_438,
    });
  });
});

describe('calculateTotals', () => {
  it('rounds each line net half away from zero', () => {
    const lines = [
      { quantity: 1500, unitPrice: 33, basisPoints: 0 }, // 49.5 → 50
      { quantity: -1500, unitPrice: 33, basisPoints: 0 }, // −49.5 → −50
      { quantity: 333, unitPrice: 100, basisPoints: 0 }, // 33.3 → 33
      { quantity: -333, unitPrice: 100, basisPoints: 0 }, // −33.3 → −33
    ];
    expect(calculateTotals(lines, taxed).lineNets).toEqual([50, -50, 33, -33]);
  });

  it('rounds VAT once per rate, on the net sum, not per line', () => {
    const half = { quantity: 1000, unitPrice: 50, basisPoints: 2500 };
    // Per line it would be 0.13 + 0.13; on the sum of 1.00 it is 0.25.
    expect(calculateTotals([half, half], taxed).perRate).toEqual([
      { basisPoints: 2500, net: 100, vat: 25 },
    ]);
  });

  it('puts lines of different rate ids with the same percentage together', () => {
    const lines = [line('SE', 'food', 1000, 10_000), line('SE', 'reduced-low', 1000, 5000)];
    expect(calculateTotals(lines, taxed).perRate).toEqual([
      { basisPoints: 600, net: 15_000, vat: 900 },
    ]);
  });

  it('lists the rates from highest to lowest, whatever the line order', () => {
    const lines = [
      { quantity: 1000, unitPrice: 100, basisPoints: 0 },
      { quantity: 1000, unitPrice: 100, basisPoints: 2500 },
      { quantity: 1000, unitPrice: 100, basisPoints: 1200 },
    ];
    expect(calculateTotals(lines, taxed).perRate.map((rate) => rate.basisPoints)).toEqual([
      2500, 1200, 0,
    ]);
  });

  it('with the exemption on, puts every line under 0% with no VAT', () => {
    expect(calculateTotals(swedishExample, exempt)).toMatchObject({
      perRate: [{ basisPoints: 0, net: 864_800, vat: 0 }],
      vat: 0,
      total: 864_800,
    });
  });

  it('returns zeros for an invoice with no lines', () => {
    expect(calculateTotals([], taxed)).toEqual<Totals>({
      lineNets: [],
      perRate: [],
      net: 0,
      vat: 0,
      total: 0,
    });
  });

  it('rounds a negative half away from zero, so −0.125 VAT is −0.13', () => {
    const totals = calculateTotals([{ quantity: -1000, unitPrice: 50, basisPoints: 2500 }], taxed);
    expect(totals.perRate).toEqual([{ basisPoints: 2500, net: -50, vat: -13 }]);
  });
});

describe('calculateTotals refuses input that would give a wrong amount', () => {
  const ok = { quantity: 1000, unitPrice: 100, basisPoints: 2500 };

  it.each([
    ['a fractional quantity', { ...ok, quantity: 1.5 }],
    ['a quantity beyond the safe integers', { ...ok, quantity: 2 ** 53 }],
    ['a fractional unit price', { ...ok, unitPrice: 99.9 }],
    ['a unit price of NaN', { ...ok, unitPrice: Number.NaN }],
    ['an infinite unit price', { ...ok, unitPrice: Number.POSITIVE_INFINITY }],
    ['a fractional rate', { ...ok, basisPoints: 2500.5 }],
    ['a negative rate', { ...ok, basisPoints: -1 }],
    ['a rate above 100%', { ...ok, basisPoints: 10_001 }],
  ])('throws a RangeError on %s', (_, bad) => {
    expect(() => calculateTotals([bad], taxed)).toThrow(RangeError);
  });

  it('checks the rate even when the exemption sets it to 0%', () => {
    expect(() => calculateTotals([{ ...ok, basisPoints: -1 }], exempt)).toThrow(RangeError);
  });

  it('throws instead of rounding when a result passes the safe integers', () => {
    const max = Number.MAX_SAFE_INTEGER;
    // A line net that is too large: 2 × the largest safe price.
    expect(() =>
      calculateTotals([{ quantity: 2000, unitPrice: max, basisPoints: 0 }], taxed),
    ).toThrow(RangeError);
    // Each line is fine, but their sum is too large, and so is its negative.
    const big = { quantity: 1000, unitPrice: max, basisPoints: 0 };
    expect(() => calculateTotals([big, big], taxed)).toThrow(RangeError);
    expect(() => calculateTotals(negated([big, big]), taxed)).toThrow(RangeError);
    // The net is fine, but net plus VAT is too large.
    expect(() =>
      calculateTotals([{ quantity: 1000, unitPrice: max, basisPoints: 2500 }], taxed),
    ).toThrow(RangeError);
  });

  it('never repeats the input in its message', () => {
    expect(() => calculateTotals([{ ...ok, quantity: 1.5 }], taxed)).toThrow(/^(?!.*1\.5)/);
  });
});

describe('calculateTotals on many generated invoices', () => {
  // A small seeded generator (mulberry32), so every run checks the same invoices.
  function generator(seed: number) {
    let state = seed;
    return (below: number) => {
      state = (state + 0x6d2b79f5) | 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * below);
    };
  }
  const next = generator(20_261_129);
  const rates = [2500, 1200, 600, 1900, 700, 0];
  const invoices = Array.from({ length: 500 }, () =>
    Array.from({ length: 1 + next(8) }, () => ({
      quantity: 1 + next(100_000),
      unitPrice: next(10_000_000),
      basisPoints: rates[next(rates.length)]!,
    })),
  );

  it('returns only safe integers, and the parts add up to the total', () => {
    for (const lines of invoices) {
      const totals = calculateTotals(lines, taxed);
      const amounts = [
        ...totals.lineNets,
        ...totals.perRate.flatMap((rate) => [rate.net, rate.vat]),
        totals.net,
        totals.vat,
        totals.total,
      ];
      expect(amounts.every(Number.isSafeInteger)).toBe(true);
      expect(totals.net).toBe(totals.lineNets.reduce((sum, net) => sum + net, 0));
      expect(totals.net).toBe(totals.perRate.reduce((sum, rate) => sum + rate.net, 0));
      expect(totals.vat).toBe(totals.perRate.reduce((sum, rate) => sum + rate.vat, 0));
      expect(totals.total).toBe(totals.net + totals.vat);
    }
  });

  it('mirrors every invoice exactly when it is cancelled', () => {
    for (const lines of invoices) {
      const original = calculateTotals(lines, taxed);
      const cancellation = calculateTotals(negated(lines), taxed);
      // `0 - x` rather than `-x`, which would turn a VAT of 0 into JavaScript's -0.
      expect(cancellation).toEqual<Totals>({
        lineNets: original.lineNets.map((net) => 0 - net),
        perRate: original.perRate.map((rate) => ({
          basisPoints: rate.basisPoints,
          net: 0 - rate.net,
          vat: 0 - rate.vat,
        })),
        net: 0 - original.net,
        vat: 0 - original.vat,
        total: 0 - original.total,
      });
    }
  });
});

describe('the VAT inside an amount (§4, T50)', () => {
  it('takes it out of what was paid: 250 kr of 1,250 kr at 25%', () => {
    expect(vatWithin(125_000, 2500)).toEqual({ net: 100_000, vat: 25_000 });
    expect(vatWithin(11_900, 1900)).toEqual({ net: 10_000, vat: 1900 });
    expect(vatWithin(10_700, 700)).toEqual({ net: 10_000, vat: 700 });
  });

  it('rounds once, half away from zero, and gives the rest to the net', () => {
    // 99.90 kr at 12% holds 10.7036 kr, and at 6% 5.6547 kr.
    expect(vatWithin(9990, 1200)).toEqual({ net: 8920, vat: 1070 });
    expect(vatWithin(9990, 600)).toEqual({ net: 9425, vat: 565 });
    // Exactly half an öre: 0.03 kr at 20% holds 0.005 kr.
    expect(vatWithin(3, 2000)).toEqual({ net: 2, vat: 1 });
    expect(vatWithin(-3, 2000)).toEqual({ net: -2, vat: -1 });
  });

  it('is nothing at 0%, and in an amount too small to hold any', () => {
    expect(vatWithin(9990, 0)).toEqual({ net: 9990, vat: 0 });
    expect(vatWithin(0, 2500)).toEqual({ net: 0, vat: 0 });
    expect(vatWithin(1, 2500)).toEqual({ net: 1, vat: 0 });
  });

  it.each(countryCodes)('always adds up to what was paid, at every rate of %s', (country) => {
    const rates = getJurisdiction(country).vat.rateTable.map(({ value }) => value.basisPoints);
    for (const basisPoints of new Set(rates)) {
      for (const amount of [1, 2, 7, 99, 100, 101, 12_345, 99_999, 400_000, 999_999_999]) {
        const { net, vat } = vatWithin(amount, basisPoints);
        expect(net + vat).toBe(amount);
        // The law's own way round: the VAT is the rate of the net, to the nearest öre or cent.
        expect(Math.abs(vat - (net * basisPoints) / 10_000)).toBeLessThanOrEqual(0.625);
      }
    }
  });

  it('refuses anything but whole numbers, and rates outside 0 to 100%', () => {
    expect(() => vatWithin(99.9, 2500)).toThrow(RangeError);
    expect(() => vatWithin(Number.MAX_SAFE_INTEGER + 1, 2500)).toThrow(RangeError);
    expect(() => vatWithin(100, 25.5)).toThrow(RangeError);
    expect(() => vatWithin(100, -1)).toThrow(RangeError);
    expect(() => vatWithin(100, 10_001)).toThrow(RangeError);
  });
});
