// How the customer pages write countries, addresses and phone links.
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

/**
 * A `tel:` link for a number as it was typed. "(0)" in an international number is only dialled
 * inside the country, so it's left out: +46 (0)70… becomes +4670….
 */
export function telOf(phone: string): string {
  const international = phone.trim().startsWith('+');
  const digits = (international ? phone.replace(/\(\s*0\s*\)/, '') : phone).replace(/\D/g, '');
  return `tel:${international ? '+' : ''}${digits}`;
}
