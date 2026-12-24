// The fictional demo companies on the website's screens (app.md §2: fictional data only). The
// companies and people are the identity seed's (src/server/modules/identity/seed.ts); a test checks
// that they match. Their customers, amounts and documents are made up for the screens.
import type {
  CountryCode,
  GermanState,
  InvoiceSituation,
} from '../../../shared/jurisdiction/types.ts';

export interface DemoCompany {
  readonly company: string;
  readonly owner: string;
  readonly manager: string;
  readonly employee: string;
  /** The company's bookkeeper, from her own firm. */
  readonly bookkeeper: string;
  readonly invoiceNumber: string;
  readonly quoteNumber: string;
  readonly customers: readonly [string, string, string, string];
  /** Consulting, per hour, in minor units. */
  readonly hourly: number;
  /** The workshop, in minor units. */
  readonly workshop: number;
  /** A train ticket on the expenses screen, VAT included, in minor units. */
  readonly ticket: number;
  /** What decides the invoice's required fields, beyond the usual sale. */
  readonly situation: Pick<InvoiceSituation, 'fSkatt' | 'aktiebolag' | 'gmbh'>;
  /** Germany: the company's federal state, for its holidays. */
  readonly state?: GermanState;
}

export const demoCompanies: Readonly<Record<CountryCode, DemoCompany>> = {
  SE: {
    company: 'Nordvik & Lund AB',
    owner: 'Astrid Lindqvist',
    manager: 'Johan Ek',
    employee: 'Layla Haddad',
    bookkeeper: 'Elin Sandberg',
    invoiceNumber: 'F-2026-0048',
    quoteNumber: 'O-2026-0031',
    customers: [
      'Solgård Fastigheter AB',
      'Fjällbacka Design AB',
      'Kustlinjen Rederi AB',
      'Mälarö Bygg AB',
    ],
    hourly: 115_000,
    workshop: 1_800_000,
    ticket: 41_250,
    situation: { fSkatt: true, aktiebolag: true },
  },
  DE: {
    company: 'Bergmann Haustechnik GmbH',
    owner: 'Katrin Bergmann',
    manager: 'Lukas Weber',
    employee: 'Mehmet Yılmaz',
    bookkeeper: 'Sabine Krüger',
    invoiceNumber: 'RE-2026-0048',
    quoteNumber: 'AN-2026-0031',
    customers: [
      'Hansa Wohnbau GmbH',
      'Elbtal Architekten',
      'Kaiser & Sohn KG',
      'Isarblick Hotel GmbH',
    ],
    hourly: 9_500,
    workshop: 140_000,
    ticket: 3_780,
    situation: { gmbh: true },
    state: 'BY',
  },
};

/** The usual sale: VAT charged, nothing exempt, supplied on the invoice date. */
export function invoiceSituation(country: CountryCode): InvoiceSituation {
  return {
    smallBusinessExempt: false,
    hasExemptLines: false,
    supplyDateDiffers: false,
    ...demoCompanies[country].situation,
  };
}
