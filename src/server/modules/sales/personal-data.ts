// The sales module's part in exports and deletions (SPEC-sales §11, §12, SPEC-privacy §4 to §7, T42):
// quotes, their lines and the document counters, and invoices through invoice-data.ts (T43).
// - A customer's export has the quotes for them, with their lines, what each printed and its PDF (T44),
//   and nothing about the staff. A person's says which quotes they created and sent, by number and date.
// - Deleting a customer deletes their drafts and the quotes that weren't accepted, with their PDFs.
//   Accepted ones stay unchanged until the date the law asks for (GDPR Art. 17(3)(b)), without the link
//   to the customer. The deletion page says how many, and until when.
// - Deleting a person empties who created and sent a quote. No quote prints a member of staff.
import { and, asc, eq, inArray, isNotNull, max, ne, or } from 'drizzle-orm';
import {
  documentCounters,
  invoiceLines,
  invoices,
  quoteLines,
  quotes,
} from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';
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
import {
  eraseFromInvoices,
  exportInvoices,
  exportInvoicesOf,
  invoiceOutcomes,
} from './invoice-data.ts';
import type { DocumentPdfs } from './pdfs.ts';

type Row = typeof quotes.$inferSelect;

const about = {
  all: {
    en: 'Every quote, drafts too: number, status, customer, dates, reference, text, and who created and sent it. A sent quote has what it printed: your company’s details (decrypted), the customer’s name and address, notes and totals. Amounts are in öre or cents, quantities in thousandths and VAT rates in hundredths of a percent. People are named by the member_id in identity/members.csv.',
    sv: 'Alla offerter, även utkast: nummer, status, kund, datum, referens, text, och vem som skapade och skickade dem. En skickad offert har det som trycktes: företagets uppgifter (i klartext), kundens namn och adress, noteringar och summor. Belopp anges i ören eller cent, antal i tusendelar och momssatser i hundradels procent. Personer anges med member_id från identity/members.csv.',
    de: 'Alle Angebote, auch Entwürfe: Nummer, Status, Kunde, Daten, Referenz, Text, und wer sie angelegt und versendet hat. Ein versendetes Angebot enthält, was gedruckt wurde: Angaben Ihres Unternehmens (entschlüsselt), Name und Anschrift des Kunden, Hinweise und Summen. Beträge stehen in Öre oder Cent, Mengen in Tausendsteln und Steuersätze in Hundertstel Prozent. Personen sind mit der member_id aus identity/members.csv angegeben.',
    ar: 'كل عروض الأسعار بما فيها المسودات: الرقم والحالة والعميل والتواريخ والمرجع والنص ومن أنشأها ومن أرسلها. ويضم العرض المرسل ما طُبع فيه: بيانات شركتك (بعد فك تشفيرها) واسم العميل وعنوانه والملاحظات والمجاميع. المبالغ بالأوره أو السنت، والكميات بأجزاء الألف، ونسب الضريبة بأجزاء المئة من النسبة المئوية. يُشار إلى الأشخاص بالمعرّف member_id الموجود في identity/members.csv.',
  },
  allWithLines: {
    en: 'The same quotes as in quotes.csv, each with its lines, and the last number given in each series.',
    sv: 'Samma offerter som i quotes.csv, var och en med sina rader, och det senaste numret i varje serie.',
    de: 'Dieselben Angebote wie in quotes.csv, jedes mit seinen Positionen, und die zuletzt vergebene Nummer jeder Reihe.',
    ar: 'عروض الأسعار نفسها الموجودة في quotes.csv، كل منها مع بنوده، وآخر رقم مُنح في كل سلسلة.',
  },
  lines: {
    en: 'The lines of every quote: description, quantity (in thousandths), unit, net unit price and net amount (in öre or cents), and VAT rate (in hundredths of a percent).',
    sv: 'Raderna i alla offerter: beskrivning, antal (i tusendelar), enhet, pris per enhet och belopp utan moms (i ören eller cent) och momssats (i hundradels procent).',
    de: 'Die Positionen aller Angebote: Beschreibung, Menge (in Tausendsteln), Einheit, Einzelpreis und Betrag netto (in Öre oder Cent) und Steuersatz (in Hundertstel Prozent).',
    ar: 'بنود كل عروض الأسعار: الوصف والكمية (بأجزاء الألف) والوحدة وسعر الوحدة والمبلغ دون ضريبة (بالأوره أو السنت) ونسبة الضريبة (بأجزاء المئة من النسبة المئوية).',
  },
  customer: {
    en: 'The quotes for the customer: number, status, dates, reference, text and lines, and for a sent one the name and address it printed, its notes and its totals. Amounts are in öre or cents, quantities in thousandths and VAT rates in hundredths of a percent.',
    sv: 'Offerterna till kunden: nummer, status, datum, referens, text och rader, och för en skickad offert namnet och adressen som trycktes, noteringar och summor. Belopp anges i ören eller cent, antal i tusendelar och momssatser i hundradels procent.',
    de: 'Die Angebote an den Kunden: Nummer, Status, Daten, Referenz, Text und Positionen, und bei einem versendeten der gedruckte Name samt Anschrift, Hinweise und Summen. Beträge stehen in Öre oder Cent, Mengen in Tausendsteln und Steuersätze in Hundertstel Prozent.',
    ar: 'عروض الأسعار المقدمة للعميل: الرقم والحالة والتواريخ والمرجع والنص والبنود، وللعرض المرسل الاسم والعنوان المطبوعان فيه وملاحظاته ومجاميعه. المبالغ بالأوره أو السنت، والكميات بأجزاء الألف، ونسب الضريبة بأجزاء المئة من النسبة المئوية.',
  },
  pdfs: {
    en: 'The PDF of every quote above that was sent, as it was made. A sent quote without one here has none: its file was changed or lost.',
    sv: 'PDF-filen för varje offert ovan som har skickats, som den gjordes. En skickad offert utan fil här har ingen: filen har ändrats eller försvunnit.',
    de: 'Die PDF-Datei jedes oben genannten versendeten Angebots, wie sie erstellt wurde. Fehlt hier eine, wurde ihre Datei geändert oder ging verloren.',
    ar: 'ملف PDF لكل عرض سعر مُرسل مذكور أعلاه كما أُنشئ. والعرض المُرسل الذي لا ملف له هنا تغيّر ملفه أو فُقد.',
  },
  person: {
    en: 'The quotes they created (created) or sent (sent): number, status, date, and when each was created. What’s in them isn’t here: it’s about the customer.',
    sv: 'Offerterna personen har skapat (created) eller skickat (sent): nummer, status, datum, och när var och en skapades. Innehållet finns inte här: det handlar om kunden.',
    de: 'Die Angebote, die die Person angelegt (created) oder versendet (sent) hat: Nummer, Status, Datum, und wann jedes angelegt wurde. Der Inhalt steht nicht hier: Er betrifft den Kunden.',
    ar: 'عروض الأسعار التي أنشأها الشخص (created) أو أرسلها (sent): الرقم والحالة والتاريخ ومتى أُنشئ كل منها. محتواها غير موجود هنا لأنه يخص العميل.',
  },
} satisfies Record<string, Described>;

const forCustomer = (customerId: string) => eq(quotes.customerId, customerId);
const accepted = eq(quotes.status, 'accepted');
const notAccepted = ne(quotes.status, 'accepted');
/** The quotes a person created or sent. */
const workedOnBy = (userId: string) => or(eq(quotes.createdBy, userId), eq(quotes.sentBy, userId));

const oldestFirst = [asc(quotes.createdAt), asc(quotes.id)] as const;

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  if (subject.kind === 'member') {
    const rows = await scope.count(quotes, workedOnBy(subject.userId));
    outcomes.push({ table: 'quotes', action: 'anonymised', rows });
  } else {
    const theirs = forCustomer(subject.customerId);
    const [deleted, kept, [last]] = await Promise.all([
      scope.count(quotes, and(theirs, notAccepted)),
      scope.count(quotes, and(theirs, accepted)),
      scope
        .select({ until: max(quotes.keepUntil) })
        .from(quotes)
        .where(and(theirs, accepted)),
    ]);
    outcomes.push({ table: 'quotes', action: 'deleted', rows: deleted });
    if (last?.until != null) {
      const until = last.until;
      outcomes.push({
        table: 'quotes',
        action: 'kept',
        rows: kept,
        until,
        why: 'accepted-quotes',
      });
    }
  }
  outcomes.push(...(await invoiceOutcomes(scope, subject)));
  return outcomes.filter((outcome) => outcome.rows > 0);
}

/** What's on a quote, without anyone of the staff. */
const quoteIn = (row: Row) => ({
  id: row.id,
  number: row.number,
  status: row.status,
  datedOn: row.datedOn,
  validUntil: row.validUntil,
  answeredOn: row.answeredOn,
  ...contentOf(row),
});

const pdfFolder = 'files/sales/quotes';

export function salesPersonalData({
  cipher,
  pdfs,
}: {
  cipher: FieldCipher;
  pdfs: DocumentPdfs;
}): PersonalDataHandler {
  return {
    module: 'sales',
    tables: [quotes, quoteLines, invoices, invoiceLines, documentCounters],
    noticeSections: ['sales.documents'],

    async exportCompany(ctx, out) {
      const { scope } = ctx;
      const rows = await scope
        .select()
        .from(quotes)
        .orderBy(...oldestFirst);
      const lines = await scope
        .select()
        .from(quoteLines)
        .orderBy(asc(quoteLines.quoteId), asc(quoteLines.position));
      const counters = await scope
        .select({
          kind: documentCounters.kind,
          year: documentCounters.year,
          last: documentCounters.last,
        })
        .from(documentCounters)
        .orderBy(asc(documentCounters.kind), asc(documentCounters.year));
      const linesIn = linesOfEach(lines, (line) => line.quoteId);
      const sellerOf = (row: Row) => sellerIn(cipher, row);
      const save = out.folder(pdfFolder, about.pdfs);
      const pdfOf = await exportPdfs(ctx, 'quote', rows, { pdfs, save });
      await out.json(
        'sales/quotes.json',
        {
          quotes: rows.map((row) => ({
            ...quoteIn(row),
            seller: sellerOf(row),
            customerId: row.customerId,
            keepUntil: row.keepUntil,
            createdByMemberId: row.createdBy,
            sentByMemberId: row.sentBy,
            pdf: pdfOf(row.id),
            lines: linesIn(row.id),
          })),
          counters,
        },
        about.allWithLines,
      );
      await out.csv(
        'sales/quotes.csv',
        [
          'id',
          'number',
          'status',
          'customer_id',
          'dated_on',
          'valid_until',
          'answered_on',
          ...textHeader,
          ...buyerHeader,
          'keep_until',
          'created_by_member_id',
          'sent_by_member_id',
          'pdf',
          'created_at',
          'updated_at',
        ],
        rows.map((row) => [
          row.id,
          row.number,
          row.status,
          row.customerId,
          row.datedOn,
          row.validUntil,
          row.answeredOn,
          ...textCells(row, sellerOf(row)),
          ...buyerCells(row),
          row.keepUntil,
          row.createdBy,
          row.sentBy,
          pdfOf(row.id),
          row.createdAt,
          row.updatedAt,
        ]),
        about.all,
      );
      await out.csv(
        'sales/quote-lines.csv',
        ['quote_id', ...lineHeader],
        lines.map((line) => [line.quoteId, ...lineCells(line)]),
        about.lines,
      );
      await exportInvoices(ctx, { cipher, pdfs }, out);
    },

    async exportPerson(ctx, subject, out) {
      const { scope } = ctx;
      await exportInvoicesOf(ctx, subject, pdfs, out);
      if (subject.kind === 'member') {
        const rows = await scope
          .select({
            number: quotes.number,
            status: quotes.status,
            datedOn: quotes.datedOn,
            createdAt: quotes.createdAt,
            createdBy: quotes.createdBy,
            sentBy: quotes.sentBy,
          })
          .from(quotes)
          .where(workedOnBy(subject.userId))
          .orderBy(...oldestFirst);
        await out.csv(
          'sales/quotes-worked-on.csv',
          ['number', 'status', 'dated_on', 'created', 'sent', 'created_at'],
          rows.map((row) => [
            row.number,
            row.status,
            row.datedOn,
            row.createdBy === subject.userId,
            row.sentBy === subject.userId,
            row.createdAt,
          ]),
          about.person,
        );
        return;
      }
      const rows = await scope
        .select()
        .from(quotes)
        .where(forCustomer(subject.customerId))
        .orderBy(...oldestFirst);
      const ids = rows.map(({ id }) => id);
      const lines =
        ids.length === 0
          ? []
          : await scope
              .select()
              .from(quoteLines)
              .where(inArray(quoteLines.quoteId, ids))
              .orderBy(asc(quoteLines.position));
      const linesIn = linesOfEach(lines, (line) => line.quoteId);
      const save = out.folder(pdfFolder, about.pdfs);
      const pdfOf = await exportPdfs(ctx, 'quote', rows, { pdfs, save });
      await out.json(
        'sales/quotes.json',
        {
          quotes: rows.map((row) => ({
            ...quoteIn(row),
            pdf: pdfOf(row.id),
            lines: linesIn(row.id),
          })),
        },
        about.customer,
      );
    },

    describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

    async erasePerson(ctx, subject) {
      const { scope, companyId } = ctx;
      // Counted before anything goes, on the same transaction, so the answer is what happened.
      const done = await outcomesFor(scope, subject);
      await eraseFromInvoices(scope, subject);
      if (subject.kind === 'member') {
        for (const by of ['createdBy', 'sentBy'] as const) {
          await scope
            .update(quotes)
            .set({ [by]: null })
            .where(eq(quotes[by], subject.userId));
        }
      } else {
        const theirs = forCustomer(subject.customerId);
        const files = await scope
          .select({ pdf: quotes.pdfFile })
          .from(quotes)
          .where(and(theirs, notAccepted, isNotNull(quotes.pdfFile)));
        // The lines go with their quotes, and the PDFs once that's certain.
        await scope.delete(quotes).where(and(theirs, notAccepted));
        for (const { pdf } of files) {
          if (pdf !== null) ctx.afterCommit(() => pdfs.remove(companyId, pdf));
        }
        await scope.update(quotes).set({ customerId: null }).where(theirs);
      }
      return done;
    },

    async eraseCompany(ctx) {
      const { scope, companyId } = ctx;
      // Their lines go with them: the database lets nobody delete those on their own (§8).
      await scope.delete(invoices);
      await scope.delete(quoteLines);
      await scope.delete(quotes);
      await scope.delete(documentCounters);
      ctx.afterCommit(() => pdfs.removeAll(companyId));
    },
  };
}
