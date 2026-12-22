// Customers (SPEC-customers §3, §4, §9), shared by the browser and the server so both check the
// same rules. The server has the final say (INP-1). Every postal code and VAT ID goes through
// `jurisdiction`, so nothing here knows a country's rules (CLAUDE.md).
import { z } from 'zod';
import { checked, optionalEmail, optionalText, requiredText } from '../fields.ts';
import { euVatExample, validateEuVatNumber } from '../jurisdiction/eu-vat.ts';
import { countryCodes, getJurisdiction } from '../jurisdiction/index.ts';
import type { CountryCode, Validation } from '../jurisdiction/types.ts';
import { countries, type Country } from './countries.ts';

export const customerKinds = ['person', 'company'] as const;
export type CustomerKind = (typeof customerKinds)[number];

/** Tags per customer, and characters per tag (§3). */
export const maxTags = 20;
export const maxTagLength = 30;

/**
 * What makes two tags the same: the text without its capitals, so "VIP" and "vip" are one tag (§4).
 * Accents still count: "får" (sheep) isn't "far" (father).
 */
export function tagKey(tag: string): string {
  return tag.normalize('NFC').toLowerCase();
}

const oneSpace = (value: string) => value.replace(/\s+/g, ' ');

const tag = requiredText(maxTagLength).transform(oneSpace);

/** Each tag once, with its first spelling. */
function uniqueTags(tags: string[]): string[] {
  const byKey = new Map<string, string>();
  for (const one of tags) {
    const key = tagKey(one);
    if (!byKey.has(key)) byKey.set(key, one);
  }
  return [...byKey.values()];
}

/** Digits, spaces and `+ ( ) - /`, with a digit somewhere. Kept as it was typed. */
const phonePattern = /^(?=.*\d)[\d +()/-]{5,30}$/;
const phone = optionalText(30)
  .transform((value) => (value === null ? null : oneSpace(value)))
  .refine((value) => value === null || phonePattern.test(value), 'format');

const hasPack = (country: string): country is CountryCode =>
  (countryCodes as readonly string[]).includes(country);

/** A postal code by the country's own rule where `jurisdiction` has one, else as it was typed. */
function checkPostalCode(country: Country, postalCode: string): Validation {
  return hasPack(country)
    ? getJurisdiction(country).validators.postalCode(postalCode)
    : { ok: true, normalized: postalCode };
}

const fields = z
  .object({
    kind: z.enum(customerKinds),
    name: requiredText(100),
    contactPerson: optionalText(100),
    email: optionalEmail,
    phone,
    street: optionalText(100),
    street2: optionalText(100),
    postalCode: optionalText(12),
    city: optionalText(60),
    country: z.enum(countries),
    vatId: checked(validateEuVatNumber),
    tags: z.array(tag).max(maxTags),
  })
  .strict();

/** Whether a customer can have a VAT ID: a company, where the EU gives them out (§3, §5). */
export function canHaveVatId(customer: { kind: CustomerKind; country: string }): boolean {
  return customer.kind === 'company' && euVatExample(customer.country) !== undefined;
}

/** What belongs together: the postal code's country, a company's own fields, and each tag once. */
function whole<T extends z.ZodType<z.output<typeof fields>>>(schema: T) {
  return schema
    .refine(
      ({ country, postalCode }) => postalCode === null || checkPostalCode(country, postalCode).ok,
      {
        path: ['postalCode'],
        message: 'format',
        // Whatever else is wrong, so the form shows every mistake at once.
        when({ value }) {
          const { country, postalCode } = value as Partial<z.output<typeof fields>>;
          return typeof postalCode === 'string' && fields.shape.country.safeParse(country).success;
        },
      },
    )
    .transform((customer) => {
      const { country, postalCode } = customer;
      const checkedCode = postalCode === null ? null : checkPostalCode(country, postalCode);
      return {
        ...customer,
        contactPerson: customer.kind === 'company' ? customer.contactPerson : null,
        vatId: canHaveVatId(customer) ? customer.vatId : null,
        postalCode: checkedCode?.ok === true ? checkedCode.normalized : null,
        tags: uniqueTags(customer.tags),
      };
    });
}

/** A new customer (`POST …/customers`). Everything but the kind, name and country can be null. */
export const customerBody = whole(fields);
export type CustomerInput = z.input<typeof fields>;
export type CustomerDetails = z.output<typeof customerBody>;

/** A changed customer (`PUT …/customers/:id`), with the `updatedAt` the change started from. */
export const customerSaveBody = whole(fields.extend({ updatedAt: z.iso.datetime() }).strict());
export type CustomerSave = z.input<typeof customerSaveBody>;

/** An empty form, in the company's own country. */
export function emptyCustomer(country: Country): CustomerInput {
  return {
    kind: 'person',
    name: '',
    contactPerson: null,
    email: null,
    phone: null,
    street: null,
    street2: null,
    postalCode: null,
    city: null,
    country,
    vatId: null,
    tags: [],
  };
}

export const customerStatusBody = z.object({ status: z.enum(['active', 'archived']) }).strict();
export type CustomerStatus = z.output<typeof customerStatusBody>['status'];

/** One customer, by their ID, in the workspace from the URL. */
export const customerParams = z
  .object({ workspace: z.string().min(3).max(40), id: z.uuid() })
  .strict();

/** The list's page size (§4). */
export const customerPageSize = 50;
export const customerSorts = ['name', 'city', 'added'] as const;
export type CustomerSort = (typeof customerSorts)[number];
export const sortDirections = ['asc', 'desc'] as const;
export type SortDirection = (typeof sortDirections)[number];

/**
 * A page of the list (`POST …/customers/search`, §4). A search is a POST so that its text, which is
 * often a person's name, never ends up in a web address or an access log.
 */
export const customerSearchBody = z
  .object({
    search: z.string().normalize('NFC').trim().max(100),
    tag: tag.nullable(),
    kind: z.enum(customerKinds).nullable(),
    archived: z.boolean(),
    sort: z.enum(customerSorts),
    direction: z.enum(sortDirections),
    /** The reader's, for the order of names: å, ä and ö come last in Swedish. */
    language: z.enum(['en', 'sv', 'de', 'ar']),
    page: z.int().min(1).max(10_000),
  })
  .strict();
export type CustomerSearch = z.output<typeof customerSearchBody>;

/** One line of the list. */
export interface CustomerListItem {
  id: string;
  kind: CustomerKind;
  name: string;
  contactPerson: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  tags: string[];
}

export interface CustomerPage {
  items: CustomerListItem[];
  /** How many customers match, on all pages together. */
  total: number;
  page: number;
}

/** One of the company's tags, with how many active and archived customers have it. */
export interface CustomerTag {
  tag: string;
  active: number;
  archived: number;
}

/** `GET …/customers/tags`: the most used first. */
export interface CustomerTags {
  tags: CustomerTag[];
}

/** One customer, as their page shows them. */
export interface Customer extends Omit<CustomerDetails, 'vatId'> {
  id: string;
  /** Left out for someone without `customers:manage`: it can hold a personnummer (§9). */
  vatId?: string | null;
  /** ISO 8601; null while active. */
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
