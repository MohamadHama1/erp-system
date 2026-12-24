// `pnpm db:seed`: invoices for the demo companies (T43): drafts, open and overdue ones, one made from
// an accepted quote and one for a buyer in another country, each written and issued through the same
// rules as the app's own, by a clock that's turned back. Everything here is made up. Amounts are in
// öre or cents, quantities in thousandths.
import { eq } from 'drizzle-orm';
import { missingForInvoicing } from '../../../shared/company/ready.ts';
import { addDays } from '../../../shared/days.ts';
import type { IsoDate } from '../../../shared/jurisdiction/types.ts';
import { invoiceBody, type InvoiceInput } from '../../../shared/sales/invoice.ts';
import { invoices, quotes } from '../../db/schema/index.ts';
import { createProfileStore } from '../company/store.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { detailsOf, type Seller } from './documents.ts';
import { createInvoices, type InvoiceWritten } from './invoices.ts';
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
  outcome: 'draft' | 'issued';
}

/** Made from the accepted quote with this reference in `demoQuotes`, with its customer and lines. */
interface FromQuote extends Pick<DemoInvoice, 'by' | 'daysAgo' | 'supplied' | 'outcome'> {
  quote: string;
}

/** By workspace address, the oldest first: that's the order they get their numbers in. */
export const demoInvoices: Readonly<Record<string, readonly (DemoInvoice | FromQuote)[]>> = {
  'nordvik-lund': [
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
    { quote: 'Uteserveringen', by: johan, daysAgo: 20, supplied: [6, 5], outcome: 'issued' },
    {
      customer: 'Ingrid Ståhl',
      by: astrid,
      daysAgo: 12,
      supplied: [1, 1],
      outcome: 'issued',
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
    { quote: 'Jahreswartung', by: lukas, daysAgo: 9, supplied: [3, 3], outcome: 'issued' },
    {
      customer: 'Renate Vogel',
      by: katrin,
      daysAgo: 6,
      supplied: [2, 2],
      outcome: 'issued',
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
  /** The demo's invoices are complete, so a step that's refused is a mistake in them. */
  const done = (result: InvoiceWritten): { id: string } => {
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
    const { by, daysAgo, supplied, outcome } = demo;
    const userId = userOf(by);
    const at = new Date(now.getTime() - daysAgo * 24 * 60 * 60_000);
    const today = todayAt(seller.country, at);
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
  }
  return created;
}
