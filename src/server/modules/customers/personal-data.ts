// Customers' part in exports and deletions (SPEC-customers §7, SPEC-privacy §4 to §6, T32).
// - One customer's export is their details with the VAT ID decrypted, and their tags. The company's
//   holds everyone's, archived ones too.
// - Deleting a customer deletes them and their tags: nothing else points at them yet. `tasks`,
//   `sales` and `calendar` each say in their own spec what they do then.
// - Nothing here is about a member, so a member's export and deletion leave it alone.
import { eq } from 'drizzle-orm';
import { customers, customerTags } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';
import type { createCustomerStore } from './store.ts';

const about = {
  one: {
    en: 'The customer: name, contact details, address, VAT ID (decrypted), tags, and when they were added, last changed and archived.',
    sv: 'Kunden: namn, kontaktuppgifter, adress, momsregistreringsnummer (i klartext), taggar, och när kunden lades till, senast ändrades och arkiverades.',
    de: 'Der Kunde: Name, Kontaktdaten, Anschrift, USt-IdNr. (entschlüsselt), Tags, und wann er angelegt, zuletzt geändert und archiviert wurde.',
    ar: 'العميل: الاسم وبيانات الاتصال والعنوان والرقم الضريبي (بعد فك تشفيره) والوسوم، ومتى أُضيف وآخر تعديل له ومتى أُرشف.',
  },
  all: {
    en: 'Every customer, archived ones too: name, contact details, address, VAT ID (decrypted), tags, and when they were added, last changed and archived.',
    sv: 'Alla kunder, även arkiverade: namn, kontaktuppgifter, adress, momsregistreringsnummer (i klartext), taggar, och när de lades till, senast ändrades och arkiverades.',
    de: 'Alle Kunden, auch archivierte: Name, Kontaktdaten, Anschrift, USt-IdNr. (entschlüsselt), Tags, und wann sie angelegt, zuletzt geändert und archiviert wurden.',
    ar: 'كل العملاء بمن فيهم المؤرشفون: الاسم وبيانات الاتصال والعنوان والرقم الضريبي (بعد فك تشفيره) والوسوم، ومتى أُضيفوا وآخر تعديل لهم ومتى أُرشفوا.',
  },
} satisfies Record<string, Described>;

/** A customer's ID and name, or undefined when the company has no such customer. */
export async function customerNamed(
  scope: CompanyScope,
  id: string,
): Promise<{ id: string; name: string } | undefined> {
  const [row] = await scope
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .where(eq(customers.id, id));
  return row;
}

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  if (subject.kind !== 'customer') return [];
  const [people, tags] = await Promise.all([
    scope.count(customers, eq(customers.id, subject.customerId)),
    scope.count(customerTags, eq(customerTags.customerId, subject.customerId)),
  ]);
  return (
    [
      { table: 'customers', action: 'deleted', rows: people },
      { table: 'customer_tags', action: 'deleted', rows: tags },
    ] as const
  ).filter((outcome) => outcome.rows > 0);
}

export function customersPersonalData(
  store: ReturnType<typeof createCustomerStore>,
): PersonalDataHandler {
  return {
    module: 'customers',
    tables: [customers, customerTags],
    // Staff aren't in these tables. Their notes come with T33.
    noticeSections: [],

    async exportCompany({ scope }, out) {
      const all = await store.all(scope);
      await out.json('customers/customers.json', { customers: all }, about.all);
      await out.csv(
        'customers/customers.csv',
        [
          'id',
          'kind',
          'name',
          'contact_person',
          'email',
          'phone',
          'street',
          'street2',
          'postal_code',
          'city',
          'country',
          'vat_id',
          'tags',
          'archived_at',
          'created_at',
          'updated_at',
        ],
        all.map((customer) => [
          customer.id,
          customer.kind,
          customer.name,
          customer.contactPerson,
          customer.email,
          customer.phone,
          customer.street,
          customer.street2,
          customer.postalCode,
          customer.city,
          customer.country,
          customer.vatId ?? null,
          customer.tags.join('; '),
          customer.archivedAt,
          customer.createdAt,
          customer.updatedAt,
        ]),
        about.all,
      );
    },

    async exportPerson({ scope }, subject, out) {
      if (subject.kind !== 'customer') return;
      const customer = await store.read(scope, subject.customerId, { withVatId: true });
      if (customer !== undefined) await out.json('customers/customer.json', customer, about.one);
    },

    describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

    async erasePerson({ scope }, subject) {
      // Counted before anything goes, on the same transaction, so the answer is what happened.
      const done = await outcomesFor(scope, subject);
      if (subject.kind === 'customer') {
        await scope.delete(customerTags).where(eq(customerTags.customerId, subject.customerId));
        await scope.delete(customers).where(eq(customers.id, subject.customerId));
      }
      return done;
    },

    async eraseCompany({ scope }) {
      await scope.delete(customerTags);
      await scope.delete(customers);
    },
  };
}
