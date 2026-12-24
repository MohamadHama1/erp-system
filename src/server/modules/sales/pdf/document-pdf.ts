// Draws a quote or an invoice as a PDF (SPEC-sales §9, T44): A4, as an archive file (PDF/A-3b) with
// its fonts inside. What it says is the printout, the same the page's preview shows.
// - It holds that and nothing else: no staff names, no IDs, no paths, in its text or its properties
//   (DB-5). What someone typed is only ever drawn as text (INP-2): no links, no scripts, no forms.
// - Text is broken and placed here, line by line, so a row that's taller than the page goes on on
//   the next one, and the totals stay together.
import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import { documentLocales, documentWords } from '../../../../shared/sales/document-text.ts';
import { unprintableIn } from '../../../../shared/sales/printable.ts';
import type { Fact, PrintedLine, Printout } from '../../../../shared/sales/printout.ts';
import { printedLogoBox, type PrintLogo } from '../../company/logo-print.ts';
import { breakLines } from './break-lines.ts';

/** The fonts are files in the repository (data/README.md), read once. */
const fontFile = (weight: string) =>
  readFileSync(new URL(`../../../../../data/fonts/NotoSans-${weight}.ttf`, import.meta.url));
const fonts = { regular: fontFile('Regular'), bold: fontFile('Bold') };

const page = { width: 595.28, height: 841.89 };
/** 20 mm at each side. The page's number goes under `lowest`. */
const left = 57;
const right = page.width - left;
const width = right - left;
const top = 48;
const lowest = page.height - 64;
const numberAt = page.height - 46;
/** The buyer's address starts here, where an envelope with a window shows it. */
const partiesAt = 150;

const ink = '#1a1d23';
const quiet = '#565c68';
const rule = '#c8ccd3';

interface Style {
  readonly font: keyof typeof fonts;
  readonly size: number;
  readonly colour: string;
  /** From one line to the next. */
  readonly leading: number;
}
const body: Style = { font: 'regular', size: 9.5, colour: ink, leading: 13.5 };
const strong: Style = { ...body, font: 'bold' };
const label: Style = { ...body, colour: quiet };
const small: Style = { font: 'regular', size: 8, colour: quiet, leading: 11 };
const heading: Style = { ...small, font: 'bold' };
const name: Style = { font: 'bold', size: 12, colour: ink, leading: 16 };
const title: Style = { font: 'bold', size: 20, colour: ink, leading: 26 };
const total: Style = { font: 'bold', size: 11.5, colour: ink, leading: 16 };

/** A row up to this high isn't split over two pages. */
const keptWhole = 160;
/** A block of seller's details up to this high goes on the first page. */
const highestFoot = 160;
const rowPadding = 5;
const columnGap = 14;

export interface DocumentToDraw {
  readonly printout: Printout;
  readonly logo?: PrintLogo | undefined;
  readonly madeAt: Date;
}

export async function documentPdf({ printout, logo, madeAt }: DocumentToDraw): Promise<Buffer> {
  const { language, number, seller } = printout;
  const called = [printout.title, number].filter((part) => part !== null).join(' ');
  const pdf = new PDFDocument({
    size: 'A4',
    margin: 0,
    bufferPages: true,
    pdfVersion: '1.7',
    subset: 'PDF/A-3b',
    lang: documentLocales[language],
    displayTitle: true,
    // Taken for a font's file name by the types only.
    font: fonts.regular as unknown as string,
    info: {
      Title: called,
      Author: seller,
      Creator: 'ERP System',
      Producer: 'ERP System',
      CreationDate: madeAt,
    },
  });
  const parts: Buffer[] = [];
  pdf.on('data', (part: Buffer) => parts.push(part));
  const done = new Promise<Buffer>((resolve, reject) => {
    pdf.on('end', () => {
      resolve(Buffer.concat(parts));
    });
    pdf.on('error', reject);
  });
  pdf.registerFont('regular', fonts.regular).registerFont('bold', fonts.bold);

  draw(pdf, printout, logo);

  const { count } = pdf.bufferedPageRange();
  const pen = penFor(pdf);
  for (let i = 0; i < count; i += 1) {
    pdf.switchToPage(i);
    pen.line(called, small, left, numberAt);
    pen.lineTo(documentWords[language].pageOf(i + 1, count), small, right, numberAt);
  }
  pdf.end();
  return done;
}

type Pen = ReturnType<typeof penFor>;

/** Measures and draws text, one line at a time. */
function penFor(pdf: PDFKit.PDFDocument) {
  const use = ({ font, size }: Style) => pdf.font(font).fontSize(size);
  const widthOf = (text: string, style: Style) => use(style).widthOfString(shown(text));
  const line = (text: string, style: Style, x: number, y: number) => {
    if (text === '') return;
    use(style).fillColor(style.colour).text(shown(text), x, y, { lineBreak: false });
  };
  return {
    widthOf,
    line,
    /** The same, ending at `x`. */
    lineTo(text: string, style: Style, x: number, y: number) {
      line(text, style, x - widthOf(text, style), y);
    },
    /** The lines a text takes at this width. */
    broken: (text: string, style: Style, within: number) =>
      breakLines(text, within, (part) => widthOf(part, style)).map((part) => ({
        text: part,
        style,
      })),
    rule(y: number, from = left) {
      pdf.moveTo(from, y).lineTo(right, y).lineWidth(0.5).strokeColor(rule).stroke();
    },
  };
}
type Line = ReturnType<Pen['broken']>[number];

/** What's drawn of a text: without the marks that only say how, which have no drawing of their own. */
function shown(text: string): string {
  // Sending and issuing check this (§9), so it's a mistake here. The text itself stays out of it.
  if (unprintableIn(text) !== '') throw new Error('a text the PDF’s fonts can’t show');
  return text.replace(/\u00ad|[\ufe00-\ufe0f]/g, '');
}

const heightOf = (lines: readonly Line[]) =>
  lines.reduce((height, { style }) => height + style.leading, 0);

function draw(pdf: PDFKit.PDFDocument, printout: Printout, logo: PrintLogo | undefined) {
  const pen = penFor(pdf);
  const foot = footOf(pen, printout);
  // At the foot of the first page, as on a letter. One with ten directors goes last, with room.
  const isFirst = foot.height <= highestFoot;
  if (isFirst) foot.draw();
  let y = top;
  let bottom = isFirst ? lowest - foot.height - 12 : lowest;
  const newPage = () => {
    pdf.addPage();
    y = top;
    bottom = lowest;
  };
  /** Starts a new page when this doesn't fit on what's left of this one. */
  const makeRoom = (height: number) => {
    if (y + height > bottom) newPage();
  };
  /** Draws lines one under the other, over as many pages as they take. */
  const flow = (lines: readonly Line[], x: number) => {
    for (const { text, style } of lines) {
      makeRoom(style.leading);
      pen.line(text, style, x, y);
      y += style.leading;
    }
  };

  y = Math.max(partiesAt, letterhead(pdf, pen, printout, logo) + 20);
  y = Math.max(...[buyer(pen, printout, y), facts(pen, printout, y)]) + 28;

  // The lines, as a table whose columns are as wide as what's in them.
  const columns = columnsOf(pen, printout);
  const heads = () => {
    const lines = columns.map((column) => pen.broken(column.head, heading, column.width));
    const height = Math.max(...lines.map(heightOf));
    makeRoom(height + 60);
    lines.forEach((head, i) => {
      cell(pen, head, columns[i], y + height - heightOf(head));
    });
    y += height + rowPadding;
    pen.rule(y);
  };
  heads();
  printout.lines.forEach((of, index) => {
    const [description, ...others] = columns;
    if (description === undefined) return;
    const texts = [
      ...pen.broken(of.description, body, description.width),
      ...(of.reason === null ? [] : pen.broken(of.reason, small, description.width)),
    ];
    const height = heightOf(texts) + 2 * rowPadding;
    if (y + Math.min(height, keptWhole) > bottom) {
      newPage();
      heads();
    } else if (index > 0) pen.rule(y);
    y += rowPadding;
    others.forEach((column) => {
      cell(pen, [{ text: column.of(of), style: body }], column, y);
    });
    for (const { text, style } of texts) {
      if (y + style.leading > bottom) {
        newPage();
        heads();
        y += rowPadding;
      }
      pen.line(text, style, description.x, y);
      y += style.leading;
    }
    y += rowPadding;
  });

  sums();
  if (printout.payment.length > 0) {
    y += 22;
    const block = factLines(pen, printout.payment, { term: 150, value: width - 150 - columnGap });
    makeRoom(block.height);
    y = block.draw(left, y);
  }
  const readable = Math.min(width, 430);
  if (printout.text !== null) {
    y += 20;
    flow(pen.broken(printout.text, body, readable), left);
  }
  if (printout.notes.length > 0) {
    y += 16;
    for (const note of printout.notes) flow(pen.broken(note, body, readable), left);
  }
  if (!isFirst) {
    makeRoom(foot.height + 24);
    foot.draw();
  }

  /** All of them together, with what it comes to at the end. */
  function sums() {
    if (printout.sums.length === 0) return;
    const last = printout.sums.length - 1;
    const styles = printout.sums.map((_, i) => (i === last ? total : body));
    const amounts = Math.max(
      ...printout.sums.map(([, sum], i) => pen.widthOf(sum, styles[i] ?? body)),
    );
    makeRoom(heightOf(styles.map((style) => ({ text: '', style }))) + 24);
    pen.rule(y);
    y += 10;
    printout.sums.forEach(([term, sum], i) => {
      const style = styles[i] ?? body;
      if (i === last && last > 0) y += 4;
      pen.lineTo(term, i === last ? style : label, right - amounts - 20, y);
      pen.lineTo(sum, style, right, y);
      y += style.leading;
    });
  }
}

/** The seller's details, side by side at the bottom of a page. */
function footOf(pen: Pen, { foot }: Printout) {
  const gap = 20;
  const each = (width - gap * (foot.length - 1)) / foot.length;
  const blocks = foot.map((texts) => texts.flatMap((text) => pen.broken(text, small, each)));
  const height = Math.max(...blocks.map(heightOf)) + 8;
  return {
    height,
    draw() {
      pen.rule(lowest - height);
      blocks.forEach((lines, i) => {
        let y = lowest - height + 8;
        for (const { text, style } of lines) {
          pen.line(text, style, left + i * (each + gap), y);
          y += style.leading;
        }
      });
    },
  };
}

/** The logo with the seller's name under it, and what this is on the other side. */
function letterhead(
  pdf: PDFKit.PDFDocument,
  pen: Pen,
  printout: Printout,
  logo: PrintLogo | undefined,
): number {
  const titleWidth = pen.widthOf(printout.title, title);
  pen.lineTo(printout.title, title, right, top - 4);
  let y = top;
  if (logo !== undefined) {
    // One of its dots to a point at most, so a small one isn't blown up.
    const scale = Math.min(
      1,
      printedLogoBox.width / logo.width,
      printedLogoBox.height / logo.height,
    );
    const height = logo.height * scale;
    pdf.image(logo.bytes, left, y, { width: logo.width * scale, height });
    y += height + 8;
  }
  for (const { text, style } of pen.broken(printout.seller, name, width - titleWidth - 24)) {
    pen.line(text, style, left, y);
    y += style.leading;
  }
  return y;
}

const buyerWidth = 210;

function buyer(pen: Pen, printout: Printout, from: number): number {
  let y = from;
  printout.buyer.forEach((text, i) => {
    for (const line of pen.broken(text, i === 0 ? strong : body, buyerWidth)) {
      pen.line(line.text, line.style, left, y);
      y += line.style.leading;
    }
  });
  return y;
}

function facts(pen: Pen, printout: Printout, from: number): number {
  const block = factLines(pen, printout.facts, { term: 125, value: 100 });
  return block.draw(right - block.width, from);
}

/** Terms and what they stand for, in two columns no wider than they need, up to a limit. */
function factLines(pen: Pen, all: readonly Fact[], most: { term: number; value: number }) {
  const widest = (texts: readonly string[], limit: number) =>
    Math.min(limit, Math.max(...texts.map((text) => Math.ceil(pen.widthOf(text, body)))));
  const terms = widest(
    all.map(([term]) => term),
    most.term,
  );
  const values = widest(
    all.map(([, value]) => value),
    most.value,
  );
  const rows = all.map(([term, value]) => ({
    term: pen.broken(term, label, terms),
    value: pen.broken(value, body, values),
  }));
  const rowHeight = (row: (typeof rows)[number]) =>
    Math.max(heightOf(row.term), heightOf(row.value)) + 2;
  return {
    width: terms + columnGap + values,
    height: rows.reduce((height, row) => height + rowHeight(row), 0),
    /** Draws them from here, and says where they end. */
    draw(x: number, from: number): number {
      let y = from;
      for (const row of rows) {
        row.term.forEach(({ text, style }, i) => {
          pen.line(text, style, x, y + i * style.leading);
        });
        row.value.forEach(({ text, style }, i) => {
          pen.line(text, style, x + terms + columnGap, y + i * style.leading);
        });
        y += rowHeight(row);
      }
      return y;
    },
  };
}

interface Column {
  readonly head: string;
  readonly x: number;
  readonly width: number;
  /** The description starts at its left, and the numbers end at their right. */
  readonly toRight: boolean;
  readonly of: (line: PrintedLine) => string;
}

function columnsOf(pen: Pen, { heads, lines }: Printout): Column[] {
  const fields = (['description', 'quantity', 'unitPrice', 'rate', 'net'] as const).filter(
    (field) => field !== 'rate' || heads.length === 5,
  );
  const numbers = fields.slice(1).map((field, i) => {
    const head = heads[i + 1] ?? '';
    // A name of several words can take two lines.
    const words = Math.max(...head.split(' ').map((word) => pen.widthOf(word, heading)));
    return {
      head,
      of: (line: PrintedLine) => line[field] ?? '',
      toRight: true,
      width: Math.ceil(
        Math.max(
          words,
          Math.min(pen.widthOf(head, heading), 84),
          ...lines.map((line) => pen.widthOf(line[field] ?? '', body)),
        ),
      ),
    };
  });
  const taken = numbers.reduce((sum, column) => sum + column.width + columnGap, 0);
  let x = left + width - taken;
  return [
    {
      head: heads[0] ?? '',
      x: left,
      width: width - taken,
      toRight: false,
      of: (line) => line.description,
    },
    ...numbers.map((column) => {
      x += columnGap;
      const placed = { ...column, x };
      x += column.width;
      return placed;
    }),
  ];
}

function cell(pen: Pen, lines: readonly Line[], column: Column | undefined, from: number) {
  if (column === undefined) return;
  let y = from;
  for (const { text, style } of lines) {
    if (column.toRight) pen.lineTo(text, style, column.x + column.width, y);
    else pen.line(text, style, column.x, y);
    y += style.leading;
  }
}
