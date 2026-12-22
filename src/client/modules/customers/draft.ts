// The customer form as typed text (SPEC-customers §3, §10), and the body it sends. It's checked with
// the server's own schema, so a field shows what's wrong before anything is sent.
import type { Country } from '../../../shared/customers/countries.ts';
import {
  canHaveVatId,
  customerBody,
  maxTagLength,
  maxTags,
  tagKey,
  type Customer,
  type CustomerInput,
  type CustomerKind,
} from '../../../shared/customers/customer.ts';
import { fieldCodesOf, type FieldCodes } from '../../lib/field-codes.ts';

export interface CustomerDraft {
  kind: CustomerKind;
  name: string;
  contactPerson: string;
  email: string;
  phone: string;
  street: string;
  street2: string;
  postalCode: string;
  city: string;
  country: Country;
  vatId: string;
  tags: readonly string[];
  /** Typed in the tag field, but not a tag yet. */
  typedTag: string;
}

export function draftOf(customer: CustomerInput | Customer): CustomerDraft {
  return {
    kind: customer.kind,
    name: customer.name,
    contactPerson: customer.contactPerson ?? '',
    email: customer.email ?? '',
    phone: customer.phone ?? '',
    street: customer.street ?? '',
    street2: customer.street2 ?? '',
    postalCode: customer.postalCode ?? '',
    city: customer.city ?? '',
    country: customer.country,
    vatId: customer.vatId ?? '',
    tags: customer.tags,
    typedTag: '',
  };
}

export function sameDraft(a: CustomerDraft, b: CustomerDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * What saving would remove, so the form can say so first (§3): a person has no contact person or
 * VAT ID, and only a country in the EU has VAT IDs.
 */
export function losesOnSave(draft: CustomerDraft): 'person' | 'country' | undefined {
  const vatId = draft.vatId.trim() !== '';
  if (draft.kind === 'person') {
    return vatId || draft.contactPerson.trim() !== '' ? 'person' : undefined;
  }
  return vatId && !canHaveVatId(draft) ? 'country' : undefined;
}

export type TagProblem = 'tagLength' | 'tagCount';

/**
 * Adds what was typed or pasted, at commas, Arabic ones too. A tag the customer already has isn't
 * added twice, whatever its capitals. With a problem, nothing is added.
 */
export function addTags(
  tags: readonly string[],
  typed: string,
): { tags: readonly string[]; problem?: TagProblem } {
  const byKey = new Map(tags.map((tag) => [tagKey(tag), tag]));
  for (const part of typed.split(/[,،]/)) {
    const tag = part.normalize('NFC').trim().replace(/\s+/g, ' ');
    if (tag === '') continue;
    if (tag.length > maxTagLength) return { tags, problem: 'tagLength' };
    if (!byKey.has(tagKey(tag))) byKey.set(tagKey(tag), tag);
  }
  if (byKey.size > maxTags) return { tags, problem: 'tagCount' };
  return { tags: [...byKey.values()] };
}

/** The body, without what the form doesn't show: a half-typed VAT ID can't stop a person's save. */
export function bodyOf(draft: CustomerDraft): CustomerInput {
  return {
    kind: draft.kind,
    name: draft.name,
    contactPerson: draft.kind === 'company' ? draft.contactPerson : null,
    email: draft.email,
    phone: draft.phone,
    street: draft.street,
    street2: draft.street2,
    postalCode: draft.postalCode,
    city: draft.city,
    country: draft.country,
    vatId: canHaveVatId(draft) ? draft.vatId : null,
    tags: [...draft.tags],
  };
}

/** Checks the form as the server will: the field codes, or none when it's fine. */
export function checkCustomer(draft: CustomerDraft): FieldCodes | undefined {
  const result = customerBody.safeParse(bodyOf(draft));
  return result.success ? undefined : fieldCodesOf(result.error);
}
