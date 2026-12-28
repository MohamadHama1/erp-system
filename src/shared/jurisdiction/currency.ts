// Each country's currency, apart from the rest of its rules: an amount on the first page needs only
// this, and the whole pack would come along with it (SPEC-platform §8.7). The packs take it from
// here too, so there is one place for it.
import type { CountryCode, Jurisdiction } from './types.ts';

export const currencies = {
  SE: { code: 'SEK', minorUnits: 2 },
  DE: { code: 'EUR', minorUnits: 2 },
} as const satisfies Readonly<Record<CountryCode, Jurisdiction['currency']>>;
