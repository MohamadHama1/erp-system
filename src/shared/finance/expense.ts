// Expenses (SPEC-finance §3 to §7, §9, §12, T50), shared by the browser and the server so both check
// the same rules. The server has the final say (INP-1).
// - Nobody sends a VAT amount, a percentage or a status: the schemas are strict, and the server works
//   those out (INP-4). Who entered it is the session's.
// - Amounts are whole öre or cents, VAT included.
// - People are named by their membership's ID, as on the staff pages.
// - Rates, limits and how long receipts are kept come from `jurisdiction` (CLAUDE.md).
import { z } from 'zod';
import { optionalLines, requiredLines, requiredText } from '../fields.ts';
import { getJurisdiction } from '../jurisdiction/index.ts';
import { vatWithin } from '../jurisdiction/money.ts';
import type { CountryCode, IsoDate, VatRate } from '../jurisdiction/types.ts';
import { day, version } from '../sales/document.ts';
import { vatRateIds } from '../sales/lines.ts';
import type { ExpenseAction } from './approval.ts';

export const expenseStatuses = ['waiting', 'approved', 'rejected', 'cancelled'] as const;
export type ExpenseStatus = (typeof expenseStatuses)[number];

/** Who paid: the company itself, or a person who gets it back. */
export const payers = ['company', 'person'] as const;
export type Payer = (typeof payers)[number];

export const receiptTypes = ['jpeg', 'pdf'] as const;
export type ReceiptType = (typeof receiptTypes)[number];
/** 5 MB for a receipt (INP-5). */
export const maxReceiptBytes = 5 * 1024 * 1024;

export const maxSupplierLength = 200;
export const maxDescriptionLength = 500;
/** The note with a rejection, and why one was cancelled. */
export const maxReasonLength = 300;
/** 9,999,999.99, in öre or cents. */
export const maxExpenseAmount = 999_999_999;
export const expensePageSize = 50;

/** What someone types, new or changed. */
export const expenseDetails = z
  .object({
    spentOn: day,
    supplier: requiredText(maxSupplierLength),
    amount: z.int().min(1).max(maxExpenseAmount),
    /** Null is "No VAT to deduct". */
    vatRate: z.enum(vatRateIds).exclude(['exempt']).nullable(),
    description: requiredLines(maxDescriptionLength),
    /** Who paid, or null for the company. */
    paidBy: z.uuid().nullable(),
  })
  .strict();

/** A new expense (`POST …/expenses`). It can start with the receipt of a cancelled one. */
export const expenseBody = expenseDetails.extend({ receiptFrom: z.uuid().nullable() }).strict();
export type ExpenseInput = z.input<typeof expenseBody>;
export type ExpenseNew = z.output<typeof expenseBody>;

/** A changed one (`PUT …/expenses/:id`), with the `updatedAt` the change started from. */
export const expenseSaveBody = expenseDetails.extend({ updatedAt: version }).strict();
export type ExpenseSave = z.input<typeof expenseSaveBody>;

export type ExpenseDetails = z.output<typeof expenseDetails>;

/** The version someone saw: for approving, and for taking back a repayment. */
export const versionBody = z.object({ updatedAt: version }).strict();

export const rejectBody = versionBody.extend({ reason: optionalLines(maxReasonLength) }).strict();
export const cancelBody = versionBody.extend({ reason: requiredLines(maxReasonLength) }).strict();
/** The day the money went back to whoever paid. */
export const repaymentBody = versionBody.extend({ repaidOn: day }).strict();

/** A status, or what still has to go back to someone. */
export const expenseFilters = [...expenseStatuses, 'to-pay-back'] as const;
export type ExpenseFilter = (typeof expenseFilters)[number];

/**
 * A page of the list (`POST …/expenses/search`, §9). It's a POST because the text can be a
 * supplier's name, which mustn't end up in an address or an access log (LOG-2).
 */
export const expenseSearchBody = z
  .object({
    search: z.string().normalize('NFC').trim().max(100),
    status: z.enum(expenseFilters).nullable(),
    /** The month it was paid in, `2026-12`. */
    month: z
      .string()
      .regex(/^20\d{2}-(0[1-9]|1[0-2])$/)
      .nullable(),
    /** Whoever entered or paid it. For what's to pay back, whoever paid. */
    person: z.uuid().nullable(),
    page: z.int().min(1).max(10_000),
  })
  .strict();
export type ExpenseSearch = z.output<typeof expenseSearchBody>;

/** The first and last day of a month such as `2026-02`. */
export function monthDays(month: string): { first: IsoDate; last: IsoDate } {
  const [year, number] = month.split('-').map(Number);
  // Day 0 of the next month is this one's last.
  const last = new Date(Date.UTC(year ?? 0, number ?? 0, 0)).getUTCDate();
  return { first: `${month}-01` as IsoDate, last: `${month}-${last}` as IsoDate };
}

/** What decides an expense's VAT: whose it is, and the day it was paid. */
export interface ExpenseVatContext {
  readonly country: CountryCode;
  readonly smallBusinessExempt: boolean;
  readonly on: IsoDate;
}

/**
 * The rates to choose from: each percentage once, since that's what a receipt shows. Two of the
 * country's rates can be the same percentage. None with the small-business exemption.
 */
export function expenseRates({ country, smallBusinessExempt, on }: ExpenseVatContext): VatRate[] {
  if (smallBusinessExempt) return [];
  const byPercentage = new Map<number, VatRate>();
  for (const rate of getJurisdiction(country).vat.rates(on)) {
    if (rate.basisPoints > 0 && !byPercentage.has(rate.basisPoints)) {
      byPercentage.set(rate.basisPoints, rate);
    }
  }
  return [...byPercentage.values()].sort((a, b) => b.basisPoints - a.basisPoints);
}

/** An expense's VAT and what's left without it, in öre or cents. Null for "No VAT to deduct". */
export interface ExpenseVat {
  readonly basisPoints: number;
  readonly net: number;
  readonly vat: number;
}

/** The VAT inside what was paid (§6). Null too for a rate the country doesn't have on that day. */
export function expenseVat(
  { amount, vatRate }: Pick<ExpenseDetails, 'amount' | 'vatRate'>,
  { country, smallBusinessExempt, on }: ExpenseVatContext,
): ExpenseVat | null {
  if (vatRate === null || smallBusinessExempt) return null;
  const rate = getJurisdiction(country).vat.rate(vatRate, on);
  if (rate === undefined || rate.basisPoints === 0) return null;
  return { basisPoints: rate.basisPoints, ...vatWithin(amount, rate.basisPoints) };
}

/** Whether the VAT can only be deducted with a full invoice in the company's name (§6): a hint. */
export function needsFullInvoice(
  { amount, vatRate }: Pick<ExpenseDetails, 'amount' | 'vatRate'>,
  { country, on }: ExpenseVatContext,
): boolean {
  const limit = getJurisdiction(country).vat.simplifiedInvoiceLimit(on);
  return vatRate !== null && limit !== undefined && amount > limit;
}

/** The last day an approved expense is kept (§10). */
export const expenseKeptUntil = (country: CountryCode, spentOn: IsoDate): IsoDate =>
  getJurisdiction(country).retention.keepUntil('vouchers', spentOn);

/** The oldest day an expense can be on: one the app wouldn't already have deleted (§3). */
export function earliestExpenseDay(country: CountryCode, today: IsoDate): IsoDate {
  // How long one is kept only depends on its year.
  let year = Number(today.slice(0, 4));
  while (expenseKeptUntil(country, `${year - 1}-01-01`) >= today) year -= 1;
  return `${year}-01-01`;
}

/** Why an expense is refused, as a code next to the field that has to change. */
export interface ExpenseProblem {
  readonly field: 'spentOn' | 'vatRate' | 'paidBy';
  readonly code: 'future' | 'too-old' | 'not-offered' | 'not-found' | 'inactive';
}

/** What's wrong with its day or its rate, or undefined when it can be saved. */
export function expenseProblem(
  { spentOn, vatRate }: Pick<ExpenseDetails, 'spentOn' | 'vatRate'>,
  context: { country: CountryCode; smallBusinessExempt: boolean; today: IsoDate },
): ExpenseProblem | undefined {
  const { country, smallBusinessExempt, today } = context;
  if (spentOn > today) return { field: 'spentOn', code: 'future' };
  if (spentOn < earliestExpenseDay(country, today)) return { field: 'spentOn', code: 'too-old' };
  if (vatRate === null) return undefined;
  const rate = getJurisdiction(country).vat.rate(vatRate, spentOn);
  const isOffered = !smallBusinessExempt && rate !== undefined && rate.basisPoints > 0;
  return isOffered ? undefined : { field: 'vatRate', code: 'not-offered' };
}

/** Someone by their membership's ID and their name now. */
export interface ExpensePerson {
  id: string;
  name: string;
}

/** Who paid: the company, or a person, who is null once their account is deleted. */
export type PaidBy = { payer: 'company' } | { payer: 'person'; person: ExpensePerson | null };

/** One line of the list. */
export interface ExpenseListItem {
  id: string;
  spentOn: IsoDate;
  supplier: string;
  /** VAT included, in öre or cents. */
  amount: number;
  status: ExpenseStatus;
  paidBy: PaidBy;
  /** Null for a former member. */
  enteredBy: ExpensePerson | null;
  repaidOn: IsoDate | null;
  hasReceipt: boolean;
}

export interface ExpensePage {
  items: ExpenseListItem[];
  /** How many match, and what they come to, on every page together. */
  total: number;
  sum: number;
  page: number;
  /** The person the list is narrowed to, or null. */
  person: ExpensePerson | null;
}

/** When someone did something, and who: null for a former member. */
export interface DoneBy {
  person: ExpensePerson | null;
  at: string;
}

/** One expense, for whoever may open it, with what they can do now. */
export interface Expense extends Omit<ExpenseListItem, 'hasReceipt'> {
  description: string;
  vat: ExpenseVat | null;
  /** The note with a rejection, or why it was cancelled. */
  reason: string | null;
  enteredAt: string;
  /** Who approved or rejected it, unless it waits. */
  decided: DoneBy | null;
  cancelled: DoneBy | null;
  /** Who entered the day it was paid back. */
  repaidBy: ExpensePerson | null;
  receipt: { type: ReceiptType; bytes: number; added: DoneBy } | null;
  actions: ExpenseAction[];
  /** The version a change starts from. */
  updatedAt: string;
}

/** `GET …/expenses/basis`: what the form and the filters need to know. */
export interface ExpenseBasis {
  /** The day it is at the company. */
  today: IsoDate;
  smallBusinessExempt: boolean;
  /** The asker, by their membership's ID. */
  me: string;
  /** Whom they can name as the one who paid. The ones switched off are only for finding expenses. */
  people: (ExpensePerson & { active: boolean })[];
}
