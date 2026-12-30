// What a demo company holds (SPEC-website §9): every module's seed, in the order they need each
// other. `pnpm db:seed` fills the two local companies with it, and POST /api/demo a visitor's own
// copy, so both show the same fictional people and records, dated around today.
import type { FieldCipher } from '../../security/field-crypto.ts';
import { seedDemoAppointments } from '../calendar/seed.ts';
import { seedDemoDetails } from '../company/seed.ts';
import { seedDemoCustomers, seedDemoNotes } from '../customers/seed.ts';
import type { Receipts } from '../finance/receipts.ts';
import { seedDemoExpenses } from '../finance/seed.ts';
import type { CompanyTransaction, CountryCode } from '../identity/company-record.ts';
import type { Contact } from '../identity/members.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { seedDemoInvoices } from '../sales/seed-invoices.ts';
import { seedDemoQuotes } from '../sales/seed.ts';
import { seedDemoAdjustments, seedDemoLeave, seedDemoProfiles } from '../staff/seed.ts';
import { seedDemoComments, seedDemoProjects, seedDemoTasks } from '../tasks/seed.ts';

export interface FillSources {
  readonly cipher: FieldCipher;
  readonly transaction: CompanyTransaction;
  readonly receipts: Receipts;
}

export interface DemoToFill {
  readonly scope: CompanyScope;
  readonly name: string;
  readonly country: CountryCode;
  /** The demo company in identity's seed whose records it gets. */
  readonly template: string;
  /** Its people, with the addresses the seeds know them by. */
  readonly contacts: (userIds: readonly string[]) => Promise<Map<string, Contact>>;
}

/** Fills it in, leaving alone what's already there. Returns how many of each it added. */
export async function fillDemoCompany(
  { cipher, transaction, receipts }: FillSources,
  { scope, name, country, template, contacts }: DemoToFill,
  now = new Date(),
) {
  const sources = { cipher, transaction, contacts };
  const seller = { name, country };
  return {
    customers: await seedDemoCustomers(scope, cipher, template, now),
    notes: await seedDemoNotes(scope, template),
    'work details': await seedDemoProfiles(scope, contacts, template, now),
    'times off': await seedDemoLeave(scope, cipher, contacts, template, now),
    'saved days': await seedDemoAdjustments(scope, contacts, template, now),
    projects: await seedDemoProjects(scope, contacts, template, now),
    tasks: await seedDemoTasks(scope, contacts, template, now),
    comments: await seedDemoComments(scope, contacts, template),
    appointments: await seedDemoAppointments(scope, contacts, template, now),
    'company page': Number(
      await seedDemoDetails(scope.companyId, transaction, cipher, template, now),
    ),
    quotes: await seedDemoQuotes(scope, sources, seller, template, now),
    invoices: await seedDemoInvoices(scope, sources, seller, template, now),
    expenses: await seedDemoExpenses(scope, { contacts, receipts }, template, now),
  };
}
