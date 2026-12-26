// The expenses' part in exports and deletions (SPEC-finance §10, SPEC-privacy §4 to §7, T50).
// - The company's export has everything, with the receipts decrypted and named by day. A person's has
//   the expenses they entered or paid, with their receipts, and nobody else's name. A customer's has
//   nothing: expenses aren't linked to customers.
// - Deleting a person deletes their waiting and rejected expenses. The approved and cancelled ones stay
//   until the date the law asks for (GDPR Art. 17(3)(b)) and show "A former member". The deletion
//   page says how many, and until when.
// - The page also says what's still open with them, so the Owner can settle it first.
import { and, asc, eq, inArray, isNull, max, ne, not, or, type SQL } from 'drizzle-orm';
import type { UnsettledExpenses } from '../../../shared/privacy/api.ts';
import { expenses } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type {
  Described,
  ExportContext,
  ExportOut,
  Outcome,
  PersonalDataHandler,
  Subject,
} from '../privacy/types.ts';
import type { ExpenseRow } from './expenses.ts';
import { isToPayBack } from './list.ts';
import type { Receipts } from './receipts.ts';

const about = {
  all: {
    en: 'Every expense: the day it was paid, supplier, what it was for, amount and the VAT in it, who paid, status and reason, who entered, approved or rejected, cancelled and paid it back, and when, until when it’s kept, and its receipt’s file. Amounts are in öre or cents and VAT rates in hundredths of a percent. People are named by the member_id in identity/members.csv.',
    sv: 'Alla utlägg och utgifter: betaldagen, leverantör, vad det gällde, belopp och momsen i det, vem som betalade, status och orsak, vem som lade in, godkände eller avslog, makulerade och betalade tillbaka, och när, hur länge utgiften sparas och kvittots fil. Belopp anges i ören eller cent och momssatser i hundradels procent. Personer anges med member_id från identity/members.csv.',
    de: 'Alle Ausgaben: Zahltag, Lieferant, wofür, Betrag und die enthaltene Umsatzsteuer, wer bezahlt hat, Status und Grund, wer sie wann eingetragen, genehmigt oder abgelehnt, storniert und erstattet hat, bis wann sie aufbewahrt wird, und die Datei des Belegs. Beträge stehen in Öre oder Cent, Steuersätze in Hundertstel Prozent. Personen sind mit der member_id aus identity/members.csv angegeben.',
    ar: 'كل المصروفات: يوم الدفع والمورّد والغرض والمبلغ والضريبة المضمّنة فيه ومن دفع والحالة والسبب، ومن أدخل المصروف ومن وافق عليه أو رفضه ومن ألغاه ومن ردّ المبلغ ومتى، وحتى متى يُحفظ، وملف الإيصال. المبالغ بالأوره أو السنت، ونسب الضريبة بأجزاء المئة من النسبة المئوية. يُشار إلى الأشخاص بالمعرّف member_id الموجود في identity/members.csv.',
  },
  person: {
    en: 'The expenses they entered (entered) or paid (paid): the day, supplier, what it was for, amount and the VAT in it, status and reason, when it was decided, cancelled and paid back, and its receipt’s file. Amounts are in öre or cents and VAT rates in hundredths of a percent.',
    sv: 'Utgifterna personen har lagt in (entered) eller betalat (paid): dagen, leverantör, vad det gällde, belopp och momsen i det, status och orsak, när den avgjordes, makulerades och betalades tillbaka, och kvittots fil. Belopp anges i ören eller cent och momssatser i hundradels procent.',
    de: 'Die Ausgaben, die die Person eingetragen (entered) oder bezahlt (paid) hat: Tag, Lieferant, wofür, Betrag und die enthaltene Umsatzsteuer, Status und Grund, wann über sie entschieden, sie storniert und erstattet wurde, und die Datei des Belegs. Beträge stehen in Öre oder Cent, Steuersätze in Hundertstel Prozent.',
    ar: 'المصروفات التي أدخلها الشخص (entered) أو دفعها (paid): اليوم والمورّد والغرض والمبلغ والضريبة المضمّنة فيه والحالة والسبب، ومتى بُتّ فيه ومتى أُلغي ومتى رُدّ المبلغ، وملف الإيصال. المبالغ بالأوره أو السنت، ونسب الضريبة بأجزاء المئة من النسبة المئوية.',
  },
  receipts: {
    en: 'The receipts of the expenses above, named by the day of the expense and a number. An expense that has a receipt but no file here has none left: its file was changed or lost.',
    sv: 'Kvittona till utgifterna ovan, med utgiftens dag och ett nummer som namn. En utgift som har ett kvitto men ingen fil här har inget kvar: filen har ändrats eller försvunnit.',
    de: 'Die Belege zu den Ausgaben oben, benannt nach dem Tag der Ausgabe und einer Nummer. Fehlt hier die Datei einer Ausgabe mit Beleg, wurde sie geändert oder ging verloren.',
    ar: 'إيصالات المصروفات المذكورة أعلاه، مسمّاة بيوم المصروف ورقم. والمصروف الذي له إيصال ولا ملف له هنا تغيّر ملفه أو فُقد.',
  },
} satisfies Record<string, Described>;

/** What they entered or paid. */
const theirs = (userId: string) =>
  or(eq(expenses.createdBy, userId), eq(expenses.paidByUserId, userId)) as SQL;
/** Once approved, an expense stays, cancelled or not. */
const mustStay = inArray(expenses.status, ['approved', 'cancelled']);
/** The columns that name someone. */
const namedIn = [
  'createdBy',
  'paidByUserId',
  'decidedBy',
  'cancelledBy',
  'repaidBy',
  'receiptAddedBy',
] as const;

const oldestFirst = [asc(expenses.spentOn), asc(expenses.createdAt), asc(expenses.id)] as const;

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  if (subject.kind === 'customer') return [];
  const { userId } = subject;
  const own = theirs(userId);
  const [deleted, kept, anonymised, [last]] = await Promise.all([
    scope.count(expenses, and(own, not(mustStay))),
    scope.count(expenses, and(own, mustStay)),
    // Other people's, which they decided about, paid back or added the receipt to.
    scope.count(
      expenses,
      and(
        or(...namedIn.map((column) => eq(expenses[column], userId))),
        // `not(own)` would leave out the ones with an empty column: SQL's null is never equal.
        or(isNull(expenses.createdBy), ne(expenses.createdBy, userId)),
        or(isNull(expenses.paidByUserId), ne(expenses.paidByUserId, userId)),
      ),
    ),
    scope
      .select({ until: max(expenses.keepUntil) })
      .from(expenses)
      .where(and(own, mustStay)),
  ]);
  const outcomes: Outcome[] = [
    { table: 'expenses', action: 'deleted', rows: deleted },
    { table: 'expenses', action: 'anonymised', rows: anonymised },
  ];
  if (last?.until != null) {
    const { until } = last;
    outcomes.push({
      table: 'expenses',
      action: 'kept',
      rows: kept,
      until,
      why: 'approved-expenses',
    });
  }
  return outcomes.filter(({ rows }) => rows > 0);
}

/** What the Owner should settle with someone before deleting them (§10). */
export async function unsettledWith(
  scope: CompanyScope,
  userId: string,
): Promise<UnsettledExpenses> {
  const [waiting, toPayBack] = await Promise.all([
    scope.count(expenses, and(theirs(userId), eq(expenses.status, 'waiting'))),
    scope.count(expenses, and(eq(expenses.paidByUserId, userId), isToPayBack)),
  ]);
  return { waiting, toPayBack };
}

const receiptFolder = 'files/finance/receipts';

/**
 * Puts the receipts in the export, named by their expense's day and a number within it, and says
 * where each is. Null for an expense without one, and for a file that was changed or lost.
 */
async function exportReceipts(
  { scope }: Pick<ExportContext, 'scope'>,
  rows: readonly ExpenseRow[],
  { receipts, save }: { receipts: Receipts; save: ReturnType<ExportOut['folder']> },
): Promise<(id: string) => string | null> {
  const paths = new Map<string, string>();
  const onDay = new Map<string, number>();
  for (const row of rows) {
    const receipt = await receipts.open(scope.companyId, row);
    if (receipt === null || receipt === undefined) continue;
    const number = (onDay.get(row.spentOn) ?? 0) + 1;
    onDay.set(row.spentOn, number);
    const name = `${row.spentOn}-${number}.${receipt.type === 'pdf' ? 'pdf' : 'jpg'}`;
    paths.set(row.id, await save(name, receipt.bytes));
  }
  return (id) => paths.get(id) ?? null;
}

/** An expense without anyone's name, for both exports. */
const expenseIn = (row: ExpenseRow, receipt: string | null) => ({
  spentOn: row.spentOn,
  supplier: row.supplier,
  description: row.description,
  amount: row.amount,
  vatRate: row.vatRate,
  vatAmount: row.vatAmount,
  paidBy: row.paidBy,
  status: row.status,
  reason: row.reason,
  decidedAt: row.decidedAt,
  cancelledAt: row.cancelledAt,
  repaidOn: row.repaidOn,
  receipt,
  receiptAddedAt: row.receiptAddedAt,
  keepUntil: row.keepUntil,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export const financePersonalData = (receipts: Receipts): PersonalDataHandler => ({
  module: 'finance',
  tables: [expenses],
  noticeSections: ['finance.expenses'],

  async exportCompany(ctx, out) {
    const rows = await ctx.scope
      .select()
      .from(expenses)
      .orderBy(...oldestFirst);
    const save = out.folder(receiptFolder, about.receipts);
    const receiptOf = await exportReceipts(ctx, rows, { receipts, save });
    const all = rows.map((row) => ({
      id: row.id,
      ...expenseIn(row, receiptOf(row.id)),
      paidByMemberId: row.paidByUserId,
      createdByMemberId: row.createdBy,
      decidedByMemberId: row.decidedBy,
      cancelledByMemberId: row.cancelledBy,
      repaidByMemberId: row.repaidBy,
      receiptAddedByMemberId: row.receiptAddedBy,
    }));
    await out.json('finance/expenses.json', { expenses: all }, about.all);
    await out.csv(
      'finance/expenses.csv',
      [
        'id',
        'spent_on',
        'supplier',
        'description',
        'amount',
        'vat_rate',
        'vat_amount',
        'paid_by',
        'paid_by_member_id',
        'status',
        'reason',
        'created_by_member_id',
        'decided_by_member_id',
        'decided_at',
        'cancelled_by_member_id',
        'cancelled_at',
        'repaid_on',
        'repaid_by_member_id',
        'receipt',
        'receipt_added_by_member_id',
        'receipt_added_at',
        'keep_until',
        'created_at',
        'updated_at',
      ],
      all.map((one) => [
        one.id,
        one.spentOn,
        one.supplier,
        one.description,
        one.amount,
        one.vatRate,
        one.vatAmount,
        one.paidBy,
        one.paidByMemberId,
        one.status,
        one.reason,
        one.createdByMemberId,
        one.decidedByMemberId,
        one.decidedAt,
        one.cancelledByMemberId,
        one.cancelledAt,
        one.repaidOn,
        one.repaidByMemberId,
        one.receipt,
        one.receiptAddedByMemberId,
        one.receiptAddedAt,
        one.keepUntil,
        one.createdAt,
        one.updatedAt,
      ]),
      about.all,
    );
  },

  async exportPerson(ctx, subject, out) {
    if (subject.kind === 'customer') return;
    const { userId } = subject;
    const rows = await ctx.scope
      .select()
      .from(expenses)
      .where(theirs(userId))
      .orderBy(...oldestFirst);
    const save = out.folder(receiptFolder, about.receipts);
    const receiptOf = await exportReceipts(ctx, rows, { receipts, save });
    await out.json(
      'finance/expenses.json',
      {
        expenses: rows.map((row) => ({
          ...expenseIn(row, receiptOf(row.id)),
          entered: row.createdBy === userId,
          paid: row.paidByUserId === userId,
        })),
      },
      about.person,
    );
  },

  describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

  async erasePerson(ctx, subject) {
    if (subject.kind === 'customer') return [];
    const { scope, companyId } = ctx;
    const { userId } = subject;
    // Counted before anything goes, on the same transaction, so the answer is what happened.
    const done = await outcomesFor(scope, subject);
    const undecided = and(theirs(userId), not(mustStay));
    const files = await scope
      .select({ file: expenses.receiptFile })
      .from(expenses)
      .where(undecided);
    await scope.delete(expenses).where(undecided);
    ctx.afterCommit(() => receipts.remove(companyId, ...files.map(({ file }) => file)));
    for (const column of namedIn) {
      await scope
        .update(expenses)
        .set({ [column]: null })
        .where(eq(expenses[column], userId));
    }
    return done;
  },

  async eraseCompany(company) {
    await company.scope.delete(expenses);
    company.afterCommit(() => receipts.removeAll(company.companyId));
  },
});
