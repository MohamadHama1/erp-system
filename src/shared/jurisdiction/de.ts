// Germany (SPEC-jurisdiction §3). Every value links to the official page it comes from.
import { germanAuthorities, germanDirectory } from './authorities.ts';
import { currencies } from './currency.ts';
import { germanHolidays, germanMunicipalHolidays } from './holidays.ts';
import { germanInvoiceRules } from './invoice-rules.ts';
import { germanLeave } from './leave.ts';
import type { Dated, Jurisdiction, SmallBusinessExemption, Source, VatRate } from './types.ts';
import {
  validateBic,
  validateIban,
  validateSteuernummer,
  validateUstIdNr,
  validateGermanPostalCode,
} from './validators.ts';
import { retentionRules } from './retention.ts';
import { vatRules } from './vat.ts';

const checked = '2026-11-29';

const ustg12: Source = {
  title: '§ 12 UStG (Steuersätze)',
  url: 'https://www.gesetze-im-internet.de/ustg_1980/__12.html',
  checked,
};
const ustg4: Source = {
  title: '§ 4 UStG (Steuerbefreiungen)',
  url: 'https://www.gesetze-im-internet.de/ustg_1980/__4.html',
  checked,
};
const ustg19: Source = {
  title: '§ 19 UStG (Kleinunternehmer)',
  url: 'https://www.gesetze-im-internet.de/ustg_1980/__19.html',
  checked,
};

/**
 * 19% and 7% apply again from 2021-01-01, after the temporary 16% and 5% from 2020-07-01 to
 * 2020-12-31 (§ 28 UStG). Earlier dates aren't modelled.
 */
const afterTemporaryCut = '2021-01-01';

const rateTable: readonly Dated<VatRate>[] = [
  { value: { id: 'standard', basisPoints: 1900 }, validFrom: afterTemporaryCut, source: ustg12 },
  // Food, books, local transport and the other items in § 12 Abs. 2 and Anlage 2.
  { value: { id: 'reduced', basisPoints: 700 }, validFrom: afterTemporaryCut, source: ustg12 },
  // Sales exempt from VAT (steuerfreie Umsätze).
  { value: { id: 'exempt', basisPoints: 0 }, validFrom: afterTemporaryCut, source: ustg4 },
];

/** Kleinunternehmer: €25,000 last year and €100,000 this year, from 2025-01-01. */
const smallBusinessExemption: readonly Dated<SmallBusinessExemption>[] = [
  {
    value: { currentYearLimit: 10_000_000, previousYearLimit: 2_500_000, previousYears: 1 },
    validFrom: '2025-01-01',
    source: ustg19,
  },
];

/** Kleinbetragsrechnung: €250 with VAT (§ 33 UStDV, read 2026-12-25). */
const simplifiedInvoiceLimits: readonly Dated<number>[] = [
  {
    value: 25_000,
    validFrom: afterTemporaryCut,
    source: {
      title: '§ 33 UStDV (Rechnungen über Kleinbeträge)',
      url: 'https://www.gesetze-im-internet.de/ustdv_1980/__33.html',
      checked: '2026-12-25',
    },
  },
];

/**
 * § 147 Abs. 3 AO: 10 years for books and annual accounts (Abs. 1 Nr. 1), 8 for Buchungsbelege
 * (Nr. 4) and 6 for business letters and other records, counted from the end of the calendar year
 * the record was made (Abs. 4).
 */
const abgabenordnung: Source = {
  title: '§ 147 AO (Ordnungsvorschriften für die Aufbewahrung von Unterlagen)',
  url: 'https://www.gesetze-im-internet.de/ao_1977/__147.html',
  checked,
};

const gdpr: Source = {
  title: 'GDPR (EU 2016/679), Article 13',
  url: 'https://eur-lex.europa.eu/eli/reg/2016/679/oj',
  checked,
};

export const de: Jurisdiction = {
  code: 'DE',
  language: 'de',
  currency: currencies.DE,
  timeZone: 'Europe/Berlin',
  vat: vatRules(rateTable, smallBusinessExemption, simplifiedInvoiceLimits),
  validators: {
    taxNumber: validateSteuernummer,
    vatNumber: validateUstIdNr,
    postalCode: validateGermanPostalCode,
    iban: validateIban,
    bic: validateBic,
  },
  holidays: germanHolidays,
  holidaysByState: true,
  municipalHolidays: germanMunicipalHolidays,
  invoiceRules: germanInvoiceRules,
  companyTerms: {
    taxNumber: { de: 'Steuernummer', sv: 'Skattenummer', en: 'Tax no.' },
    vatNumber: { de: 'USt-IdNr.', sv: 'Momsreg.nr', en: 'VAT no.' },
    register: {
      seat: { de: 'Sitz der Gesellschaft', sv: 'Säte', en: 'Registered office' },
      court: { de: 'Registergericht', sv: 'Registerdomstol', en: 'Register court' },
      number: { de: 'Registernummer', sv: 'Registernummer', en: 'Register no.' },
      directors: { de: 'Geschäftsführung', sv: 'Företagsledning', en: 'Managing directors' },
      supervisoryChair: {
        de: 'Vorsitz des Aufsichtsrats',
        sv: 'Ordförande i tillsynsrådet',
        en: 'Chair of the supervisory board',
      },
    },
  },
  leave: germanLeave,
  // Counted from the end of the calendar year the record was made in (§ 147 Abs. 4 AO).
  retention: retentionRules({ vouchers: 8, books: 10, correspondence: 6 }, 0, abgabenordnung),
  legalPages: [{ id: 'privacy-notice', name: 'Datenschutzerklärung', source: gdpr }],
  dataProtection: {
    authorityFor: (state) => (state === null ? undefined : germanAuthorities[state]),
    directory: germanDirectory,
  },
  numbering: { quote: 'AN-{YYYY}-{0001}', invoice: 'RE-{YYYY}-{0001}' },
};
