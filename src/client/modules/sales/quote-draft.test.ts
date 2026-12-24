// The quote form, and with it everything it shares with the invoice's (document-draft.ts).
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { maxLines } from '../../../shared/sales/lines.ts';
import type { Quote } from '../../../shared/sales/quote.ts';
import { contextOf, isBlank, moved, newLine, sameDraft, type LineDraft } from './document-draft.ts';
import {
  checkQuote,
  emptyQuote,
  previewQuote,
  quoteDraftOf,
  type QuoteDraft,
} from './quote-draft.ts';

const today = '2027-01-13' as IsoDate;
const basis = {
  smallBusinessExempt: false,
  today,
  paymentTermsDays: 30,
  missing: { quotes: [], invoices: [] },
};
const swedish = contextOf(basis, 'SE', 'sv');
const german = contextOf(basis, 'DE', 'de');
const exempt = contextOf({ ...basis, smallBusinessExempt: true }, 'DE', 'de');

const customer = { id: '0b1c2d3e-4f50-4617-8293-000000000001', name: 'Café Ost', archived: false };
const line = (key: string, over: Partial<LineDraft> = {}): LineDraft => ({
  ...newLine(key),
  description: `Line ${key}`,
  unitPrice: '100',
  ...over,
});
const draft = (over: Partial<QuoteDraft> = {}): QuoteDraft => ({
  ...emptyQuote(swedish),
  customer,
  lines: [line('a')],
  ...over,
});
const wrongIn = (over: Partial<QuoteDraft>, context = swedish) => {
  const checked = checkQuote(draft(over), context);
  return checked.ok ? {} : checked.errors;
};

describe('a new quote (§3)', () => {
  it('starts with an empty line, 30 days, and the country’s language', () => {
    expect(emptyQuote(swedish)).toMatchObject({ validUntil: '2027-02-12', language: 'sv' });
    expect(emptyQuote(german)).toMatchObject({ language: 'de' });
    expect(emptyQuote(german).lines).toEqual([newLine('0')]);
  });

  it('can be saved with nothing in it yet, without its empty line', () => {
    const checked = checkQuote(emptyQuote(swedish), swedish);
    expect(checked).toMatchObject({ ok: true, body: { customerId: null, lines: [] } });
  });
});

describe('what’s sent (§4, INP-4)', () => {
  it('reads numbers as they’re typed in the reader’s language', () => {
    const lines = [
      line('a', { quantity: '7,5', unit: 'hour', unitPrice: '1 249,50' }),
      line('b', { quantity: '2', unitPrice: '−50' }),
    ];
    const checked = checkQuote(draft({ lines }), swedish);
    expect(checked).toMatchObject({
      ok: true,
      body: {
        customerId: customer.id,
        lines: [
          { quantity: 7500, unit: 'hour', unitPrice: 124_950, vatRate: 'standard' },
          { quantity: 2000, unitPrice: -5000 },
        ],
      },
    });
    // The customer's ID and nothing else of them, and no totals.
    expect(JSON.stringify(checked)).not.toContain(customer.name);
    expect(JSON.stringify(checked)).not.toMatch(/total|net|key/);
  });

  it('has no VAT rate for a company that’s exempt, whatever the line had', () => {
    const lines = [line('a', { vatRate: 'exempt' })];
    expect(checkQuote(draft({ lines }), exempt)).toMatchObject({
      ok: true,
      body: { lines: [{ vatRate: null }] },
    });
  });
});

describe('what’s wrong with the fields', () => {
  it('is named by the line and the field', () => {
    const lines = [
      line('a', { quantity: '0' }),
      line('blank', { description: ' ', unitPrice: '' }),
      line('b', { description: ' ', quantity: 'two', unitPrice: '12,345' }),
      line('c', { unitPrice: ' ' }),
      line('d', { vatRate: 'exempt', exemptReason: ' ' }),
    ];
    expect(wrongIn({ lines })).toEqual({
      'a.quantity': 'number',
      'b.description': 'too_small',
      'b.quantity': 'number',
      'b.unitPrice': 'number',
      'c.unitPrice': 'missing',
      'd.exemptReason': 'missing',
    });
  });

  it('includes the limits, one step past each', () => {
    expect(wrongIn({ lines: [line('a', { quantity: '99999,999' })] })).toEqual({});
    expect(wrongIn({ lines: [line('a', { quantity: '100000' })] })).toEqual({
      'a.quantity': 'number',
    });
    expect(wrongIn({ lines: [line('a', { unitPrice: '9999999,99' })] })).toEqual({});
    expect(wrongIn({ lines: [line('a', { unitPrice: '10000000' })] })).toEqual({
      'a.unitPrice': 'number',
    });
    expect(wrongIn({ lines: [line('a', { description: 'x'.repeat(501) })] })).toEqual({
      'a.description': 'too_big',
    });
    expect(wrongIn({ text: 'x'.repeat(2001), validUntil: '2100-01-01' })).toMatchObject({
      text: 'too_big',
      validUntil: expect.any(String) as string,
    });
    const many = Array.from({ length: maxLines + 1 }, (_, index) => line(String(index)));
    expect(wrongIn({ lines: many })).toEqual({ lines: 'too_big' });
  });

  it('includes a customer who was typed but not chosen', () => {
    expect(wrongIn({ customer: null, typedCustomer: 'Café' })).toEqual({ customerId: 'typed' });
    expect(wrongIn({ customer: null, typedCustomer: ' ' })).toEqual({});
  });
});

describe('the live totals', () => {
  it('match the worked example in §4', () => {
    const lines = [
      line('a', { quantity: '7,5', unit: 'hour', unitPrice: '850' }),
      line('b', { quantity: '1', unitPrice: '1249' }),
      line('c', { quantity: '3', unitPrice: '145,50', vatRate: 'reduced' }),
    ];
    const { totals, nets, gaps } = previewQuote(draft({ lines }), swedish);
    expect(totals).toMatchObject({ net: 806_050, vat: 195_838, total: 1_001_888 });
    expect([...nets]).toEqual([
      ['a', 637_500],
      ['b', 124_900],
      ['c', 43_650],
    ]);
    expect(gaps).toEqual([]);
  });

  it('leave out a line whose numbers can’t be read yet', () => {
    const lines = [line('a'), line('b', { unitPrice: '12,' }), line('c', { quantity: 'x' })];
    const { totals, nets } = previewQuote(draft({ lines }), swedish);
    expect(totals?.net).toBe(11_200);
    expect([...nets.keys()]).toEqual(['a', 'b']);
  });

  it('show no amount when it comes to more than a quote can hold', () => {
    const lines = Array.from({ length: 2 }, (_, index) =>
      line(String(index), { quantity: '99999', unitPrice: '9999999' }),
    );
    const { totals, nets, gaps } = previewQuote(draft({ lines }), swedish);
    expect(totals).toBeUndefined();
    expect(nets.size).toBe(0);
    expect(gaps).toEqual(['total']);
  });

  it('list what’s still missing', () => {
    expect(previewQuote(emptyQuote(swedish), swedish).gaps).toEqual(['customer', 'lines']);
    const late = draft({ validUntil: '2027-01-12', customer: { ...customer, archived: true } });
    expect(previewQuote(late, swedish).gaps).toEqual(['customerArchived', 'validUntilPast']);
    expect(previewQuote(draft({ validUntil: '' }), swedish).gaps).toEqual(['validUntil']);
  });
});

describe('editing the lines', () => {
  const lines = [line('a'), line('b'), line('c')];
  const keys = (all: readonly LineDraft[]) => all.map((one) => one.key).join('');

  it('moves one up or down, and never past an end', () => {
    expect(keys(moved(lines, 'b', -1))).toBe('bac');
    expect(keys(moved(lines, 'b', 1))).toBe('acb');
    expect(moved(lines, 'a', -1)).toBe(lines);
    expect(moved(lines, 'c', 1)).toBe(lines);
    expect(moved(lines, 'gone', 1)).toBe(lines);
  });

  it('knows a line nobody has written in', () => {
    expect(isBlank(newLine('x'))).toBe(true);
    expect(isBlank({ ...newLine('x'), quantity: '4', unit: 'hour' })).toBe(true);
    expect(isBlank({ ...newLine('x'), unitPrice: '1' })).toBe(false);
  });

  it('counts as a change only when it would save something else', () => {
    const before = draft({ lines });
    expect(sameDraft(before, draft({ lines: [...lines, newLine('new')] }))).toBe(true);
    const renamed = { ...customer, name: 'Café Ost AB' };
    expect(sameDraft(before, draft({ lines, customer: renamed }))).toBe(true);
    expect(sameDraft(before, draft({ lines: moved(lines, 'a', 1) }))).toBe(false);
    expect(sameDraft(before, draft({ lines, reference: 'x' }))).toBe(false);
    expect(sameDraft(before, draft({ lines, customer: null }))).toBe(false);
  });
});

describe('an existing draft', () => {
  it('comes back as it was saved', () => {
    const details = {
      customer,
      lines: [
        {
          description: 'Bygga trapp',
          quantity: 7500,
          unit: 'hour',
          unitPrice: 124_950,
          vatRate: 'standard',
          exemptReason: null,
          basisPoints: 2500,
          net: 937_125,
        },
      ],
      validUntil: '2027-02-12',
      reference: null,
      text: 'Tack!',
      language: 'sv',
    } as unknown as Quote;
    const typed = quoteDraftOf(details, 'sv');
    expect(typed.lines).toEqual([
      {
        key: '0',
        description: 'Bygga trapp',
        quantity: '7,5',
        unit: 'hour',
        unitPrice: '1249,50',
        vatRate: 'standard',
        exemptReason: '',
      },
    ]);
    expect(checkQuote(typed, swedish)).toMatchObject({
      ok: true,
      body: {
        customerId: customer.id,
        lines: [{ quantity: 7500, unitPrice: 124_950 }],
        text: 'Tack!',
      },
    });
  });
});
