// What the invoice form adds (SPEC-sales §5). The customer, lines and texts are tested with the
// quote's (quote-draft.test.ts), because it's the same code.
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import type { Invoice } from '../../../shared/sales/invoice.ts';
import { contextOf, newLine, type LineDraft } from './document-draft.ts';
import {
  checkInvoice,
  emptyInvoice,
  invoiceDraftOf,
  previewInvoice,
  withSupplyFrom,
  type InvoiceDraft,
} from './invoice-draft.ts';

const today = '2026-12-24' as IsoDate;
const basis = {
  smallBusinessExempt: false,
  today,
  paymentTermsDays: 30,
  missing: { quotes: [], invoices: [] },
};
const swedish = contextOf(basis, 'SE', 'sv');
const german = contextOf(basis, 'DE', 'de');

const customer = { id: '0b1c2d3e-4f50-4617-8293-000000000001', name: 'Café Ost', archived: false };
const line = (key: string, over: Partial<LineDraft> = {}): LineDraft => ({
  ...newLine(key),
  description: `Line ${key}`,
  unitPrice: '100',
  ...over,
});
const draft = (over: Partial<InvoiceDraft> = {}): InvoiceDraft => ({
  ...emptyInvoice(swedish, 30),
  customer,
  lines: [line('a')],
  supplyFrom: '2026-12-01',
  supplyTo: '2026-12-18',
  ...over,
});
const wrongIn = (over: Partial<InvoiceDraft>) => {
  const checked = checkInvoice(draft(over), swedish);
  return checked.ok ? {} : checked.errors;
};

describe('a new invoice (§5)', () => {
  it('starts with the company’s own payment terms and no day of supply', () => {
    expect(emptyInvoice(german, 14)).toMatchObject({
      supplyFrom: '',
      supplyTo: '',
      paymentTermsDays: '14',
      language: 'de',
    });
  });

  it('can be saved with nothing in it yet', () => {
    expect(checkInvoice(emptyInvoice(swedish, 30), swedish)).toMatchObject({
      ok: true,
      body: { customerId: null, lines: [], supplyFrom: null, supplyTo: null, paymentTermsDays: 30 },
    });
  });
});

describe('the days it was delivered or done', () => {
  it('are sent as they’re chosen', () => {
    expect(checkInvoice(draft(), swedish)).toMatchObject({
      ok: true,
      body: { supplyFrom: '2026-12-01', supplyTo: '2026-12-18' },
    });
  });

  it('can’t end before they start', () => {
    expect(wrongIn({ supplyTo: '2026-11-30' })).toEqual({ supplyTo: 'order' });
    expect(wrongIn({ supplyTo: '2026-12-01' })).toEqual({});
  });

  it('are in a year from 2000 to 2099', () => {
    expect(wrongIn({ supplyFrom: '1999-12-31' })).toMatchObject({ supplyFrom: 'range' });
    expect(wrongIn({ supplyTo: '2100-01-01' })).toMatchObject({ supplyTo: 'range' });
  });

  it('are one day until the last one gets a day of its own', () => {
    const none = { supplyFrom: '', supplyTo: '' };
    const one = withSupplyFrom(none, '2026-12-01');
    expect(one).toEqual({ supplyFrom: '2026-12-01', supplyTo: '2026-12-01' });
    expect(withSupplyFrom(one, '2026-12-02').supplyTo).toBe('2026-12-02');
    expect(withSupplyFrom({ ...one, supplyTo: '2026-12-18' }, '2026-12-03')).toEqual({
      supplyFrom: '2026-12-03',
      supplyTo: '2026-12-18',
    });
  });
});

describe('the days to pay', () => {
  it('are a whole number up to 120', () => {
    expect(wrongIn({ paymentTermsDays: ' 0 ' })).toEqual({});
    expect(wrongIn({ paymentTermsDays: '120' })).toEqual({});
    expect(wrongIn({ paymentTermsDays: '121' })).toEqual({ paymentTermsDays: 'too_big' });
    for (const typed of ['', 'thirty', '-1', '14,5', '99999']) {
      expect(wrongIn({ paymentTermsDays: typed })).toEqual({ paymentTermsDays: 'number' });
    }
  });
});

describe('the live totals', () => {
  // Swedish food: 12% to the end of March 2026, and 6% from April (SPEC-jurisdiction §4).
  const food = [line('a', { vatRate: 'food' })];

  it('use the rates of the last day of supply', () => {
    const before = previewInvoice(
      draft({ lines: food, supplyFrom: '2026-03-01', supplyTo: '2026-03-31' }),
      swedish,
    );
    expect(before.totals).toMatchObject({ vat: 1200 });
    expect(before.vat.on).toBe('2026-03-31');
    expect(previewInvoice(draft({ lines: food }), swedish).totals).toMatchObject({ vat: 600 });
  });

  it('use today’s until there is one, while its year is being typed, and before any are known', () => {
    for (const supplyTo of ['', '0002-12-18', '0202-12-18', '2001-12-18']) {
      const { vat, totals } = previewInvoice(draft({ lines: food, supplyTo }), swedish);
      expect(vat.on).toBe(today);
      expect(totals).toMatchObject({ vat: 600 });
    }
  });

  it('list what’s still missing, and never the customer’s address', () => {
    expect(previewInvoice(draft(), swedish).gaps).toEqual([]);
    expect(previewInvoice(emptyInvoice(swedish, 30), swedish).gaps).toEqual([
      'customer',
      'supply',
      'lines',
    ]);
    expect(previewInvoice(draft({ supplyTo: '2026-12-25' }), swedish).gaps).toEqual([
      'supplyAhead',
    ]);
  });

  it('count a day whose year is still being typed as missing', () => {
    const typing = draft({ supplyFrom: '0002-12-01', supplyTo: '0002-12-01' });
    expect(previewInvoice(typing, swedish).gaps).toEqual(['supply']);
    const longAgo = draft({ supplyFrom: '2001-12-01', supplyTo: '2001-12-01' });
    expect(previewInvoice(longAgo, swedish).gaps).toEqual(['supplyTooEarly']);
  });

  it('say from which day a rate within the period is another', () => {
    const across = draft({ lines: food, supplyFrom: '2026-03-15', supplyTo: '2026-04-15' });
    expect(previewInvoice(across, swedish)).toMatchObject({
      gaps: ['rateChanged'],
      rateChangesOn: '2026-04-01',
    });
    expect(previewInvoice(draft({ lines: food }), swedish).rateChangesOn).toBeNull();
  });
});

describe('an existing draft', () => {
  it('comes back as it was saved', () => {
    const saved = {
      customer,
      lines: [],
      supplyFrom: null,
      supplyTo: null,
      paymentTermsDays: 0,
      reference: 'Villa 12',
      text: null,
      language: 'de',
    } as unknown as Invoice;
    expect(invoiceDraftOf(saved, 'sv')).toMatchObject({
      customer,
      supplyFrom: '',
      supplyTo: '',
      paymentTermsDays: '0',
      reference: 'Villa 12',
      text: '',
      language: 'de',
    });
  });
});
