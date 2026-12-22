// The customer's schemas (SPEC-customers §3, §4). Everyone here is made up.
import { describe, expect, it } from 'vitest';
import { countries } from './countries.ts';
import {
  customerBody,
  customerSaveBody,
  customerSearchBody,
  customerStatusBody,
  emptyCustomer,
  tagKey,
  type CustomerInput,
} from './customer.ts';

const company: CustomerInput = {
  ...emptyCustomer('SE'),
  kind: 'company',
  name: 'Öresund Bygg ApS',
  contactPerson: 'Mette Holm',
  email: 'mette@oresund-bygg.example',
  phone: '+45 32 12 34 56',
  street: 'Havnegade 4',
  postalCode: '1058',
  city: 'København',
  country: 'DK',
  vatId: 'dk 12 34 56 78',
  tags: ['VIP'],
};

const issues = (value: unknown, schema: typeof customerBody = customerBody) =>
  Object.fromEntries(
    (schema.safeParse(value).error?.issues ?? []).map((issue) => [
      issue.path.join('.'),
      issue.code === 'custom' ? issue.message : issue.code,
    ]),
  );

describe('a customer', () => {
  it('needs only a kind, a name and a country', () => {
    const parsed = customerBody.parse({ ...emptyCustomer('DE'), name: ' Anna Berg ' });
    expect(parsed).toEqual({
      kind: 'person',
      name: 'Anna Berg',
      contactPerson: null,
      email: null,
      phone: null,
      street: null,
      street2: null,
      postalCode: null,
      city: null,
      country: 'DE',
      vatId: null,
      tags: [],
    });
    expect(issues({ ...emptyCustomer('DE') })).toEqual({ name: 'too_small' });
  });

  it('is saved with its VAT ID in the standard form', () => {
    expect(customerBody.parse(company)).toEqual({ ...company, vatId: 'DK12345678' });
  });

  it.each([
    ['name', 'x'.repeat(101), 'too_big'],
    ['contactPerson', 'x'.repeat(101), 'too_big'],
    ['email', 'not an address', 'invalid_format'],
    // eslint-disable-next-line no-script-url -- the address a mailto: link must never carry
    ['email', 'javascript:alert(1)', 'invalid_format'],
    ['email', `${'x'.repeat(250)}@example.com`, 'too_big'],
    ['phone', '1234', 'format'],
    ['phone', '+()-/', 'format'],
    ['phone', 'call me on 123', 'format'],
    ['phone', '1'.repeat(31), 'too_big'],
    ['street', 'x'.repeat(101), 'too_big'],
    ['street2', 'x'.repeat(101), 'too_big'],
    ['city', 'x'.repeat(61), 'too_big'],
    ['postalCode', 'x'.repeat(13), 'too_big'],
    ['country', 'XX', 'invalid_value'],
    ['country', 'dk', 'invalid_value'],
    ['kind', 'supplier', 'invalid_value'],
    ['vatId', 'DK1234', 'format'],
    ['tags', Array.from({ length: 21 }, (_, n) => `tag ${n}`), 'too_big'],
  ])('refuses %s %j', (field, value, code) => {
    expect(issues({ ...company, [field]: value })).toEqual({ [field]: code });
  });

  it('refuses a missing field, an unknown one and a line break in the name', () => {
    const { phone, ...withoutPhone } = company;
    void phone;
    expect(issues(withoutPhone)).toEqual({ phone: 'invalid_type' });
    expect(issues({ ...company, personnummer: '850100-1237' })).toEqual({
      '': 'unrecognized_keys',
    });
    expect(issues({ ...company, name: 'Two\nlines' })).toHaveProperty('name');
  });

  it('checks a postal code by the country’s own rules in Sweden and Germany', () => {
    const at = (country: string, postalCode: string) => ({ ...company, country, postalCode });
    expect(customerBody.parse(at('SE', '21145')).postalCode).toBe('211 45');
    expect(customerBody.parse(at('DE', '20 095')).postalCode).toBe('20095');
    expect(issues(at('SE', '1058'))).toEqual({ postalCode: 'format' });
    expect(issues(at('DE', 'SW1A 1AA'))).toEqual({ postalCode: 'format' });
    expect(customerBody.parse({ ...at('GB', 'SW1A 1AA'), vatId: null }).postalCode).toBe(
      'SW1A 1AA',
    );
  });

  it('shows a wrong postal code together with the other mistakes', () => {
    const wrong = { ...company, name: '', country: 'SE', postalCode: '1', vatId: 'DK1' };
    expect(issues(wrong)).toEqual({ name: 'too_small', postalCode: 'format', vatId: 'format' });
  });

  it('has a contact person and a VAT ID only as a company', () => {
    expect(customerBody.parse({ ...company, kind: 'person' })).toMatchObject({
      kind: 'person',
      contactPerson: null,
      vatId: null,
    });
  });

  it('has a VAT ID only where the EU gives them out', () => {
    expect(customerBody.parse({ ...company, country: 'NO' }).vatId).toBeNull();
    expect(customerBody.parse({ ...company, country: 'GB', vatId: 'XI123456789' }).vatId).toBe(
      'XI123456789',
    );
    // A company can be registered for VAT in another country than its address.
    expect(customerBody.parse({ ...company, country: 'SE', postalCode: '21145' }).vatId).toBe(
      'DK12345678',
    );
  });

  it('stores accents one way, however they were typed', () => {
    const typed = 'Müller'.normalize('NFD');
    expect(typed).toHaveLength(7);
    expect(customerBody.parse({ ...company, name: typed }).name).toHaveLength(6);
  });

  it('writes a pasted phone number with ordinary spaces', () => {
    expect(customerBody.parse({ ...company, phone: '+46\u00a070  174 06 05' }).phone).toBe(
      '+46 70 174 06 05',
    );
  });
});

describe('tags', () => {
  const tagsOf = (tags: string[]) => customerBody.parse({ ...company, tags }).tags;

  it('are 1 to 30 characters of plain text', () => {
    expect(tagsOf(['  Newsletter  ', 'två   ord'])).toEqual(['Newsletter', 'två ord']);
    expect(issues({ ...company, tags: ['ok', ''] })).toEqual({ 'tags.1': 'too_small' });
    expect(issues({ ...company, tags: ['x'.repeat(31)] })).toEqual({ 'tags.0': 'too_big' });
  });

  it('count once whatever the capitals, with the first spelling', () => {
    expect(tagsOf(['VIP', 'vip', 'Vip', 'other'])).toEqual(['VIP', 'other']);
  });

  it('differ by their accents: får (sheep) isn’t far (father)', () => {
    expect(tagsOf(['får', 'far'])).toEqual(['får', 'far']);
    expect(tagKey('FÅR')).toBe(tagKey('får'));
    expect(tagKey('Å'.normalize('NFD'))).toBe(tagKey('å'));
  });

  it('have keys that always fit their column', () => {
    // İ is the letter whose small form is longest: two characters.
    expect(tagKey('İ'.repeat(30)).length).toBeLessThanOrEqual(90);
  });
});

describe('a save', () => {
  it('says which version it started from', () => {
    const save = { ...company, updatedAt: '2026-12-22T09:00:00.000Z' };
    expect(customerSaveBody.parse(save)).toMatchObject({
      name: 'Öresund Bygg ApS',
      updatedAt: '2026-12-22T09:00:00.000Z',
    });
    expect(customerSaveBody.safeParse(company).success).toBe(false);
    expect(customerSaveBody.safeParse({ ...save, updatedAt: 'yesterday' }).success).toBe(false);
    expect(customerSaveBody.safeParse({ ...save, archivedAt: null }).success).toBe(false);
  });
});

describe('a status change', () => {
  it('is active or archived, and nothing else', () => {
    expect(customerStatusBody.safeParse({ status: 'archived' }).success).toBe(true);
    expect(customerStatusBody.safeParse({ status: 'deleted' }).success).toBe(false);
  });
});

describe('a search', () => {
  const search = {
    search: '',
    tag: null,
    kind: null,
    archived: false,
    sort: 'name',
    direction: 'asc',
    language: 'sv',
    page: 1,
  };

  it('takes the fixed sortings, filters and pages only', () => {
    expect(customerSearchBody.safeParse(search).success).toBe(true);
    for (const wrong of [
      { sort: 'vat_id' },
      { sort: 'name; DROP TABLE customers' },
      { direction: 'sideways' },
      { language: 'fr' },
      { page: 0 },
      { page: 1.5 },
      { page: 10_001 },
      { search: 'x'.repeat(101) },
      { kind: 'supplier' },
      { archived: 'yes' },
      { limit: 10_000 },
    ]) {
      expect(
        customerSearchBody.safeParse({ ...search, ...wrong }).success,
        JSON.stringify(wrong),
      ).toBe(false);
    }
  });
});

describe('the countries', () => {
  it('are ISO 3166-1’s 249, each with a name in all four languages', () => {
    expect(new Set(countries).size).toBe(249);
    expect([...countries]).toEqual([...countries].sort());
    for (const language of ['en', 'sv', 'de', 'ar']) {
      const names = new Intl.DisplayNames([language], { type: 'region', fallback: 'none' });
      expect(countries.filter((code) => names.of(code) === undefined)).toEqual([]);
    }
  });
});
