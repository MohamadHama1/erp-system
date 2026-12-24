// The sales module's part in exports and deletions (SPEC-sales §11, §12, SPEC-privacy §4 to §7, T42):
// quotes, their lines and the document counters.
// - A customer's export has the quotes for them, with their lines and what each printed, and nothing
//   about the staff. A person's says which quotes they created and sent, by number and date.
// - Deleting a customer deletes their drafts and the quotes that weren't accepted. Accepted ones stay
//   unchanged until the date the law asks for (GDPR Art. 17(3)(b)), without the link to the customer.
//   The deletion page says how many, and until when.
// - Deleting a person empties who created and sent a quote. No quote prints a member of staff.
import { and, asc, eq, inArray, max, ne, or } from 'drizzle-orm';
import { documentCounters, quoteLines, quotes } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';
import { openSeller } from './quotes.ts';

type Row = typeof quotes.$inferSelect;
type LineRow = typeof quoteLines.$inferSelect;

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
  return outcomes.filter((outcome) => outcome.rows > 0);
}

/** What's on a quote, without anyone of the staff. */
const contentOf = (row: Row) => ({
  id: row.id,
  number: row.number,
  status: row.status,
  datedOn: row.datedOn,
  validUntil: row.validUntil,
  answeredOn: row.answeredOn,
  reference: row.reference,
  text: row.text,
  language: row.language,
  buyer: row.buyerName === null ? null : { name: row.buyerName, ...row.buyerAddress },
  notes: row.notes,
  smallBusinessExempt: row.smallBusinessExempt,
  vatPerRate: row.vatPerRate,
  net: row.net,
  vat: row.vat,
  total: row.total,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const lineOf = (line: LineRow) => ({
  description: line.description,
  quantity: line.quantity,
  unit: line.unit,
  unitPrice: line.unitPrice,
  vatRate: line.vatRate,
  exemptReason: line.exemptReason,
  basisPoints: line.basisPoints,
  net: line.net,
});

/** Each quote's lines, in their order. */
function byQuote(quoteIds: readonly string[], lines: readonly LineRow[]) {
  const linesIn = new Map<string, LineRow[]>(quoteIds.map((id) => [id, []]));
  for (const line of lines) linesIn.get(line.quoteId)?.push(line);
  return (id: string) => (linesIn.get(id) ?? []).map(lineOf);
}

export function salesPersonalData(cipher: FieldCipher): PersonalDataHandler {
  return {
    module: 'sales',
    tables: [quotes, quoteLines, documentCounters],
    noticeSections: ['sales.documents'],

    async exportCompany({ scope }, out) {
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
      const linesIn = byQuote(
        rows.map(({ id }) => id),
        lines,
      );
      const sellerOf = (row: Row) =>
        row.seller === null ? null : openSeller(cipher, { ...row, seller: row.seller });
      await out.json(
        'sales/quotes.json',
        {
          quotes: rows.map((row) => ({
            ...contentOf(row),
            seller: sellerOf(row),
            customerId: row.customerId,
            keepUntil: row.keepUntil,
            createdByMemberId: row.createdBy,
            sentByMemberId: row.sentBy,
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
          'reference',
          'text',
          'language',
          'seller_name',
          'seller_tax_number',
          'seller_vat_number',
          'buyer_name',
          'buyer_street',
          'buyer_street2',
          'buyer_postal_code',
          'buyer_city',
          'buyer_country',
          'small_business_exempt',
          'net',
          'vat',
          'total',
          'keep_until',
          'created_by_member_id',
          'sent_by_member_id',
          'created_at',
          'updated_at',
        ],
        rows.map((row) => {
          const seller = sellerOf(row);
          return [
            row.id,
            row.number,
            row.status,
            row.customerId,
            row.datedOn,
            row.validUntil,
            row.answeredOn,
            row.reference,
            row.text,
            row.language,
            seller?.name ?? null,
            seller?.taxNumber ?? null,
            seller?.vatNumber ?? null,
            row.buyerName,
            row.buyerAddress?.street ?? null,
            row.buyerAddress?.street2 ?? null,
            row.buyerAddress?.postalCode ?? null,
            row.buyerAddress?.city ?? null,
            row.buyerAddress?.country ?? null,
            row.smallBusinessExempt,
            row.net,
            row.vat,
            row.total,
            row.keepUntil,
            row.createdBy,
            row.sentBy,
            row.createdAt,
            row.updatedAt,
          ];
        }),
        about.all,
      );
      await out.csv(
        'sales/quote-lines.csv',
        [
          'quote_id',
          'position',
          'description',
          'quantity',
          'unit',
          'unit_price',
          'vat_rate',
          'exempt_reason',
          'basis_points',
          'net',
        ],
        lines.map((line) => [
          line.quoteId,
          line.position,
          line.description,
          line.quantity,
          line.unit,
          line.unitPrice,
          line.vatRate,
          line.exemptReason,
          line.basisPoints,
          line.net,
        ]),
        about.lines,
      );
    },

    async exportPerson({ scope }, subject, out) {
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
      const linesIn = byQuote(ids, lines);
      await out.json(
        'sales/quotes.json',
        { quotes: rows.map((row) => ({ ...contentOf(row), lines: linesIn(row.id) })) },
        about.customer,
      );
    },

    describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

    async erasePerson({ scope }, subject) {
      // Counted before anything goes, on the same transaction, so the answer is what happened.
      const done = await outcomesFor(scope, subject);
      if (subject.kind === 'member') {
        for (const by of ['createdBy', 'sentBy'] as const) {
          await scope
            .update(quotes)
            .set({ [by]: null })
            .where(eq(quotes[by], subject.userId));
        }
      } else {
        const theirs = forCustomer(subject.customerId);
        // The lines go with their quotes.
        await scope.delete(quotes).where(and(theirs, notAccepted));
        await scope.update(quotes).set({ customerId: null }).where(theirs);
      }
      return done;
    },

    async eraseCompany({ scope }) {
      await scope.delete(quoteLines);
      await scope.delete(quotes);
      await scope.delete(documentCounters);
    },
  };
}
