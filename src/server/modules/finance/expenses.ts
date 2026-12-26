// Entering, changing and reading expenses, and adding their receipts (SPEC-finance §3 to §7, §12, T50),
// always through the company scope (TEN-1).
// - An Employee's reach is what they entered or paid. Anything else is "not found" for them, its
//   receipt too.
// - What someone may do comes from shared/finance/approval.ts, checked on the row as it is now, with
//   the company's row locked, so two people take turns.
// - The VAT is worked out here from what was paid (INP-4), with the rate of that day.
// - Files are written before the row that names them and deleted after the row that did, so a
//   failure in between leaves a file nobody points to, which the nightly sweep deletes.
import { randomUUID } from 'node:crypto';
import { and, eq, inArray, or, sum, type SQL } from 'drizzle-orm';
import {
  actionsFor,
  mayDecide,
  refusalFor,
  startsApproved,
  type Asker,
  type ExpenseAction,
  type ExpenseFacts,
} from '../../../shared/finance/approval.ts';
import {
  expenseKeptUntil,
  expenseProblem,
  expenseVat,
  type DoneBy,
  type Expense,
  type ExpenseBasis,
  type ExpenseDetails,
  type ExpenseNew,
  type ExpensePerson,
  type ExpenseProblem,
  type PaidBy,
} from '../../../shared/finance/expense.ts';
import { can, reachOf } from '../../../shared/identity/permissions.ts';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import { retryOnClash } from '../../db/batches.ts';
import { expenses, memberships, roles } from '../../db/schema/index.ts';
import { isVatExempt } from '../company/exemption.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import { readMembers, type NamedMember, type Names } from '../identity/named-members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { notify } from '../notifications/notify.ts';
import type { Resolved, Resolver } from '../notifications/resolve.ts';
import type { Receipt, Receipts, StoredReceipt } from './receipts.ts';

export type ExpenseRow = typeof expenses.$inferSelect;

/** All receipts of a company together (§7). */
export const maxCompanyReceiptBytes = 2 * 1024 * 1024 * 1024;

export type ExpenseRefusal =
  | 'not-found'
  | 'forbidden'
  | 'locked'
  | 'changed-meanwhile'
  | 'receipts-full'
  | 'receipt-damaged'
  | 'no-such-receipt'
  | 'no-such-day'
  | ExpenseProblem;
/** What was done, or why it wasn't. */
export type ExpenseResult = { readonly row: ExpenseRow } | ExpenseRefusal;

export const isRefused = (result: ExpenseResult): result is ExpenseRefusal =>
  typeof result === 'string' || !('row' in result);

export interface ExpenseSources {
  names: Names;
  /** A transaction that holds the company's row. */
  transaction: CompanyTransaction;
  receipts: Receipts;
}

/** The version a change starts from, who makes it, and when. */
export interface Change {
  readonly by: Asker;
  readonly basedOn: Date;
  readonly now: Date;
}

/** Everything, or only what they entered or paid (§9). */
export const withinReach = ({ role, userId }: Asker): SQL | undefined =>
  reachOf(role, 'expenses:read') === 'all'
    ? undefined
    : or(eq(expenses.createdBy, userId), eq(expenses.paidByUserId, userId));

export const factsOf = (row: ExpenseRow): ExpenseFacts => ({
  status: row.status,
  createdBy: row.createdBy,
  paidBy: row.paidBy,
  paidByUserId: row.paidByUserId,
  repaidOn: row.repaidOn,
  hasReceipt: row.receiptFile !== null,
});

/** Always later than the version before, so no two of them look the same. */
export const after = (row: ExpenseRow, now: Date) =>
  new Date(Math.max(now.getTime(), row.updatedAt.getTime() + 1));

/**
 * The expense, locked until the transaction ends, when they can do that with it and saw it as it is
 * now. Whether they may at all comes first, then what its status allows (409 `EXPENSE_LOCKED`).
 */
export async function takeFor(
  scope: CompanyScope,
  id: string,
  action: ExpenseAction | ((expense: ExpenseFacts) => ExpenseAction),
  { by, basedOn }: Change,
): Promise<ExpenseResult> {
  const [row] = await scope
    .select()
    .from(expenses)
    .where(and(eq(expenses.id, id), withinReach(by)))
    .for('update');
  if (row === undefined) return 'not-found';
  const facts = factsOf(row);
  const refusal = refusalFor(typeof action === 'string' ? action : action(facts), by, facts);
  if (refusal !== undefined) return refusal;
  return row.updatedAt.getTime() === basedOn.getTime() ? { row } : 'changed-meanwhile';
}

const approvers = roles.filter((role) => can(role, 'expenses:approve'));

/** Tells everyone who can approve it that someone sent one: one line per sender (§10). */
async function tellApprovers(
  scope: CompanyScope,
  sender: Asker,
  paidByUserId: string | null,
  now: Date,
): Promise<void> {
  const people = await scope
    .select({ id: memberships.id, userId: memberships.userId, role: memberships.role })
    .from(memberships)
    .where(or(inArray(memberships.role, approvers), eq(memberships.userId, sender.userId)));
  const id = people.find(({ userId }) => userId === sender.userId)?.id;
  if (id === undefined) return;
  await notify(
    scope,
    {
      recipients: people
        .filter((person) => mayDecide(person, paidByUserId))
        .map(({ userId }) => userId),
      type: 'expense.sent',
      subject: { kind: 'sender', id },
      actorUserId: sender.userId,
      params: {},
    },
    now,
  );
}

const idAndName = ({ id, name }: NamedMember): ExpensePerson => ({ id, name });

/** Finds people by their account's ID: null for someone who was deleted. */
export function peopleBy(members: ReadonlyMap<string, NamedMember>) {
  const person = (userId: string | null): ExpensePerson | null => {
    const found = userId === null ? undefined : members.get(userId);
    return found === undefined ? null : idAndName(found);
  };
  return {
    person,
    paidBy: (row: Pick<ExpenseRow, 'paidBy' | 'paidByUserId'>): PaidBy =>
      row.paidBy === 'company'
        ? { payer: 'company' }
        : { payer: 'person', person: person(row.paidByUserId) },
  };
}

export type Expenses = ReturnType<typeof createExpenses>;

export function createExpenses({ names, transaction, receipts }: ExpenseSources) {
  /** Work on the company's expenses, one at a time, and again when it clashes with someone else's. */
  const write = <R>(
    companyId: string,
    work: (scope: CompanyScope, country: CountryCode) => Promise<R>,
  ): Promise<R> =>
    retryOnClash(() => transaction(companyId, (scope, { country }) => work(scope, country)));

  /** The account of whoever paid, as `asker` may name them. `had` stays, though switched off. */
  async function payerFor(
    scope: CompanyScope,
    asker: Asker,
    memberId: string | null,
    had: string | null,
  ): Promise<{ userId: string | null } | ExpenseProblem> {
    if (memberId === null) return { userId: null };
    const [member] = await scope
      .select({ userId: memberships.userId, status: memberships.status })
      .from(memberships)
      .where(eq(memberships.id, memberId));
    const isTheirs = member?.userId === asker.userId;
    // An Employee only names themselves, and learns nothing about anyone else's ID.
    if (member === undefined || !(isTheirs || reachOf(asker.role, 'expenses:write') === 'all')) {
      return { field: 'paidBy', code: 'not-found' };
    }
    if (member.status !== 'active' && member.userId !== had) {
      return { field: 'paidBy', code: 'inactive' };
    }
    return { userId: member.userId };
  }

  /** The columns of what someone typed, checked against the day, the country and the people. */
  async function columnsFor(
    scope: CompanyScope,
    country: CountryCode,
    details: ExpenseDetails,
    { by, had, now }: { by: Asker; had: string | null; now: Date },
  ) {
    const today = todayAt(country, now);
    const smallBusinessExempt = await isVatExempt(scope);
    const problem = expenseProblem(details, { country, smallBusinessExempt, today });
    if (problem !== undefined) return problem;
    const payer = await payerFor(scope, by, details.paidBy, had);
    if ('field' in payer) return payer;
    const { spentOn, supplier, description, amount } = details;
    const vat = expenseVat(details, { country, smallBusinessExempt, on: spentOn });
    const isApproved = startsApproved(by, payer.userId);
    return {
      columns: {
        spentOn,
        supplier,
        description,
        amount,
        vatRate: vat?.basisPoints ?? null,
        vatAmount: vat?.vat ?? null,
        paidBy: payer.userId === null ? ('company' as const) : ('person' as const),
        paidByUserId: payer.userId,
        status: isApproved ? ('approved' as const) : ('waiting' as const),
        reason: null,
        decidedBy: isApproved ? by.userId : null,
        decidedAt: isApproved ? now : null,
        keepUntil: isApproved ? expenseKeptUntil(country, spentOn) : null,
      },
    };
  }

  /** Whether the company has room for this many more bytes of receipts, besides one it replaces. */
  async function hasRoomFor(scope: CompanyScope, bytes: number, replaced = 0): Promise<boolean> {
    const [all] = await scope.select({ bytes: sum(expenses.receiptBytes) }).from(expenses);
    return Number(all?.bytes ?? 0) - replaced + bytes <= maxCompanyReceiptBytes;
  }

  const find = async (scope: CompanyScope, asker: Asker, id: string) =>
    (
      await scope
        .select()
        .from(expenses)
        .where(and(eq(expenses.id, id), withinReach(asker)))
    )[0];

  /** The receipt of a cancelled expense, saved again for the one that corrects it (§4). */
  async function copyReceipt(
    scope: CompanyScope,
    asker: Asker,
    { from, to }: { from: string; to: string },
  ): Promise<StoredReceipt | ExpenseRefusal> {
    const source = await find(scope, asker, from);
    if (source === undefined || refusalFor('copy', asker, factsOf(source)) !== undefined) {
      return 'no-such-receipt';
    }
    const receipt = await receipts.open(scope.companyId, source);
    if (receipt === undefined) return 'receipt-damaged';
    if (receipt === null) return 'no-such-receipt';
    return receipts.save(scope.companyId, to, receipt);
  }

  return {
    write,

    /** One expense as `asker` may see it, with what they can do now, or undefined. */
    async one(scope: CompanyScope, asker: Asker, id: string): Promise<Expense | undefined> {
      const row = await find(scope, asker, id);
      if (row === undefined) return undefined;
      const { person, paidBy } = peopleBy(await readMembers(scope, names));
      const done = (by: string | null, at: Date | null): DoneBy | null =>
        at === null ? null : { person: person(by), at: at.toISOString() };
      const { vatRate, vatAmount } = row;
      const added = done(row.receiptAddedBy, row.receiptAddedAt);
      return {
        id,
        spentOn: row.spentOn,
        supplier: row.supplier,
        description: row.description,
        amount: row.amount,
        vat:
          vatRate === null || vatAmount === null
            ? null
            : { basisPoints: vatRate, net: row.amount - vatAmount, vat: vatAmount },
        paidBy: paidBy(row),
        status: row.status,
        reason: row.reason,
        enteredBy: person(row.createdBy),
        enteredAt: row.createdAt.toISOString(),
        decided: done(row.decidedBy, row.decidedAt),
        cancelled: done(row.cancelledBy, row.cancelledAt),
        repaidOn: row.repaidOn,
        repaidBy: person(row.repaidBy),
        receipt:
          row.receiptType === null || row.receiptBytes === null || added === null
            ? null
            : { type: row.receiptType, bytes: row.receiptBytes, added },
        actions: actionsFor(asker, factsOf(row)),
        updatedAt: row.updatedAt.toISOString(),
      };
    },

    /** What the form and the filters need: an Employee only ever names themselves. */
    async basis(scope: CompanyScope, asker: Asker, today: IsoDate): Promise<ExpenseBasis> {
      const [members, smallBusinessExempt] = await Promise.all([
        readMembers(scope, names),
        isVatExempt(scope),
      ]);
      const me = members.get(asker.userId);
      if (me === undefined) throw new Error('a signed-in person without a membership');
      const people = reachOf(asker.role, 'expenses:write') === 'all' ? [...members.values()] : [me];
      return { today, smallBusinessExempt, me: me.id, people };
    },

    /** Adds one in the name of whoever is signed in. */
    async create(
      scope: CompanyScope,
      { receiptFrom, ...details }: ExpenseNew,
      { by, now }: Omit<Change, 'basedOn'>,
    ): Promise<ExpenseResult> {
      const { companyId } = scope;
      const id = randomUUID();
      const copied =
        receiptFrom === null ? null : await copyReceipt(scope, by, { from: receiptFrom, to: id });
      if (copied !== null && !(typeof copied === 'object' && 'receiptFile' in copied))
        return copied;
      const result = await write<ExpenseResult>(companyId, async (inside, country) => {
        const checked = await columnsFor(inside, country, details, { by, had: null, now });
        if ('field' in checked) return checked;
        if (copied !== null && !(await hasRoomFor(inside, copied.receiptBytes))) {
          return 'receipts-full';
        }
        const { columns } = checked;
        await inside.insert(expenses).values({
          id,
          ...columns,
          ...(copied === null ? {} : { ...copied, receiptAddedBy: by.userId, receiptAddedAt: now }),
          createdBy: by.userId,
          createdAt: now,
          updatedAt: now,
        });
        if (columns.status === 'waiting') {
          await tellApprovers(inside, by, columns.paidByUserId, now);
        }
        const [row] = await inside.select().from(expenses).where(eq(expenses.id, id));
        return row === undefined ? 'not-found' : { row };
      });
      if (isRefused(result)) await receipts.remove(companyId, copied?.receiptFile ?? null);
      return result;
    },

    /** Saves a change to one that waits or was rejected, which sends that one again (§4). */
    save(
      companyId: string,
      id: string,
      details: ExpenseDetails,
      change: Change,
    ): Promise<ExpenseResult> {
      const { by, now } = change;
      return write(companyId, async (scope, country) => {
        const taken = await takeFor(scope, id, 'change', change);
        if (isRefused(taken)) return taken;
        const { row } = taken;
        const had = row.paidByUserId;
        const checked = await columnsFor(scope, country, details, { by, had, now });
        if ('field' in checked) return checked;
        const { columns } = checked;
        const saved = { ...columns, updatedAt: after(row, now) };
        await scope.update(expenses).set(saved).where(eq(expenses.id, id));
        // Who approves one that still waits has heard of it already.
        if (row.status === 'rejected' && columns.status === 'waiting') {
          await tellApprovers(scope, by, columns.paidByUserId, now);
        }
        return { row: { ...row, ...saved } };
      });
    },

    /** Deletes one that waits or was rejected, with its receipt. */
    async remove(companyId: string, id: string, change: Change): Promise<ExpenseResult> {
      const result = await write<ExpenseResult>(companyId, async (scope) => {
        const taken = await takeFor(scope, id, 'delete', change);
        if (!isRefused(taken)) await scope.delete(expenses).where(eq(expenses.id, id));
        return taken;
      });
      if (!isRefused(result)) await receipts.remove(companyId, result.row.receiptFile);
      return result;
    },

    /**
     * Adds a receipt that was checked, or replaces the one of an expense that still waits. Null
     * takes it away.
     */
    async setReceipt(
      companyId: string,
      id: string,
      receipt: Receipt | null,
      change: Change,
    ): Promise<ExpenseResult> {
      const { by, now } = change;
      const stored = receipt === null ? null : await receipts.save(companyId, id, receipt);
      const result = await write<ExpenseResult>(companyId, async (scope) => {
        const isAdded = ({ hasReceipt }: ExpenseFacts) => receipt !== null && !hasReceipt;
        const taken = await takeFor(
          scope,
          id,
          (expense) => (isAdded(expense) ? 'addReceipt' : 'replaceReceipt'),
          change,
        );
        if (isRefused(taken)) return taken;
        const { row } = taken;
        if (
          stored !== null &&
          !(await hasRoomFor(scope, stored.receiptBytes, row.receiptBytes ?? 0))
        ) {
          return 'receipts-full';
        }
        await scope
          .update(expenses)
          .set({
            ...(stored ?? {
              receiptFile: null,
              receiptType: null,
              receiptBytes: null,
              receiptSha256: null,
            }),
            receiptAddedBy: stored === null ? null : by.userId,
            receiptAddedAt: stored === null ? null : now,
            updatedAt: after(row, now),
          })
          .where(eq(expenses.id, id));
        return taken;
      });
      // The new file when it wasn't taken, and otherwise the one it replaced.
      await receipts.remove(
        companyId,
        isRefused(result) ? (stored?.receiptFile ?? null) : result.row.receiptFile,
      );
      return result;
    },

    /** The receipt itself, for whoever can open the expense. */
    async receiptOf(
      scope: CompanyScope,
      asker: Asker,
      id: string,
    ): Promise<{ receipt: Receipt; spentOn: IsoDate } | 'not-found' | 'receipt-damaged'> {
      const row = await find(scope, asker, id);
      if (row === undefined) return 'not-found';
      const receipt = await receipts.open(scope.companyId, row);
      if (receipt === undefined) return 'receipt-damaged';
      return receipt === null ? 'not-found' : { receipt, spentOn: row.spentOn };
    },
  };
}

/** Whether the company has any expense, which locks its country (§10, SPEC-company §7). */
export const hasExpenses = async (scope: CompanyScope): Promise<boolean> =>
  (await scope.count(expenses)) > 0;

/** An expense in the notification list: its supplier and its page, for whoever can open it. */
export const expenseResolver: Resolver = async (scope, viewer, ids) => {
  const resolved = new Map<string, Resolved>();
  if (ids.length === 0 || !can(viewer.role, 'expenses:read')) return resolved;
  const rows = await scope
    .select({ id: expenses.id, supplier: expenses.supplier })
    .from(expenses)
    .where(and(inArray(expenses.id, [...ids]), withinReach(viewer)));
  for (const { id, supplier } of rows) {
    resolved.set(id, { label: supplier, path: `/expenses/${id}` });
  }
  return resolved;
};

/** Someone who sent expenses, for whoever approves them: what they have waiting. */
export const senderResolver =
  (names: Names): Resolver =>
  async (scope, viewer, ids) => {
    if (ids.length === 0 || !can(viewer.role, 'expenses:approve')) return new Map();
    const members = await readMembers(scope, names);
    return new Map(
      [...members.values()]
        .filter(({ id }) => ids.includes(id))
        .map(({ id, name }): [string, Resolved] => [
          id,
          { label: name, path: `/expenses?status=waiting&person=${id}` },
        ]),
    );
  };
