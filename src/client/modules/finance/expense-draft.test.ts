import { describe, expect, it } from 'vitest';
import type { Expense, ExpenseBasis } from '../../../shared/finance/expense.ts';
import {
  checkExpense,
  copyOfExpense,
  draftOfExpense,
  needsInvoice,
  newExpense,
  payerChoices,
  ratesFor,
  sameExpense,
  vatOf,
  type ExpenseContext,
  type ExpenseDraft,
} from './expense-draft.ts';

const kim = { id: '0b1c2d3e-4f50-4617-8293-000000000001', name: 'Kim Lind' };
const leo = { id: '0b1c2d3e-4f50-4617-8293-000000000002', name: 'Leo Berg' };
const sweden: ExpenseContext = {
  country: 'SE',
  smallBusinessExempt: false,
  today: '2026-12-26',
  language: 'en',
};
const germany: ExpenseContext = { ...sweden, country: 'DE', language: 'de' };

const screws: ExpenseDraft = {
  spentOn: '2026-12-22',
  supplier: 'Bygghuset',
  amount: '1,250.00',
  vat: 'standard',
  description: 'Screws',
  payer: kim.id,
};
const codes = (change: Partial<ExpenseDraft>, context = sweden) => {
  const checked = checkExpense({ ...screws, ...change }, context);
  return checked.ok ? {} : checked.codes;
};

const expense: Expense = {
  id: '0b1c2d3e-4f50-4617-8293-0000000000aa',
  spentOn: '2026-12-22',
  supplier: 'Bygghuset',
  amount: 125_000,
  description: 'Screws',
  vat: { basisPoints: 2500, net: 100_000, vat: 25_000 },
  status: 'waiting',
  reason: null,
  paidBy: { payer: 'person', person: kim },
  enteredBy: kim,
  enteredAt: '2026-12-22T10:00:00.000Z',
  decided: null,
  cancelled: null,
  repaidOn: null,
  repaidBy: null,
  receipt: null,
  actions: [],
  updatedAt: '2026-12-22T10:00:00.000Z',
};

describe('the expense form as typed (§3, §14)', () => {
  it('starts at today, and asks for the VAT and who paid rather than guessing', () => {
    expect(newExpense(sweden, false)).toMatchObject({ spentOn: '2026-12-26', vat: '', payer: '' });
    // Whoever does the bookkeeping mostly enters what the company paid.
    expect(newExpense(sweden, true).payer).toBe('company');
    // With the exemption there's only one answer.
    expect(newExpense({ ...sweden, smallBusinessExempt: true }, false).vat).toBe('none');
  });

  it('sends whole öre, the rate’s name and the membership’s ID', () => {
    expect(checkExpense(screws, sweden)).toEqual({
      ok: true,
      details: {
        spentOn: '2026-12-22',
        supplier: 'Bygghuset',
        amount: 125_000,
        vatRate: 'standard',
        description: 'Screws',
        paidBy: kim.id,
      },
    });
    const byCompany = checkExpense({ ...screws, vat: 'none', payer: 'company' }, sweden);
    expect(byCompany).toMatchObject({ ok: true, details: { vatRate: null, paidBy: null } });
  });

  it('reads the amount as people in that language write it', () => {
    const amounts = (typed: string, language: string) => {
      const checked = checkExpense({ ...screws, amount: typed }, { ...sweden, language });
      return checked.ok ? checked.details.amount : checked.codes.amount;
    };
    expect(amounts('1 249,50', 'sv')).toBe(124_950);
    expect(amounts('1.249,50', 'de')).toBe(124_950);
    expect(amounts('١٢٤٩٫٥٠', 'ar')).toBe(124_950);
    for (const typed of ['', 'ten', '0', '-5', '0.001', '10,000,000.00']) {
      expect(amounts(typed, 'en')).toBe('amount');
    }
  });

  it('says what’s wrong next to its field', () => {
    expect(codes({ spentOn: '' })).toEqual({ spentOn: 'day' });
    expect(codes({ spentOn: '2026-12-27' })).toEqual({ spentOn: 'future' });
    expect(codes({ spentOn: '2017-12-31', vat: 'none' })).toEqual({ spentOn: 'too-old' });
    expect(codes({ supplier: '  ' })).toEqual({ supplier: 'missing' });
    expect(codes({ description: '' })).toEqual({ description: 'missing' });
    expect(codes({ description: 'x'.repeat(501) })).toEqual({ description: 'too-long' });
    expect(codes({ vat: '' })).toEqual({ vat: 'choose' });
    expect(codes({ payer: '' })).toEqual({ payer: 'choose' });
    expect(codes({ supplier: '', amount: '', vat: '', payer: '' })).toEqual({
      supplier: 'missing',
      amount: 'amount',
      vat: 'choose',
      payer: 'choose',
    });
  });

  it('refuses a rate the company can’t use, as the server does', () => {
    expect(codes({}, { ...sweden, smallBusinessExempt: true })).toEqual({ vat: 'not-offered' });
  });
});

describe('the VAT to choose from', () => {
  it('has each percentage once, highest first, and none with the exemption', () => {
    const percentages = (context: ExpenseContext, day: string) =>
      ratesFor(day, context).map(({ basisPoints }) => basisPoints);
    expect(percentages(germany, '2026-12-22')).toEqual([1900, 700]);
    expect(percentages(sweden, '2026-12-22')).toEqual([2500, 1200, 600]);
    expect(percentages({ ...sweden, smallBusinessExempt: true }, '2026-12-22')).toEqual([]);
    // While the day is being typed it counts as today. A year on its way passes through 0002.
    expect(percentages(germany, '')).toEqual([1900, 700]);
    expect(percentages(germany, '0002-12-22')).toEqual([1900, 700]);
  });

  it('has none for a day the app knows no rates of, and says so for one that was chosen', () => {
    expect(ratesFor('2020-08-01', germany)).toEqual([]);
    expect(codes({ spentOn: '2020-08-01' }, germany)).toEqual({ vat: 'not-offered' });
    expect(codes({ spentOn: '2020-08-01', vat: 'none' }, germany)).toEqual({});
  });

  it('shows the VAT inside what’s typed, once there’s an amount and a rate', () => {
    expect(vatOf(screws, sweden)).toEqual({ basisPoints: 2500, net: 100_000, vat: 25_000 });
    expect(vatOf({ ...screws, amount: '' }, sweden)).toBeNull();
    expect(vatOf({ ...screws, vat: 'none' }, sweden)).toBeNull();
    expect(vatOf({ ...screws, vat: '' }, sweden)).toBeNull();
  });

  it('asks for a full invoice above the country’s limit, while there’s VAT to deduct', () => {
    expect(needsInvoice({ ...screws, amount: '4000' }, sweden)).toBe(false);
    expect(needsInvoice({ ...screws, amount: '4000.01' }, sweden)).toBe(true);
    expect(needsInvoice({ ...screws, amount: '250,01' }, germany)).toBe(true);
    expect(needsInvoice({ ...screws, amount: '5000', vat: 'none' }, sweden)).toBe(false);
    expect(needsInvoice({ ...screws, amount: '' }, sweden)).toBe(false);
  });
});

describe('starting from one that’s there', () => {
  it('fills in what it has, so saving it unchanged sends the same', () => {
    const draft = draftOfExpense(expense, sweden);
    expect(draft).toEqual({ ...screws, amount: '1250' });
    expect(checkExpense(draft, sweden)).toMatchObject({ ok: true, details: { amount: 125_000 } });
    expect(sameExpense(draft, draftOfExpense(expense, sweden))).toBe(true);
    expect(sameExpense(draft, { ...draft, supplier: 'Byggmax' })).toBe(false);
  });

  it('knows the company, no VAT, and someone whose account is gone', () => {
    expect(draftOfExpense({ ...expense, vat: null }, sweden).vat).toBe('none');
    expect(draftOfExpense({ ...expense, paidBy: { payer: 'company' } }, sweden).payer).toBe(
      'company',
    );
    const gone: Expense = { ...expense, paidBy: { payer: 'person', person: null } };
    expect(draftOfExpense(gone, sweden).payer).toBe('');
  });

  it('has no VAT to deduct any more once the company has the exemption', () => {
    expect(draftOfExpense(expense, { ...sweden, smallBusinessExempt: true }).vat).toBe('none');
  });

  it('copies one without whoever the copier can’t name', () => {
    const basis: ExpenseBasis = {
      today: '2026-12-26',
      smallBusinessExempt: false,
      me: leo.id,
      people: [{ ...leo, active: true }],
    };
    expect(copyOfExpense(expense, basis, sweden).payer).toBe('');
    const both = { ...basis, people: [...basis.people, { ...kim, active: true }] };
    expect(copyOfExpense(expense, both, sweden).payer).toBe(kim.id);
    const off = { ...basis, people: [...basis.people, { ...kim, active: false }] };
    expect(copyOfExpense(expense, off, sweden).payer).toBe('');
  });
});

describe('who can be named as the one who paid', () => {
  const people = [
    { ...leo, active: true },
    { ...kim, active: false },
  ];

  it('is everyone active, by name', () => {
    expect(payerChoices(people, null, 'en')).toEqual([{ ...leo, active: true }]);
  });

  it('keeps whoever is on it already, though their account was switched off', () => {
    expect(payerChoices(people, kim, 'en').map(({ name }) => name)).toEqual([
      'Kim Lind',
      'Leo Berg',
    ]);
  });
});
