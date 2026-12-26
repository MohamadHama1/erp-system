// The fields of an expense, its days, its VAT and what the list can ask for (SPEC-finance §3, §6, §9).
import { describe, expect, it } from 'vitest';
import { countryCodes, getJurisdiction } from '../jurisdiction/index.ts';
import type { IsoDate } from '../jurisdiction/types.ts';
import {
  earliestExpenseDay,
  expenseBody,
  expenseProblem,
  expenseRates,
  expenseSearchBody,
  expenseVat,
  maxExpenseAmount,
  monthDays,
  needsFullInvoice,
  rejectBody,
  cancelBody,
  type ExpenseDetails,
} from './expense.ts';

const today: IsoDate = '2026-12-26';
const sent = {
  spentOn: '2026-12-22',
  supplier: 'Bygghuset i Lund',
  amount: 125_000,
  vatRate: 'standard',
  description: 'Skruv och beslag till hyllorna',
  paidBy: null,
  receiptFrom: null,
};
const details = (changes: Partial<ExpenseDetails> = {}): ExpenseDetails => ({
  ...expenseBody.parse(sent),
  ...changes,
});
const badFields = (body: unknown) => {
  const result = expenseBody.safeParse(body);
  return result.success ? [] : result.error.issues.map((issue) => String(issue.path[0]));
};

describe('what an expense has (§3)', () => {
  it('takes what someone typed, without the spaces around it', () => {
    expect(expenseBody.parse({ ...sent, supplier: '  Bygghuset i Lund ' })).toEqual(sent);
  });

  it.each([
    ['no supplier', { supplier: ' ' }, 'supplier'],
    ['a supplier of 201 characters', { supplier: 'x'.repeat(201) }, 'supplier'],
    ['a supplier with a line break', { supplier: 'a\nb' }, 'supplier'],
    ['nothing it was for', { description: '' }, 'description'],
    ['501 characters it was for', { description: 'x'.repeat(501) }, 'description'],
    ['a day that doesn’t exist', { spentOn: '2026-02-30' }, 'spentOn'],
    ['nothing paid', { amount: 0 }, 'amount'],
    ['a negative amount', { amount: -100 }, 'amount'],
    ['half an öre', { amount: 100.5 }, 'amount'],
    ['10,000,000.00', { amount: maxExpenseAmount + 1 }, 'amount'],
    ['an amount as text', { amount: '100' }, 'amount'],
    ['a percentage instead of a rate', { vatRate: 25 }, 'vatRate'],
    ['the rate for what has no VAT', { vatRate: 'exempt' }, 'vatRate'],
    ['somebody’s name instead of their ID', { paidBy: 'Kim Lind' }, 'paidBy'],
  ])('refuses %s', (_, change, field) => {
    expect(badFields({ ...sent, ...change })).toEqual([field]);
  });

  it('refuses a VAT amount, a status or anything else the server works out (INP-4)', () => {
    for (const extra of [{ vatAmount: 25_000 }, { status: 'approved' }, { createdBy: 'x' }]) {
      expect(expenseBody.safeParse({ ...sent, ...extra }).success).toBe(false);
    }
  });

  it('takes 0.01 and 9,999,999.99, and the longest texts', () => {
    for (const amount of [1, maxExpenseAmount]) {
      expect(badFields({ ...sent, amount })).toEqual([]);
    }
    const longest = { supplier: 'x'.repeat(200), description: 'x'.repeat(500) };
    expect(badFields({ ...sent, ...longest })).toEqual([]);
  });

  it('needs a reason to cancel, and only offers one to reject', () => {
    const updatedAt = '2026-12-26T10:00:00.000Z';
    expect(rejectBody.parse({ updatedAt, reason: ' ' }).reason).toBeNull();
    expect(rejectBody.parse({ updatedAt, reason: 'The receipt is unreadable' }).reason).toBe(
      'The receipt is unreadable',
    );
    expect(cancelBody.safeParse({ updatedAt, reason: ' ' }).success).toBe(false);
    for (const body of [rejectBody, cancelBody]) {
      expect(body.safeParse({ updatedAt, reason: 'x'.repeat(301) }).success).toBe(false);
    }
  });
});

describe('the days an expense can be on (§3)', () => {
  it.each(countryCodes)('reaches back as far as %s still keeps one', (country) => {
    const earliest = earliestExpenseDay(country, today);
    expect(earliest).toBe('2018-01-01');
    const { retention } = getJurisdiction(country);
    expect(retention.keepUntil('vouchers', earliest) >= today).toBe(true);
    expect(retention.keepUntil('vouchers', '2017-12-31') < today).toBe(true);
  });

  it('is never in the future', () => {
    const on = { country: 'SE', today, smallBusinessExempt: false } as const;
    expect(expenseProblem(details({ spentOn: today }), on)).toBeUndefined();
    expect(expenseProblem(details({ spentOn: '2026-12-27' }), on)).toEqual({
      field: 'spentOn',
      code: 'future',
    });
    const old = { spentOn: '2018-01-01', vatRate: null } as const;
    expect(expenseProblem(details(old), on)).toBeUndefined();
    expect(expenseProblem(details({ ...old, spentOn: '2017-12-31' }), on)).toEqual({
      field: 'spentOn',
      code: 'too-old',
    });
  });
});

describe('the VAT in an expense (§6)', () => {
  const sweden = { country: 'SE', on: '2026-12-22', smallBusinessExempt: false } as const;

  it('offers each percentage of the country once, the highest first', () => {
    const percent = (country: 'SE' | 'DE', on: IsoDate) =>
      expenseRates({ country, on, smallBusinessExempt: false }).map(
        ({ basisPoints }) => basisPoints / 100,
      );
    // Food and what's on the lowest rate are both 6% since April 2026.
    expect(percent('SE', '2026-12-22')).toEqual([25, 12, 6]);
    expect(percent('SE', '2026-03-31')).toEqual([25, 12, 6]);
    expect(percent('DE', '2026-12-22')).toEqual([19, 7]);
  });

  it('has none to offer with the small-business exemption, or before the first rates', () => {
    expect(expenseRates({ ...sweden, smallBusinessExempt: true })).toEqual([]);
    expect(expenseRates({ ...sweden, on: '2020-05-05' })).toEqual([]);
  });

  it('is worked out from what was paid', () => {
    expect(expenseVat(details(), sweden)).toEqual({ basisPoints: 2500, net: 100_000, vat: 25_000 });
    expect(expenseVat(details({ vatRate: null }), sweden)).toBeNull();
  });

  it('refuses a rate the country doesn’t have on that day', () => {
    const at = (changes: Partial<ExpenseDetails>, country: 'SE' | 'DE', exempt = false) =>
      expenseProblem(details(changes), { country, today, smallBusinessExempt: exempt });
    const refused = { field: 'vatRate', code: 'not-offered' };
    expect(at({ vatRate: 'reduced-low' }, 'SE')).toBeUndefined();
    expect(at({ vatRate: 'reduced-low' }, 'DE')).toEqual(refused);
    expect(at({ spentOn: '2020-05-05' }, 'SE')).toEqual(refused);
    expect(at({}, 'SE', true)).toEqual(refused);
    expect(at({ vatRate: null }, 'SE', true)).toBeUndefined();
  });

  it('says from which amount the receipt has to name the company', () => {
    const at = (amount: number, country: 'SE' | 'DE', vatRate: 'standard' | null = 'standard') =>
      needsFullInvoice({ amount, vatRate }, { ...sweden, country });
    expect([at(400_000, 'SE'), at(400_001, 'SE')]).toEqual([false, true]);
    expect([at(25_000, 'DE'), at(25_001, 'DE')]).toEqual([false, true]);
    expect(at(maxExpenseAmount, 'SE', null)).toBe(false);
  });
});

describe('finding expenses (§9)', () => {
  const everything = { search: '', status: null, month: null, person: null, page: 1 };

  it('takes codes and IDs, and a text to look for', () => {
    expect(expenseSearchBody.parse({ ...everything, search: ' skruv ' }).search).toBe('skruv');
    for (const status of ['waiting', 'approved', 'rejected', 'cancelled', 'to-pay-back']) {
      expect(expenseSearchBody.safeParse({ ...everything, status }).success).toBe(true);
    }
  });

  it.each([
    [{ status: 'paid' }],
    [{ month: '2026-13' }],
    [{ month: '2026-1' }],
    [{ person: 'Kim' }],
    [{ page: 0 }],
    [{ search: 'x'.repeat(101) }],
    [{ sum: true }],
  ])('refuses %o', (change) => {
    expect(expenseSearchBody.safeParse({ ...everything, ...change }).success).toBe(false);
  });

  it('knows how long each month is', () => {
    expect(monthDays('2026-12')).toEqual({ first: '2026-12-01', last: '2026-12-31' });
    expect(monthDays('2026-02')).toEqual({ first: '2026-02-01', last: '2026-02-28' });
    expect(monthDays('2028-02')).toEqual({ first: '2028-02-01', last: '2028-02-29' });
  });
});
