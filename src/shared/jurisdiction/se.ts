// Sweden (SPEC-jurisdiction §3). Every value links to the official page it comes from.
import { imy, imyDirectory } from './authorities.ts';
import { currencies } from './currency.ts';
import { swedishHolidays } from './holidays.ts';
import { swedishInvoiceRules } from './invoice-rules.ts';
import { swedishLeave } from './leave.ts';
import type { Dated, Jurisdiction, SmallBusinessExemption, Source, VatRate } from './types.ts';
import {
  validateBankgiro,
  validateBic,
  validateIban,
  validateOrganisationsnummer,
  validatePlusgiro,
  validateSwedishPostalCode,
  validateSwedishVatNumber,
} from './validators.ts';
import { retentionRules } from './retention.ts';
import { vatRules } from './vat.ts';

const checked = '2026-11-29';

const mervardesskattelagen: Source = {
  title: 'Mervärdesskattelag (2023:200), 9 kap.',
  url: 'https://www.riksdagen.se/sv/dokument-och-lagar/dokument/svensk-forfattningssamling/mervardesskattelag-2023200_sfs-2023-200/',
  checked,
};
const momssatser: Source = {
  title: 'Skatteverket: Momssatser och undantag från moms',
  url: 'https://www.skatteverket.se/foretag/moms/saljavarorochtjanster/momssatserochundantagfranmoms.4.58d555751259e4d66168000409.html',
  checked,
};
const livsmedelsmomsen: Source = {
  title: 'Skatteverket: Livsmedelsmomsen sänks till 6 procent',
  url: 'https://www.skatteverket.se/omoss/pressochmedia/nyheter/2026/nyheter/livsmedelsmomsensankstill6procent.5.70685bee19c85dd5dd0a3f.html',
  checked,
};
const momsbefrielse: Source = {
  title: 'Skatteverket: Momsbefrielse',
  url: 'https://www.skatteverket.se/momsbefrielse',
  checked,
};

/** The rates as ML (2023:200) sets them. It took effect on 2023-07-01; earlier dates aren't modelled. */
const mlInForce = '2023-07-01';

const rateTable: readonly Dated<VatRate>[] = [
  { value: { id: 'standard', basisPoints: 2500 }, validFrom: mlInForce, source: momssatser },
  // Hotels, restaurant and catering services, and some repairs.
  { value: { id: 'reduced', basisPoints: 1200 }, validFrom: mlInForce, source: momssatser },
  // Passenger transport, books and newspapers, and culture and sports events.
  { value: { id: 'reduced-low', basisPoints: 600 }, validFrom: mlInForce, source: momssatser },
  // Food: 12%, then 6% from 2026-04-01 to 2027-12-31 (Lag 2026:118). The law already sets 12% again
  // from 2028-01-01 (9 kap. 3 § in its 2028 wording).
  {
    value: { id: 'food', basisPoints: 1200 },
    validFrom: mlInForce,
    validTo: '2026-03-31',
    source: mervardesskattelagen,
  },
  {
    value: { id: 'food', basisPoints: 600 },
    validFrom: '2026-04-01',
    validTo: '2027-12-31',
    source: livsmedelsmomsen,
  },
  {
    value: { id: 'food', basisPoints: 1200 },
    validFrom: '2028-01-01',
    source: mervardesskattelagen,
  },
  // Sales exempt from VAT (momsfri omsättning).
  { value: { id: 'exempt', basisPoints: 0 }, validFrom: mlInForce, source: momssatser },
];

/** Momsbefrielse: SEK 120,000 this year and in each of the two before, from 2025-01-01. */
const smallBusinessExemption: readonly Dated<SmallBusinessExemption>[] = [
  {
    value: { currentYearLimit: 12_000_000, previousYearLimit: 12_000_000, previousYears: 2 },
    validFrom: '2025-01-01',
    source: momsbefrielse,
  },
];

/** Förenklad faktura: SEK 4,000 with VAT (ML 17 kap. 26 §, read 2026-12-25). */
const simplifiedInvoiceLimits: readonly Dated<number>[] = [
  {
    value: 400_000,
    validFrom: mlInForce,
    source: {
      title: 'Mervärdesskattelag (2023:200), 17 kap. 26 §',
      url: mervardesskattelagen.url,
      checked: '2026-12-25',
    },
  },
];

/** BFL 7 kap. 2 §: to the end of the seventh year after the calendar year the financial year ended. */
const bokforingslagen: Source = {
  title: 'Bokföringslag (1999:1078), 7 kap. 2 §',
  url: 'https://data.riksdagen.se/dokument/sfs-1999-1078.html',
  checked,
};

export const se: Jurisdiction = {
  code: 'SE',
  language: 'sv',
  currency: currencies.SE,
  timeZone: 'Europe/Stockholm',
  vat: vatRules(rateTable, smallBusinessExemption, simplifiedInvoiceLimits),
  validators: {
    taxNumber: validateOrganisationsnummer,
    vatNumber: validateSwedishVatNumber,
    bankgiro: validateBankgiro,
    plusgiro: validatePlusgiro,
    postalCode: validateSwedishPostalCode,
    iban: validateIban,
    bic: validateBic,
  },
  holidays: swedishHolidays,
  holidaysByState: false,
  municipalHolidays: () => [],
  invoiceRules: swedishInvoiceRules,
  companyTerms: {
    taxNumber: { sv: 'Org.nr', de: 'Org.-Nr.', en: 'Company reg. no.' },
    vatNumber: { sv: 'Momsreg.nr', de: 'USt-IdNr.', en: 'VAT no.' },
    register: { seat: { sv: 'Säte', de: 'Sitz', en: 'Registered office' } },
  },
  leave: swedishLeave,
  // One year more than the law's seven: a record from December can belong to a financial year that
  // ends in the next calendar year, and the app doesn't know the company's (SPEC-sales §11).
  retention: retentionRules({ vouchers: 7, books: 7, correspondence: 7 }, 1, bokforingslagen),
  legalPages: [
    {
      id: 'privacy-notice',
      name: 'Integritetspolicy',
      source: {
        title: 'GDPR (EU 2016/679), Article 13',
        url: 'https://eur-lex.europa.eu/eli/reg/2016/679/oj',
        checked,
      },
    },
  ],
  dataProtection: { authorityFor: () => imy, directory: imyDirectory },
  numbering: { quote: 'O-{YYYY}-{0001}', invoice: 'F-{YYYY}-{0001}' },
};
