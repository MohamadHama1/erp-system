// The countries the customer form lists. How one is written is in shared/customers/address.ts.
import { countries, type Country } from '../../../shared/customers/countries.ts';

/** Every country, in the reader's own alphabetical order. */
export function countryOptions(language: string): { value: Country; label: string }[] {
  const names = new Intl.DisplayNames([language], { type: 'region' });
  const { compare } = new Intl.Collator(language);
  return countries
    .map((value) => ({ value, label: names.of(value) ?? value }))
    .sort((a, b) => compare(a.label, b.label));
}
