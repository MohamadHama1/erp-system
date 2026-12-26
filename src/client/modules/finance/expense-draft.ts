// The expense form as typed (SPEC-finance §3, §6, §14, T50), and what it sends. It's checked with the
// server's own rules, so a field shows what's wrong before anything is sent. What it shows of the VAT
// is only a preview: the server works it out again (INP-4).
import {
  expenseDetails,
  expenseProblem,
  expenseRates,
  expenseVat,
  maxExpenseAmount,
  needsFullInvoice,
  type Expense,
  type ExpenseBasis,
  type ExpenseDetails,
  type ExpensePerson,
  type ExpenseVat,
} from '../../../shared/finance/expense.ts';
import type { CountryCode, IsoDate, VatRate } from '../../../shared/jurisdiction/types.ts';
import { editableNumber, parseNumber } from '../../../shared/sales/amounts.ts';
import { fieldCodesOf } from '../../lib/field-codes.ts';

export interface ExpenseDraft {
  spentOn: string;
  supplier: string;
  amount: string;
  /** A rate by its name, `none` for "No VAT to deduct", or '' until one is chosen. */
  vat: string;
  description: string;
  /** `company`, a membership's ID, or '' until one is chosen. */
  payer: string;
}

/** The company's rules, and the language numbers are typed in. */
export interface ExpenseContext {
  readonly country: CountryCode;
  readonly smallBusinessExempt: boolean;
  readonly today: IsoDate;
  readonly language: string;
}

export const noVat = 'none';
export const byCompany = 'company';

/**
 * A new one, from today. It asks for the VAT and for who paid: a wrong guess there costs someone
 * money. Only for Owners and Managers the company is a safe start, since then nobody is owed any.
 */
export const newExpense = (
  { today, smallBusinessExempt }: ExpenseContext,
  approves: boolean,
): ExpenseDraft => ({
  spentOn: today,
  supplier: '',
  amount: '',
  vat: smallBusinessExempt ? noVat : '',
  description: '',
  payer: approves ? byCompany : '',
});

/** The day the rates are for. While it's being typed, today: a year on its way can be 0002. */
const dayOf = (typed: string, { today }: ExpenseContext): IsoDate =>
  expenseDetails.shape.spentOn.safeParse(typed).data ?? today;

/** The rates to choose from on that day. */
export const ratesFor = (day: string, context: ExpenseContext): VatRate[] =>
  expenseRates({ ...context, on: dayOf(day, context) });

export function draftOfExpense(expense: Expense, context: ExpenseContext): ExpenseDraft {
  const { spentOn, supplier, amount, vat, description, paidBy } = expense;
  const rate = ratesFor(spentOn, context).find((each) => each.basisPoints === vat?.basisPoints);
  return {
    spentOn,
    supplier,
    amount: editableNumber(amount, 2, context.language),
    vat: vat === null || context.smallBusinessExempt ? noVat : (rate?.id ?? ''),
    description,
    payer: paidBy.payer === 'company' ? byCompany : (paidBy.person?.id ?? ''),
  };
}

/** The start of the one that corrects a cancelled one, without a person the copier can't name. */
export function copyOfExpense(
  expense: Expense,
  { people }: ExpenseBasis,
  context: ExpenseContext,
): ExpenseDraft {
  const draft = draftOfExpense(expense, context);
  const isOffered =
    draft.payer === byCompany || people.some(({ id, active }) => active && id === draft.payer);
  return isOffered ? draft : { ...draft, payer: '' };
}

export const sameExpense = (a: ExpenseDraft, b: ExpenseDraft): boolean =>
  (Object.keys(a) as (keyof ExpenseDraft)[]).every((field) => a[field] === b[field]);

/** What's typed, in öre or cents. Undefined until it's an amount an expense can have. */
function amountOf({ amount }: ExpenseDraft, language: string): number | undefined {
  const minor = parseNumber(amount, 2, language);
  return minor !== undefined && minor > 0 && minor <= maxExpenseAmount ? minor : undefined;
}

/** The chosen rate, if the company can use it on that day: another day can have other rates. */
export const rateOf = (draft: ExpenseDraft, context: ExpenseContext) =>
  ratesFor(draft.spentOn, context).find(({ id }) => id === draft.vat)?.id;

/** Whether its VAT needs a full invoice in the company's name to be deducted (§6). */
export function needsInvoice(draft: ExpenseDraft, context: ExpenseContext): boolean {
  const amount = amountOf(draft, context.language);
  const vatRate = rateOf(draft, context);
  if (amount === undefined || vatRate === undefined || vatRate === 'exempt') return false;
  return needsFullInvoice({ amount, vatRate }, { ...context, on: dayOf(draft.spentOn, context) });
}

/** What the form shows of the VAT: null until there's an amount and a rate. */
export function vatOf(draft: ExpenseDraft, context: ExpenseContext): ExpenseVat | null {
  const amount = amountOf(draft, context.language);
  const vatRate = rateOf(draft, context);
  if (amount === undefined || vatRate === undefined || vatRate === 'exempt') return null;
  return expenseVat({ amount, vatRate }, { ...context, on: dayOf(draft.spentOn, context) });
}

export type ExpenseField = keyof ExpenseDraft;
/** What's wrong with a field, for the form to put in words. */
export type ExpenseCode =
  | 'day'
  | 'future'
  | 'too-old'
  | 'missing'
  | 'too-long'
  | 'amount'
  | 'choose'
  | 'not-offered'
  | 'not-found'
  | 'inactive'
  | 'invalid';
export type ExpenseCodes = Partial<Record<ExpenseField, ExpenseCode>>;

type Checked = { ok: true; details: ExpenseDetails } | { ok: false; codes: ExpenseCodes };

/** The form's own name for a field of what it sends. */
const formField: Partial<Record<string, ExpenseField>> = {
  spentOn: 'spentOn',
  supplier: 'supplier',
  amount: 'amount',
  vatRate: 'vat',
  description: 'description',
  paidBy: 'payer',
};

const known = new Set<string>(['future', 'too-old', 'not-offered', 'not-found', 'inactive']);

/** What's wrong, by the form's fields. Undefined when some of it is about none of them. */
export function formCodesOf(codes: Partial<Record<string, string>>): ExpenseCodes | undefined {
  const shown: ExpenseCodes = {};
  for (const [name, code = ''] of Object.entries(codes)) {
    const field = formField[name];
    if (field === undefined) return undefined;
    if (known.has(code)) shown[field] = code as ExpenseCode;
    else if (field === 'spentOn') shown[field] = 'day';
    else if (field === 'amount') shown[field] = 'amount';
    else if (code === 'too_small') shown[field] = 'missing';
    else if (code === 'too_big') shown[field] = 'too-long';
    else shown[field] = 'invalid';
  }
  return shown;
}

/** Checks the form as the server will, and gives what to send when it's fine. */
export function checkExpense(draft: ExpenseDraft, context: ExpenseContext): Checked {
  const { spentOn, supplier, description, payer } = draft;
  const isRate = draft.vat !== '' && draft.vat !== noVat;
  const parsed = expenseDetails.safeParse({
    spentOn,
    supplier,
    amount: amountOf(draft, context.language),
    // One the company doesn't have on that day is caught below.
    vatRate: isRate ? (rateOf(draft, context) ?? null) : null,
    description,
    paidBy: payer === byCompany || payer === '' ? null : payer,
  });
  const codes: ExpenseCodes = {
    ...(parsed.success ? {} : formCodesOf(fieldCodesOf(parsed.error))),
    ...(draft.vat === '' ? { vat: 'choose' } : {}),
    ...(isRate && rateOf(draft, context) === undefined ? { vat: 'not-offered' } : {}),
    ...(payer === '' ? { payer: 'choose' } : {}),
  };
  if (codes.spentOn === undefined) {
    const problem = expenseProblem({ spentOn: spentOn as IsoDate, vatRate: null }, context);
    if (problem !== undefined) codes.spentOn = problem.code;
  }
  if (!parsed.success || Object.keys(codes).length > 0) return { ok: false, codes };
  return { ok: true, details: parsed.data };
}

/** Whom the form offers, by name: everyone active, and whoever is on it already. */
export function payerChoices(
  people: ExpenseBasis['people'],
  current: ExpensePerson | null,
  language: string,
): ExpenseBasis['people'] {
  const offered = people.filter(({ id, active }) => active || id === current?.id);
  const isThere = current === null || offered.some(({ id }) => id === current.id);
  const all = isThere ? offered : [...offered, { ...current, active: true }];
  const order = new Intl.Collator(language);
  return [...all].sort((a, b) => order.compare(a.name, b.name));
}
