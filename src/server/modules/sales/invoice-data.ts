// Invoices in exports and deletions (SPEC-sales §11, §12, T43, T45), for the module's handler in
// personal-data.ts.
// - The company's export has every invoice, its lines, what it printed, its payment and its PDF (T44). A
//   customer's has the ones for them, without the staff. A person's says which they created, issued or
//   marked as paid, by number and date.
// - Deleting a customer deletes the drafts for them, which have no PDF. Issued invoices stay unchanged
//   until the date the law asks for (GDPR Art. 17(3)(b)), without the link to the customer.
// - Deleting a person empties who created, issued and paid an invoice. No invoice prints a member of
//   staff.
import { and, asc, eq, inArray, isNotNull, isNull, max, or } from 'drizzle-orm';
import type { PrintedPayee } from '../../../shared/sales/printed.ts';
import { invoiceLines, invoices } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, ExportContext, ExportOut, Outcome, Subject } from '../privacy/types.ts';
import {
  buyerCells,
  buyerHeader,
  contentOf,
  exportPdfs,
  lineCells,
  lineHeader,
  linesOfEach,
  sellerIn,
  textCells,
  textHeader,
} from './export-parts.ts';
import type { DocumentPdfs } from './pdfs.ts';

type Row = typeof invoices.$inferSelect;

const about = {
  all: {
    en: 'Every invoice, drafts too (they have no number): number, customer, the quote it’s from, issue and due dates, days of supply, reference, text, the day it was paid (paid_on), and who created and issued it and entered the payment. A cancellation invoice (kind) names the invoice it cancels by ID, number and date, and says when the money went back (repaid_on). An issued one has what it printed: your company’s details and bank accounts (decrypted), the customer’s name and address, notes and totals, what was confirmed when it went out, and the last day the app keeps it. Amounts are in öre or cents. People are named by the member_id in identity/members.csv.',
    sv: 'Alla fakturor, även utkast (de saknar nummer): nummer, kund, offerten den kom från, fakturadatum och förfallodag, leveransdagar, referens, text, dagen den betalades (paid_on), och vem som skapade och utfärdade den och angav betalningen. En kreditfaktura (kind) anger fakturan den krediterar med ID, nummer och datum, och när pengarna betalades tillbaka (repaid_on). En utfärdad faktura har det som trycktes: företagets uppgifter och bankkonton (i klartext), kundens namn och adress, noteringar och summor, vad som bekräftades när den utfärdades, och den sista dagen appen sparar den. Belopp anges i ören eller cent. Personer anges med member_id från identity/members.csv.',
    de: 'Alle Rechnungen, auch Entwürfe (ohne Nummer): Nummer, Kunde, zugehöriges Angebot, Rechnungsdatum und Fälligkeit, Leistungszeitraum, Referenz, Text, der Tag der Zahlung (paid_on), und wer sie angelegt und ausgestellt und die Zahlung eingetragen hat. Eine Stornorechnung (kind) nennt die stornierte Rechnung mit ID, Nummer und Datum, und wann das Geld erstattet wurde (repaid_on). Eine ausgestellte Rechnung enthält, was gedruckt wurde: Angaben und Bankverbindungen Ihres Unternehmens (entschlüsselt), Name und Anschrift des Kunden, Hinweise und Summen, was beim Ausstellen bestätigt wurde, und den letzten Tag, an dem die App sie aufbewahrt. Beträge stehen in Öre oder Cent. Personen sind mit der member_id aus identity/members.csv angegeben.',
    ar: 'كل الفواتير بما فيها المسودات (بلا رقم): الرقم والعميل وعرض السعر الذي أُنشئت منه وتاريخ الإصدار والاستحقاق وأيام التوريد والمرجع والنص ويوم الدفع (paid_on) ومن أنشأها ومن أصدرها ومن سجّل الدفع. وتذكر فاتورة الإلغاء (kind) الفاتورة التي تلغيها بمعرّفها ورقمها وتاريخها، ومتى رُدّ المبلغ (repaid_on). وتضم الفاتورة الصادرة ما طُبع فيها: بيانات شركتك وحساباتها المصرفية (بعد فك تشفيرها) واسم العميل وعنوانه والملاحظات والمجاميع، وما جرى تأكيده عند إصدارها، وآخر يوم يحتفظ بها التطبيق. المبالغ بالأوره أو السنت. يُشار إلى الأشخاص بالمعرّف member_id الموجود في identity/members.csv.',
  },
  allWithLines: {
    en: 'The same invoices as in invoices.csv, each with its lines.',
    sv: 'Samma fakturor som i invoices.csv, var och en med sina rader.',
    de: 'Dieselben Rechnungen wie in invoices.csv, jede mit ihren Positionen.',
    ar: 'الفواتير نفسها الموجودة في invoices.csv، كل منها مع بنودها.',
  },
  lines: {
    en: 'The lines of every invoice: description, quantity (in thousandths), unit, net unit price and net amount (in öre or cents), and VAT rate (in hundredths of a percent).',
    sv: 'Raderna i alla fakturor: beskrivning, antal (i tusendelar), enhet, pris per enhet och belopp utan moms (i ören eller cent) och momssats (i hundradels procent).',
    de: 'Die Positionen aller Rechnungen: Beschreibung, Menge (in Tausendsteln), Einheit, Einzelpreis und Betrag netto (in Öre oder Cent) und Steuersatz (in Hundertstel Prozent).',
    ar: 'بنود كل الفواتير: الوصف والكمية (بأجزاء الألف) والوحدة وسعر الوحدة والمبلغ دون ضريبة (بالأوره أو السنت) ونسبة الضريبة (بأجزاء المئة من النسبة المئوية).',
  },
  customer: {
    en: 'The invoices for the customer: number, issue and due dates, days of supply, reference, text and lines, when it was paid or repaid, for a cancellation the invoice it cancels, and for an issued one the name and address it printed, its notes and its totals. Amounts are in öre or cents, quantities in thousandths and VAT rates in hundredths of a percent.',
    sv: 'Fakturorna till kunden: nummer, fakturadatum och förfallodag, leveransdagar, referens, text och rader, när den betalades eller återbetalades, för en kreditfaktura vilken faktura den krediterar, och för en utfärdad faktura namnet och adressen som trycktes, noteringar och summor. Belopp anges i ören eller cent, antal i tusendelar och momssatser i hundradels procent.',
    de: 'Die Rechnungen an den Kunden: Nummer, Rechnungsdatum und Fälligkeit, Leistungszeitraum, Referenz, Text und Positionen, wann sie bezahlt oder erstattet wurde, bei einer Stornorechnung die stornierte Rechnung, und bei einer ausgestellten der gedruckte Name samt Anschrift, Hinweise und Summen. Beträge stehen in Öre oder Cent, Mengen in Tausendsteln und Steuersätze in Hundertstel Prozent.',
    ar: 'فواتير العميل: الرقم وتاريخ الإصدار والاستحقاق وأيام التوريد والمرجع والنص والبنود ومتى دُفعت أو رُدّ مبلغها، ولفاتورة الإلغاء الفاتورة التي تلغيها، وللفاتورة الصادرة الاسم والعنوان المطبوعان فيها وملاحظاتها ومجاميعها. المبالغ بالأوره أو السنت، والكميات بأجزاء الألف، ونسب الضريبة بأجزاء المئة من النسبة المئوية.',
  },
  pdfs: {
    en: 'The PDF of every issued invoice above, as it was made. An invoice without one here has none: its file was changed or lost.',
    sv: 'PDF-filen för varje utfärdad faktura ovan, som den gjordes. En faktura utan fil här har ingen: filen har ändrats eller försvunnit.',
    de: 'Die PDF-Datei jeder oben genannten ausgestellten Rechnung, wie sie erstellt wurde. Fehlt hier eine, wurde ihre Datei geändert oder ging verloren.',
    ar: 'ملف PDF لكل فاتورة صادرة مذكورة أعلاه كما أُنشئ. والفاتورة التي لا ملف لها هنا تغيّر ملفها أو فُقد.',
  },
  person: {
    en: 'The invoices they created (created), issued (issued) or entered a payment for (paid): number, date, and when each was created. What’s in them isn’t here: it’s about the customer.',
    sv: 'Fakturorna personen har skapat (created), utfärdat (issued) eller angett en betalning för (paid): nummer, datum, och när var och en skapades. Innehållet finns inte här: det handlar om kunden.',
    de: 'Die Rechnungen, die die Person angelegt (created) oder ausgestellt (issued) oder deren Zahlung sie eingetragen (paid) hat: Nummer, Datum, und wann jede angelegt wurde. Der Inhalt steht nicht hier: Er betrifft den Kunden.',
    ar: 'الفواتير التي أنشأها الشخص (created) أو أصدرها (issued) أو سجّل دفعها (paid): الرقم والتاريخ ومتى أُنشئت كل منها. محتواها غير موجود هنا لأنه يخص العميل.',
  },
} satisfies Record<string, Described>;

const isDraft = isNull(invoices.number);
const isIssued = isNotNull(invoices.number);
const forCustomer = (customerId: string) => eq(invoices.customerId, customerId);
/** Where an invoice names someone: who created it, issued it, and entered its payment. */
const people = ['createdBy', 'issuedBy', 'paidBy'] as const;
/** The invoices a person created, issued or entered a payment for. */
const workedOnBy = (userId: string) => or(...people.map((by) => eq(invoices[by], userId)));

const oldestFirst = [asc(invoices.createdAt), asc(invoices.id)] as const;

const invoiceIn = (row: Row) => ({
  id: row.id,
  kind: row.kind,
  number: row.number,
  datedOn: row.datedOn,
  dueOn: row.dueOn,
  paidOn: row.paidOn,
  repaidOn: row.repaidOn,
  cancelsInvoiceId: row.cancelsInvoiceId,
  cancelsNumber: row.cancelsNumber,
  cancelsDatedOn: row.cancelsDatedOn,
  supplyFrom: row.supplyFrom,
  supplyTo: row.supplyTo,
  paymentTermsDays: row.paymentTermsDays,
  ...contentOf(row),
});

const pdfFolder = 'files/sales/invoices';

export async function exportInvoices(
  ctx: ExportContext,
  { cipher, pdfs }: { cipher: FieldCipher; pdfs: DocumentPdfs },
  out: ExportOut,
): Promise<void> {
  const { scope } = ctx;
  const rows = await scope
    .select()
    .from(invoices)
    .orderBy(...oldestFirst);
  const lines = await scope
    .select()
    .from(invoiceLines)
    .orderBy(asc(invoiceLines.invoiceId), asc(invoiceLines.position));
  const linesIn = linesOfEach(lines, (line) => line.invoiceId);
  const save = out.folder(pdfFolder, about.pdfs);
  const pdfOf = await exportPdfs(ctx, 'invoice', rows, { pdfs, save });
  const sellers = new Map(rows.map((row) => [row.id, sellerIn<PrintedPayee>(cipher, row)]));
  await out.json(
    'sales/invoices.json',
    {
      invoices: rows.map((row) => ({
        ...invoiceIn(row),
        seller: sellers.get(row.id) ?? null,
        customerId: row.customerId,
        quoteId: row.quoteId,
        confirmed: row.confirmed,
        keepUntil: row.keepUntil,
        createdByMemberId: row.createdBy,
        issuedByMemberId: row.issuedBy,
        paidByMemberId: row.paidBy,
        pdf: pdfOf(row.id),
        lines: linesIn(row.id),
      })),
    },
    about.allWithLines,
  );
  await out.csv(
    'sales/invoices.csv',
    [
      'id',
      'kind',
      'number',
      'customer_id',
      'quote_id',
      'dated_on',
      'due_on',
      'paid_on',
      'repaid_on',
      'cancels_invoice_id',
      'cancels_number',
      'cancels_dated_on',
      'supply_from',
      'supply_to',
      'payment_terms_days',
      ...textHeader,
      'seller_bankgiro',
      'seller_plusgiro',
      'seller_iban',
      'seller_bic',
      ...buyerHeader,
      'confirmed',
      'keep_until',
      'created_by_member_id',
      'issued_by_member_id',
      'paid_by_member_id',
      'pdf',
      'created_at',
      'updated_at',
    ],
    rows.map((row) => {
      const seller = sellers.get(row.id) ?? null;
      return [
        row.id,
        row.kind,
        row.number,
        row.customerId,
        row.quoteId,
        row.datedOn,
        row.dueOn,
        row.paidOn,
        row.repaidOn,
        row.cancelsInvoiceId,
        row.cancelsNumber,
        row.cancelsDatedOn,
        row.supplyFrom,
        row.supplyTo,
        row.paymentTermsDays,
        ...textCells(row, seller),
        seller?.bank.bankgiro ?? null,
        seller?.bank.plusgiro ?? null,
        seller?.bank.iban ?? null,
        seller?.bank.bic ?? null,
        ...buyerCells(row),
        row.confirmed,
        row.keepUntil,
        row.createdBy,
        row.issuedBy,
        row.paidBy,
        pdfOf(row.id),
        row.createdAt,
        row.updatedAt,
      ];
    }),
    about.all,
  );
  await out.csv(
    'sales/invoice-lines.csv',
    ['invoice_id', ...lineHeader],
    lines.map((line) => [line.invoiceId, ...lineCells(line)]),
    about.lines,
  );
}

export async function exportInvoicesOf(
  ctx: ExportContext,
  subject: Subject,
  pdfs: DocumentPdfs,
  out: ExportOut,
): Promise<void> {
  const { scope } = ctx;
  if (subject.kind === 'member') {
    const rows = await scope
      .select({
        number: invoices.number,
        datedOn: invoices.datedOn,
        createdAt: invoices.createdAt,
        createdBy: invoices.createdBy,
        issuedBy: invoices.issuedBy,
        paidBy: invoices.paidBy,
      })
      .from(invoices)
      .where(workedOnBy(subject.userId))
      .orderBy(...oldestFirst);
    await out.csv(
      'sales/invoices-worked-on.csv',
      ['number', 'dated_on', 'created', 'issued', 'paid', 'created_at'],
      rows.map((row) => [
        row.number,
        row.datedOn,
        row.createdBy === subject.userId,
        row.issuedBy === subject.userId,
        row.paidBy === subject.userId,
        row.createdAt,
      ]),
      about.person,
    );
    return;
  }
  const rows = await scope
    .select()
    .from(invoices)
    .where(forCustomer(subject.customerId))
    .orderBy(...oldestFirst);
  const ids = rows.map(({ id }) => id);
  const lines =
    ids.length === 0
      ? []
      : await scope
          .select()
          .from(invoiceLines)
          .where(inArray(invoiceLines.invoiceId, ids))
          .orderBy(asc(invoiceLines.position));
  const linesIn = linesOfEach(lines, (line) => line.invoiceId);
  const save = out.folder(pdfFolder, about.pdfs);
  const pdfOf = await exportPdfs(ctx, 'invoice', rows, { pdfs, save });
  await out.json(
    'sales/invoices.json',
    {
      invoices: rows.map((row) => ({
        ...invoiceIn(row),
        pdf: pdfOf(row.id),
        lines: linesIn(row.id),
      })),
    },
    about.customer,
  );
}

/** What deleting someone does to the invoices. */
export async function invoiceOutcomes(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  if (subject.kind === 'member') {
    const rows = await scope.count(invoices, workedOnBy(subject.userId));
    return [{ table: 'invoices', action: 'anonymised', rows }];
  }
  const theirs = forCustomer(subject.customerId);
  const deleted = await scope.count(invoices, and(theirs, isDraft));
  const kept = await scope.count(invoices, and(theirs, isIssued));
  const [last] = await scope
    .select({ until: max(invoices.keepUntil) })
    .from(invoices)
    .where(and(theirs, isIssued));
  return [
    { table: 'invoices', action: 'deleted', rows: deleted },
    ...(last?.until == null
      ? []
      : [
          {
            table: 'invoices' as const,
            action: 'kept' as const,
            rows: kept,
            until: last.until,
            why: 'issued-invoices' as const,
          },
        ]),
  ];
}

/** Takes someone out of the invoices. An issued one lets go of its links, and of nothing else (§8). */
export async function eraseFromInvoices(scope: CompanyScope, subject: Subject): Promise<void> {
  if (subject.kind === 'member') {
    for (const by of people) {
      await scope
        .update(invoices)
        .set({ [by]: null })
        .where(eq(invoices[by], subject.userId));
    }
    return;
  }
  const theirs = forCustomer(subject.customerId);
  // The lines go with their invoices.
  await scope.delete(invoices).where(and(theirs, isDraft));
  await scope.update(invoices).set({ customerId: null }).where(theirs);
}
