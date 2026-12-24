// Reads a PDF back the way a viewer would (SPEC-sales §18, T44), without the library that wrote it:
// each piece of text through its font's own table of characters, with where it is on its page. It
// knows what PDFKit writes, and no more. It throws on anything else instead of guessing.
import { inflateSync } from 'node:zlib';

export interface PlacedText {
  readonly text: string;
  /** From the page's top left corner, in points. `y` is the line the letters stand on. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly size: number;
  readonly bold: boolean;
}

export interface ReadPdf {
  /** The pages' texts, in the order they were drawn. */
  readonly pages: PlacedText[][];
  /** All of it as one text, page by page. Every run of spaces and breaks is one space. */
  readonly text: string;
  readonly images: number;
  readonly title: string;
  readonly author: string;
  /** Everything in the file with its streams unpacked, for what must not be there. */
  readonly everything: string;
}

interface PdfObject {
  readonly head: string;
  readonly stream?: Buffer;
}

export const plainSpaces = (text: string) => text.replace(/[\s\u00a0\u2009\u202f]+/g, ' ').trim();

export function readPdf(bytes: Buffer): ReadPdf {
  const objects = objectsOf(bytes);
  const object = (id: string | undefined): PdfObject => {
    const found = id === undefined ? undefined : objects.get(id);
    if (found === undefined) throw new Error(`the PDF has no object ${id ?? '?'}`);
    return found;
  };
  /** The object a name points to: `/Contents 6 0 R`. */
  const at = (head: string, name: string) =>
    object(new RegExp(`/${name} \\[?(\\d+) 0 R`).exec(head)?.[1]);
  const trailer = bytes.toString('latin1', bytes.lastIndexOf('trailer'));

  const fonts = new Map<PdfObject, Font>();
  const fontAt = (head: string, name: string) => {
    const font = at(head, name);
    const known = fonts.get(font) ?? fontOf(font.head, at);
    fonts.set(font, known);
    return known;
  };

  const kids = /\/Kids \[([^\]]*)\]/.exec(at(at(trailer, 'Root').head, 'Pages').head)?.[1] ?? '';
  const pages = [...kids.matchAll(/(\d+) 0 R/g)].map(([, id]) => {
    const { head } = object(id);
    const height = Number(/\/MediaBox \[0 0 \S+ (\S+)\]/.exec(head)?.[1]);
    const resources = at(head, 'Resources').head;
    const content = at(head, 'Contents').stream?.toString('latin1') ?? '';
    return [
      ...content.matchAll(
        /BT\n1 0 0 1 (\S+) (\S+) Tm\n\/(F\d+) (\S+) Tf\n(?:\S+ Tr\n)?\[(.*?)\] TJ\nET/g,
      ),
    ].map(([, x, y, name = '', points, pieces = '']): PlacedText => {
      const font = fontAt(resources, name);
      const size = Number(points);
      let text = '';
      let width = 0;
      for (const [, hex, back] of pieces.matchAll(/<([0-9a-f]*)>|(-?[\d.]+)/g)) {
        if (back !== undefined) width -= Number(back);
        for (const code of hex?.match(/.{4}/g) ?? []) {
          const glyph = parseInt(code, 16);
          if (glyph === 0) throw new Error('a character the font has no drawing for');
          text += font.letters[glyph] ?? '';
          width += font.widths[glyph] ?? 0;
        }
      }
      const place = { x: Number(x), y: height - Number(y), width: (width * size) / 1000 };
      return { text, ...place, size, bold: font.bold };
    });
  });

  const info = at(trailer, 'Info').head;
  return {
    pages,
    text: plainSpaces(pages.flatMap((page) => page.map(({ text }) => text)).join(' ')),
    images: [...objects.values()].filter(({ head }) => head.includes('/Subtype /Image')).length,
    title: textOf(at(info, 'Title').head),
    author: textOf(at(info, 'Author').head),
    everything: [...objects.values()]
      .map(({ head, stream }) => `${head}\n${stream?.toString('utf8') ?? ''}`)
      .join('\n'),
  };
}

/** Every object by its number, its stream unpacked. */
function objectsOf(bytes: Buffer): Map<string, PdfObject> {
  const objects = new Map<string, PdfObject>();
  let from = 0;
  for (;;) {
    const start = /(\d+) 0 obj\n/.exec(bytes.toString('latin1', from, from + 200));
    if (start?.[1] === undefined) return objects;
    const body = from + start.index + start[0].length;
    const end = bytes.indexOf('\nendobj', body);
    const opens = bytes.indexOf('\nstream\n', body);
    if (opens === -1 || opens > end) {
      objects.set(start[1], { head: bytes.toString('latin1', body, end) });
      from = end + 8;
      continue;
    }
    const head = bytes.toString('latin1', body, opens);
    const length = Number(/\/Length (\d+)/.exec(head)?.[1]);
    const data = bytes.subarray(opens + 8, opens + 8 + length);
    objects.set(start[1], {
      head,
      stream: head.includes('/FlateDecode') ? inflateSync(data) : data,
    });
    from = bytes.indexOf('\nendobj', opens + 8 + length) + 8;
  }
}

interface Font {
  readonly bold: boolean;
  /** What each of its glyphs stands for, and how wide it is, in thousandths of the size. */
  readonly letters: readonly string[];
  readonly widths: readonly number[];
}

function fontOf(head: string, at: (head: string, name: string) => PdfObject): Font {
  const map = at(head, 'ToUnicode').stream?.toString('latin1') ?? '';
  const letters: string[] = [];
  for (const [, first = '', listed = ''] of map.matchAll(/<(\w{4})> <\w{4}> \[(.*?)\]/g)) {
    const start = parseInt(first, 16);
    [...listed.matchAll(/<([^>]*)>/g)].forEach(([, units = ''], i) => {
      const codes = units.split(' ').flatMap((unit) => unit.match(/.{4}/g) ?? []);
      letters[start + i] = String.fromCharCode(...codes.map((code) => parseInt(code, 16)));
    });
  }
  const descendant = at(head, 'DescendantFonts').head;
  at(at(descendant, 'FontDescriptor').head, 'FontFile2'); // Inside the file, or this throws.
  return {
    bold: head.includes('NotoSans-Bold'),
    letters,
    widths: (/\/W \[0 \[([^\]]*)\]\]/.exec(descendant)?.[1] ?? '').split(' ').map(Number),
  };
}

/** A text in the file's own details: `(ERP System)`, or UTF-16 after a mark. */
function textOf(head: string): string {
  const raw = Buffer.from(
    head
      .trim()
      .slice(1, -1)
      .replace(/\\([()\\])/g, '$1'),
    'latin1',
  );
  if (raw[0] !== 0xfe || raw[1] !== 0xff) return raw.toString('latin1');
  return Buffer.from(raw.subarray(2)).swap16().toString('utf16le');
}
