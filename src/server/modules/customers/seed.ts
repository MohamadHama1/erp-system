// Demo customers for `pnpm db:seed` and the tenancy tests (T32, SPEC-customers §12), in both demo
// companies. All of it is made up (app.md §2):
// - emails are under `.example`, which can't receive mail (RFC 6761);
// - phone numbers come from the ranges Sweden's PTS and Germany's Bundesnetzagentur keep free for
//   films and books;
// - streets are the languages' own "Example Street";
// - VAT IDs are well formed but can't exist: day 00 in a birth date, or a wrong check digit.
import {
  customerBody,
  emptyCustomer,
  type CustomerInput,
} from '../../../shared/customers/customer.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import { customers } from '../../db/schema/index.ts';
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
