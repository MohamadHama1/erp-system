// Who the browser tests sign in as (T19): the fictional demo companies from the identity seed,
// every person with the same test password and, from T20, the same test 2FA key. They only ever
// exist in the e2e database, which the global teardown empties.
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { and, eq } from 'drizzle-orm';
import { createDatabase, type Database } from '../src/server/db/client.ts';
import {
  accounts,
  appointmentPeople,
  appointments,
  companies,
  customerNotes,
  customers,
  leaveRequests,
  memberships,
  projects,
  staffProfiles,
  taskComments,
  tasks,
  users,
  type Role,
} from '../src/server/db/schema/index.ts';
import { demoAccounts, demoDetails } from '../src/server/modules/company/seed.ts';
import { createProfileStore } from '../src/server/modules/company/store.ts';
import { todayAt } from '../src/server/modules/company/today.ts';
import { seedDemoCustomers, seedDemoNotes } from '../src/server/modules/customers/seed.ts';
import { createDecisions, type Decision } from '../src/server/modules/finance/decide.ts';
import { createExpenses, isRefused } from '../src/server/modules/finance/expenses.ts';
import { createReceipts } from '../src/server/modules/finance/receipts.ts';
import { companyTransaction } from '../src/server/modules/identity/company-record.ts';
import { hashPassword } from '../src/server/modules/identity/passwords.ts';
import { forCompany, type CompanyScope } from '../src/server/modules/identity/scope.ts';
import { demoCompanies, seedDemoCompanies } from '../src/server/modules/identity/seed.ts';
import { createInvoices } from '../src/server/modules/sales/invoices.ts';
import { notifyOverdueInvoices } from '../src/server/modules/sales/overdue.ts';
import { createPayments } from '../src/server/modules/sales/payments.ts';
import { createQuotes } from '../src/server/modules/sales/quotes.ts';
import { leaveFields } from '../src/server/modules/staff/leave-fields.ts';
import { createFieldCipher } from '../src/server/security/field-crypto.ts';
import { detailsBody } from '../src/shared/company/profile.ts';
import { addDays } from '../src/shared/days.ts';
import { expenseBody, type ExpenseInput } from '../src/shared/finance/expense.ts';
import { getJurisdiction } from '../src/shared/jurisdiction/index.ts';
import { momentAt } from '../src/shared/time-zone.ts';
import { invoiceBody } from '../src/shared/sales/invoice.ts';
import { quoteBody } from '../src/shared/sales/quote.ts';
import type { LeaveSpan } from '../src/shared/staff/day-count.ts';
import { leaveDeletedOn } from '../src/shared/staff/leave.ts';
import { testAppLogin } from '../tests/setup/db.ts';
import { totpCode } from '../tests/setup/totp.ts';
import { giveTwoFactor } from '../tests/setup/two-factor.ts';

/** A test password for every demo person, used only against the e2e database. */
export const e2ePassword = 'e2e-password-for-everyone-1';

/** A test 2FA key (base32) for every demo person, used only against the e2e database. */
export const e2eTotpSecret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

/** The code every demo person's authenticator app would show now. */
export const e2eCode = (): string => totpCode(e2eTotpSecret);

const [company, otherCompany] = demoCompanies;
if (company === undefined || otherCompany === undefined) {
  throw new Error('the identity seed needs two companies');
}
const owner = company.people.find((person) => person.role === 'owner');
if (owner === undefined) throw new Error('the first demo company has no Owner');

/** The workspace most tests sign in to, and its Owner. */
export const e2eWorkspace = { slug: company.slug, name: company.name };
export const e2eOwner = { name: owner.name, email: owner.email };

/** The other demo workspace, for someone who has an account but isn't in the first one. */
export const e2eOtherWorkspace = { slug: otherCompany.slug, name: otherCompany.name };

/**
 * Global setup: the demo companies, and a password and 2FA for everyone in them. The 2FA key is
 * encrypted with the run's cookie secret, which playwright.config.ts keeps in the environment.
 */
export async function seedAccounts(): Promise<void> {
  const cookieSecret = process.env.E2E_COOKIE_SECRET;
  if (cookieSecret === undefined) throw new Error('E2E_COOKIE_SECRET isn’t set');
  const handle = createDatabase(testAppLogin());
  try {
    const at = new Date();
    await seedDemoCompanies(handle.db, at);
    const hash = await hashPassword(e2ePassword);
    const rows = await handle.db.select({ id: users.id, email: users.email }).from(users);
    for (const user of rows) {
      await giveTwoFactor(handle.db, { cookieSecret }, user, e2eTotpSecret);
      await givePassword(handle.db, user.id, hash, at);
    }
  } finally {
    await handle.close();
  }
}

async function givePassword(db: Database, userId: string, hash: string, at: Date): Promise<void> {
  await db.insert(accounts).values({
    id: randomUUID(),
    accountId: userId,
    providerId: 'credential',
    userId,
    password: hash,
    createdAt: at,
    updatedAt: at,
  });
}

/**
 * A new, fictional member of a demo workspace (an Employee of the first one unless named) with the
 * test password. Without 2FA, their first sign-in goes to 2FA setup; with it, they use the test
 * key like everyone else. One per test, so tests don't share a person. `manager` is the email of
 * whoever approves their leave (T35).
 */
export async function freshPerson(
  options: {
    workspace?: string;
    twoFactor?: boolean;
    name?: string;
    role?: Role;
    manager?: string;
  } = {},
): Promise<{ name: string; email: string }> {
  const handle = createDatabase(testAppLogin());
  try {
    const at = new Date();
    const id = randomUUID();
    const person = {
      name: options.name ?? 'Elin Sandberg',
      email: `elin.${id.slice(0, 8)}@nordvik-lund.example`,
    };
    const [company] = await handle.db
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.slug, options.workspace ?? e2eWorkspace.slug));
    if (company === undefined) throw new Error('the demo workspace isn’t seeded');
    await handle.db
      .insert(users)
      .values({ id, ...person, emailVerified: true, createdAt: at, updatedAt: at });
    await handle.db.insert(memberships).values({
      id: randomUUID(),
      companyId: company.id,
      userId: id,
      role: options.role ?? 'employee',
      createdAt: at,
    });
    if (options.manager !== undefined) {
      const [manager] = await handle.db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, options.manager));
      if (manager === undefined) throw new Error('the manager isn’t there yet');
      await forCompany(handle.db, company.id).insert(staffProfiles).values({
        id: randomUUID(),
        userId: id,
        managerUserId: manager.id,
        createdAt: at,
        updatedAt: at,
      });
    }
    await givePassword(handle.db, id, await hashPassword(e2ePassword), at);
    if (options.twoFactor === true) {
      const cookieSecret = process.env.E2E_COOKIE_SECRET;
      if (cookieSecret === undefined) throw new Error('E2E_COOKIE_SECRET isn’t set');
      await giveTwoFactor(handle.db, { cookieSecret }, { id, email: person.email }, e2eTotpSecret);
    }
    return person;
  } finally {
    await handle.close();
  }
}

/** The fictional company and Owner `freshCompany` makes in each country. */
const freshNames = {
  SE: {
    slug: 'ljungby',
    company: 'Ljungby Måleri AB',
    owner: 'Maja Ljung',
    domain: 'ljungby-maleri',
  },
  DE: {
    slug: 'rheinblick',
    company: 'Rheinblick Tischlerei GmbH',
    owner: 'Jonas Albrecht',
    domain: 'rheinblick-tischlerei',
  },
} as const;

/**
 * A new, fictional company of its own (Swedish unless another country is named), with an Owner who
 * has the test password and 2FA key. For a test whose counts or settings another test's actions
 * mustn't touch, such as the Owner's notifications (T26) or the company details (T27).
 */
export async function freshCompany(options: { country?: 'SE' | 'DE' } = {}): Promise<{
  slug: string;
  name: string;
  owner: { name: string; email: string };
}> {
  const cookieSecret = process.env.E2E_COOKIE_SECRET;
  if (cookieSecret === undefined) throw new Error('E2E_COOKIE_SECRET isn’t set');
  const handle = createDatabase(testAppLogin());
  try {
    const at = new Date();
    const suffix = randomUUID().slice(0, 8);
    const country = options.country ?? 'SE';
    const names = freshNames[country];
    const company = { id: randomUUID(), slug: `${names.slug}-${suffix}`, name: names.company };
    await handle.db.insert(companies).values({
      ...company,
      slugSkeleton: company.slug,
      country,
      createdAt: at,
    });
    const id = randomUUID();
    const first = names.owner.split(' ')[0]?.toLowerCase() ?? 'owner';
    const owner = { name: names.owner, email: `${first}.${suffix}@${names.domain}.example` };
    await handle.db
      .insert(users)
      .values({ id, ...owner, emailVerified: true, createdAt: at, updatedAt: at });
    await handle.db.insert(memberships).values({
      id: randomUUID(),
      companyId: company.id,
      userId: id,
      role: 'owner',
      createdAt: at,
    });
    await givePassword(handle.db, id, await hashPassword(e2ePassword), at);
    await giveTwoFactor(handle.db, { cookieSecret }, { id, email: owner.email }, e2eTotpSecret);
    return { slug: company.slug, name: company.name, owner };
  } finally {
    await handle.close();
  }
}

/**
 * Gives a workspace the first demo company's fictional customers and their notes (T32, T33), seven
 * and one archived, or another demo company's, or as many plain ones as named.
 */
export async function giveCustomers(
  workspace: string,
  plain = 0,
  from = e2eWorkspace.slug,
): Promise<void> {
  const dataKey = process.env.E2E_DATA_KEY;
  if (dataKey === undefined) throw new Error('E2E_DATA_KEY isn’t set');
  const handle = createDatabase(testAppLogin());
  try {
    const [company] = await handle.db
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.slug, workspace));
    if (company === undefined) throw new Error(`there's no workspace ${workspace}`);
    const scope = forCompany(handle.db, company.id);
    if (plain > 0) {
      const at = new Date();
      await scope.insert(customers).values(
        Array.from({ length: plain }, (_, i) => ({
          id: randomUUID(),
          kind: 'person' as const,
          name: `Customer ${String(i + 1).padStart(3, '0')}`,
          street: `Storgatan ${i + 1}`,
          postalCode: '222 22',
          city: 'Lund',
          country: 'SE',
          createdAt: at,
          updatedAt: at,
        })),
      );
      return;
    }
    const cipher = createFieldCipher(dataKey);
    await seedDemoCustomers(scope, cipher, from);
    await seedDemoNotes(scope, from);
  } finally {
    await handle.close();
  }
}

/** Gives a workspace's customer this many plain notes, a minute apart, "Note 1" the newest. */
export async function giveNotes(workspace: string, customer: string, count: number): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    const [found] = await handle.db
      .select({ id: customers.id, companyId: customers.companyId })
      .from(customers)
      .innerJoin(companies, eq(companies.id, customers.companyId))
      .where(and(eq(companies.slug, workspace), eq(customers.name, customer)));
    if (found === undefined) throw new Error(`${workspace} has no ${customer}`);
    const now = Date.now();
    await forCompany(handle.db, found.companyId)
      .insert(customerNotes)
      .values(
        Array.from({ length: count }, (_, i) => ({
          id: randomUUID(),
          customerId: found.id,
          body: `Note ${i + 1}`,
          createdAt: new Date(now - i * 60_000),
        })),
      );
  } finally {
    await handle.close();
  }
}

/** Gives a workspace this many plain, active projects with nobody on them. */
export async function giveProjects(workspace: string, count: number): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    const [company] = await handle.db
      .select({ id: companies.id })
      .from(companies)
      .where(eq(companies.slug, workspace));
    if (company === undefined) throw new Error(`there's no workspace ${workspace}`);
    const at = new Date();
    await forCompany(handle.db, company.id)
      .insert(projects)
      .values(
        Array.from({ length: count }, (_, i) => ({
          id: randomUUID(),
          name: `Project ${String(i + 1).padStart(3, '0')}`,
          status: 'active' as const,
          createdAt: at,
          updatedAt: at,
        })),
      );
  } finally {
    await handle.close();
  }
}

interface GivenTask {
  title: string;
  description?: string;
  /** One of the company's projects, by name. */
  project?: string;
  /** Whose it is, by email. */
  assignee?: string;
  /** Days from today: late when below zero. */
  due?: number;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  status?: 'todo' | 'in_progress' | 'done';
}

/** Gives a company tasks, each created a minute after the one before it. */
export async function giveTasks(workspace: string, given: readonly GivenTask[]): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    const [company] = await handle.db
      .select({ id: companies.id, country: companies.country })
      .from(companies)
      .where(eq(companies.slug, workspace));
    if (company === undefined) throw new Error(`there's no workspace ${workspace}`);
    const scope = forCompany(handle.db, company.id);
    const projectIds = new Map(
      (await scope.select({ id: projects.id, name: projects.name }).from(projects)).map((one) => [
        one.name,
        one.id,
      ]),
    );
    const people = new Map(
      (
        await handle.db
          .select({ id: users.id, email: users.email })
          .from(users)
          .innerJoin(memberships, eq(memberships.userId, users.id))
          .where(eq(memberships.companyId, company.id))
      ).map((one) => [one.email, one.id]),
    );
    const known = (ids: ReadonlyMap<string, string>, name: string | undefined) => {
      if (name === undefined) return null;
      const id = ids.get(name);
      if (id === undefined) throw new Error(`${workspace} has no ${name}`);
      return id;
    };
    const now = new Date();
    const today = todayAt(company.country, now);
    await scope.insert(tasks).values(
      given.map((task, i) => {
        const at = new Date(now.getTime() - (given.length - i) * 60_000);
        const status = task.status ?? 'todo';
        return {
          id: randomUUID(),
          title: task.title,
          description: task.description ?? null,
          projectId: known(projectIds, task.project),
          assigneeUserId: known(people, task.assignee),
          dueOn: task.due === undefined ? null : addDays(today, task.due),
          priority: task.priority ?? ('normal' as const),
          status,
          doneAt: status === 'done' ? at : null,
          createdAt: at,
          updatedAt: at,
        };
      }),
    );
  } finally {
    await handle.close();
  }
}

/** Gives a task this many comments, a minute apart, by nobody who still has an account. */
export async function giveComments(workspace: string, title: string, count: number): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    const [found] = await handle.db
      .select({ id: tasks.id, companyId: tasks.companyId })
      .from(tasks)
      .innerJoin(companies, eq(companies.id, tasks.companyId))
      .where(and(eq(companies.slug, workspace), eq(tasks.title, title)));
    if (found === undefined) throw new Error(`${workspace} has no ${title}`);
    const now = Date.now();
    await forCompany(handle.db, found.companyId)
      .insert(taskComments)
      .values(
        Array.from({ length: count }, (_, i) => ({
          id: randomUUID(),
          taskId: found.id,
          body: `Comment ${i + 1}`,
          createdAt: new Date(now - (count - i) * 60_000),
        })),
      );
  } finally {
    await handle.close();
  }
}

/**
 * Gives someone holiday from the first day to the last, whoever would have to approve it: approved,
 * unless it still has to be.
 */
export async function giveLeave(
  workspace: string,
  email: string,
  days: Pick<LeaveSpan, 'firstDay' | 'lastDay'> & Partial<LeaveSpan>,
  status: 'approved' | 'pending' = 'approved',
): Promise<void> {
  const dataKey = process.env.E2E_DATA_KEY;
  if (dataKey === undefined) throw new Error('E2E_DATA_KEY isn’t set');
  const handle = createDatabase(testAppLogin());
  try {
    const [found] = await handle.db
      .select({ companyId: companies.id, country: companies.country, userId: users.id })
      .from(memberships)
      .innerJoin(companies, eq(companies.id, memberships.companyId))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(and(eq(companies.slug, workspace), eq(users.email, email)));
    if (found === undefined) throw new Error(`${workspace} has no ${email}`);
    const at = new Date();
    const id = randomUUID();
    const fields = leaveFields(createFieldCipher(dataKey));
    await forCompany(handle.db, found.companyId)
      .insert(leaveRequests)
      .values({
        id,
        userId: found.userId,
        type: fields.sealType({ id, companyId: found.companyId }, 'vacation'),
        firstPart: 'morning',
        lastPart: 'afternoon',
        ...days,
        status,
        deleteOn: leaveDeletedOn(days.lastDay, found.country),
        createdAt: at,
        updatedAt: at,
      });
  } finally {
    await handle.close();
  }
}

interface GivenAppointment {
  title: string;
  /** On the clock at the company: `2027-01-12T09:00`. */
  from: string;
  to: string;
  /** Who's on it, by email. */
  people: readonly string[];
  /** One of the company's customers, by name. */
  customer?: string;
  place?: string;
}

/** Puts appointments in a company's calendar, whoever is busy then, without telling anyone. */
export async function giveAppointments(
  workspace: string,
  given: readonly GivenAppointment[],
): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    const [company] = await handle.db
      .select({ id: companies.id, country: companies.country })
      .from(companies)
      .where(eq(companies.slug, workspace));
    if (company === undefined) throw new Error(`there's no workspace ${workspace}`);
    const scope = forCompany(handle.db, company.id);
    const { timeZone } = getJurisdiction(company.country);
    const people = await handle.db
      .select({ id: users.id, email: users.email })
      .from(users)
      .innerJoin(memberships, eq(memberships.userId, users.id))
      .where(eq(memberships.companyId, company.id));
    const names = await scope.select({ id: customers.id, name: customers.name }).from(customers);
    const at = new Date();
    for (const { title, from, to, people: emails, customer, place } of given) {
      const id = randomUUID();
      const [startsAt, endsAt] = [momentAt(timeZone, from), momentAt(timeZone, to)];
      if (startsAt === undefined || endsAt === undefined) throw new Error(`${title} has no time`);
      const customerId = names.find((one) => one.name === customer)?.id ?? null;
      if (customer !== undefined && customerId === null) throw new Error(`no ${customer}`);
      await scope.insert(appointments).values({
        id,
        title,
        startsAt,
        endsAt,
        customerId,
        place: place ?? null,
        createdAt: at,
        updatedAt: at,
      });
      await scope.insert(appointmentPeople).values(
        emails.map((email) => {
          const userId = people.find((one) => one.email === email)?.id;
          if (userId === undefined) throw new Error(`${workspace} has no ${email}`);
          return { id: randomUUID(), appointmentId: id, userId };
        }),
      );
    }
  } finally {
    await handle.close();
  }
}

/**
 * Fills in a company's page with a demo company's details (T42) and example account (T43), under the
 * company's own name.
 */
export async function giveDetails(
  workspace: string,
  { smallBusinessExempt = false } = {},
): Promise<void> {
  const dataKey = process.env.E2E_DATA_KEY;
  if (dataKey === undefined) throw new Error('E2E_DATA_KEY isn’t set');
  const handle = createDatabase(testAppLogin());
  try {
    const [company] = await handle.db
      .select({ id: companies.id, name: companies.name, country: companies.country })
      .from(companies)
      .where(eq(companies.slug, workspace));
    if (company === undefined) throw new Error(`there's no workspace ${workspace}`);
    const demo = Object.values(demoDetails).find((one) => one.country === company.country);
    if (demo === undefined) throw new Error(`no demo details for ${company.country}`);
    const { country, ...details } = { ...demo, name: company.name, smallBusinessExempt };
    const store = createProfileStore(createFieldCipher(dataKey));
    await companyTransaction(handle.db)(company.id, async (scope, record) => {
      await store.saveDetails(scope, record, detailsBody[country].parse(details), new Date());
      await store.saveBank(scope, record, demoAccounts[country], new Date());
    });
  } finally {
    await handle.close();
  }
}

interface GivenQuote {
  reference: string;
  /** One of the company's customers, by name. */
  customer: string;
  /** Whole kronor or euros without VAT, on one line. */
  price: number;
  status: 'draft' | 'sent' | 'accepted' | 'rejected';
  /** How many days ago it was written, and sent unless it's a draft. Today when left out. */
  daysAgo?: number;
  /** How many days it can be accepted for: 30 when left out. */
  validDays?: number;
}

/** What the sales helpers work with: a company, its Owner and its customers. */
interface SalesCompany {
  companyId: string;
  ownerId: string;
  seller: { name: string; country: 'SE' | 'DE' };
  scope: CompanyScope;
  sources: Parameters<typeof createQuotes>[0];
  customerId: (name: string) => string;
}

/** Something written through the app's own rules, or an error that says why it was refused. */
function written(result: string | object): string {
  if (typeof result === 'string' || !('id' in result)) {
    throw new Error(`it was refused: ${JSON.stringify(result)}`);
  }
  return String(result.id);
}

/** It needs its customers and its details first (`giveCustomers`, `giveDetails`). */
async function inSales(
  workspace: string,
  work: (company: SalesCompany) => Promise<void>,
): Promise<void> {
  const dataKey = process.env.E2E_DATA_KEY;
  if (dataKey === undefined) throw new Error('E2E_DATA_KEY isn’t set');
  const handle = createDatabase(testAppLogin());
  try {
    const [found] = await handle.db
      .select({
        id: companies.id,
        name: companies.name,
        country: companies.country,
        ownerId: memberships.userId,
      })
      .from(companies)
      .innerJoin(memberships, eq(memberships.companyId, companies.id))
      .where(and(eq(companies.slug, workspace), eq(memberships.role, 'owner')));
    if (found === undefined) throw new Error(`there's no workspace ${workspace}`);
    const { id: companyId, ownerId, ...seller } = found;
    const scope = forCompany(handle.db, companyId);
    const customerIds = new Map(
      (await scope.select({ id: customers.id, name: customers.name }).from(customers)).map(
        (one) => [one.name, one.id],
      ),
    );
    await work({
      companyId,
      ownerId,
      seller,
      scope,
      sources: {
        cipher: createFieldCipher(dataKey),
        transaction: companyTransaction(handle.db),
        names: () => Promise.resolve(new Map()),
      },
      customerId: (name) => {
        const id = customerIds.get(name);
        if (id === undefined) throw new Error(`${workspace} has no ${name}`);
        return id;
      },
    });
  } finally {
    await handle.close();
  }
}

/** One line, at a price in whole kronor or euros without VAT. */
const oneLine = (description: string, price: number) => [
  {
    description,
    quantity: 1000,
    unit: 'flat',
    unitPrice: price * 100,
    vatRate: 'standard',
    exemptReason: null,
  },
];

const daysBefore = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000);

/** Gives a company quotes, written and sent through the app's own rules. */
export function giveQuotes(workspace: string, given: readonly GivenQuote[]): Promise<void> {
  return inSales(workspace, async ({ companyId, ownerId, seller, scope, sources, customerId }) => {
    const store = createQuotes(sources);
    for (const { reference, customer, price, status, daysAgo = 0, validDays = 30 } of given) {
      const at = daysBefore(daysAgo);
      const body = quoteBody.parse({
        customerId: customerId(customer),
        validUntil: addDays(todayAt(seller.country, at), validDays),
        reference,
        text: null,
        language: 'en',
        lines: oneLine(reference, price),
      });
      const id = written(await store.create(companyId, ownerId, body, at));
      if (status === 'draft') continue;
      const draft = await store.one(scope, seller, id, at);
      const basedOn = new Date(draft?.updatedAt ?? at);
      const total = draft?.totals?.total ?? 0;
      written(await store.send(companyId, ownerId, id, { basedOn, total, now: at }));
      if (status !== 'sent') {
        written(await store.answer(companyId, id, { from: 'sent', to: status }, at));
      }
    }
  });
}

interface GivenInvoice extends Pick<GivenQuote, 'reference' | 'customer' | 'price' | 'daysAgo'> {
  status: 'draft' | 'issued';
  /** 30 when left out. */
  paymentTermsDays?: number;
  /** The day its payment arrived, for one that was paid: this many days ago. */
  paidDaysAgo?: number;
}

/** Gives a company invoices for work done the day they were written, issued by the app's own rules. */
export function giveInvoices(workspace: string, given: readonly GivenInvoice[]): Promise<void> {
  return inSales(workspace, async ({ companyId, ownerId, seller, scope, sources, customerId }) => {
    const store = createInvoices(sources);
    for (const {
      reference,
      customer,
      price,
      status,
      daysAgo = 0,
      paymentTermsDays = 30,
      paidDaysAgo,
    } of given) {
      const at = daysBefore(daysAgo);
      const day = todayAt(seller.country, at);
      const body = invoiceBody.parse({
        customerId: customerId(customer),
        supplyFrom: day,
        supplyTo: day,
        paymentTermsDays,
        reference,
        text: null,
        language: 'en',
        lines: oneLine(reference, price),
      });
      const id = written(await store.create(companyId, ownerId, body, at));
      if (status === 'draft') continue;
      const review = await store.review(scope, seller, id, at);
      if (typeof review === 'string') throw new Error(`no review: ${review}`);
      const { invoice, printed, confirm: confirmed } = review;
      const basedOn = new Date(invoice.updatedAt);
      written(await store.issue(companyId, ownerId, id, { basedOn, printed, confirmed, now: at }));
      if (paidDaysAgo === undefined) continue;
      const issued = await store.one(scope, seller, id, at);
      const now = new Date();
      const payment = {
        paidOn: todayAt(seller.country, daysBefore(paidDaysAgo)),
        basedOn: new Date(issued?.updatedAt ?? now),
        now,
      };
      written(await createPayments(sources).enter(companyId, ownerId, id, payment));
    }
  });
}

interface GivenExpense extends Partial<Pick<ExpenseInput, 'description' | 'vatRate'>> {
  supplier: string;
  /** In whole kronor or euros, VAT included. */
  amount: number;
  /** By email, as is whoever paid it: the company when left out. */
  enteredBy: string;
  paidBy?: string;
  daysAgo?: number;
  /** What was decided about it since, and by whom. */
  then?: readonly { by: string; decision: Decision }[];
}

/** Gives a company expenses without a receipt, entered and decided through the app's own rules. */
export async function giveExpenses(
  workspace: string,
  given: readonly GivenExpense[],
): Promise<void> {
  const dataKey = process.env.E2E_DATA_KEY;
  if (dataKey === undefined) throw new Error('E2E_DATA_KEY isn’t set');
  const handle = createDatabase(testAppLogin());
  try {
    const members = await handle.db
      .select({
        companyId: companies.id,
        country: companies.country,
        id: memberships.id,
        role: memberships.role,
        userId: users.id,
        email: users.email,
      })
      .from(companies)
      .innerJoin(memberships, eq(memberships.companyId, companies.id))
      .innerJoin(users, eq(users.id, memberships.userId))
      .where(eq(companies.slug, workspace));
    const member = (email: string) => {
      const found = members.find((one) => one.email === email);
      if (found === undefined) throw new Error(`${workspace} has no ${email}`);
      return found;
    };
    const expenses = createExpenses({
      transaction: companyTransaction(handle.db),
      names: () => Promise.resolve(new Map()),
      // None of them has a receipt, so nothing is ever stored there.
      receipts: createReceipts({ cipher: createFieldCipher(dataKey), storageDir: '' }),
    });
    const decisions = createDecisions(expenses);
    for (const { supplier, amount, enteredBy, paidBy, daysAgo = 0, then = [], ...rest } of given) {
      const by = member(enteredBy);
      const now = daysBefore(daysAgo);
      const details = expenseBody.parse({
        spentOn: todayAt(by.country, now),
        supplier,
        amount: amount * 100,
        vatRate: 'standard',
        description: 'Material',
        paidBy: paidBy === undefined ? null : member(paidBy).id,
        receiptFrom: null,
        ...rest,
      } satisfies ExpenseInput);
      const scope = forCompany(handle.db, by.companyId);
      let result = await expenses.create(scope, details, { by, now });
      for (const { by: email, decision } of then) {
        if (isRefused(result)) break;
        const { id, updatedAt: basedOn } = result.row;
        const change = { by: member(email), basedOn, now: new Date() };
        result = await decisions.decide(by.companyId, id, decision, change);
      }
      if (isRefused(result)) throw new Error(`${supplier} was refused: ${JSON.stringify(result)}`);
    }
  } finally {
    await handle.close();
  }
}

/** The nightly step that tells people of overdue invoices (T45), in every company. */
export async function tellOfOverdueInvoices(): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    await notifyOverdueInvoices(handle.db, new Date());
  } finally {
    await handle.close();
  }
}

/** Switches someone's account off, as an Owner does on the members page. */
export async function switchOff(email: string): Promise<void> {
  const handle = createDatabase(testAppLogin());
  try {
    const [person] = await handle.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email));
    if (person === undefined) throw new Error(`there's no ${email}`);
    await handle.db
      .update(memberships)
      .set({ status: 'disabled' })
      .where(eq(memberships.userId, person.id));
  } finally {
    await handle.close();
  }
}

/**
 * Signs the page's browser in through the API, the same requests the login page makes (the
 * password, then the code for someone with 2FA), and returns the workspace's home address. Cookies
 * are shared with the page.
 */
export async function signIn(
  page: Page,
  origin: string,
  email: string = e2eOwner.email,
  workspace: string = e2eWorkspace.slug,
): Promise<string> {
  const csrf = await page.request.get('/api/csrf-token');
  const { token } = (await csrf.json()) as { token: string };
  const res = await page.request.post(`/api/c/${workspace}/session`, {
    headers: { origin, 'x-csrf-token': token },
    data: { email, password: e2ePassword, language: 'en' },
  });
  if (res.status() !== 200) throw new Error(`sign-in answered ${res.status()}`);
  if (!('next' in ((await res.json()) as object))) return `/c/${workspace}`;
  const code = await page.request.post(`/api/c/${workspace}/session/2fa`, {
    headers: { origin, 'x-csrf-token': token },
    data: { method: 'totp', code: e2eCode() },
  });
  if (code.status() !== 200) throw new Error(`the 2FA step answered ${code.status()}`);
  return `/c/${workspace}`;
}
