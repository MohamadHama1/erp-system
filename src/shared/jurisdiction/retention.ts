// How long a country's law keeps a company's records (SPEC-jurisdiction §8, SPEC-sales §11).
import { assertIsoDate } from './dated.ts';
import type { RecordType, RetentionRules, Source } from './types.ts';

/** `later` is how many years after the record's own the counting can start. */
export function retentionRules(
  years: Readonly<Record<RecordType, number>>,
  later: number,
  source: Source,
): RetentionRules {
  return {
    years,
    keepUntil(type, day) {
      assertIsoDate(day);
      return `${Number(day.slice(0, 4)) + later + years[type]}-12-31`;
    },
    source,
  };
}
