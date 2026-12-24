// Invoice rules (SPEC-jurisdiction §7): the fields each law lists, word for word, and the notes.
import { describe, expect, it } from 'vitest';
import { germanInvoiceRules, swedishInvoiceRules } from './invoice-rules.ts';
import type { EInvoiceSituation, InvoiceRules, InvoiceSituation, IsoDate } from './types.ts';

const ids = (rules: InvoiceRules, situation: InvoiceSituation) =>
  rules.fieldsFor(situation).map((field) => field.id);

const taxed: InvoiceSituation = {
  smallBusinessExempt: false,
  hasExemptLines: false,
  supplyDateDiffers: false,
};

describe('Swedish invoice fields (ML 17 kap. 24 §)', () => {
  const rules = swedishInvoiceRules;

  it('lists all 17 points of the law, in order, then F-skatt and what an aktiebolag prints', () => {
    expect(rules.requiredFields.map((field) => field.reference)).toEqual([
      ...Array.from({ length: 17 }, (_, index) => `ML 17 kap. 24 § ${index + 1}`),
      'SFL 10 kap. 12 §',
      'ABL 28 kap. 5 §',
    ]);
  });

  it('keeps the law’s own wording', () => {
    const text = (reference: string) =>
      rules.requiredFields.find((field) => field.reference === reference)?.text;
    expect(text('ML 17 kap. 24 § 1')).toBe('datum för utfärdandet');
    expect(text('ML 17 kap. 24 § 2')).toBe(
      'ett löpnummer baserat på en eller flera serier, som unikt identifierar fakturan',
    );
    expect(text('ML 17 kap. 24 § 9')).toBe(
      'beskattningsunderlaget för varje skattesats eller undantag, enhetspriset exklusive skatt enligt denna lag, samt eventuell prisnedsättning eller rabatt om dessa inte är inkluderade i enhetspriset',
    );
    expect(text('ML 17 kap. 24 § 10')).toBe('tillämpad mervärdesskattesats');
  });

  it('asks a VAT-registered company for the usual fields', () => {
    expect(ids(rules, taxed)).toEqual([
      'issue-date',
      'invoice-number',
      'seller-vat-number',
      'seller-name-address',
      'buyer-name-address',
      'goods-or-services',
      'net-per-rate',
      'vat-rate',
      'vat-amount',
    ]);
  });

  it('adds the supply date when it differs, and F-skatt when the company has it', () => {
    const fields = ids(rules, { ...taxed, supplyDateDiffers: true, fSkatt: true });
    expect(fields).toContain('supply-date');
    expect(fields.at(-1)).toBe('f-skatt');
  });

  it('adds the seat for an aktiebolag', () => {
    expect(ids(rules, { ...taxed, aktiebolag: true }).at(-1)).toBe('company-seat');
    expect(ids(rules, { ...taxed, aktiebolag: false })).not.toContain('company-seat');
    expect(rules.requiredFields.at(-1)?.text).toContain('den ort där styrelsen har sitt säte');
  });

  it('under momsbefrielse drops VAT and the VAT number, and asks for the exemption note', () => {
    const fields = ids(rules, { ...taxed, smallBusinessExempt: true });
    expect(fields).toContain('exemption-note');
    expect(fields).not.toContain('vat-rate');
    expect(fields).not.toContain('vat-amount');
    expect(fields).not.toContain('seller-vat-number');
  });

  it('asks for a reason when a line is at the exempt rate', () => {
    expect(ids(rules, { ...taxed, hasExemptLines: true })).toContain('exemption-note');
  });

  it('never asks for what V1 doesn’t issue: reverse charge, self-billing, margin schemes', () => {
    const everything: InvoiceSituation = {
      smallBusinessExempt: false,
      hasExemptLines: true,
      supplyDateDiffers: true,
      fSkatt: true,
    };
    const fields = ids(rules, everything);
    for (const id of [
      'buyer-vat-number',
      'self-billing-note',
      'reverse-charge-note',
      'new-vehicle-details',
      'travel-margin-note',
      'margin-scheme-note',
    ] as const) {
      expect(fields).not.toContain(id);
    }
  });

  it('words the momsbefrielse note from Skatteverket and the law, in every invoice language', () => {
    const note = rules.smallBusinessExemptionNote;
    expect(note.official).toBe('sv');
    expect(note.text.sv).toBe(
      'Försäljningen är undantagen från momsplikt enligt 18 kap. 4 § mervärdesskattelagen.',
    );
    expect(note.text.en).toContain('Chapter 18, Section 4');
    expect(note.text.de).toContain('Kapitel 18 § 4');
    expect(note.source.url).toContain('skatteverket.se');
  });

  it('prints F-skatt as “Godkänd för F-skatt”', () => {
    expect(rules.fSkattNote?.text.sv).toBe('Godkänd för F-skatt');
    expect(rules.fSkattNote?.official).toBe('sv');
  });
});

describe('German invoice fields (§ 14 Abs. 4 UStG)', () => {
  const rules = germanInvoiceRules;

  it('lists the ten points of the law, in order, then § 35a GmbHG', () => {
    expect([...new Set(rules.requiredFields.map((field) => field.reference))]).toEqual([
      ...Array.from({ length: 10 }, (_, index) => `§ 14 Abs. 4 Satz 1 Nr. ${index + 1} UStG`),
      '§ 35a Abs. 1 Satz 1 GmbHG',
    ]);
  });

  it('keeps the law’s own wording', () => {
    const text = (id: string) => rules.requiredFields.find((field) => field.id === id)?.text;
    expect(text('issue-date')).toBe('das Ausstellungsdatum');
    expect(text('invoice-number')).toBe(
      'eine fortlaufende Nummer mit einer oder mehreren Zahlenreihen, die zur Identifizierung der Rechnung vom Rechnungsaussteller einmalig vergeben wird (Rechnungsnummer)',
    );
  });

  it('always asks for the supply date, the seller’s tax number and both addresses', () => {
    const fields = ids(rules, taxed);
    expect(fields).toEqual([
      'seller-name-address',
      'buyer-name-address',
      'seller-vat-number',
      'issue-date',
      'invoice-number',
      'goods-or-services',
      'supply-date',
      'net-per-rate',
      'vat-rate',
      'vat-amount',
    ]);
  });

  it('for a Kleinunternehmer swaps VAT for the exemption note, and keeps the tax number', () => {
    const fields = ids(rules, { ...taxed, smallBusinessExempt: true });
    expect(fields).toContain('exemption-note');
    expect(fields).toContain('seller-vat-number');
    expect(fields).not.toContain('vat-amount');
  });

  it('adds the register details for a GmbH', () => {
    expect(ids(rules, { ...taxed, gmbh: true }).at(-1)).toBe('company-register-details');
    expect(ids(rules, taxed)).not.toContain('company-register-details');
  });

  it('words the Kleinunternehmer note as § 34a UStDV asks, in every invoice language', () => {
    const note = rules.smallBusinessExemptionNote;
    expect(note.official).toBe('de');
    expect(note.text.de).toBe(
      'Für diese Leistung gilt die Steuerbefreiung für Kleinunternehmer (§ 19 UStG).',
    );
    expect(note.text.en).toContain('§ 19 UStG');
    expect(note.text.sv).toContain('§ 19 UStG');
    expect(note.source.url).toContain('ustdv_1980/__34a');
  });

  it('has no F-skatt note', () => {
    expect(rules.fSkattNote).toBeUndefined();
  });
});

describe('structured e-invoices (§ 14 Abs. 2, § 27 Abs. 38 UStG)', () => {
  /** €250.01 from one German business to another, done and invoiced on the same day. */
  const invoice = (day: string, over: Partial<EInvoiceSituation> = {}): EInvoiceSituation => ({
    issuedOn: day as IsoDate,
    suppliedOn: day as IsoDate,
    total: 25_001,
    smallBusinessExempt: false,
    whollyExempt: false,
    buyer: { business: true, country: 'DE' },
    ...over,
  });
  const pdf = (day: string, over?: Partial<EInvoiceSituation>) =>
    germanInvoiceRules.eInvoices?.noticeFor(invoice(day, over))?.pdf;

  it('still take a PDF until the end of 2026, and until the end of 2027 from small sellers', () => {
    expect(pdf('2026-12-31')).toBe('allowed');
    expect(pdf('2027-01-01')).toBe('small-sellers');
    expect(pdf('2027-12-31')).toBe('small-sellers');
    expect(pdf('2028-01-01')).toBe('no-longer');
  });

  it('take no PDF in 2027 for what was done in 2026: neither exception covers it', () => {
    expect(pdf('2027-01-02', { suppliedOn: '2026-12-30' })).toBe('no-longer');
    expect(pdf('2028-01-02', { suppliedOn: '2027-12-30' })).toBe('no-longer');
  });

  it('say the dates and the turnover limit', () => {
    expect(germanInvoiceRules.eInvoices?.noticeFor(invoice('2026-12-24'))).toMatchObject({
      allowedUntil: '2026-12-31',
      smallSellersUntil: '2027-12-31',
      turnoverLimit: 80_000_000,
    });
  });

  it('aren’t asked of invoices up to €250 with VAT (§ 33 UStDV)', () => {
    expect(pdf('2027-06-01', { total: 25_000 })).toBeUndefined();
    expect(pdf('2027-06-01', { total: 25_001 })).toBeDefined();
  });

  it('aren’t asked of a Kleinunternehmer (§ 34a UStDV) or a sale that’s exempt', () => {
    expect(pdf('2027-06-01', { smallBusinessExempt: true })).toBeUndefined();
    expect(pdf('2027-06-01', { whollyExempt: true })).toBeUndefined();
  });

  it('are only for businesses, and only within Germany', () => {
    expect(pdf('2027-06-01', { buyer: { business: false, country: 'DE' } })).toBeUndefined();
    expect(pdf('2027-06-01', { buyer: { business: true, country: 'SE' } })).toBeUndefined();
  });

  it('aren’t asked between businesses in Sweden', () => {
    expect(swedishInvoiceRules.eInvoices).toBeUndefined();
  });
});

describe('every field', () => {
  it.each([
    ['SE', swedishInvoiceRules],
    ['DE', germanInvoiceRules],
  ] as const)('%s: has wording, a reference and a source', (_, rules) => {
    for (const field of rules.requiredFields) {
      expect(field.text.length).toBeGreaterThan(5);
      expect(field.text).not.toMatch(/[,;]$|\s(och|und)$/);
      expect(field.reference.length).toBeGreaterThan(5);
      expect(field.source.url).toMatch(/^https:\/\//);
    }
  });
});
