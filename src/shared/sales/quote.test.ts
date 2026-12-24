// Quotes' shapes and statuses (SPEC-sales §3, §14, T42): what the browser may send, "expired", and
// what's missing before one can go out.
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { IsoDate } from '../jurisdiction/types.ts';
import type { LineInput, VatContext } from './lines.ts';
import {
  quoteAnswerBody,
  quoteBody,
  quoteGaps,
  quoteSaveBody,
  quoteSearchBody,
  quoteSendBody,
  shownStatus,
  validUntilFrom,
  type QuoteInput,
} from './quote.ts';

const line: LineInput = {
  description: 'Consulting',
  quantity: 7500,
  unit: 'hour',
  unitPrice: 85_000,
  vatRate: 'standard',
  exemptReason: null,
};
const quote: QuoteInput = {
  customerId: randomUUID(),
  lines: [line],
  validUntil: '2027-02-12',
  reference: 'Order 7',
  text: 'Delivery\r\nin week 6',
  language: 'sv',
};
const taken = (over: object) => quoteBody.safeParse({ ...quote, ...over }).success;
const empty = { customerId: null, lines: [], validUntil: null, reference: null, text: null };

describe('a draft', () => {
  it('is taken as typed, with its texts tidied', () => {
    expect(quoteBody.parse(quote)).toMatchObject({
      reference: 'Order 7',
      text: 'Delivery\nin week 6',
      lines: [line],
    });
  });

  it('may be incomplete', () => {
    expect(taken(empty)).toBe(true);
  });

  it('is taken at each limit and refused one step past it', () => {
    expect(taken({ lines: Array.from({ length: 100 }, () => line) })).toBe(true);
    expect(taken({ lines: Array.from({ length: 101 }, () => line) })).toBe(false);
    expect(taken({ reference: 'x'.repeat(100) })).toBe(true);
    expect(taken({ reference: 'x'.repeat(101) })).toBe(false);
    expect(taken({ text: 'x'.repeat(2000) })).toBe(true);
    expect(taken({ text: 'x'.repeat(2001) })).toBe(false);
    expect(taken({ validUntil: '2099-12-31' })).toBe(true);
    expect(taken({ validUntil: '2100-01-01' })).toBe(false);
    expect(taken({ validUntil: '2027-02-30' })).toBe(false);
    expect(taken({ language: 'ar' })).toBe(false);
    expect(taken({ customerId: '7' })).toBe(false);
  });

  it.each(['total', 'vat', 'net', 'number', 'status', 'sentOn', 'companyId', 'basisPoints'])(
    'refuses %s from the browser (INP-4)',
    (field) => {
      expect(taken({ [field]: 1 })).toBe(false);
    },
  );

  it('needs the version it started from to be saved', () => {
    expect(quoteSaveBody.safeParse(quote).success).toBe(false);
    const updatedAt = '2027-01-13T09:00:00.000Z';
    expect(quoteSaveBody.safeParse({ ...quote, updatedAt }).success).toBe(true);
  });
});

describe('sending and answering', () => {
  it('takes only the version and the total the person saw', () => {
    const send = { updatedAt: '2027-01-13T09:00:00.000Z', total: 1_001_888 };
    expect(quoteSendBody.safeParse(send).success).toBe(true);
    expect(quoteSendBody.safeParse({ ...send, number: 'O-2027-0001' }).success).toBe(false);
    expect(quoteSendBody.safeParse({ updatedAt: send.updatedAt }).success).toBe(false);
  });

  it('answers a sent quote or undoes an answer, and nothing else', () => {
    const allowed = ['sent', 'accepted', 'rejected', 'draft'].flatMap((from) =>
      ['sent', 'accepted', 'rejected', 'draft']
        .filter((to) => quoteAnswerBody.safeParse({ from, to }).success)
        .map((to) => `${from} → ${to}`),
    );
    expect(allowed).toEqual([
      'sent → accepted',
      'sent → rejected',
      'accepted → sent',
      'rejected → sent',
    ]);
  });
});

describe('the list’s request', () => {
  const search = { search: '', status: null, customerId: null, year: null, page: 1 };

  it('takes each status the list shows, expired too', () => {
    for (const status of ['draft', 'sent', 'expired', 'accepted', 'rejected']) {
      expect(quoteSearchBody.safeParse({ ...search, status }).success).toBe(true);
    }
    expect(quoteSearchBody.safeParse({ ...search, status: 'paid' }).success).toBe(false);
  });

  it('refuses anything past its limits', () => {
    for (const over of [{ search: 'x'.repeat(101) }, { page: 0 }, { page: 10_001 }, { year: 27 }]) {
      expect(quoteSearchBody.safeParse({ ...search, ...over }).success).toBe(false);
    }
  });
});

describe('the status shown', () => {
  const today = '2027-01-13' as IsoDate;

  it('is expired from the day after a sent quote was valid', () => {
    expect(shownStatus({ status: 'sent', validUntil: today }, today)).toBe('sent');
    expect(shownStatus({ status: 'sent', validUntil: '2027-01-12' }, today)).toBe('expired');
  });

  it('is never expired for a draft or an answered one', () => {
    for (const status of ['draft', 'accepted', 'rejected'] as const) {
      expect(shownStatus({ status, validUntil: '2027-01-12' }, today)).toBe(status);
    }
  });
});

describe('what’s missing before a quote can be sent (§3)', () => {
  const context: VatContext = {
    country: 'SE',
    smallBusinessExempt: false,
    on: '2027-01-13',
  };
  const ready = {
    customer: { archived: false },
    lines: [line].map((l) => ({ ...l })),
    validUntil: '2027-02-12',
  };
  const gaps = (over: Partial<Parameters<typeof quoteGaps>[0]>) =>
    quoteGaps({ ...ready, ...over }, context);

  it('is nothing for a complete one, valid today or later', () => {
    expect(gaps({})).toEqual([]);
    expect(gaps({ validUntil: '2027-01-13' })).toEqual([]);
  });

  it('is everything for an empty one, in the form’s order', () => {
    expect(gaps({ customer: null, lines: [], validUntil: null })).toEqual([
      'customer',
      'validUntil',
      'lines',
    ]);
  });

  it('names an archived customer and a date that has passed', () => {
    expect(gaps({ customer: { archived: true }, validUntil: '2027-01-12' })).toEqual([
      'customerArchived',
      'validUntilPast',
    ]);
  });
});

it('is valid 30 days unless someone says otherwise', () => {
  expect(validUntilFrom('2027-01-13')).toBe('2027-02-12');
});
