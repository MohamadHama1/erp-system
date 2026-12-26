// Money and VAT math (SPEC-jurisdiction §4). The server always calculates invoice totals with this
// code and ignores any total the browser sends (INP-4); the browser may run it for a live preview.
//
// Integers only: amounts in minor units (öre, cents), quantities in thousandths (7.5 h is 7500)
// and rates in basis points (25% is 2500). Products are taken in BigInt, so nothing is rounded by
// accident, and every result must be a safe integer, or the function throws instead of returning a
// wrong amount.

export interface LineInput {
  /** In thousandths: 7.5 hours is 7500. */
  readonly quantity: number;
  /** Price per unit in minor units: SEK 1,100.00 is 110000. */
  readonly unitPrice: number;
  /** The line's VAT rate in basis points, from the country's rates on the last day of supply. */
  readonly basisPoints: number;
}

export interface TotalsOptions {
  /** The company uses the small-business exemption, so no line carries VAT (§4). */
  readonly smallBusinessExempt: boolean;
}

export interface RateTotal {
  readonly basisPoints: number;
  readonly net: number;
  readonly vat: number;
}

export interface Totals {
  /** Each line's net, in the order of the lines. */
  readonly lineNets: number[];
  /** Net and VAT per rate, highest rate first, as both laws require the invoice to show them. */
  readonly perRate: RateTotal[];
  readonly net: number;
  readonly vat: number;
  readonly total: number;
}

const quantityScale = 1000n;
const basisPointScale = 10_000n;
const maxSafe = BigInt(Number.MAX_SAFE_INTEGER);

/** Divides and rounds half away from zero, so a negative amount mirrors its positive. */
function divideRounded(numerator: bigint, denominator: bigint): bigint {
  const quotient = numerator / denominator; // BigInt division truncates toward zero
  const remainder = numerator % denominator; // and the remainder takes the numerator's sign
  const twiceRemainder = (remainder < 0n ? -remainder : remainder) * 2n;
  if (twiceRemainder < denominator) return quotient;
  return numerator < 0n ? quotient - 1n : quotient + 1n;
}

function safeInteger(value: number, message: string): bigint {
  if (!Number.isSafeInteger(value)) throw new RangeError(message);
  return BigInt(value);
}

function checkedRate(basisPoints: number): number {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10_000) {
    throw new RangeError('A VAT rate must be whole basis points from 0 to 10000.');
  }
  return basisPoints;
}

function result(value: bigint): number {
  if (value > maxSafe || value < -maxSafe) {
    throw new RangeError('An amount is too large to calculate exactly.');
  }
  return Number(value);
}

/**
 * Invoice totals (§4): each line net is quantity × unit price, rounded; lines are added up per
 * rate; the VAT for each rate is rounded once, on that rate's net sum; and the total is all nets
 * plus all VAT.
 */
export function calculateTotals(lines: readonly LineInput[], options: TotalsOptions): Totals {
  const lineNets: number[] = [];
  const netByRate = new Map<number, bigint>();

  for (const line of lines) {
    const quantity = safeInteger(line.quantity, 'A quantity must be a safe integer.');
    const unitPrice = safeInteger(line.unitPrice, 'A unit price must be a safe integer.');
    const rate = checkedRate(line.basisPoints);
    const applied = options.smallBusinessExempt ? 0 : rate;

    const net = divideRounded(quantity * unitPrice, quantityScale);
    lineNets.push(result(net));
    netByRate.set(applied, (netByRate.get(applied) ?? 0n) + net);
  }

  let net = 0n;
  let vat = 0n;
  const perRate = [...netByRate]
    .sort(([a], [b]) => b - a)
    .map(([basisPoints, rateNet]): RateTotal => {
      const rateVat = divideRounded(rateNet * BigInt(basisPoints), basisPointScale);
      net += rateNet;
      vat += rateVat;
      return { basisPoints, net: result(rateNet), vat: result(rateVat) };
    });

  return { lineNets, perRate, net: result(net), vat: result(vat), total: result(net + vat) };
}

/**
 * The VAT inside an amount that was paid (§4, T50): amount × rate ÷ (100% + rate), rounded once. The
 * net is the rest, so the two always add up to what was paid.
 */
export function vatWithin(amount: number, basisPoints: number): { net: number; vat: number } {
  const paid = safeInteger(amount, 'An amount must be a safe integer.');
  const rate = BigInt(checkedRate(basisPoints));
  const vat = divideRounded(paid * rate, basisPointScale + rate);
  return { net: result(paid - vat), vat: result(vat) };
}
