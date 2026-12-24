// The PDF of a quote and an invoice (SPEC-sales §9, §17, §18, T44): what's drawn is read back from the
// file, and it's all there, in its place, whatever the document holds. Everyone here is made up.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { jpegFixture, makePng } from '../../../../../tests/fixtures/images.ts';
import { plainSpaces, readPdf, type PlacedText } from '../../../../../tests/setup/read-pdf.ts';
import type { CountryCode } from '../../../../shared/jurisdiction/types.ts';
import { documentLanguages } from '../../../../shared/sales/document.ts';
import { documentWords } from '../../../../shared/sales/document-text.ts';
import type { Invoice } from '../../../../shared/sales/invoice.ts';
import {
  basisPointsOf,
  maxLines,
  totalsOf,
  type LineDetails,
} from '../../../../shared/sales/lines.ts';
import {
  invoicePrintout,
  quotePrintout,
  type Printout,
} from '../../../../shared/sales/printout.ts';
import { logoForPrint, type PrintLogo } from '../../company/logo-print.ts';
import { documentPdf } from './document-pdf.ts';

const madeAt = new Date('2027-01-13T09:00:00Z');
const page = { width: 595.28, height: 841.89 };
/** 20 mm at each side, and room for a printer's edge at the top and the bottom. */
const inside = { left: 56, right: page.width - 56, top: 40, bottom: page.height - 24 };

const sellers = {
  SE: {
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
    bank: { bankgiro: '991-2346', plusgiro: null, iban: null, bic: null },
  },
  DE: {
    name: 'Bergmann Haustechnik GmbH',
    street: 'Ehrenstraße 4',
    street2: null,
    postalCode: '50672',
    city: 'Köln',
    country: 'DE',
    taxNumber: null,
    vatNumber: 'DE123456788',
    register: {
      seat: 'Köln',
      court: 'Amtsgericht Köln',
      number: 'HRB 12345',
      directors: ['Greta Bergmann', 'Jonas Bergmann'],
      supervisoryChair: 'Ada Öztürk',
    },
    bank: {
      bankgiro: null,
      plusgiro: null,
      iban: 'DE89370400440532013000',
      bic: 'COBADEFFXXX',
    },
  },
} as const;

const typed: LineDetails[] = [
  {
    description: 'Montering av kök\nInklusive bortforsling',
    quantity: 7500,
    unit: 'hour',
    unitPrice: 85_000,
    vatRate: 'standard',
    exemptReason: null,
  },
  {
    description: 'Material',
    quantity: 12_500,
    unit: 'm2',
    unitPrice: 19_900,
    vatRate: 'standard',
    exemptReason: null,
  },
];

/** An invoice as it's issued, with real totals. */
function invoiceOf(
  country: CountryCode,
  over: Omit<Partial<Invoice>, 'lines'> & { lines?: LineDetails[] } = {},
): Invoice {
  const exempt = over.smallBusinessExempt ?? false;
  const details = over.lines ?? typed;
  const context = { country, on: '2027-01-13', smallBusinessExempt: exempt } as const;
  const totals = totalsOf(details, context);
  if (totals === undefined) throw new Error('no totals');
  const { lineNets, ...sums } = totals;
  const seller = sellers[country];
  return {
    language: country === 'SE' ? 'sv' : 'de',
    number: country === 'SE' ? 'F-2027-0001' : 'RE-2027-0001',
    buyer: {
      name: 'Hansen & Søn A/S',
      street: 'Havnegade 4',
      street2: '2. sal',
      postalCode: '1058',
      city: 'København',
      country: 'DK',
    },
    reference: 'Villa 12',
    text: 'Tack!\n\nVi hörs i vår.',
    notes: ['Godkänd för F-skatt'],
    smallBusinessExempt: false,
    issuedOn: '2027-01-13',
    dueOn: '2027-02-12',
    supplyFrom: '2027-01-11',
    supplyTo: '2027-01-12',
    paymentTermsDays: 30,
    cancels: null,
    ...over,
    seller: { ...seller, vatNumber: exempt ? null : seller.vatNumber, ...over.seller },
    lines: details.map((line, i) => ({
      ...line,
      basisPoints: basisPointsOf(line, context),
      net: lineNets[i] ?? 0,
    })),
    totals: sums,
  } as unknown as Invoice;
}

const pdfOf = (printout: Printout, logo?: PrintLogo) => documentPdf({ printout, logo, madeAt });
const read = async (printout: Printout, logo?: PrintLogo) => readPdf(await pdfOf(printout, logo));

/** Every word the document has to say, as the page's preview shows it. */
const wordsOf = ({ title, seller, buyer, facts, heads, lines, ...rest }: Printout) =>
  [
    title,
    seller,
    ...buyer,
    ...facts.flat(),
    ...heads,
    ...lines.flatMap(({ description, reason, quantity, unitPrice, rate, net }) => [
      ...description.split('\n'),
      ...[reason, quantity, unitPrice, rate, net].filter((part) => part !== null),
    ]),
    ...rest.sums.flat(),
    ...rest.payment.flat(),
    ...(rest.text?.split('\n') ?? []),
    ...rest.notes,
    ...rest.foot.flat(),
  ].map(plainSpaces);

const edges = ({ x, y, width, size }: PlacedText) => ({
  left: x,
  right: x + width,
  top: y - size * 0.75,
  bottom: y + size * 0.2,
});

/** Nothing outside the margins, and nothing on top of anything else. */
function expectNeat(pages: readonly PlacedText[][]) {
  for (const texts of pages) {
    const boxes = texts.map((text) => ({ ...edges(text), text: text.text }));
    for (const box of boxes) {
      expect(box.left, box.text).toBeGreaterThanOrEqual(inside.left);
      expect(box.right, box.text).toBeLessThanOrEqual(inside.right);
      expect(box.top, box.text).toBeGreaterThanOrEqual(inside.top);
      expect(box.bottom, box.text).toBeLessThanOrEqual(inside.bottom);
    }
    const covered = boxes.flatMap((a, i) =>
      boxes
        .slice(i + 1)
        .filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
        .map((b) => [a.text, b.text]),
    );
    expect(covered).toEqual([]);
  }
}

describe('the fonts in it (§9, §15)', () => {
  it.each([
    ['Regular', 'f3961a9cde016d41a4879aecda1474d3a36d6bf54fa0e4643de029cc2248b0e8'],
    ['Bold', '87cb2d84472a7d66da659ee47b6cdb9552326e8c128245231f191b6ac72529d9'],
  ])('Noto Sans %s is the file that was reviewed (data/README.md)', (weight, hash) => {
    const file = readFileSync(`data/fonts/NotoSans-${weight}.ttf`);
    expect(createHash('sha256').update(file).digest('hex')).toBe(hash);
  });
});

describe('an invoice’s PDF (§9, app.md §12)', () => {
  const cases = (['SE', 'DE'] as const).flatMap((country) =>
    [false, true].flatMap((smallBusinessExempt) =>
      documentLanguages.map((language) => [country, smallBusinessExempt, language] as const),
    ),
  );
  it.each(cases)(
    'from %s, exempt: %s, in %s, says all of it',
    async (country, exempt, language) => {
      const invoice = invoiceOf(country, { language, smallBusinessExempt: exempt });
      const printout = invoicePrintout(invoice, country);
      const { text, pages, title, author } = await read(printout);
      for (const word of wordsOf(printout)) expect(text).toContain(word);
      expect(text).toContain(documentWords[language].pageOf(1, 1));
      expect(pages).toHaveLength(1);
      expectNeat(pages);
      expect(title).toBe(`${printout.title} ${invoice.number ?? ''}`);
      expect(author).toBe(sellers[country].name);
      // No VAT anywhere on an exempt one, in its own words or as a rate.
      if (exempt) expect(text).not.toMatch(/\d\s?%/);
    },
  );

  it.each(cases)(
    'from %s, exempt: %s, in %s, for one that cancels another, is as neat',
    async (country, exempt, language) => {
      const cancels = { id: null, number: 'F-2026-0047', issuedOn: '2026-12-30' } as const;
      const base = invoiceOf(country, { language, smallBusinessExempt: exempt });
      const below = base.lines.map((line) => ({ ...line, unitPrice: 0 - line.unitPrice }));
      const lines = below as LineDetails[];
      const over = { language, smallBusinessExempt: exempt, cancels, dueOn: null, text: null };
      const printout = invoicePrintout(invoiceOf(country, { ...over, lines }), country);
      const { text, pages, title } = await read(printout);
      for (const word of wordsOf(printout)) expect(text).toContain(word);
      expect(text).toContain('F-2026-0047');
      expect(text).toMatch(/[-−]\d/);
      expect(title).toMatch(/^(Kreditfaktura|Stornorechnung|Cancellation invoice) /);
      expectNeat(pages);
    },
  );

  it('of a quote has no account to pay to', async () => {
    const quote = { ...invoiceOf('SE'), sentOn: '2027-01-13', validUntil: '2027-02-12' } as const;
    const printout = quotePrintout(quote, 'SE');
    const { text } = await read(printout);
    for (const word of wordsOf(printout)) expect(text).toContain(word);
    expect(text).toContain('Offert');
    expect(text).not.toContain('991-2346');
  });

  it('is an archive file (PDF/A-3b) in its language, with nothing to run or follow', async () => {
    const file = await pdfOf(invoicePrintout(invoiceOf('DE'), 'DE'));
    expect(file.toString('latin1', 0, 8)).toBe('%PDF-1.7');
    const { everything } = readPdf(file);
    expect(everything).toMatch(/<pdfaid:part>3<\/pdfaid:part>\s*<pdfaid:conformance>B</);
    expect(everything).toContain('/OutputIntents');
    expect(everything).toContain('/Lang (de-DE)');
    expect(everything).not.toMatch(/\/(JavaScript|JS|OpenAction|AA|Annots|URI|EmbeddedFiles)\b/);
  });

  it('is the same file every time it’s made from the same copy', async () => {
    const printout = invoicePrintout(invoiceOf('SE'), 'SE');
    const [one, two] = await Promise.all([pdfOf(printout), pdfOf(printout)]);
    expect(one.equals(two)).toBe(true);
  });

  it('shows what someone typed as text, never as anything else (INP-2)', async () => {
    const nasty = [
      '<script>alert(1)</script>',
      "' OR 1=1 --",
      '=HYPERLINK("https://evil.example","x")',
      '../../etc/passwd',
      '%PDF-1.4 endobj (/JS)',
      'https://evil.example/?a=1&b=2',
      '{{7*7}} ${7*7}',
    ];
    const printout = {
      ...invoicePrintout(invoiceOf('SE', { text: nasty.join('\n') }), 'SE'),
      seller: '</rdf:li><evil a="1">&amp; Lund',
      number: 'F)/JS(1',
    };
    const { text, title, author, everything } = await read(printout);
    for (const one of nasty) expect(text).toContain(one);
    expect(author).toBe(printout.seller);
    expect(title).toBe('Faktura F)/JS(1');
    // The file's details hold it twice: as a string, and in XML that has to stay XML.
    const xml = everything.slice(
      everything.indexOf('<?xpacket'),
      everything.indexOf('<?xpacket end'),
    );
    expect(xml).toContain('&lt;evil a=&quot;1&quot;&gt;&amp;amp; Lund');
    expect(xml).not.toContain('<evil');
    expect(everything).not.toMatch(/\/(URI|Annots|OpenAction)\b/);
  });

  it('is refused, not made with empty boxes, when a character has no drawing', async () => {
    const printout = invoicePrintout(invoiceOf('SE', { reference: 'محمد' }), 'SE');
    await expect(pdfOf(printout)).rejects.toThrow('can’t show');
    // The error is logged, so it doesn't hold what someone typed (LOG-2).
    await expect(pdfOf(printout)).rejects.not.toThrow('محمد');
  });
});

describe('the logo in it (§9)', () => {
  const printout = invoicePrintout(invoiceOf('SE'), 'SE');
  it('is there when the company has one, and pushes nothing away', async () => {
    const png = logoForPrint(makePng({ width: 200, height: 60 }), 'png');
    for (const logo of [png, logoForPrint(jpegFixture, 'jpeg')]) {
      const { images, pages, text } = await read(printout, logo);
      expect(images).toBe(1);
      expect(pages).toHaveLength(1);
      expect(text).toContain('Nordvik & Lund AB');
      expectNeat(pages);
    }
  });

  it('is left out when there’s none', async () => {
    expect((await read(printout)).images).toBe(0);
  });
});

describe('a long one (§9, §18)', () => {
  const lineOf = (i: number, description: string): LineDetails => ({
    description,
    quantity: 99_999_999,
    unit: 'hour',
    unitPrice: 1000 + i,
    vatRate: i % 2 === 0 ? 'standard' : 'exempt',
    exemptReason: i % 2 === 0 ? null : `Undantag ${String(i)} ${'enligt lagen '.repeat(14)}`,
  });

  it('goes on over the pages, with the columns’ names on each and a number on all', async () => {
    const lines = Array.from({ length: maxLines }, (_, i) => lineOf(i, `Rad ${String(i + 1)}`));
    const printout = invoicePrintout(invoiceOf('SE', { lines }), 'SE');
    const { pages, text } = await read(printout);
    for (const word of wordsOf(printout)) expect(text).toContain(word);
    expect(pages.length).toBeGreaterThan(3);
    pages.forEach((texts, i) => {
      const words = plainSpaces(texts.map((one) => one.text).join(' '));
      expect(words).toContain(`Sida ${String(i + 1)} av ${String(pages.length)}`);
      if (/Rad \d/.test(words)) expect(words).toContain('Beskrivning');
    });
    const order = [...text.matchAll(/Rad (\d+)/g)].map(([, n]) => Number(n));
    expect(order).toEqual(lines.map((_, i) => i + 1));
    expectNeat(pages);
  });

  it('takes the longest texts a field holds, and one word as long as that', async () => {
    const lines = [
      lineOf(1, 'x\n'.repeat(249).trim()),
      lineOf(2, 'Donaudampfschiffahrt'.repeat(25)),
      ...Array.from({ length: 8 }, (_, i) => lineOf(i, 'Ett långt ord '.repeat(35).trim())),
    ];
    const long = (n: number) => 'Långebro '.repeat(n / 9).trim();
    const { SE } = sellers;
    const invoice = invoiceOf('SE', {
      lines,
      text: `${'W'.repeat(900)}\n${'Vi ses snart igen. '.repeat(50)}`,
      reference: 'R'.repeat(100),
      seller: {
        ...SE,
        name: long(200),
        street: long(200),
        street2: long(200),
        register: {
          seat: long(100),
          court: long(100),
          number: long(100),
          directors: Array.from({ length: 10 }, () => long(100)),
          supervisoryChair: long(100),
        },
      },
    });
    const longBuyer = { ...invoice.buyer, name: long(200), street: long(200), street2: long(200) };
    const printout = invoicePrintout({ ...invoice, buyer: longBuyer } as Invoice, 'SE');
    const { pages } = await read(printout);
    expectNeat(pages);
    // What starts at the left edge, without the columns' names and the pages' numbers in between.
    const written = pages
      .flatMap((texts) => texts.filter(({ x, size }) => x < 58 && size === 9.5))
      .map(({ text }) => text)
      .join('');
    const letters = (value: string) => value.replace(/\s/g, '');
    for (const { description } of lines) expect(letters(written)).toContain(letters(description));
    expect(letters(written)).toContain('W'.repeat(900));
    expect(letters(written)).toContain(letters(longBuyer.name));
  });

  it('has the seller’s details on the first page, so they never need one of their own', async () => {
    for (let count = 10; count <= 40; count += 3) {
      const lines = Array.from({ length: count }, () => lineOf(0, 'Material'));
      const { pages } = await read(invoicePrintout(invoiceOf('SE', { lines }), 'SE'));
      const has = pages.map((texts) => texts.some(({ text }) => text === 'Säte: Stockholm'));
      expect(has).toEqual(pages.map((_, i) => i === 0));
      expect(Math.min(...pages.map((texts) => texts.length))).toBeGreaterThan(2);
      expectNeat(pages);
    }
  });

  it('keeps the totals together, wherever the lines end', async () => {
    for (let count = 14; count <= 26; count += 1) {
      const lines = Array.from({ length: count }, () => lineOf(0, 'Material'));
      const { pages } = await read(invoicePrintout(invoiceOf('SE', { lines, text: null }), 'SE'));
      const totals = pages.map((texts) =>
        texts.filter(({ text }) => /^(Summa|Moms 25|Totalt)/.test(text)),
      );
      expect(totals.filter((found) => found.length > 0)).toHaveLength(1);
      expectNeat(pages);
    }
  });

  it('is made well within 3 seconds with 100 lines of the longest text', async () => {
    const lines = Array.from({ length: maxLines }, (_, i) =>
      lineOf(i, 'Ett långt ord '.repeat(35)),
    );
    const printout = invoicePrintout(invoiceOf('SE', { lines }), 'SE');
    const start = performance.now();
    await pdfOf(printout);
    expect(performance.now() - start).toBeLessThan(3000);
  });
});
