// The jurisdiction module: every rule that differs between countries lives here (CLAUDE.md,
// SPEC-jurisdiction). Other modules ask getJurisdiction(company.country) and never check the
// country themselves.
import { de } from './de.ts';
import { se } from './se.ts';
import type { CountryCode, Jurisdiction } from './types.ts';

// A Record needs every CountryCode, so a new code without a pack doesn't compile (§10).
const packs: Readonly<Record<CountryCode, Jurisdiction>> = { SE: se, DE: de };

export const countryCodes = Object.keys(packs) as CountryCode[];

/** The pack for a country. An unknown code is a type error, and throws if it gets past the types. */
export function getJurisdiction(code: CountryCode): Jurisdiction {
  if (!Object.hasOwn(packs, code)) throw new RangeError('Unknown country code.');
  return packs[code];
}
