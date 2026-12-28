// `pnpm db:seed`: invoices for the demo companies (T43, T45), in every status: drafts, open, overdue and
// paid ones, one that was wrong and cancelled the next day, one cancelled after it was paid, one made
// from an accepted quote and one for a buyer in another country. Each is written, issued, paid and
// cancelled through the same rules as the app's own, by a clock that's turned back. Everything here is
// made up. Amounts are in öre or cents, quantities in thousandths.
import { eq } from 'drizzle-orm';
import { missingForInvoicing } from '../../../shared/company/ready.ts';
import { addDays } from '../../../shared/days.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { invoiceBody, type InvoiceInput } from '../../../shared/sales/invoice.ts';
import { invoices, quotes } from '../../db/schema/index.ts';
import { createProfileStore } from '../company/store.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { createCancellations } from './cancel.ts';
import { detailsOf, type Seller } from './documents.ts';
import { createInvoices, type InvoiceProblem } from './invoices.ts';
import { createPayments } from './payments.ts';
import { isProblem } from './refusals.ts';
import { astrid, castOf, johan, katrin, line, lukas, type SeedSources } from './seed.ts';

interface DemoInvoice extends Pick<InvoiceInput, 'reference' | 'text' | 'language' | 'lines'> {
  /** The customer's name in `demoCustomers`. */
  customer: string;
  /** By email: who wrote it, and issued it when it was. */
  by: string;
  /** How many days ago it was written, and issued. */
  daysAgo: number;
  /** The first and the last day of supply, in days before that. */
  supplied: readonly [number, number] | null;
  outcome: 'draft' | 'issued' | { paidAfter: number };
}

/** Made from the accepted quote with this reference in `demoQuotes`, with its customer and lines. */
interface FromQuote extends Pick<DemoInvoice, 'by' | 'daysAgo' | 'supplied' | 'outcome'> {
  quote: string;
}

/** Cancels the invoice above with this reference. */
interface Cancelled extends Pick<DemoInvoice, 'by' | 'daysAgo'> {
  cancels: string;
}

/** One from earlier in the year that was paid, so the monthly overview has months to show (T51). */
const paid = (
  daysAgo: number,
  by: string,
  customer: string,
  reference: string,
  lines: DemoInvoice['lines'],
  paidAfter: number,
  language: DemoInvoice['language'],
): DemoInvoice => ({
  customer,
  by,
  daysAgo,
  supplied: [4, 2],
  outcome: { paidAfter },
  reference,
  text: null,
  language,
  lines,
});

/** By workspace address, the oldest first: that's the order they get their numbers in. */
export const demoInvoices: Readonly<
  Record<string, readonly (DemoInvoice | FromQuote | Cancelled)[]>
> = {
  'nordvik-lund': [
    paid(
      400,
      johan,
      'Björkvikens Snickeri AB',
      'Hyllplan till butiken',
      [line('Hyllplan i björk, 120 cm', 40000, 'piece', 62000)],
      21,
      'sv',
    ),
    paid(
      368,
      johan,
      'Kafé Måsen i Malmö',
      'Nya bordsskivor',
      [
        line('Bordsskiva i ask, 70 cm', 8000, 'piece', 215000),
        line('Montering', 6000, 'hour', 62000),
      ],
      16,
      'sv',
    ),
    paid(
      335,
      astrid,
      'Bostadsrättsföreningen Lyktan 7',
      'Dörrar till cykelrummet',
      [
        line('Dörr i furu med beslag', 2000, 'piece', 1140000),
        line('Montering', 8000, 'hour', 62000),
      ],
      24,
      'sv',
    ),
    paid(
      301,
      johan,
      'Björkvikens Snickeri AB',
      'Trappsteg',
      [line('Trappsteg i ek, 90 cm', 14000, 'piece', 185000)],
      18,
      'sv',
    ),
    paid(
      270,
      johan,
      'Kafé Måsen i Malmö',
      'Ny bardisk',
      [
        line('Bardisk i ek, 340 cm', 1000, 'piece', 3850000),
        line('Montering', 12000, 'hour', 62000),
      ],
      20,
      'sv',
    ),
    paid(
      241,
      astrid,
      'Bostadsrättsföreningen Lyktan 7',
      'Staket mot gatan',
      [line('Staket i lärk, 18 m', 1000, 'flat', 2980000)],
      15,
      'sv',
    ),
    paid(
      209,
      johan,
      'Ingrid Ståhl',
      'Bokhylla',
      [line('Platsbyggd bokhylla', 1000, 'flat', 1460000)],
      9,
      'sv',
    ),
    paid(
      178,
      johan,
      'Björkvikens Snickeri AB',
      'Köksluckor',
      [line('Kökslucka i björk', 22000, 'piece', 124000)],
      22,
      'sv',
    ),
    paid(
      148,
      astrid,
      'Ingrid Ståhl',
      'Fönsterbrädor',
      [line('Fönsterbräda i ask', 3000, 'piece', 89000)],
      6,
      'sv',
    ),
    paid(
      117,
      johan,
      'Kafé Måsen i Malmö',
      'Bänkar till uteplatsen',
      [line('Bänk i lärk, 180 cm', 5000, 'piece', 690000)],
      19,
      'sv',
    ),
    paid(
      88,
      astrid,
      'Bostadsrättsföreningen Lyktan 7',
      'Hyllor till förrådet',
      [line('Förrådshylla, 240 cm', 12000, 'piece', 260000)],
      25,
      'sv',
    ),
    {
      // The one that has waited longest for its payment.
      customer: 'Kafé Måsen i Malmö',
      by: johan,
      daysAgo: 72,
      supplied: [2, 2],
      outcome: 'issued',
      reference: 'Skyltfönstret',
      text: null,
      language: 'sv',
      lines: [line('Hylla till skyltfönstret, i ask', 3000, 'piece', 98000)],
    },
    paid(
      66,
      johan,
      'Björkvikens Snickeri AB',
      'Montrar',
      [line('Monter i ek med glas', 2000, 'piece', 1690000)],
      20,
      'sv',
    ),
    {
      customer: 'Björkvikens Snickeri AB',
      by: johan,
      daysAgo: 55,
      supplied: [3, 3],
      outcome: 'issued',
      reference: 'Hyllor till lagret',
      text: null,
      language: 'sv',
      lines: [
        line('Lagerhylla i furu, 200 cm', 5000, 'piece', 164000),
        line('Leverans', 1000, 'flat', 79000),
      ],
    },
    {
      // It was 4 of them, not 14.
      customer: 'Kafé Måsen i Malmö',
      by: johan,
      daysAgo: 44,
      supplied: [2, 2],
      outcome: 'issued',
      reference: 'Barpallar',
      text: null,
      language: 'sv',
      lines: [line('Barpall i björk, 65 cm', 14000, 'piece', 215000)],
    },
    { cancels: 'Barpallar', by: astrid, daysAgo: 43 },
    {
      customer: 'Bostadsrättsföreningen Lyktan 7',
      by: johan,
      daysAgo: 36,
      supplied: [5, 4],
      outcome: { paidAfter: 9 },
      reference: 'Bänk till innergården',
      text: null,
      language: 'sv',
      lines: [
        line('Bänk i lärk, 180 cm', 1000, 'piece', 690000),
        line('Montering', 3000, 'hour', 62000),
      ],
    },
    paid(
      27,
      johan,
      'Kafé Måsen i Malmö',
      'Hyllor bakom disken',
      [line('Vägghylla i ek, 160 cm', 8000, 'piece', 330000)],
      14,
      'sv',
    ),
    { quote: 'Uteserveringen', by: johan, daysAgo: 20, supplied: [6, 5], outcome: 'issued' },
    { cancels: 'Bänk till innergården', by: astrid, daysAgo: 15 },
    {
      customer: 'Ingrid Ståhl',
      by: astrid,
      daysAgo: 12,
      supplied: [1, 1],
      outcome: { paidAfter: 5 },
      reference: null,
      text: 'Tack för att du lagar i stället för att köpa nytt.',
      language: 'sv',
      lines: [
        line('Lagning av gungstol', 2500, 'hour', 62000),
        line('Ny sits i sadelgjord', 1000, 'piece', 48000),
      ],
    },
    {
      customer: 'Öresund Bygg ApS',
      by: johan,
      daysAgo: 8,
      supplied: [9, 2],
      outcome: 'issued',
      reference: 'Visningslägenheten',
      text: null,
      language: 'en',
      lines: [
        line('Dining table in oak, 220 cm', 1000, 'piece', 1890000),
        line('Fitting on site in Malmö', 6000, 'hour', 62000),
      ],
    },
    {
      customer: 'Bostadsrättsföreningen Lyktan 7',
      by: johan,
      daysAgo: 2,
      supplied: [4, 4],
      outcome: 'draft',
      reference: 'Anslagstavlan',
      text: null,
      language: 'sv',
      lines: [line('Anslagstavla i ek med glasdörrar', 1000, 'piece', 385000)],
    },
    {
      customer: 'Omar Haddadi',
      by: astrid,
      daysAgo: 0,
      supplied: null,
      outcome: 'draft',
      reference: null,
      text: null,
      language: 'en',
      lines: [line('Sharpening of kitchen knives', 6000, 'piece', 9500)],
    },
  ],
  'bergmann-haustechnik': [
    paid(
      398,
      lukas,
      'Hausverwaltung Schönblick GmbH',
      'Heizkessel Haus 1',
      [line('Gas-Brennwertkessel', 1000, 'piece', 389000), line('Einbau', 14000, 'hour', 8900)],
      12,
      'de',
    ),
    paid(
      364,
      lukas,
      'Bäckerei Körnle',
      'Warmwasser Backstube',
      [line('Durchlauferhitzer', 2000, 'piece', 64000), line('Einbau', 6000, 'hour', 8900)],
      9,
      'de',
    ),
    paid(
      333,
      katrin,
      'Hausverwaltung Schönblick GmbH',
      'Heizung Treppenhaus',
      [line('Heizkörper, 60 × 120 cm', 6000, 'piece', 31900), line('Einbau', 11000, 'hour', 8900)],
      13,
      'de',
    ),
    paid(
      302,
      lukas,
      'Hausverwaltung Schönblick GmbH',
      'Steigleitungen Haus 2',
      [line('Steigleitungen erneuert', 1000, 'flat', 645000)],
      14,
      'de',
    ),
    paid(
      268,
      katrin,
      'Renate Vogel',
      'Duschbad',
      [line('Duschbad saniert', 1000, 'flat', 428000)],
      10,
      'de',
    ),
    paid(
      239,
      lukas,
      'Tomasz Zieliński',
      'Fußbodenheizung',
      [line('Fußbodenheizung, 42 m²', 1000, 'flat', 396000)],
      8,
      'de',
    ),
    paid(
      207,
      lukas,
      'Bäckerei Körnle',
      'Kühlraum',
      [line('Kühlraum angeschlossen', 1000, 'flat', 274000)],
      11,
      'de',
    ),
    paid(
      176,
      lukas,
      'Hausverwaltung Schönblick GmbH',
      'Wartung aller Heizungen',
      [line('Wartung je Wohnung', 24000, 'piece', 11800)],
      13,
      'de',
    ),
    paid(
      146,
      katrin,
      'Renate Vogel',
      'Küchenarmatur',
      [line('Wasserhahn ersetzt', 1000, 'flat', 42000)],
      5,
      'de',
    ),
    paid(
      115,
      lukas,
      'Hausverwaltung Schönblick GmbH',
      'Rohrleitungen Keller',
      [line('Rohrleitungen erneuert', 1000, 'flat', 590000)],
      12,
      'de',
    ),
    paid(
      86,
      katrin,
      'Renate Vogel',
      'Gäste-WC',
      [line('Gäste-WC eingebaut', 1000, 'flat', 315000)],
      9,
      'de',
    ),
    paid(
      64,
      lukas,
      'Hausverwaltung Schönblick GmbH',
      'Heizkörper Haus 4',
      [line('Heizkörper, 60 × 120 cm', 12000, 'piece', 31900), line('Einbau', 16000, 'hour', 8900)],
      12,
      'de',
    ),
    {
      // The one that has waited longest for its payment.
      customer: 'Gasthof Zum Steinbock',
      by: katrin,
      daysAgo: 52,
      supplied: [2, 2],
      outcome: 'issued',
      reference: 'Spülküche',
      text: null,
      language: 'de',
      lines: [line('Durchlauferhitzer für die Spülküche', 1000, 'piece', 38900)],
    },
    {
      customer: 'Hausverwaltung Schönblick GmbH',
      by: lukas,
      daysAgo: 35,
      supplied: [4, 1],
      outcome: 'issued',
      reference: 'Notdienst Haus 3',
      text: null,
      language: 'de',
      lines: [
        line('Notdienst am Wochenende', 5500, 'hour', 10800),
        line('Umwälzpumpe', 1000, 'piece', 28900),
      ],
    },
    {
      // It was 2 of them, not 12.
      customer: 'Tomasz Zieliński',
      by: lukas,
      daysAgo: 30,
      supplied: [1, 1],
      outcome: 'issued',
      reference: 'Thermostate',
      text: null,
      language: 'de',
      lines: [line('Thermostatkopf', 12000, 'piece', 2490), line('Montage', 1000, 'hour', 7200)],
    },
    { cancels: 'Thermostate', by: katrin, daysAgo: 29 },
    paid(
      27,
      katrin,
      'Bäckerei Körnle',
      'Lüftung im Verkaufsraum',
      [line('Lüftung im Verkaufsraum eingebaut', 1000, 'flat', 468000)],
      10,
      'de',
    ),
    {
      customer: 'Bäckerei Körnle',
      by: lukas,
      daysAgo: 24,
      supplied: [3, 2],
      outcome: { paidAfter: 7 },
      reference: 'Backstube Lüftung',
      text: null,
      language: 'de',
      lines: [line('Abluftventilator', 1000, 'piece', 64900), line('Einbau', 4500, 'hour', 8900)],
    },
    { cancels: 'Backstube Lüftung', by: katrin, daysAgo: 12 },
    { quote: 'Jahreswartung', by: lukas, daysAgo: 9, supplied: [3, 3], outcome: 'issued' },
    {
      customer: 'Renate Vogel',
      by: katrin,
      daysAgo: 6,
      supplied: [2, 2],
      outcome: { paidAfter: 3 },
      reference: null,
      text: 'Vielen Dank für Ihren Auftrag.',
      language: 'de',
      lines: [
        line('Tropfenden Wasserhahn repariert', 1500, 'hour', 7200),
        line('Dichtungen', 1000, 'flat', 1250),
      ],
    },
    {
      customer: 'Gasthof Zum Steinbock',
      by: katrin,
      daysAgo: 3,
      supplied: [5, 5],
      outcome: 'draft',
      reference: 'Küchenlüftung',
      text: null,
      language: 'de',
      lines: [line('Beratung zur Küchenlüftung in Köln', 3000, 'hour', 8900)],
    },
    {
      customer: 'Übeyde Schäfer',
      by: lukas,
      daysAgo: 0,
      supplied: null,
      outcome: 'draft',
      reference: 'Badezimmer',
      text: null,
      language: 'de',
      lines: [line('Heizkörper, 60 × 120 cm', 2000, 'piece', 31900)],
    },
  ],
};

/**
 * Gives a demo company its invoices, after its quotes (`seedDemoQuotes`). Safe to run again: a company
 * that has invoices, or a page of its own that isn't ready for them, is left as it is. Returns how
 * many were created.
 */
export async function seedDemoInvoices(
  scope: CompanyScope,
  { cipher, transaction, contacts }: SeedSources,
  seller: Seller,
  workspace: string,
  now = new Date(),
): Promise<number> {
  if ((await scope.count(invoices)) > 0) return 0;
  const { profile } = await createProfileStore(cipher).read(scope, seller);
  if (missingForInvoicing(seller.country, profile).length > 0) return 0;
  const { companyId } = scope;
  const { userOf, customerOf } = await castOf(scope, contacts);
  const store = createInvoices({ cipher, transaction, names: () => Promise.resolve(new Map()) });
  const payments = createPayments({ transaction });
  const cancellations = createCancellations({ cipher, transaction });
  /** The demo's invoices are complete, so a step that's refused is a mistake in them. */
  const done = <T extends { id: string }>(result: T | InvoiceProblem): T => {
    if (isProblem(result)) {
      throw new Error(`a demo invoice of ${workspace} was refused: ${JSON.stringify(result)}`);
    }
    return result;
  };
  const shown = async (id: string, at: Date) => {
    const review = await store.review(scope, seller, id, at);
    if (typeof review === 'string') throw new Error(`the demo invoice is ${review}`);
    return review;
  };

  let created = 0;
  for (const demo of demoInvoices[workspace] ?? []) {
    const { by, daysAgo } = demo;
    const userId = userOf(by);
    const at = new Date(now.getTime() - daysAgo * 24 * 60 * 60_000);
    const today = todayAt(seller.country, at);
    if ('cancels' in demo) {
      const named = eq(invoices.reference, demo.cancels);
      const [wrong] = await scope.select().from(invoices).where(named);
      if (userId === undefined || wrong === undefined) continue;
      const basedOn = wrong.updatedAt;
      done(await cancellations.cancel(companyId, userId, wrong.id, { basedOn, now: at }));
      created += 1;
      continue;
    }
    const { supplied, outcome } = demo;
    const before = (days: number): IsoDate => addDays(today, -days);
    const supply = {
      supplyFrom: supplied === null ? null : before(supplied[0]),
      supplyTo: supplied === null ? null : before(supplied[1]),
    };
    // Someone, a customer or a quote that isn't there any more is left out.
    if (userId === undefined) continue;
    let id: string;
    if ('quote' in demo) {
      const [quote] = await scope.select().from(quotes).where(eq(quotes.reference, demo.quote));
      if (quote?.status !== 'accepted') continue;
      ({ id } = done(await store.fromQuote(companyId, userId, quote.id, at)));
      const { invoice } = await shown(id, at);
      const { customerId, reference, text, language } = quote;
      const { paymentTermsDays, updatedAt } = invoice;
      const lines = invoice.lines.map(detailsOf);
      const body = { customerId, reference, text, language, paymentTermsDays, lines, ...supply };
      const basedOn = new Date(updatedAt);
      done(await store.save(companyId, id, invoiceBody.parse(body), { basedOn, now: at }));
    } else {
      const customerId = customerOf(demo.customer);
      if (customerId === undefined) continue;
      const { reference, text, language, lines } = demo;
      const paymentTermsDays = seller.country === 'SE' ? 30 : 14;
      const body = { customerId, reference, text, language, paymentTermsDays, lines, ...supply };
      // Checked as a save would be.
      ({ id } = done(await store.create(companyId, userId, invoiceBody.parse(body), at)));
    }
    created += 1;
    if (outcome === 'draft') continue;
    const { invoice, printed, confirm } = await shown(id, at);
    done(
      await store.issue(companyId, userId, id, {
        basedOn: new Date(invoice.updatedAt),
        printed,
        confirmed: confirm,
        now: at,
      }),
    );
    if (outcome === 'issued') continue;
    const [issued] = await scope.select().from(invoices).where(eq(invoices.id, id));
    if (issued === undefined) throw new Error('the demo invoice is gone');
    const then = new Date(at.getTime() + outcome.paidAfter * 24 * 60 * 60_000);
    done(
      await payments.enter(companyId, userId, id, {
        // The day it is then, not so many days on: with the clocks changed in between, a count from
        // the day of issue ends a day later in the last hour of a winter day.
        paidOn: todayAt(seller.country, then),
        basedOn: issued.updatedAt,
        now: then,
      }),
    );
  }
  return created;
}
