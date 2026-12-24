// How addresses and countries are written, on the customer pages and on a document alike.
import type { Customer } from './customer.ts';

/** The country's name in a language, from the browser's or the server's own list (§3). */
export function countryName(code: string, language: string): string {
  return new Intl.DisplayNames([language], { type: 'region' }).of(code) ?? code;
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
