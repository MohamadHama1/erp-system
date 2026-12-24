// Invoices' shapes, statuses and gaps (SPEC-sales §5, §6, §10, T43): what the browser may send, when
// one is overdue, what's missing before it can be issued, and what somebody has to confirm.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { CountryCode, IsoDate } from '../jurisdiction/types.ts';
import {
  confirmationFor,
  invoiceBody,
  invoiceCancelBody,
  invoiceGaps,
  invoiceIssueBody,
  invoicePaymentBody,
  invoiceSaveBody,
  invoiceSearchBody,
  paymentDays,
  rateChangeIn,
  shownInvoiceStatus,
  type InvoiceDraft,
  type InvoiceInput,
  type InvoiceState,
} from './invoice.ts';
import type { LineInput } from './lines.ts';

const line: LineInput = {
  description: 'Consulting',
  quantity: 7500,
  unit: 'hour',
  unitPrice: 85_000,
  vatRate: 'standard',
  exemptReason: null,
};
const invoice: InvoiceInput = {
  customerId: randomUUID(),
  lines: [line],
  supplyFrom: '2027-01-04',
  supplyTo: '2027-01-08',
  paymentTermsDays: 30,
  reference: 'Order 7',
  text: null,
  language: 'sv',
};
const taken = (over: object) => invoiceBody.safeParse({ ...invoice, ...over }).success;

describe('a draft', () => {
  it('may be incomplete', () => {
    expect(taken({ customerId: null, lines: [], supplyFrom: null, supplyTo: null })).toBe(true);
    expect(taken({ supplyTo: null })).toBe(true);
  });

  it('was done on one day, or from one day to a later one', () => {
    expect(taken({ supplyFrom: '2027-01-08' })).toBe(true);
    const { error } = invoiceBody.safeParse({ ...invoice, supplyFrom: '2027-01-09' });
    expect(error?.issues.map(({ path, message }) => [path, message])).toEqual([
      [['supplyTo'], 'order'],
    ]);
  });

  it('is taken at each limit and refused one step past it', () => {
    for (const [field, last, past] of [
      ['paymentTermsDays', 0, -1],
      ['paymentTermsDays', 120, 121],
      ['reference', 'x'.repeat(100), 'x'.repeat(101)],
      ['text', 'x'.repeat(2000), 'x'.repeat(2001)],
      ['lines', Array.from({ length: 100 }, () => line), Array.from({ length: 101 }, () => line)],
    ] as const) {
      expect([field, taken({ [field]: last })]).toEqual([field, true]);
      expect([field, taken({ [field]: past })]).toEqual([field, false]);
    }
    expect(taken({ paymentTermsDays: 1.5 })).toBe(false);
    expect(taken({ paymentTermsDays: null })).toBe(false);
    expect(taken({ supplyFrom: '1999-12-31' })).toBe(false);
    expect(taken({ supplyTo: '2027-02-30' })).toBe(false);
  });

  it.each([
    'total',
    'vat',
    'number',
    'status',
    'issuedOn',
    'dueOn',
    'quoteId',
    'companyId',
    'validUntil',
    'foreignVatConfirmedBy',
  ])('refuses %s from the browser (INP-4)', (field) => {
    expect(taken({ [field]: 1 })).toBe(false);
  });

  it('needs the version it started from to be saved', () => {
    expect(invoiceSaveBody.safeParse(invoice).success).toBe(false);
    const updatedAt = '2027-01-13T09:00:00.000Z';
    expect(invoiceSaveBody.safeParse({ ...invoice, updatedAt }).success).toBe(true);
    expect(
      invoiceSaveBody.safeParse({ ...invoice, supplyTo: '2027-01-01', updatedAt }).success,
    ).toBe(false);
  });
});

describe('issuing', () => {
  it('takes only the version, the fingerprint and the confirmation the person saw', () => {
    const printed = 'a1'.repeat(32);
    const issue = { updatedAt: '2027-01-13T09:00:00.000Z', printed, confirmed: null };
    expect(invoiceIssueBody.safeParse(issue).success).toBe(true);
    expect(invoiceIssueBody.safeParse({ ...issue, confirmed: 'foreign-vat' }).success).toBe(true);
    expect(invoiceIssueBody.safeParse({ ...issue, confirmed: 'e-invoice' }).success).toBe(true);
    for (const over of [
      { confirmed: true },
      { issuedOn: '2027-01-01' },
      { total: 1_001_888 },
      { printed: `${printed}a` },
    ]) {
      expect(invoiceIssueBody.safeParse({ ...issue, ...over }).success).toBe(false);
    }
    expect(invoiceIssueBody.safeParse({ ...issue, confirmed: undefined }).success).toBe(false);
  });
});

describe('the list’s request', () => {
  it('takes each status the list shows', () => {
    const search = { search: '', status: null, customerId: null, year: null, page: 1 };
    for (const status of ['draft', 'open', 'overdue', null]) {
      expect(invoiceSearchBody.safeParse({ ...search, status }).success).toBe(true);
    }
    expect(invoiceSearchBody.safeParse({ ...search, status: 'sent' }).success).toBe(false);
  });
});

describe('the status shown (§6)', () => {
  const today = '2027-01-13' as IsoDate;

  const open = {
    issuedOn: '2027-01-01',
    dueOn: today,
    paidOn: null,
    cancelled: false,
    cancels: null,
  } as const;
  const shown = (over: Partial<InvoiceState>) => shownInvoiceStatus({ ...open, ...over }, today);

  it('is a draft until it’s issued, then open, and overdue from the day after it was due', () => {
    expect(shown({ issuedOn: null, dueOn: null })).toBe('draft');
    expect(shown({})).toBe('open');
    expect(shown({ dueOn: '2027-01-12' })).toBe('overdue');
  });

  it('is paid once it has a payment date, however late that was', () => {
    expect(shown({ paidOn: '2027-01-12' })).toBe('paid');
    expect(shown({ dueOn: '2027-01-02', paidOn: '2027-01-12' })).toBe('paid');
  });

  it('is cancelled once it has a cancellation, paid or not', () => {
    expect(shown({ cancelled: true })).toBe('cancelled');
    expect(shown({ cancelled: true, dueOn: '2027-01-02' })).toBe('cancelled');
    expect(shown({ cancelled: true, paidOn: '2027-01-12' })).toBe('cancelled');
  });

  it('is to be repaid while it cancels an invoice that was paid and nothing went back', () => {
    const cancellation = { dueOn: null, cancels: { paidOn: '2027-01-12' } } as const;
    expect(shown(cancellation)).toBe('to-repay');
    expect(shown({ ...cancellation, paidOn: '2027-01-13' })).toBe('cancellation');
    expect(shown({ dueOn: null, cancels: { paidOn: null } })).toBe('cancellation');
  });

  describe('and the days a payment can have', () => {
    const days = (over: Partial<Parameters<typeof paymentDays>[0]>) =>
      paymentDays({ ...open, supplyFrom: '2027-01-04', ...over }, today);

    it('are from the first day of supply to today, for the one paid late too', () => {
      expect(days({})).toEqual({ from: '2027-01-04', to: today });
      expect(days({ dueOn: '2027-01-02' })).toEqual({ from: '2027-01-04', to: today });
      expect(days({ paidOn: '2027-01-12' })).toEqual({ from: '2027-01-04', to: today });
    });

    it('are none for a draft and a cancelled invoice', () => {
      expect(days({ issuedOn: null, dueOn: null })).toBeNull();
      expect(days({ cancelled: true, paidOn: '2027-01-12' })).toBeNull();
    });

    it('are from the day it was paid for a cancellation, and none if it never was', () => {
      const cancellation = { dueOn: null, cancels: { paidOn: '2027-01-12' } } as const;
      expect(days(cancellation)).toEqual({ from: '2027-01-12', to: today });
      expect(days({ ...cancellation, paidOn: today })).toEqual({ from: '2027-01-12', to: today });
      expect(days({ dueOn: null, cancels: { paidOn: null } })).toBeNull();
    });
  });
});

describe('a payment and a cancellation', () => {
  const updatedAt = '2027-01-13T09:00:00.000Z';

  it('are a day or none, and the version they started from', () => {
    for (const paidOn of ['2027-01-13', null]) {
      expect(invoicePaymentBody.parse({ paidOn, updatedAt })).toEqual({ paidOn, updatedAt });
    }
    for (const body of [
      { updatedAt },
      { paidOn: '2027-01-13' },
      { paidOn: '13 January', updatedAt },
      { paidOn: '2027-02-30', updatedAt },
      { paidOn: '0207-01-13', updatedAt },
      { paidOn: '', updatedAt },
      { paidOn: '2027-01-13', updatedAt, paidBy: 'me' },
      { paidOn: '2027-01-13', updatedAt, amount: 100 },
    ]) {
      expect(invoicePaymentBody.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });

  it('take nothing the server works out itself', () => {
    expect(invoiceCancelBody.parse({ updatedAt })).toEqual({ updatedAt });
    for (const body of [{}, { updatedAt, total: -100 }, { updatedAt, number: 'F-1' }]) {
      expect(invoiceCancelBody.safeParse(body).success, JSON.stringify(body)).toBe(false);
    }
  });
});

describe('what’s missing before an invoice can be issued (§5)', () => {
  const today = '2027-01-13' as IsoDate;
  const ready: InvoiceDraft = {
    customer: { archived: false, street: 'Kajgatan 4', postalCode: '211 19', city: 'Malmö' },
    lines: [line],
    supplyFrom: '2027-01-04',
    supplyTo: '2027-01-08',
  };
  const context = { country: 'SE' as CountryCode, smallBusinessExempt: false, today };
  const gaps = (over: Partial<InvoiceDraft>, on: Partial<typeof context> = {}) =>
    invoiceGaps({ ...ready, ...over }, { ...context, ...on });

  it('is nothing for a complete one, done today or earlier', () => {
    expect(gaps({})).toEqual([]);
    expect(gaps({ supplyFrom: today, supplyTo: today })).toEqual([]);
  });

  it('is everything for an empty one, in the form’s order', () => {
    expect(gaps({ customer: null, lines: [], supplyFrom: null, supplyTo: null })).toEqual([
      'customer',
      'supply',
      'lines',
    ]);
    expect(gaps({ supplyTo: null })).toEqual(['supply']);
    expect(gaps({ supplyFrom: null })).toEqual(['supply']);
  });

  it('names each part of the buyer’s address on its own', () => {
    const customer = { archived: false, street: null, postalCode: null, city: null };
    expect(gaps({ customer })).toEqual(['customerStreet', 'customerPostalCode', 'customerCity']);
    expect(gaps({ customer: { ...customer, archived: true, street: 'A 1', city: 'B' } })).toEqual([
      'customerArchived',
      'customerPostalCode',
    ]);
  });

  it('is the day of supply when it hasn’t come yet, or no VAT rate is known for it', () => {
    expect(gaps({ supplyTo: '2027-01-14' })).toEqual(['supplyAhead']);
    // The Swedish rates start on 1 July 2023.
    expect(gaps({ supplyFrom: '2023-06-30', supplyTo: '2023-07-01' })).toEqual(['supplyTooEarly']);
    expect(gaps({ supplyFrom: '2023-07-01', supplyTo: '2023-07-01' })).toEqual([]);
    // Without VAT, there's no rate to know.
    expect(
      gaps({ supplyFrom: '2023-06-30', supplyTo: '2023-07-01' }, { smallBusinessExempt: true }),
    ).toEqual([]);
  });

  const food = { ...line, vatRate: 'food' as const };
  const across = { supplyFrom: '2026-03-30', supplyTo: '2026-04-02' } as const;

  it('is one invoice for each side of a day the rate changed', () => {
    expect(gaps({ ...across, lines: [food] })).toEqual(['rateChanged']);
    expect(gaps({ ...across, lines: [line] })).toEqual([]);
    expect(gaps({ ...across, supplyTo: '2026-03-31', lines: [food] })).toEqual([]);
    expect(gaps({ ...across, supplyFrom: '2026-04-01', lines: [food] })).toEqual([]);
    expect(gaps({ ...across, lines: [food] }, { smallBusinessExempt: true })).toEqual([]);
    expect(rateChangeIn({ ...ready, ...across, lines: [food] }, context)).toBe('2026-04-01');
    expect(rateChangeIn(ready, context)).toBeUndefined();
  });

  it('counts with the rates of the last day of supply, not today’s (§2)', () => {
    // A discount on food goes with the 12% line until food has its own rate, on 1 April 2026.
    const lines = [
      { ...line, vatRate: 'reduced' as const, exemptReason: null },
      { ...food, quantity: 1000, unitPrice: -100 },
    ];
    const on = (day: IsoDate) => gaps({ supplyFrom: day, supplyTo: day, lines });
    expect(on('2026-03-31')).toEqual([]);
    expect(on('2026-04-01')).toEqual(['rateBelowZero']);
  });
});

describe('what somebody has to confirm (§5, §10)', () => {
  const german = {
    country: 'DE' as CountryCode,
    issuedOn: '2027-06-01' as IsoDate,
    suppliedOn: '2027-05-31' as IsoDate,
    total: 95_397,
    smallBusinessExempt: false,
    whollyExempt: false,
    buyer: { business: true, country: 'DE' },
  };

  it('is the company’s own VAT, for a buyer in another country', () => {
    expect(confirmationFor({ ...german, buyer: { business: true, country: 'AT' } })).toBe(
      'foreign-vat',
    );
    expect(
      confirmationFor({ ...german, country: 'SE', buyer: { business: false, country: 'NO' } }),
    ).toBe('foreign-vat');
  });

  it('is that too for a company that charges no VAT: its exemption may not count abroad', () => {
    expect(
      confirmationFor({
        ...german,
        smallBusinessExempt: true,
        buyer: { business: true, country: 'AT' },
      }),
    ).toBe('foreign-vat');
  });

  it('is a PDF where Germany asks for an e-invoice, from the day one no longer always will do', () => {
    expect(confirmationFor(german)).toBe('e-invoice');
    expect(
      confirmationFor({ ...german, issuedOn: '2026-12-31', suppliedOn: '2026-12-31' }),
    ).toBeNull();
    expect(confirmationFor({ ...german, total: 25_000 })).toBeNull();
    expect(
      confirmationFor({ ...german, country: 'SE', buyer: { business: true, country: 'SE' } }),
    ).toBeNull();
  });
});
