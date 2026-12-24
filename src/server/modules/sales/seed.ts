// `pnpm db:seed`: quotes for the demo companies in every status (T42), each written, sent and
// answered through the same rules as the app's own, by a clock that's turned back. Everything here
// is made up. Amounts are in öre or cents, quantities in thousandths.
import { addDays } from '../../../shared/days.ts';
import type { LineInput } from '../../../shared/sales/lines.ts';
import { quoteBody, type QuoteInput } from '../../../shared/sales/quote.ts';
import { customers, documentCounters, memberships, quotes } from '../../db/schema/index.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import { todayAt } from '../company/today.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Seller } from './documents.ts';
import { createQuotes, type Written } from './quotes.ts';
import { isProblem } from './refusals.ts';

interface DemoQuote extends Pick<QuoteInput, 'reference' | 'text' | 'language'> {
  /** The customer's name in `demoCustomers`. A draft may have none yet. */
  customer: string | null;
  /** By email, and who sent it when it was. */
  by: string;
  /** How many days ago it was written and sent. */
  daysAgo: number;
  /** How many days it can be accepted for. Null in a draft that doesn't say yet. */
  validDays: number | null;
  /** Left a draft, or sent, with the answer that came so many days later. */
  outcome: 'draft' | 'sent' | { answer: 'accepted' | 'rejected'; after: number };
  lines: LineInput[];
}

export const line = (
  description: string,
  quantity: number,
  unit: LineInput['unit'],
  unitPrice: number,
): LineInput => ({
  description,
  quantity,
  unit,
  unitPrice,
  vatRate: 'standard',
  exemptReason: null,
});

export const astrid = 'astrid.lindqvist@nordvik-lund.example';
export const johan = 'johan.ek@nordvik-lund.example';
export const katrin = 'katrin.bergmann@bergmann-haustechnik.example';
export const lukas = 'lukas.weber@bergmann-haustechnik.example';

/** By workspace address, the oldest first: that's the order they get their numbers in. */
export const demoQuotes: Readonly<Record<string, readonly DemoQuote[]>> = {
  'nordvik-lund': [
    {
      customer: 'Kafé Måsen i Malmö',
      by: johan,
      daysAgo: 82,
      validDays: 30,
      outcome: { answer: 'accepted', after: 9 },
      reference: 'Uteserveringen',
      text: 'Leverans före första maj. Montering på plats ingår.',
      language: 'sv',
      lines: [
        line('Runt bord i ek, 70 cm', 6000, 'piece', 425000),
        line('Stapelbar stol', 12000, 'piece', 118000),
        line('Leverans och montering', 7500, 'hour', 62000),
      ],
    },
    {
      customer: 'Ingrid Ståhl',
      by: astrid,
      daysAgo: 64,
      validDays: 30,
      outcome: { answer: 'rejected', after: 12 },
      reference: null,
      text: null,
      language: 'sv',
      lines: [line('Platsbyggd bokhylla i björk', 1000, 'flat', 2890000)],
    },
    {
      customer: 'Björkvikens Snickeri AB',
      by: johan,
      daysAgo: 47,
      validDays: 30,
      outcome: 'sent',
      reference: 'Provsnickeriet',
      text: null,
      language: 'sv',
      lines: [
        line('Arbetsbänk, 240 cm', 3000, 'piece', 745000),
        line('Beslag och skruv', 1000, 'flat', 89500),
      ],
    },
    {
      customer: 'Bostadsrättsföreningen Lyktan 7',
      by: johan,
      daysAgo: 6,
      validDays: 30,
      outcome: 'sent',
      reference: 'Innergården',
      text: 'Bänkarna är oljade och tål att stå ute året om.',
      language: 'sv',
      lines: [
        line('Bänk i ek, 180 cm', 4000, 'piece', 690000),
        line('Planteringslåda, 120 cm', 8000, 'piece', 245000),
        line('Rabatt vid beställning av båda', 1000, 'flat', -200000),
      ],
    },
    {
      customer: 'Omar Haddadi',
      by: astrid,
      daysAgo: 1,
      validDays: 30,
      outcome: 'draft',
      reference: 'Skrivbordet',
      text: null,
      language: 'en',
      lines: [
        line('Desk in ash, made to measure', 1000, 'piece', 1240000),
        line('Delivery to Gothenburg', 1000, 'flat', 95000),
      ],
    },
    {
      customer: null,
      by: johan,
      daysAgo: 0,
      validDays: null,
      outcome: 'draft',
      reference: 'Ny servering, idé',
      text: null,
      language: 'sv',
      lines: [],
    },
  ],
  'bergmann-haustechnik': [
    {
      customer: 'Bäckerei Körnle',
      by: lukas,
      daysAgo: 88,
      validDays: 30,
      outcome: { answer: 'accepted', after: 5 },
      reference: 'Jahreswartung',
      text: 'Die Wartung findet außerhalb der Backzeiten statt.',
      language: 'de',
      lines: [
        line('Wartung der Heizung in der Backstube', 1000, 'flat', 38000),
        line('Wartung der Lüftung im Laden', 1000, 'flat', 24500),
        line('Arbeitszeit', 3500, 'hour', 7200),
      ],
    },
    {
      customer: 'Renate Vogel',
      by: katrin,
      daysAgo: 59,
      validDays: 30,
      outcome: { answer: 'rejected', after: 20 },
      reference: null,
      text: null,
      language: 'de',
      lines: [line('Wärmepumpe mit Einbau', 1000, 'flat', 1845000)],
    },
    {
      customer: 'Übeyde Schäfer',
      by: lukas,
      daysAgo: 44,
      validDays: 21,
      outcome: 'sent',
      reference: 'Badezimmer',
      text: null,
      language: 'de',
      lines: [
        line('Heizkörper, 60 × 120 cm', 2000, 'piece', 31900),
        line('Rohrleitung verlegen', 14500, 'm', 2850),
      ],
    },
    {
      customer: 'Hausverwaltung Schönblick GmbH',
      by: lukas,
      daysAgo: 4,
      validDays: 30,
      outcome: 'sent',
      reference: 'Haus 1 von 4',
      text: 'Je Haus ein eigenes Angebot.\nDie Rechnung kommt gesammelt am Ende.',
      language: 'de',
      lines: [
        line('Brennwertheizung mit Einbau', 1000, 'piece', 1290000),
        line('Alte Anlage ausbauen und entsorgen', 1000, 'flat', 98000),
        line('Nachlass für vier Häuser', 1000, 'flat', -65000),
      ],
    },
    {
      customer: 'Hausverwaltung Schönblick GmbH',
      by: lukas,
      daysAgo: 1,
      validDays: 30,
      outcome: 'draft',
      reference: 'Haus 2 von 4',
      text: null,
      language: 'de',
      lines: [line('Brennwertheizung mit Einbau', 1000, 'piece', 1290000)],
    },
  ],
};

export interface SeedSources {
  cipher: FieldCipher;
  transaction: CompanyTransaction;
  /** The members' names and emails, from identity. */
  contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>;
}

/** The demo's people by email and its customers by name, while they're there. */
export async function castOf(scope: CompanyScope, contacts: SeedSources['contacts']) {
  const members = await scope.select({ userId: memberships.userId }).from(memberships);
  const people = await contacts(members.map((member) => member.userId));
  const users = new Map([...people].map(([id, { email }]) => [email, id]));
  const rows = await scope.select({ id: customers.id, name: customers.name }).from(customers);
  const named = new Map(rows.map((customer) => [customer.name, customer.id]));
  return {
    userOf: (email: string) => users.get(email),
    customerOf: (name: string) => named.get(name),
  };
}

/**
 * Gives a demo company its quotes. Its page has to be filled in first (`seedDemoDetails`). Safe to
 * run again: a company that has or had quotes is left as it is. Returns how many were created.
 */
export async function seedDemoQuotes(
  scope: CompanyScope,
  { cipher, transaction, contacts }: SeedSources,
  seller: Seller,
  workspace: string,
  now = new Date(),
): Promise<number> {
  if ((await scope.count(quotes)) + (await scope.count(documentCounters)) > 0) return 0;
  const { companyId } = scope;
  const { userOf, customerOf } = await castOf(scope, contacts);
  const store = createQuotes({ cipher, transaction, names: () => Promise.resolve(new Map()) });
  /** The demo's quotes are complete, so a step that's refused is a mistake in them. */
  const done = (result: Written): { id: string } => {
    if (isProblem(result)) {
      throw new Error(`a demo quote of ${workspace} was refused: ${JSON.stringify(result)}`);
    }
    return result;
  };

  let created = 0;
  for (const { customer, by, daysAgo, validDays, outcome, ...details } of demoQuotes[workspace] ??
    []) {
    const userId = userOf(by);
    const customerId = customer === null ? null : customerOf(customer);
    // Someone or a customer that isn't there any more is left out.
    if (userId === undefined || customerId === undefined) continue;
    const at = new Date(now.getTime() - daysAgo * 24 * 60 * 60_000);
    const today = todayAt(seller.country, at);
    // Checked as a save would be.
    const body = quoteBody.parse({
      ...details,
      customerId,
      validUntil: validDays === null ? null : addDays(today, validDays),
    });
    const { id } = done(await store.create(companyId, userId, body, at));
    created += 1;
    if (outcome === 'draft') continue;
    const draft = await store.one(scope, seller, id, at);
    done(
      await store.send(companyId, userId, id, {
        basedOn: new Date(draft?.updatedAt ?? at),
        total: draft?.totals?.total ?? 0,
        now: at,
      }),
    );
    if (outcome === 'sent') continue;
    const later = new Date(at.getTime() + outcome.after * 24 * 60 * 60_000);
    done(await store.answer(companyId, id, { from: 'sent', to: outcome.answer }, later));
  }
  return created;
}
