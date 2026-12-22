import { describe, expect, it } from 'vitest';
import { emptyCustomer, maxTags } from '../../../shared/customers/customer.ts';
import {
  addTags,
  bodyOf,
  checkCustomer,
  draftOf,
  losesOnSave,
  sameDraft,
  type CustomerDraft,
} from './draft.ts';

const company: CustomerDraft = {
  ...draftOf(emptyCustomer('DK')),
  kind: 'company',
  name: 'Öresund Bygg ApS',
  contactPerson: 'Mette Holm',
  vatId: 'DK12345678',
};

describe('the customer form', () => {
  it('starts empty in the company’s own country, and needs only a name', () => {
    const empty = draftOf(emptyCustomer('SE'));
    expect(empty).toMatchObject({ kind: 'person', country: 'SE', email: '', tags: [] });
    expect(checkCustomer(empty)).toEqual({ name: 'too_small' });
    expect(checkCustomer({ ...empty, name: 'Anna Berg' })).toBeUndefined();
  });

  it('knows whether anything changed, a half-typed tag too', () => {
    expect(sameDraft(company, { ...company })).toBe(true);
    expect(sameDraft(company, { ...company, city: 'Odense' })).toBe(false);
    expect(sameDraft(company, { ...company, tags: ['VIP'] })).toBe(false);
    expect(sameDraft(company, { ...company, typedTag: 'V' })).toBe(false);
  });

  it('says what’s wrong with each field, before anything is sent', () => {
    expect(
      checkCustomer({
        ...company,
        email: 'nope',
        phone: 'call me',
        country: 'SE',
        postalCode: '1',
        vatId: 'DK1',
      }),
    ).toEqual({
      email: 'invalid_format',
      phone: 'format',
      postalCode: 'format',
      vatId: 'format',
    });
  });

  it('leaves out what a person or a country outside the EU doesn’t have', () => {
    expect(bodyOf(company)).toMatchObject({ contactPerson: 'Mette Holm', vatId: 'DK12345678' });
    // Even something that would be refused: the form no longer shows that field.
    const person: CustomerDraft = { ...company, kind: 'person', vatId: 'half a numb' };
    expect(bodyOf(person)).toMatchObject({ contactPerson: null, vatId: null });
    expect(checkCustomer(person)).toBeUndefined();
    expect(bodyOf({ ...company, country: 'NO' })).toMatchObject({ vatId: null });
  });

  it('warns before saving removes something', () => {
    expect(losesOnSave(company)).toBeUndefined();
    expect(losesOnSave({ ...company, kind: 'person' })).toBe('person');
    expect(losesOnSave({ ...company, kind: 'person', vatId: '' })).toBe('person');
    expect(losesOnSave({ ...company, kind: 'person', vatId: ' ', contactPerson: '' })).toBe(
      undefined,
    );
    expect(losesOnSave({ ...company, country: 'NO' })).toBe('country');
    expect(losesOnSave({ ...company, country: 'NO', vatId: '' })).toBeUndefined();
  });
});

describe('adding tags', () => {
  it('takes one or several, at commas, and tidies them', () => {
    expect(addTags(['VIP'], '  Kafé   och  bar ')).toEqual({ tags: ['VIP', 'Kafé och bar'] });
    expect(addTags([], 'Bygg, VIP،Utland,,')).toEqual({ tags: ['Bygg', 'VIP', 'Utland'] });
    expect(addTags(['VIP'], ' , ')).toEqual({ tags: ['VIP'] });
  });

  it('never adds the same tag twice, whatever its capitals', () => {
    expect(addTags(['VIP'], 'vip')).toEqual({ tags: ['VIP'] });
    expect(addTags(['far'], 'får')).toEqual({ tags: ['far', 'får'] });
  });

  it('refuses a tag that’s too long, and one too many, and changes nothing', () => {
    expect(addTags(['VIP'], 'x'.repeat(31))).toEqual({ tags: ['VIP'], problem: 'tagLength' });
    const full = Array.from({ length: maxTags }, (_, i) => `tag ${i}`);
    expect(addTags(full, 'one more')).toEqual({ tags: full, problem: 'tagCount' });
    expect(addTags(full, 'TAG 3')).toEqual({ tags: full });
  });
});
