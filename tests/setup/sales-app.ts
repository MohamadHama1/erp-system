// The two companies of the quote and invoice tests (T42, T43): one in Sweden and one in Germany, with
// their pages filled in, a customer each, and someone in each role. Everyone here is made up.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { expect } from 'vitest';
import type { SessionRole } from '../../src/shared/identity/session.ts';
import type { LineInput } from '../../src/shared/sales/lines.ts';
import {
  companies,
  companyProfiles,
  customers,
  documentCounters,
  invoices,
  quotes,
  sessions,
} from '../../src/server/db/schema/index.ts';
import { createProfileStore } from '../../src/server/modules/company/store.ts';
import { companyTransaction } from '../../src/server/modules/identity/company-record.ts';
import { createFieldCipher } from '../../src/server/security/field-crypto.ts';
import { createIdentityApp, type IdentityApp, type Person } from './identity-app.ts';

export const swedish = 'nordvik-lund';
export const german = 'bergmann-haustechnik';
type Workspace = typeof swedish | typeof german;
/** A Wednesday morning, and the same day in both countries. */
export const now = Date.parse('2027-01-13T09:00:00.000Z');
export const today = '2027-01-13';
export const day = 24 * 60 * 60_000;

const cast = {
  astrid: ['Astrid Lindqvist', 'owner', swedish],
  johan: ['Johan Ek', 'manager', swedish],
  layla: ['Layla Haddad', 'employee', swedish],
  katrin: ['Katrin Bergmann', 'owner', german],
} as const satisfies Record<string, readonly [string, SessionRole, Workspace]>;
export type Who = keyof typeof cast;

export const swedishDetails = {
  name: 'Nordvik & Lund AB',
  street: 'Hamngatan 12',
  street2: null,
  postalCode: '111 47',
  city: 'Stockholm',
  paymentTermsDays: 30,
  privacyContact: null,
  quoteNumbering: 'O-{YYYY}-{0001}',
  invoiceNumbering: 'F-{YYYY}-{0001}',
  taxNumber: '559123-4561',
  vatNumber: 'SE559123456101',
  smallBusinessExempt: false,
  fSkatt: true,
  aktiebolag: true,
  seat: 'Stockholm',
};
const germanDetails = {
  name: 'Bergmann Haustechnik GmbH',
  street: 'Ehrenstraße 4',
  street2: null,
  postalCode: '50672',
  city: 'Köln',
  paymentTermsDays: 14,
  privacyContact: null,
  quoteNumbering: 'AN-{YYYY}-{0001}',
  invoiceNumbering: 'RE-{YYYY}-{0001}',
  taxNumber: '21/815/08150',
  vatNumber: null,
  smallBusinessExempt: false,
  state: 'NW',
  municipalDays: [],
  legalForm: 'gmbh',
  seat: 'Köln',
  registerCourt: 'Amtsgericht Köln',
  registerNumber: 'HRB 12345',
  directors: ['Greta Bergmann'],
  supervisoryChair: null,
};

export const errorOf = (res: LightMyRequestResponse) =>
  res.json<{ error: { code: string; fields?: Record<string, string> } }>().error;
export const refusal = (res: LightMyRequestResponse) => [res.statusCode, errorOf(res).code];
export const missingIn = (res: LightMyRequestResponse) => {
  expect(refusal(res)).toEqual([422, 'NOT_READY']);
  return Object.keys(errorOf(res).fields ?? {});
};

export const line = (over: Partial<LineInput> = {}): LineInput => ({
  description: 'Konsulttimmar',
  quantity: 7500,
  unit: 'hour',
  unitPrice: 85_000,
  vatRate: 'standard',
  exemptReason: null,
  ...over,
});

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface SalesApp {
  readonly t: IdentityApp;
  readonly companyIds: Record<Workspace, string>;
  readonly people: Record<Who, Person>;
  readonly session: Record<Who, string>;
  /** Moves the clock, and every session with it, so nobody is signed out for being idle. */
  setClock(at: number): Promise<void>;
  request(
    method: Method,
    path: string,
    who: Who,
    payload?: object,
  ): Promise<LightMyRequestResponse>;
  addCustomer(
    workspace: Workspace,
    name: string,
    more?: Partial<typeof customers.$inferInsert>,
  ): Promise<string>;
  setCustomer(id: string, change: Partial<typeof customers.$inferInsert>): Promise<unknown>;
  setProfile(
    workspace: Workspace,
    change: Partial<typeof companyProfiles.$inferInsert>,
  ): Promise<unknown>;
  /** The accounts to pay to. Through the page, this takes a fresh code and writes to every Owner. */
  setBank(workspace: Workspace, bank: { bankgiro: string } | { iban: string }): Promise<unknown>;
  /** Everything as it was: no documents, both pages filled in, and one customer each. */
  startOver(): Promise<{ lindholm: string; hansen: string }>;
}

export async function createSalesApp(): Promise<SalesApp> {
  const t = await createIdentityApp();
  await t.reset();
  const companyIds: Record<Workspace, string> = {
    [swedish]: await t.addCompany(swedish, swedishDetails.name),
    [german]: await t.addCompany(german, germanDetails.name, 'DE'),
  };
  const people = {} as Record<Who, Person>;
  const session = {} as Record<Who, string>;
  for (const who of Object.keys(cast) as Who[]) {
    const [name, role, workspace] = cast[who];
    people[who] = await t.addPerson(name, `${who}@${workspace}.example`);
    await t.addMember(companyIds[workspace], people[who].id, role);
    session[who] = await t.signIn(workspace, people[who]);
  }
  const profiles = createProfileStore(createFieldCipher(t.config.dataKey));

  const app: SalesApp = {
    t,
    companyIds,
    people,
    session,

    async setClock(at) {
      t.clock.now = at;
      await t.db.update(sessions).set({
        createdAt: new Date(at - 60_000),
        lastSeenAt: new Date(at - 60_000),
        expiresAt: new Date(at + 8 * 60 * 60_000),
      });
    },

    request: (method, path, who, payload) =>
      t.request(method, `/api/c/${cast[who][2]}${path}`, {
        cookies: [session[who]],
        ...(payload === undefined ? {} : { payload }),
      }),

    async addCustomer(workspace, name, more = {}) {
      const id = randomUUID();
      const at = new Date(now);
      await t.db.insert(customers).values({
        id,
        companyId: companyIds[workspace],
        kind: 'company',
        name,
        country: 'SE',
        createdAt: at,
        updatedAt: at,
        ...more,
      });
      return id;
    },

    setCustomer: (id, change) => t.db.update(customers).set(change).where(eq(customers.id, id)),

    setProfile: (workspace, change) =>
      t.db
        .update(companyProfiles)
        .set(change)
        .where(eq(companyProfiles.companyId, companyIds[workspace])),

    setBank: (workspace, bank) =>
      companyTransaction(t.db)(companyIds[workspace], (scope, record) =>
        profiles.saveBank(scope, record, bank, new Date(now)),
      ),

    async startOver() {
      await app.setClock(now);
      await t.db.delete(invoices);
      await t.db.delete(quotes);
      await t.db.delete(documentCounters);
      await t.db.delete(customers);
      await t.db.delete(companyProfiles);
      await t.db.update(companies).set({ country: 'SE' }).where(eq(companies.slug, swedish));
      for (const [who, details, bank] of [
        ['astrid', swedishDetails, { bankgiro: '991-2346' }],
        ['katrin', germanDetails, { iban: 'DE89370400440532013000' }],
      ] as const) {
        const res = await app.request('PUT', '/company', who, details);
        expect(res.statusCode, res.body).toBe(200);
        await app.setBank(cast[who][2], bank);
      }
      return {
        lindholm: await app.addCustomer(swedish, 'Lindholm Bygg AB', {
          contactPerson: 'Eva Berg',
          email: 'eva@lindholm-bygg.example',
          street: 'Kajgatan 4',
          postalCode: '211 19',
          city: 'Malmö',
        }),
        hansen: await app.addCustomer(german, 'Hansen Bau GmbH', {
          street: 'Hafenstraße 5',
          postalCode: '20095',
          city: 'Hamburg',
          country: 'DE',
        }),
      };
    },
  };
  return app;
}
