// What a quote and an invoice print, word by word (SPEC-sales §9, T44). Everyone here is made up.
import { describe, expect, it } from 'vitest';
import type { Invoice } from './invoice.ts';
import { invoicePrintout, quotePrintout } from './printout.ts';
import type { Quote } from './quote.ts';

const seller = {
  name: 'Nordvik & Lund AB',
  street: 'Hamngatan 12',
  street2: null,
  postalCode: '111 47',
  city: 'Stockholm',
  country: 'SE',
  taxNumber: '559123-4561',
  vatNumber: 'SE559123456101',
  register: {
    seat: 'Stockholm',
    court: null,
    number: null,
    directors: [],
    supervisoryChair: null,
  },
};
const buyer = {
  name: 'Lindholm Bygg AB',
  street: 'Kajgatan 4',
  street2: null,
  postalCode: '211 19',
  city: 'Malmö',
  country: 'SE',
};
const content = {
  language: 'sv',
  number: 'F-2027-0001',
  reference: 'Villa 12',
  text: 'Tack för beställningen!',
  notes: ['Godkänd för F-skatt'],
  smallBusinessExempt: false,
  buyer,
  lines: [
    {
      description: 'Konsulttimmar',
      quantity: 7500,
      unit: 'hour',
      unitPrice: 85_000,
      vatRate: 'standard',
      exemptReason: null,
      basisPoints: 2500,
      net: 637_500,
    },
    {
      description: 'Utbildning',
      quantity: 1000,
      unit: 'flat',
      unitPrice: 100_000,
      vatRate: 'exempt',
      exemptReason: 'Undantag enligt ML 10 kap.',
      basisPoints: 0,
      net: 100_000,
    },
  ],
  totals: {
    perRate: [
      { basisPoints: 2500, net: 637_500, vat: 159_375 },
      { basisPoints: 0, net: 100_000, vat: 0 },
    ],
    net: 737_500,
    vat: 159_375,
    total: 896_875,
  },
} as const;
const invoice = {
  ...content,
  lines: [...content.lines],
  notes: [...content.notes],
  totals: { ...content.totals, perRate: [...content.totals.perRate] },
  seller: {
    ...seller,
    bank: { bankgiro: '991-2346', plusgiro: null, iban: null, bic: null },
  },
  issuedOn: '2027-01-13',
  dueOn: '2027-02-12',
  supplyFrom: '2027-01-11',
  supplyTo: '2027-01-12',
  paymentTermsDays: 30,
  cancels: null,
} satisfies Partial<Invoice> as Parameters<typeof invoicePrintout>[0];
const quote = {
  ...invoice,
  seller,
  number: 'O-2027-0001',
  sentOn: '2027-01-13',
  validUntil: '2027-02-12',
} satisfies Partial<Quote> as Parameters<typeof quotePrintout>[0];

/** Every kind of space as a plain one. */
const seen = <T>(value: T): T =>
  JSON.parse(JSON.stringify(value).replace(/[\u00a0\u202f\u2009]/g, ' ')) as T;

describe('an invoice (§9)', () => {
  it('says all of it in its own language', () => {
    expect(seen(invoicePrintout(invoice, 'SE'))).toEqual({
      language: 'sv',
      title: 'Faktura',
      number: 'F-2027-0001',
      seller: 'Nordvik & Lund AB',
      buyer: ['Lindholm Bygg AB', 'Kajgatan 4', '211 19 Malmö'],
      facts: [
        ['Fakturanummer', 'F-2027-0001'],
        ['Fakturadatum', '13 januari 2027'],
        ['Leveransperiod', '11–12 januari 2027'],
        ['Er referens', 'Villa 12'],
        ['Betalningsvillkor', '30 dagar'],
        ['Förfallodatum', '12 februari 2027'],
      ],
      heads: ['Beskrivning', 'Antal', 'À-pris', 'Moms', 'Belopp exkl. moms'],
      lines: [
        {
          description: 'Konsulttimmar',
          reason: null,
          quantity: '7,5 tim',
          unitPrice: '850,00',
          rate: '25 %',
          net: '6 375,00',
        },
        {
          description: 'Utbildning',
          reason: 'Undantag enligt ML 10 kap.',
          quantity: '1 fast pris',
          unitPrice: '1 000,00',
          rate: '0 %',
          net: '1 000,00',
        },
      ],
      sums: [
        ['Summa exkl. moms', '7 375,00'],
        ['Moms 25 % på 6 375,00', '1 593,75'],
        ['Moms 0 % på 1 000,00', '0,00'],
        ['Totalt inkl. moms', '8 968,75 kr'],
      ],
      payment: [
        ['Bankgiro', '991-2346'],
        ['Betalningsreferens', 'F-2027-0001'],
      ],
      text: 'Tack för beställningen!',
      notes: ['Godkänd för F-skatt'],
      foot: [
        ['Nordvik & Lund AB', 'Hamngatan 12', '111 47 Stockholm'],
        ['Org.nr: 559123-4561', 'Momsreg.nr: SE559123456101'],
        ['Säte: Stockholm'],
      ],
    });
  });

  it('has one day of supply as a day', () => {
    const { facts } = invoicePrintout({ ...invoice, supplyFrom: '2027-01-12' }, 'SE');
    expect(seen(facts)).toContainEqual(['Leveransdatum', '12 januari 2027']);
  });

  it('names both countries when there are two of them (§5)', () => {
    const abroad = { ...invoice, language: 'en' as const, buyer: { ...buyer, country: 'DK' } };
    const { buyer: lines, foot } = invoicePrintout(abroad, 'SE');
    expect(lines.at(-1)).toBe('Denmark');
    expect(foot[0]?.at(-1)).toBe('Sweden');
  });

  it('says nothing about VAT with the exemption, but its legal note (§5)', () => {
    const exempt = invoicePrintout(
      { ...invoice, smallBusinessExempt: true, notes: ['Undantagen från moms'] },
      'SE',
    );
    expect(exempt.heads).toEqual(['Beskrivning', 'Antal', 'À-pris', 'Belopp']);
    expect(exempt.lines.map((line) => line.rate)).toEqual([null, null]);
    expect(seen(exempt.sums)).toEqual([['Totalt', '8 968,75 kr']]);
    expect(exempt.notes).toEqual(['Undantagen från moms']);
  });

  it('marks what a draft doesn’t have yet, and asks for no money without an account', () => {
    const draft = invoicePrintout(
      {
        ...invoice,
        seller: { ...invoice.seller, bank: { ...invoice.seller.bank, bankgiro: null } },
        buyer: null,
        number: null,
        issuedOn: null,
        dueOn: null,
        supplyFrom: null,
        supplyTo: null,
        reference: null,
        text: null,
        totals: null,
      },
      'SE',
    );
    expect(draft).toMatchObject({ number: null, buyer: ['–'], sums: [], payment: [], text: null });
    expect(draft.facts.map(([, value]) => value)).toEqual(['–', '–', '–', '30\u00a0dagar', '–']);
  });
});

describe('a cancellation invoice (§6)', () => {
  const cancellation = {
    ...invoice,
    number: 'F-2027-0002',
    issuedOn: '2027-01-20',
    dueOn: null,
    cancels: { id: null, number: 'F-2027-0001', issuedOn: '2027-01-13' },
    lines: invoice.lines.map((line) => ({
      ...line,
      unitPrice: 0 - line.unitPrice,
      net: 0 - (line.net ?? 0),
    })),
    totals: {
      perRate: [
        { basisPoints: 2500, net: -637_500, vat: -159_375 },
        { basisPoints: 0, net: -100_000, vat: 0 },
      ],
      net: -737_500,
      vat: -159_375,
      total: -896_875,
    },
  } satisfies typeof invoice;

  it('names the invoice it cancels by its number and date, and says nothing is due', () => {
    const { title, facts } = invoicePrintout(cancellation, 'SE');
    expect(title).toBe('Kreditfaktura');
    expect(seen(facts)).toEqual([
      ['Fakturanummer', 'F-2027-0002'],
      ['Fakturadatum', '20 januari 2027'],
      ['Krediterar faktura', 'F-2027-0001 från den 13 januari 2027'],
      ['Leveransperiod', '11–12 januari 2027'],
      ['Er referens', 'Villa 12'],
    ]);
  });

  it('has every amount negated, to the öre, and asks for no money', () => {
    const { lines, sums, payment } = invoicePrintout(cancellation, 'SE');
    expect(seen(lines.map((line) => [line.quantity, line.unitPrice, line.net]))).toEqual([
      ['7,5 tim', '−850,00', '−6 375,00'],
      ['1 fast pris', '−1 000,00', '−1 000,00'],
    ]);
    expect(seen(sums)).toEqual([
      ['Summa exkl. moms', '−7 375,00'],
      ['Moms 25 % på −6 375,00', '−1 593,75'],
      ['Moms 0 % på −1 000,00', '0,00'],
      ['Totalt inkl. moms', '−8 968,75 kr'],
    ]);
    // Even if an account came with it: nobody pays a cancellation.
    expect(payment).toEqual([]);
  });

  it('is a Stornorechnung in German, and never a Gutschrift, which the buyer would write', () => {
    const german = invoicePrintout({ ...cancellation, language: 'de' }, 'DE');
    expect(german.title).toBe('Stornorechnung');
    expect(seen(german.facts)).toContainEqual([
      'Storno zu Rechnung',
      'F-2027-0001 vom 13. Januar 2027',
    ]);
    expect(JSON.stringify(german)).not.toMatch(/gutschrift/i);
  });

  it('says it in English too', () => {
    const english = invoicePrintout({ ...cancellation, language: 'en' }, 'SE');
    expect(english.title).toBe('Cancellation invoice');
    expect(english.facts).toContainEqual(['Cancels invoice', 'F-2027-0001 of 13 January 2027']);
  });
});

describe('a quote (§3, §9)', () => {
  it('has its own number and dates, and nothing to pay', () => {
    const printout = quotePrintout(quote, 'SE');
    expect(printout).toMatchObject({ title: 'Offert', number: 'O-2027-0001', payment: [] });
    expect(seen(printout.facts)).toEqual([
      ['Offertnummer', 'O-2027-0001'],
      ['Datum', '13 januari 2027'],
      ['Giltig till och med', '12 februari 2027'],
      ['Er referens', 'Villa 12'],
    ]);
    expect(printout.lines).toEqual(invoicePrintout(invoice, 'SE').lines);
  });
});
