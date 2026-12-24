// Every field the law asks for is in the PDF (app.md §12, criterion 3; SPEC-sales §5, §18, T44): an
// invoice is really issued, for each country, with and without the small-business exemption, in each
// language. Its PDF is downloaded and read back, and each field that `jurisdiction` requires is looked
// for by what it has to say, written out here by hand. Everyone here is made up.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { plainSpaces, readPdf } from '../../../../tests/setup/read-pdf.ts';
import {
  createSalesApp,
  german,
  line,
  swedish,
  type SalesApp,
} from '../../../../tests/setup/sales-app.ts';
import { getJurisdiction } from '../../../shared/jurisdiction/index.ts';
import type { InvoiceFieldId, InvoiceLanguage } from '../../../shared/jurisdiction/types.ts';
import { documentLanguages } from '../../../shared/sales/document.ts';
import type { Invoice, InvoiceReview } from '../../../shared/sales/invoice.ts';

let app: SalesApp;
const customer = { SE: '', DE: '' };

beforeAll(async () => {
  app = await createSalesApp();
  const { lindholm, hansen } = await app.startOver();
  Object.assign(customer, { SE: lindholm, DE: hansen });
});
afterAll(() => app.t.close());

type Country = keyof typeof customer;
const who = { SE: 'astrid', DE: 'katrin' } as const;
const company = { SE: swedish, DE: german } as const;

async function issue(country: Country, language: InvoiceLanguage, exempt: boolean) {
  const send = async <T>(method: 'GET' | 'POST', path: string, payload?: object): Promise<T> => {
    const res = await app.request(method, path, who[country], payload);
    expect(res.statusCode, res.body).toBeLessThan(300);
    return res.json<T>();
  };
  const reason = exempt ? {} : { exemptReason: 'Undervisning, 10 kap.' };
  const draft = await send<Invoice>('POST', '/invoices', {
    customerId: customer[country],
    lines: [
      line(),
      line({
        description: 'Bok',
        quantity: 2000,
        unit: 'piece',
        unitPrice: 100_000,
        vatRate: 'reduced',
      }),
      line({
        description: 'Kurs',
        quantity: 1000,
        unit: 'day',
        unitPrice: 100_000,
        vatRate: 'exempt',
        ...reason,
      }),
    ].map((one) => (exempt ? { ...one, vatRate: null } : one)),
    supplyFrom: '2027-01-11',
    supplyTo: '2027-01-12',
    paymentTermsDays: 30,
    reference: null,
    text: null,
    language,
  });
  const { printed, confirm } = await send<InvoiceReview>('GET', `/invoices/${draft.id}/review`);
  const seen = { updatedAt: draft.updatedAt, printed, confirmed: confirm };
  const invoice = await send<Invoice>('POST', `/invoices/${draft.id}/issue`, seen);
  const res = await app.request('GET', `/invoices/${invoice.id}/pdf`, who[country]);
  expect(res.statusCode).toBe(200);
  return { number: invoice.number ?? '', text: plainSpaces(readPdf(res.rawPayload).text) };
}

/** An amount in cents or öre, as each language writes it. */
const amount = (minor: number, language: InvoiceLanguage) => {
  const whole = String(Math.floor(minor / 100));
  const [group, point] = { sv: [' ', ','], de: ['.', ','], en: [',', '.'] }[language];
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, group ?? '');
  return `${grouped}${point ?? ''}${String(minor % 100).padStart(2, '0')}`;
};

const issuedOn = { sv: '13 januari 2027', de: '13. Januar 2027', en: '13 January 2027' };
const supplied = {
  sv: '11–12 januari 2027',
  de: '11.–12. Januar 2027',
  en: '11 – 12 January 2027',
};
const units = {
  sv: ['7,5 tim', '2 st', '1 dag'],
  de: ['7,5 Std.', '2 Stk.', '1 Tag'],
  en: ['7.5 h', '2 pcs', '1 day'],
};
const percent = (rate: number, language: InvoiceLanguage) =>
  language === 'en' ? `${String(rate)}%` : `${String(rate)} %`;

/** What the law's fields have to say, by hand. A field that isn't here fails the test. */
function wanted(
  country: Country,
  language: InvoiceLanguage,
  exempt: boolean,
  number: string,
): Partial<Record<InvoiceFieldId, string[]>> {
  const rates = country === 'SE' ? [25, 12] : [19, 7];
  const vat = country === 'SE' ? [159_375, 24_000] : [121_125, 14_000];
  const total = country === 'SE' ? 1_120_875 : 1_072_625;
  const kleinunternehmer = {
    de: 'Steuerbefreiung für Kleinunternehmer (§ 19 UStG)',
    en: 'small-business exemption (Kleinunternehmer, § 19 UStG)',
    sv: 'undantaget för småföretagare (Kleinunternehmer, § 19 UStG)',
  };
  const momsbefriad = {
    sv: 'undantagen från momsplikt enligt 18 kap. 4 § mervärdesskattelagen',
    en: 'exempt from VAT under Chapter 18, Section 4 of the Swedish VAT Act',
    de: 'nach Kapitel 18 § 4 des schwedischen Mehrwertsteuergesetzes',
  };
  return {
    'issue-date': [issuedOn[language]],
    'invoice-number': [number],
    // Germany's company has a Steuernummer and no USt-IdNr., which is enough there.
    'seller-vat-number': [country === 'SE' ? 'SE559123456101' : '21/815/08150'],
    'seller-name-address':
      country === 'SE'
        ? ['Nordvik & Lund AB', 'Hamngatan 12', '111 47 Stockholm']
        : ['Bergmann Haustechnik GmbH', 'Ehrenstraße 4', '50672 Köln'],
    'buyer-name-address':
      country === 'SE'
        ? ['Lindholm Bygg AB', 'Kajgatan 4', '211 19 Malmö']
        : ['Hansen Bau GmbH', 'Hafenstraße 5', '20095 Hamburg'],
    'goods-or-services': ['Konsulttimmar', 'Bok', 'Kurs', ...units[language]],
    'supply-date': [supplied[language]],
    'net-per-rate': [
      // The unit prices, each line's amount and what's owed. With VAT, also the net per rate.
      ...[85_000, 100_000, 637_500, 200_000].map((minor) => amount(minor, language)),
      amount(exempt ? 937_500 : total, language),
    ],
    'vat-rate': rates.map((rate) => percent(rate, language)),
    'vat-amount': vat.map((minor) => amount(minor, language)),
    'exemption-note': [
      exempt
        ? { SE: momsbefriad, DE: kleinunternehmer }[country][language]
        : 'Undervisning, 10 kap.',
    ],
    'f-skatt': [
      {
        sv: 'Godkänd för F-skatt',
        en: 'Approved for F-tax (F-skatt)',
        de: 'Für F-Steuer zugelassen (F-skatt)',
      }[language],
    ],
    'company-seat': [
      { sv: 'Säte: Stockholm', en: 'Registered office: Stockholm', de: 'Sitz: Stockholm' }[
        language
      ],
      '559123-4561',
    ],
    'company-register-details': ['Köln', 'Amtsgericht Köln', 'HRB 12345', 'Greta Bergmann'],
  };
}

describe('the fields the law asks for are in the PDF (app.md §12)', () => {
  const cases = (['SE', 'DE'] as const).flatMap((country) =>
    [false, true].flatMap((exempt) =>
      documentLanguages.map((language) => [country, exempt, language] as const),
    ),
  );
  it.each(cases)('from %s, exempt: %s, in %s', async (country, exempt, language) => {
    await app.setProfile(company[country], { smallBusinessExempt: exempt });
    const { number, text } = await issue(country, language, exempt);
    const required = getJurisdiction(country).invoiceRules.fieldsFor({
      smallBusinessExempt: exempt,
      hasExemptLines: !exempt,
      supplyDateDiffers: true,
      fSkatt: country === 'SE',
      aktiebolag: country === 'SE',
      gmbh: country === 'DE',
    });
    expect(required.length).toBeGreaterThan(8);
    const expected = wanted(country, language, exempt, number);
    for (const { id, reference } of required) {
      expect(expected[id], `${id} (${reference})`).toBeDefined();
      for (const words of expected[id] ?? []) expect(text, `${id} (${reference})`).toContain(words);
    }
    // An exempt company shows no VAT rate, amount or number: what's shown is owed (§ 14c UStG).
    if (exempt) {
      expect(text).not.toMatch(/\d\s?%/);
      expect(text).not.toContain('SE559123456101');
    }
  });
});
