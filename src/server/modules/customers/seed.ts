// Demo customers and notes for `pnpm db:seed` and the tenancy tests (T32, T33, SPEC-customers §12),
// in both demo companies. All of it is made up (app.md §2):
// - emails are under `.example`, which can't receive mail (RFC 6761);
// - phone numbers come from the ranges Sweden's PTS and Germany's Bundesnetzagentur keep free for
//   films and books;
// - streets are the languages' own "Example Street";
// - VAT IDs are well formed but can't exist: day 00 in a birth date, or a wrong check digit.
import { randomUUID } from 'node:crypto';
import {
  customerBody,
  emptyCustomer,
  type CustomerInput,
} from '../../../shared/customers/customer.ts';
import { noteBody } from '../../../shared/customers/note.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import { customerNotes, customers, memberships, type Role } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { createCustomerStore } from './store.ts';

interface DemoCustomer extends CustomerInput {
  archived?: true;
}

const swedish = (more: Partial<DemoCustomer>): DemoCustomer => ({
  ...emptyCustomer('SE'),
  ...more,
});
const german = (more: Partial<DemoCustomer>): DemoCustomer => ({ ...emptyCustomer('DE'), ...more });

/** By workspace address (`demoCompanies`). */
export const demoCustomers: Readonly<Record<string, readonly DemoCustomer[]>> = {
  'nordvik-lund': [
    swedish({
      kind: 'company',
      name: 'Kafé Måsen i Malmö',
      contactPerson: 'Åsa Öberg',
      email: 'asa@kafe-masen.example',
      phone: '040-628 04 12',
      street: 'Exempelgatan 4',
      postalCode: '211 20',
      city: 'Malmö',
      vatId: 'SE850100123701',
      tags: ['Stammis', 'Kafé'],
    }),
    swedish({
      kind: 'company',
      name: 'Björkvikens Snickeri AB',
      contactPerson: 'Göran Ström',
      email: 'info@bjorkviken-snickeri.example',
      phone: '08-465 004 27',
      street: 'Exempelvägen 18',
      postalCode: '116 30',
      city: 'Stockholm',
      tags: ['Bygg'],
    }),
    swedish({
      name: 'Ingrid Ståhl',
      email: 'ingrid.stahl@post.example',
      phone: '070-174 06 21',
      street: 'Exempelstigen 2 B',
      postalCode: '223 50',
      city: 'Lund',
      tags: ['Nyhetsbrev'],
    }),
    swedish({
      name: 'Omar Haddadi',
      email: 'omar.haddadi@post.example',
      phone: '070-174 06 48',
      city: 'Göteborg',
      tags: ['Stammis', 'Nyhetsbrev'],
    }),
    swedish({
      kind: 'company',
      name: 'Öresund Bygg ApS',
      contactPerson: 'Mette Holm',
      email: 'mette@oresund-bygg.example',
      street: 'Eksempelgade 9',
      street2: '2. sal',
      postalCode: '1058',
      city: 'København',
      country: 'DK',
      vatId: 'DK12345678',
      tags: ['Bygg', 'Utland'],
    }),
    swedish({
      kind: 'company',
      name: 'Bostadsrättsföreningen Lyktan 7',
      contactPerson: 'Erik Ängström',
      email: 'styrelsen@brf-lyktan7.example',
      phone: '031-390 06 33',
      street: 'Exempelgatan 7',
      postalCode: '413 01',
      city: 'Göteborg',
      tags: ['Avtal'],
    }),
    swedish({ name: 'Maja Zetterlund', phone: '070-174 06 73', city: 'Umeå' }),
    swedish({
      name: 'Per-Olof Ek',
      email: 'po.ek@post.example',
      city: 'Växjö',
      tags: ['Nyhetsbrev'],
      archived: true,
    }),
  ],
  'bergmann-haustechnik': [
    german({
      kind: 'company',
      name: 'Bäckerei Körnle',
      contactPerson: 'Jürgen Müller',
      email: 'mueller@baeckerei-koernle.example',
      phone: '030 23125 118',
      street: 'Musterstraße 12',
      postalCode: '10115',
      city: 'Berlin',
      tags: ['Wartungsvertrag'],
    }),
    german({
      kind: 'company',
      name: 'Hausverwaltung Schönblick GmbH',
      contactPerson: 'Ayşe Demir',
      email: 'service@hv-schoenblick.example',
      phone: '0221 4710 256',
      street: 'Beispielallee 40',
      street2: 'Hinterhaus',
      postalCode: '50667',
      city: 'Köln',
      tags: ['Wartungsvertrag', 'Hausverwaltung'],
    }),
    german({
      name: 'Renate Vogel',
      email: 'renate.vogel@post.example',
      phone: '0171 3920044',
      street: 'Beispielweg 3',
      postalCode: '80331',
      city: 'München',
      tags: ['Heizung'],
    }),
    german({
      kind: 'company',
      name: 'Gasthof Zum Steinbock',
      contactPerson: 'Leopold Gruber',
      email: 'office@gasthof-steinbock.example',
      street: 'Beispielgasse 5',
      postalCode: '6020',
      city: 'Innsbruck',
      country: 'AT',
      vatId: 'ATU12345678',
      tags: ['Heizung', 'Österreich'],
    }),
    german({
      name: 'Tomasz Zieliński',
      phone: '089 99998 402',
      street: 'Musterplatz 1',
      postalCode: '80469',
      city: 'München',
    }),
    german({
      name: 'Übeyde Schäfer',
      email: 'u.schaefer@post.example',
      phone: '040 66969 310',
      city: 'Hamburg',
      tags: ['Notdienst'],
    }),
    german({
      name: 'Karl-Heinz Brandt',
      email: 'kh.brandt@post.example',
      city: 'Leipzig',
      tags: ['Heizung'],
      archived: true,
    }),
  ],
};

interface DemoNote {
  /** The customer's name in `demoCustomers`. */
  customer: string;
  /** Someone with this role wrote it. */
  by: Role;
  /** Hours after the customer was added. */
  after: number;
  body: string;
  /** Changed an hour later. */
  edited?: true;
}

/** By workspace address, like the customers. */
export const demoNotes: Readonly<Record<string, readonly DemoNote[]>> = {
  'nordvik-lund': [
    {
      customer: 'Kafé Måsen i Malmö',
      by: 'employee',
      after: 20,
      body: 'Köket är stängt på måndagar. Ring Åsa före 9 eller efter 14.',
    },
    {
      customer: 'Kafé Måsen i Malmö',
      by: 'manager',
      after: 91,
      body: 'Vill ha offert på möbler till uteserveringen:\n– 6 runda bord, 70 cm\n– 12 stolar som går att stapla\nMåtten kommer i mejl.',
      edited: true,
    },
    {
      customer: 'Kafé Måsen i Malmö',
      by: 'owner',
      after: 150,
      body: 'Åsa ringde. De öppnar ett kafé till, i Limhamn, till våren.',
    },
    {
      customer: 'Björkvikens Snickeri AB',
      by: 'manager',
      after: 44,
      body: 'Lämna leveranser vid lastkajen på baksidan. Göran har nyckeln.',
    },
    {
      customer: 'Bostadsrättsföreningen Lyktan 7',
      by: 'employee',
      after: 26,
      body: 'Styrelsen möts första tisdagen varje månad. Det som ska upp där behöver komma in en vecka innan.',
    },
    {
      customer: 'Per-Olof Ek',
      by: 'manager',
      after: 3,
      body: 'Flyttar utomlands och behöver inget mer just nu.',
    },
  ],
  'bergmann-haustechnik': [
    {
      customer: 'Bäckerei Körnle',
      by: 'employee',
      after: 22,
      body: 'Anlieferung vor 5 Uhr oder nach 13 Uhr. Dazwischen ist der Hof voll.',
    },
    {
      customer: 'Bäckerei Körnle',
      by: 'manager',
      after: 96,
      body: 'Wartung jedes Jahr im März:\n– Heizung in der Backstube\n– Lüftung im Laden\nTermin vier Wochen vorher abstimmen.',
      edited: true,
    },
    {
      customer: 'Hausverwaltung Schönblick GmbH',
      by: 'owner',
      after: 48,
      body: 'Frau Demir möchte alle Häuser in einem Vertrag. Entwurf bis Ende Januar.',
    },
    {
      customer: 'Renate Vogel',
      by: 'employee',
      after: 28,
      body: 'Die Klingel geht nicht. Bitte vom Auto aus anrufen.',
    },
    {
      customer: 'Karl-Heinz Brandt',
      by: 'manager',
      after: 2,
      body: 'Hat das Haus verkauft. Die neuen Eigentümer melden sich selbst.',
    },
  ],
};

/**
 * Gives a demo company its customers, a day apart, the last one yesterday. Safe to run again: a
 * company that has customers is left as it is. Returns how many were created.
 */
export async function seedDemoCustomers(
  scope: CompanyScope,
  cipher: FieldCipher,
  workspace: string,
  now = new Date(),
): Promise<number> {
  const demo = demoCustomers[workspace] ?? [];
  if ((await scope.count(customers)) > 0) return 0;
  const store = createCustomerStore(cipher);
  for (const [index, { archived, ...input }] of demo.entries()) {
    const at = new Date(now.getTime() - (demo.length - index) * 24 * 60 * 60_000);
    const { id } = await store.create(scope, customerBody.parse(input), at);
    if (archived) await store.setStatus(scope, id, 'archived', now);
  }
  return demo.length;
}

/**
 * Gives the demo customers their notes, each from someone with that role, or from the Owner in a
 * company that has nobody with it. Safe to run again: a company that has notes is left as it is.
 * Returns how many were created.
 */
export async function seedDemoNotes(scope: CompanyScope, workspace: string): Promise<number> {
  if ((await scope.count(customerNotes)) > 0) return 0;
  const people = await scope
    .select({ userId: memberships.userId, role: memberships.role })
    .from(memberships)
    .orderBy(memberships.id);
  const byName = new Map(
    (await scope.select().from(customers)).map((customer) => [customer.name, customer]),
  );
  const hour = 60 * 60_000;
  const rows = (demoNotes[workspace] ?? []).flatMap((note) => {
    const customer = byName.get(note.customer);
    const author =
      people.find((person) => person.role === note.by) ??
      people.find((person) => person.role === 'owner');
    if (customer === undefined || author === undefined) return [];
    const at = customer.createdAt.getTime() + note.after * hour;
    return {
      id: randomUUID(),
      customerId: customer.id,
      authorUserId: author.userId,
      ...noteBody.parse({ body: note.body }),
      createdAt: new Date(at),
      editedAt: note.edited ? new Date(at + hour) : null,
    };
  });
  if (rows.length > 0) await scope.insert(customerNotes).values(rows);
  return rows.length;
}
