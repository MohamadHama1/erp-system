// Customers' part in exports and deletions (SPEC-customers §7, SPEC-privacy §4 to §6, T32).
// - One customer's export is their details with the VAT ID decrypted, their tags, and the notes
//   about them with their times. Who wrote those stays out: that's about the employee, not the
//   customer. The company's export holds everyone's, archived ones too, with the authors.
// - Deleting a customer deletes them, their tags and their notes. Their projects stay without the link
//   (tasks/personal-data.ts), and the appointments with them go (calendar/personal-data.ts). `sales`
//   keeps what the law says it must.
// - A member's export says when they wrote notes, not what: the text is about someone else.
//   Deleting the member leaves their notes without an author.
import { desc, eq } from 'drizzle-orm';
import { customers, customerNotes, customerTags } from '../../db/schema/index.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { Described, Outcome, PersonalDataHandler, Subject } from '../privacy/types.ts';
import type { createCustomerStore } from './store.ts';

const about = {
  one: {
    en: 'The customer: name, contact details, address, VAT ID (decrypted), tags, when they were added, last changed and archived, and the notes about them with when each was written and last changed.',
    sv: 'Kunden: namn, kontaktuppgifter, adress, momsregistreringsnummer (i klartext), taggar, när kunden lades till, senast ändrades och arkiverades, och anteckningarna om kunden med när var och en skrevs och senast ändrades.',
    de: 'Der Kunde: Name, Kontaktdaten, Anschrift, USt-IdNr. (entschlüsselt), Tags, wann er angelegt, zuletzt geändert und archiviert wurde, und die Notizen zu ihm mit dem Zeitpunkt, an dem jede geschrieben und zuletzt geändert wurde.',
    ar: 'العميل: الاسم وبيانات الاتصال والعنوان والرقم الضريبي (بعد فك تشفيره) والوسوم، ومتى أُضيف وآخر تعديل له ومتى أُرشف، والملاحظات عنه مع وقت كتابة كل منها وآخر تعديل لها.',
  },
  all: {
    en: 'Every customer, archived ones too: name, contact details, address, VAT ID (decrypted), tags, and when they were added, last changed and archived.',
    sv: 'Alla kunder, även arkiverade: namn, kontaktuppgifter, adress, momsregistreringsnummer (i klartext), taggar, och när de lades till, senast ändrades och arkiverades.',
    de: 'Alle Kunden, auch archivierte: Name, Kontaktdaten, Anschrift, USt-IdNr. (entschlüsselt), Tags, und wann sie angelegt, zuletzt geändert und archiviert wurden.',
    ar: 'كل العملاء بمن فيهم المؤرشفون: الاسم وبيانات الاتصال والعنوان والرقم الضريبي (بعد فك تشفيره) والوسوم، ومتى أُضيفوا وآخر تعديل لهم ومتى أُرشفوا.',
  },
  allWithNotes: {
    en: 'The same customers as in customers.csv, each with their notes.',
    sv: 'Samma kunder som i customers.csv, var och en med sina anteckningar.',
    de: 'Dieselben Kunden wie in customers.csv, jeder mit seinen Notizen.',
    ar: 'العملاء أنفسهم الموجودون في customers.csv، مع ملاحظات كل منهم.',
  },
  notes: {
    en: 'Every note on a customer: which customer, who wrote it (empty once their account was deleted), the text, and when it was written and last changed.',
    sv: 'Alla anteckningar om kunder: vilken kund, vem som skrev den (tomt när kontot har raderats), texten, och när den skrevs och senast ändrades.',
    de: 'Alle Notizen zu Kunden: zu welchem Kunden, wer sie geschrieben hat (leer, sobald das Konto gelöscht ist), der Text, und wann sie geschrieben und zuletzt geändert wurde.',
    ar: 'كل الملاحظات عن العملاء: عن أي عميل، ومن كتبها (فارغ بعد حذف حسابه)، والنص، ومتى كُتبت وآخر تعديل لها.',
  },
  written: {
    en: 'When they wrote notes on customers, and last changed them. The text isn’t here: it’s about the customers.',
    sv: 'När personen skrev anteckningar om kunder och senast ändrade dem. Texten finns inte här: den handlar om kunderna.',
    de: 'Wann die Person Notizen zu Kunden geschrieben und zuletzt geändert hat. Der Text steht nicht hier: Er betrifft die Kunden.',
    ar: 'متى كتب الشخص ملاحظات عن العملاء ومتى عدّلها آخر مرة. النص غير موجود هنا لأنه يخص العملاء.',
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

const writtenBy = (userId: string) => eq(customerNotes.authorUserId, userId);

async function outcomesFor(scope: CompanyScope, subject: Subject): Promise<Outcome[]> {
  const outcomes: Outcome[] = [];
  if (subject.kind === 'customer') {
    const [people, tags, notes] = await Promise.all([
      scope.count(customers, eq(customers.id, subject.customerId)),
      scope.count(customerTags, eq(customerTags.customerId, subject.customerId)),
      scope.count(customerNotes, eq(customerNotes.customerId, subject.customerId)),
    ]);
    outcomes.push(
      { table: 'customers', action: 'deleted', rows: people },
      { table: 'customer_tags', action: 'deleted', rows: tags },
      { table: 'customer_notes', action: 'deleted', rows: notes },
    );
  } else {
    const rows = await scope.count(customerNotes, writtenBy(subject.userId));
    outcomes.push({ table: 'customer_notes', action: 'anonymised', rows });
  }
  return outcomes.filter((outcome) => outcome.rows > 0);
}

export function customersPersonalData(
  store: ReturnType<typeof createCustomerStore>,
): PersonalDataHandler {
  return {
    module: 'customers',
    tables: [customers, customerTags, customerNotes],
    noticeSections: ['customers.notes'],

    async exportCompany({ scope }, out) {
      const all = await store.all(scope);
      const notes = await scope
        .select()
        .from(customerNotes)
        .orderBy(customerNotes.customerId, desc(customerNotes.createdAt), desc(customerNotes.id));
      const notesOn = new Map<string, object[]>(all.map(({ id }) => [id, []]));
      for (const { id, customerId, authorUserId, body, createdAt, editedAt } of notes) {
        notesOn.get(customerId)?.push({ id, authorUserId, body, createdAt, editedAt });
      }
      await out.json(
        'customers/customers.json',
        {
          customers: all.map((customer) => ({ ...customer, notes: notesOn.get(customer.id) })),
        },
        about.allWithNotes,
      );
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
      await out.csv(
        'customers/notes.csv',
        ['id', 'customer_id', 'author_user_id', 'body', 'created_at', 'edited_at'],
        notes.map((note) => [
          note.id,
          note.customerId,
          note.authorUserId,
          note.body,
          note.createdAt,
          note.editedAt,
        ]),
        about.notes,
      );
    },

    async exportPerson({ scope }, subject, out) {
      if (subject.kind === 'member') {
        const written = await scope
          .select({ createdAt: customerNotes.createdAt, editedAt: customerNotes.editedAt })
          .from(customerNotes)
          .where(writtenBy(subject.userId))
          .orderBy(customerNotes.createdAt);
        await out.csv(
          'customers/notes-written.csv',
          ['created_at', 'edited_at'],
          written.map((note) => [note.createdAt, note.editedAt]),
          about.written,
        );
        return;
      }
      const customer = await store.read(scope, subject.customerId, { withVatId: true });
      if (customer === undefined) return;
      // The columns by name, so the author can't slip in.
      const notes = await scope
        .select({
          body: customerNotes.body,
          createdAt: customerNotes.createdAt,
          editedAt: customerNotes.editedAt,
        })
        .from(customerNotes)
        .where(eq(customerNotes.customerId, subject.customerId))
        .orderBy(desc(customerNotes.createdAt), desc(customerNotes.id));
      await out.json('customers/customer.json', { ...customer, notes }, about.one);
    },

    describeErasure: ({ scope }, subject) => outcomesFor(scope, subject),

    async erasePerson({ scope }, subject) {
      // Counted before anything goes, on the same transaction, so the answer is what happened.
      const done = await outcomesFor(scope, subject);
      if (subject.kind === 'member') {
        await scope
          .update(customerNotes)
          .set({ authorUserId: null })
          .where(writtenBy(subject.userId));
      } else {
        await scope.delete(customerNotes).where(eq(customerNotes.customerId, subject.customerId));
        await scope.delete(customerTags).where(eq(customerTags.customerId, subject.customerId));
        await scope.delete(customers).where(eq(customers.id, subject.customerId));
      }
      return done;
    },

    async eraseCompany({ scope }) {
      await scope.delete(customerNotes);
      await scope.delete(customerTags);
      await scope.delete(customers);
    },
  };
}
