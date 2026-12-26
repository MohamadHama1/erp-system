// Demo expenses for `pnpm db:seed` and the tenancy tests (SPEC-finance §16, T50), in both demo
// companies: one of every status, some to pay back, some without a receipt yet. Their receipts are
// drawn: four pictures in data/demo-receipts, and PDFs made here. All of it is made up (app.md §2).
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { addDays } from '../../../shared/days.ts';
import {
  expenseBody,
  expenseKeptUntil,
  expenseVat,
  type ExpenseInput,
  type ExpenseStatus,
} from '../../../shared/finance/expense.ts';
import type { CountryCode, IsoDate } from '../../../shared/jurisdiction/types.ts';
import { expenses, memberships } from '../../db/schema/index.ts';
import { isVatExempt } from '../company/exemption.ts';
import { todayAt } from '../company/today.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { demoCompanies } from '../identity/seed.ts';
import { rejectedKeptUntil } from './decide.ts';
import { checkReceipt, type Receipts } from './receipts.ts';

export interface DemoExpense {
  readonly daysAgo: number;
  readonly supplier: string;
  readonly description: string;
  readonly amount: number;
  readonly vatRate: ExpenseInput['vatRate'];
  readonly enteredBy: string;
  /** Whoever paid it themselves. The company when it isn't given. */
  readonly paidBy?: string;
  readonly status: ExpenseStatus;
  /** Who approved or rejected it, the day after it was entered. Whoever cancelled it too. */
  readonly decidedBy?: string;
  readonly reason?: string;
  /** Paid back this many days ago, by whoever decided. */
  readonly repaidDaysAgo?: number;
  /** A picture in data/demo-receipts, or a PDF made from the lines above. */
  readonly receipt?: { readonly photo: string } | 'pdf';
}

const astrid = 'astrid.lindqvist@nordvik-lund.example';
const johan = 'johan.ek@nordvik-lund.example';
const layla = 'layla.haddad@nordvik-lund.example';
const elin = 'elin.sandberg@sandberg-redovisning.example';
const katrin = 'katrin.bergmann@bergmann-haustechnik.example';
const lukas = 'lukas.weber@bergmann-haustechnik.example';
const mehmet = 'mehmet.yilmaz@bergmann-haustechnik.example';
const sabine = 'sabine.krueger@krueger-steuerberatung.example';

/**
 * The past year, so the monthly overview has months to show (T51): the rent every 30 days, and
 * material. All of it paid by the company, and entered by someone who may approve it.
 */
const pastYear = (
  by: string,
  rent: readonly [supplier: string, description: string, amount: number],
  material: readonly (readonly [
    daysAgo: number,
    supplier: string,
    description: string,
    amount: number,
  ])[],
): DemoExpense[] =>
  [...Array.from({ length: 13 }, (_, i) => [22 + i * 30, ...rent] as const), ...material].map(
    ([daysAgo, supplier, description, amount]) => ({
      daysAgo,
      supplier,
      description,
      amount,
      vatRate: 'standard',
      enteredBy: by,
      status: 'approved',
      decidedBy: by,
      receipt: 'pdf',
    }),
  );

/** By workspace address (`demoCompanies`). */
export const demoExpenses: Readonly<Record<string, readonly DemoExpense[]>> = {
  'nordvik-lund': [
    {
      daysAgo: 1,
      supplier: 'Beslagsboden',
      description: 'Skruv, vinklar och träolja till hyllorna',
      amount: 124_900,
      vatRate: 'standard',
      enteredBy: layla,
      paidBy: layla,
      status: 'waiting',
      receipt: { photo: 'beslagsboden' },
    },
    {
      daysAgo: 3,
      supplier: 'Parkering Centrum',
      description: 'Parkering hos Kafé Måsen',
      amount: 12_000,
      vatRate: 'standard',
      enteredBy: layla,
      paidBy: layla,
      status: 'waiting',
    },
    {
      daysAgo: 5,
      supplier: 'Tågbolaget',
      description: 'Tåg till Malmö och tillbaka, två personer',
      amount: 27_200,
      vatRate: 'reduced-low',
      enteredBy: johan,
      paidBy: johan,
      status: 'waiting',
      receipt: 'pdf',
    },
    {
      daysAgo: 8,
      supplier: 'Postombudet på torget',
      description: 'Frimärken och kuvert',
      amount: 18_400,
      vatRate: 'standard',
      enteredBy: elin,
      paidBy: elin,
      status: 'approved',
      decidedBy: astrid,
    },
    {
      daysAgo: 12,
      supplier: 'Macken vid infarten',
      description: 'Diesel till skåpbilen',
      amount: 84_500,
      vatRate: 'standard',
      enteredBy: layla,
      paidBy: layla,
      status: 'approved',
      decidedBy: johan,
      receipt: { photo: 'macken' },
    },
    {
      daysAgo: 15,
      supplier: 'Kontorsvaror Direkt',
      description: 'Papper, pärmar och toner',
      amount: 168_900,
      vatRate: 'standard',
      enteredBy: astrid,
      status: 'approved',
      decidedBy: astrid,
      receipt: 'pdf',
    },
    {
      daysAgo: 20,
      supplier: 'Maskinuthyrarna',
      description: 'Hyra av planhyvel, två dagar',
      amount: 195_000,
      vatRate: 'standard',
      enteredBy: johan,
      paidBy: johan,
      status: 'approved',
      decidedBy: astrid,
      repaidDaysAgo: 14,
      receipt: 'pdf',
    },
    {
      daysAgo: 24,
      supplier: 'Järnhandeln på hörnet',
      description: 'Arbetshandskar',
      amount: 39_900,
      vatRate: 'standard',
      enteredBy: layla,
      paidBy: layla,
      status: 'rejected',
      decidedBy: johan,
      reason: 'Kvittot går inte att läsa. Ta en ny bild och skicka igen.',
      receipt: 'pdf',
    },
    {
      daysAgo: 33,
      supplier: 'Kontorsvaror Direkt',
      description: 'Papper och pärmar',
      amount: 49_900,
      vatRate: 'standard',
      enteredBy: astrid,
      status: 'cancelled',
      decidedBy: astrid,
      reason: 'Inlagd två gånger.',
      receipt: 'pdf',
    },
    {
      daysAgo: 40,
      supplier: 'Försäkringsbolaget Eken',
      description: 'Företagsförsäkring, ett kvartal',
      amount: 320_000,
      vatRate: null,
      enteredBy: astrid,
      status: 'approved',
      decidedBy: astrid,
      receipt: 'pdf',
    },
    ...pastYear(
      johan,
      ['Hamnens Lokaler', 'Hyra för verkstaden', 1125000],
      [
        [61, 'Trävaror vid Hamnen', 'Ekplank till montrarna', 1780000],
        [84, 'Trävaror vid Hamnen', 'Furu till förrådshyllorna', 1560000],
        [112, 'Trävaror vid Hamnen', 'Lärk till bänkarna', 2237500],
        [143, 'Maskinuthyrarna', 'Begagnad bandsåg', 3490000],
        [171, 'Trävaror vid Hamnen', 'Björk till köksluckorna', 1990000],
        [204, 'Kontorsvaror Direkt', 'Skrivare till kontoret', 894000],
        [236, 'Trävaror vid Hamnen', 'Lärk till staketet', 1248000],
        [263, 'Trävaror vid Hamnen', 'Ek till bardisken', 2350000],
        [296, 'Trävaror vid Hamnen', 'Ek till trappstegen', 1490000],
        [330, 'Trävaror vid Hamnen', 'Furu och beslag till dörrarna', 1625000],
        [362, 'Trävaror vid Hamnen', 'Ask till bordsskivorna', 937500],
        [395, 'Trävaror vid Hamnen', 'Björk till hyllplanen', 1275000],
      ],
    ),
  ],
  'bergmann-haustechnik': [
    {
      daysAgo: 1,
      supplier: 'Schraubenhaus Süd',
      description: 'Dübel, Schellen und Dichtungen',
      amount: 8647,
      vatRate: 'standard',
      enteredBy: mehmet,
      paidBy: mehmet,
      status: 'waiting',
      receipt: { photo: 'schraubenhaus' },
    },
    {
      daysAgo: 4,
      supplier: 'Parkhaus Stadtmitte',
      description: 'Parken bei der Wartung in der Bäckerei Körnle',
      amount: 1400,
      vatRate: 'standard',
      enteredBy: mehmet,
      paidBy: mehmet,
      status: 'waiting',
    },
    {
      daysAgo: 6,
      supplier: 'Bahnverbund am Rhein',
      description: 'Fahrt zur Schulung und zurück',
      amount: 4680,
      vatRate: 'reduced',
      enteredBy: lukas,
      paidBy: lukas,
      status: 'waiting',
      receipt: 'pdf',
    },
    {
      daysAgo: 9,
      supplier: 'Postladen am Markt',
      description: 'Porto für die Steuerunterlagen',
      amount: 1920,
      vatRate: null,
      enteredBy: sabine,
      paidBy: sabine,
      status: 'approved',
      decidedBy: katrin,
    },
    {
      daysAgo: 11,
      supplier: 'Tankstelle am Ring',
      description: 'Diesel für den Transporter',
      amount: 9735,
      vatRate: 'standard',
      enteredBy: mehmet,
      paidBy: mehmet,
      status: 'approved',
      decidedBy: lukas,
      receipt: { photo: 'tankstelle' },
    },
    {
      daysAgo: 16,
      supplier: 'Bürobedarf Direkt',
      description: 'Papier, Ordner und Toner',
      amount: 15_390,
      vatRate: 'standard',
      enteredBy: katrin,
      status: 'approved',
      decidedBy: katrin,
      receipt: 'pdf',
    },
    {
      daysAgo: 21,
      supplier: 'Werkzeugverleih Nord',
      description: 'Miete Kernbohrgerät, zwei Tage',
      amount: 17_850,
      vatRate: 'standard',
      enteredBy: lukas,
      paidBy: lukas,
      status: 'approved',
      decidedBy: katrin,
      repaidDaysAgo: 14,
      receipt: 'pdf',
    },
    {
      daysAgo: 25,
      supplier: 'Eisenwaren an der Ecke',
      description: 'Arbeitshandschuhe',
      amount: 3490,
      vatRate: 'standard',
      enteredBy: mehmet,
      paidBy: mehmet,
      status: 'rejected',
      decidedBy: lukas,
      reason: 'Der Beleg ist nicht lesbar. Bitte neu fotografieren und noch einmal senden.',
      receipt: 'pdf',
    },
    {
      daysAgo: 34,
      supplier: 'Bürobedarf Direkt',
      description: 'Papier und Ordner',
      amount: 4890,
      vatRate: 'standard',
      enteredBy: katrin,
      status: 'cancelled',
      decidedBy: katrin,
      reason: 'Doppelt eingetragen.',
      receipt: 'pdf',
    },
    {
      daysAgo: 41,
      supplier: 'Versicherung Eiche',
      description: 'Betriebshaftpflicht, ein Quartal',
      amount: 41_200,
      vatRate: null,
      enteredBy: katrin,
      status: 'approved',
      decidedBy: katrin,
      receipt: 'pdf',
    },
    ...pastYear(
      lukas,
      ['Gewerbehof am Kanal', 'Miete für die Werkstatt', 101150],
      [
        [61, 'Großhandel Rohr und Wärme', 'Heizkörper für Haus 4', 245000],
        [84, 'Großhandel Rohr und Wärme', 'WC und Waschtisch', 128600],
        [112, 'Großhandel Rohr und Wärme', 'Kupferrohre für den Keller', 261800],
        [143, 'Werkzeugverleih Nord', 'Gebrauchte Rohrpresse', 214200],
        [171, 'Großhandel Rohr und Wärme', 'Filter und Dichtungen', 61900],
        [204, 'Großhandel Rohr und Wärme', 'Kühlleitungen und Dämmung', 98400],
        [236, 'Großhandel Rohr und Wärme', 'Rohre für die Fußbodenheizung', 171300],
        [263, 'Großhandel Rohr und Wärme', 'Dusche und Armaturen', 189500],
        [296, 'Großhandel Rohr und Wärme', 'Rohre für die Steigleitungen', 283600],
        [330, 'Großhandel Rohr und Wärme', 'Heizkörper für das Treppenhaus', 139200],
        [362, 'Großhandel Rohr und Wärme', 'Durchlauferhitzer', 84900],
        [395, 'Großhandel Rohr und Wärme', 'Gas-Brennwertkessel', 267700],
      ],
    ),
  ],
};

const words = {
  SE: { locale: 'sv-SE', currency: 'SEK', total: 'Att betala', sample: 'Exempelkvitto' },
  DE: { locale: 'de-DE', currency: 'EUR', total: 'Summe', sample: 'Musterbeleg' },
} as const;

const photoOf = (name: string) =>
  readFileSync(new URL(`../../../../data/demo-receipts/${name}.jpg`, import.meta.url));

/** A receipt someone downloaded: the shop, the day, what it was and what it came to. */
function drawnPdf(
  { supplier, description, amount }: DemoExpense,
  { country, spentOn }: { country: CountryCode; spentOn: IsoDate },
): Promise<Buffer> {
  const { locale, currency, total, sample } = words[country];
  const pdf = new PDFDocument({ size: [298, 420], margin: 32, info: { Title: sample } });
  const parts: Buffer[] = [];
  pdf.on('data', (part: Buffer) => parts.push(part));
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('end', () => {
      resolve(Buffer.concat(parts));
    });
    pdf.on('error', reject);
  });
  const paid = new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 100);
  pdf.font('Helvetica-Bold').fontSize(16).text(supplier).moveDown(0.3);
  pdf.font('Helvetica').fontSize(10).text(spentOn).moveDown(2);
  pdf.text(description).moveDown(2);
  // The built-in letters have no narrow spaces.
  const plain = paid.replace(/[\u00a0\u202f]/g, ' ');
  pdf.font('Helvetica-Bold').fontSize(13).text(`${total}: ${plain}`).moveDown(3);
  pdf.font('Helvetica').fontSize(8).text(sample);
  pdf.end();
  return done;
}

const hour = 60 * 60_000;
/** Late in the working day in both countries, and never after `now`. */
const during = (day: IsoDate, now: Date) =>
  new Date(Math.min(Date.parse(`${day}T14:00:00.000Z`), now.getTime() - hour));

/**
 * Gives a demo company its expenses. Safe to run again: a company that has any is left as it is.
 * Someone who isn't there any more is left out, with what they entered. Returns how many were
 * created.
 */
export async function seedDemoExpenses(
  scope: CompanyScope,
  {
    contacts,
    receipts,
  }: {
    /** The members' names and emails, from identity. */
    contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>;
    receipts: Receipts;
  },
  workspace: string,
  now = new Date(),
): Promise<number> {
  const country = demoCompanies.find((company) => company.slug === workspace)?.country;
  if (country === undefined || (await scope.count(expenses)) > 0) return 0;
  const members = await scope
    .select({ id: memberships.id, userId: memberships.userId })
    .from(memberships);
  const people = await contacts(members.map(({ userId }) => userId));
  const memberOf = new Map(members.map((one) => [people.get(one.userId)?.email, one]));
  const today = todayAt(country, now);
  const smallBusinessExempt = await isVatExempt(scope);

  let created = 0;
  for (const one of demoExpenses[workspace] ?? []) {
    const enteredBy = memberOf.get(one.enteredBy);
    const payer = one.paidBy === undefined ? undefined : memberOf.get(one.paidBy);
    if (enteredBy === undefined || (one.paidBy !== undefined && payer === undefined)) continue;
    const spentOn = addDays(today, -one.daysAgo);
    // Checked as a save would be.
    const details = expenseBody.parse({
      spentOn,
      supplier: one.supplier,
      amount: one.amount,
      vatRate: smallBusinessExempt ? null : one.vatRate,
      description: one.description,
      paidBy: payer?.id ?? null,
      receiptFrom: null,
    });
    const vat = expenseVat(details, { country, smallBusinessExempt, on: spentOn });
    const id = randomUUID();
    const enteredAt = during(spentOn, now);
    const decidedAt =
      one.enteredBy === one.decidedBy ? enteredAt : during(addDays(spentOn, 1), now);
    const decidedBy = memberOf.get(one.decidedBy ?? '')?.userId ?? null;
    const isDecided = one.status !== 'waiting';
    const isCancelled = one.status === 'cancelled';
    const repaidOn = one.repaidDaysAgo === undefined ? null : addDays(today, -one.repaidDaysAgo);

    let keepUntil = isDecided ? expenseKeptUntil(country, spentOn) : null;
    if (one.status === 'rejected') keepUntil = rejectedKeptUntil(todayAt(country, decidedAt));

    let stored = {};
    if (one.receipt !== undefined) {
      const bytes =
        one.receipt === 'pdf'
          ? await drawnPdf(one, { country, spentOn })
          : photoOf(one.receipt.photo);
      const check = checkReceipt(bytes);
      if (!check.ok) throw new Error(`a demo receipt isn't one: ${one.supplier}`);
      stored = {
        ...(await receipts.save(scope.companyId, id, check)),
        receiptAddedBy: enteredBy.userId,
        receiptAddedAt: enteredAt,
      };
    }
    await scope.insert(expenses).values({
      id,
      spentOn,
      supplier: details.supplier,
      description: details.description,
      amount: details.amount,
      vatRate: vat?.basisPoints ?? null,
      vatAmount: vat?.vat ?? null,
      paidBy: payer === undefined ? 'company' : 'person',
      paidByUserId: payer?.userId ?? null,
      status: one.status,
      reason: one.reason ?? null,
      createdBy: enteredBy.userId,
      decidedBy,
      decidedAt: isDecided ? decidedAt : null,
      cancelledBy: isCancelled ? decidedBy : null,
      cancelledAt: isCancelled ? during(addDays(spentOn, 1), now) : null,
      repaidOn,
      repaidBy: repaidOn === null ? null : decidedBy,
      ...stored,
      keepUntil,
      createdAt: enteredAt,
      updatedAt: isDecided ? during(repaidOn ?? addDays(spentOn, 1), now) : enteredAt,
    });
    created += 1;
  }
  return created;
}
