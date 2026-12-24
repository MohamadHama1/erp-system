// Helpers for dated values (SPEC-jurisdiction §2). The module has no clock: a caller passes the
// date a question is about, such as the last day of supply for a VAT rate.
import type { Dated, IsoDate } from './types.ts';

const isoDatePattern = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True when the text is a real calendar date written `YYYY-MM-DD` (year 100 or later). */
export function isIsoDate(text: string): text is IsoDate {
  const match = isoDatePattern.exec(text);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

/**
 * Dates are compared as strings, which is only right for zero-padded `YYYY-MM-DD`, so anything else
 * throws. The message never repeats the input.
 */
export function assertIsoDate(text: string): asserts text is IsoDate {
  if (!isIsoDate(text)) throw new RangeError('Expected a calendar date written YYYY-MM-DD.');
}

/** The entries that apply on that date: both ends are inclusive, and no end means open-ended. */
export function inForce<T>(entries: readonly Dated<T>[], on: IsoDate): Dated<T>[] {
  assertIsoDate(on);
  return entries.filter(
    (entry) => entry.validFrom <= on && (entry.validTo === undefined || on <= entry.validTo),
  );
}
