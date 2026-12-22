// How the customer pages write countries and addresses.
import { countries, type Country } from '../../../shared/customers/countries.ts';
import type { Customer } from '../../../shared/customers/customer.ts';

/** The country's name in the reader's language, from the browser's own list (§3). */
export function countryName(code: string, language: string): string {
  return new Intl.DisplayNames([language], { type: 'region' }).of(code) ?? code;
}

/** Every country, in the reader's own alphabetical order. */
export function countryOptions(language: string): { value: Country; label: string }[] {
  const names = new Intl.DisplayNames([language], { type: 'region' });
  const { compare } = new Intl.Collator(language);
  return countries
    .map((value) => ({ value, label: names.of(value) ?? value }))
    .sort((a, b) => compare(a.label, b.label));
}

/** The address's lines that are filled in, as on an envelope, without the country. */
export function addressLines(
  customer: Pick<Customer, 'street' | 'street2' | 'postalCode' | 'city'>,
): string[] {
  const place = [customer.postalCode, customer.city].filter((part) => part !== null).join(' ');
  return [customer.street, customer.street2, place].filter(
    (line): line is string => line !== null && line !== '',
  );
}
