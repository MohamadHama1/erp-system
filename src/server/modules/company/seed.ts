// `pnpm db:seed`: the demo companies' own details and bank accounts (T42, T43), so their quotes and
// invoices have something to print. Everything here is made up: the numbers only pass the check digits,
// and the accounts are the examples that Bankgirot and the Bundesbank print.
import { detailsBody } from '../../../shared/company/profile.ts';
import type { FieldCipher } from '../../security/field-crypto.ts';
import type { CompanyTransaction } from '../identity/company-record.ts';
import { createProfileStore } from './store.ts';

/** By workspace address (`demoCompanies`). */
export const demoDetails = {
  'nordvik-lund': {
    country: 'SE',
    name: 'Nordvik & Lund AB',
    street: 'Exempelgatan 21',
    street2: null,
    postalCode: '111 22',
    city: 'Stockholm',
    paymentTermsDays: 30,
    privacyContact: 'integritet@nordvik-lund.example',
    quoteNumbering: 'O-{YYYY}-{0001}',
    invoiceNumbering: 'F-{YYYY}-{0001}',
    taxNumber: '559123-4561',
    vatNumber: 'SE559123456101',
    smallBusinessExempt: false,
    fSkatt: true,
    aktiebolag: true,
    seat: 'Stockholm',
  },
  'bergmann-haustechnik': {
    country: 'DE',
    name: 'Bergmann Haustechnik GmbH',
    street: 'Musterstraße 8',
    street2: null,
    postalCode: '50667',
    city: 'Köln',
    paymentTermsDays: 14,
    privacyContact: 'datenschutz@bergmann-haustechnik.example',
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
    directors: ['Katrin Bergmann'],
    supervisoryChair: null,
  },
} as const;

/** The account each asks to be paid to. */
export const demoAccounts = {
  SE: { bankgiro: '991-2346' },
  DE: { iban: 'DE89370400440532013000' },
} as const;

/**
 * Fills in a demo company's page. Safe to run again: a company whose page was ever saved is left as
 * it is, and so is one that has moved to another country. Returns whether it did.
 */
export function seedDemoDetails(
  companyId: string,
  transaction: CompanyTransaction,
  cipher: FieldCipher,
  workspace: string,
  now = new Date(),
): Promise<boolean> {
  return transaction(companyId, async (scope, record) => {
    const demo = Object.entries(demoDetails).find(([slug]) => slug === workspace)?.[1];
    if (demo === undefined || demo.country !== record.country) return false;
    const store = createProfileStore(cipher);
    if ((await store.read(scope, record)).saved) return false;
    const { country, ...details } = demo;
    // Checked as a save would be.
    await store.saveDetails(scope, record, detailsBody[country].parse(details), now);
    await store.saveBank(scope, record, demoAccounts[country], now);
    return true;
  });
}
