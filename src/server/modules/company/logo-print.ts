// The company's logo on its way into a PDF (SPEC-company §6, SPEC-sales §9, T44). It was checked when
// it was uploaded, but only its structure (files/images.ts): its pixels are first read here.
// - A PNG is read and written again at the size it's printed. PDFKit would take a second and 340 MB
//   for the largest one allowed, unpacks a crafted one without a limit, and draws small palettes with
//   a see-through colour wrong (0.21.0).
// - A JPEG goes in as it is. One in print colours (CMYK) can't: PDF/A wants a colour profile for them.
// - A logo that can't be used is left out. The invoice doesn't wait for it: it has the seller's name.
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import type { LogoType } from '../../db/schema/index.ts';
import { isMissing } from '../../files/company-files.ts';
import type { CompanyScope } from '../identity/scope.ts';
import type { LogoFiles } from './logo-files.ts';
import type { ProfileStore } from './store.ts';

/** How large it's printed at most, in points (1/72 inch). */
export const printedLogoBox = { width: 160, height: 56 } as const;
/** The same at 300 dots an inch: more can't be seen on paper. */
const maxWidth = 667;
const maxHeight = 234;

export interface PrintLogo {
  readonly bytes: Buffer;
  readonly width: number;
  readonly height: number;
}

/** The logo as a PDF can hold it, or undefined when it can't. */
export function logoForPrint(bytes: Buffer, type: LogoType): PrintLogo | undefined {
  try {
    if (type === 'jpeg') return plainJpeg(bytes);
    const pixels = shrink(readPng(bytes));
    return { bytes: writePng(pixels), width: pixels.width, height: pixels.height };
  } catch {
    return undefined;
  }
}

/** The logos kept ready at once. One is a few hundred kilobytes at most. */
const maxReady = 20;

/**
 * Hands out a company's logo as a PDF can hold it. The last ones are kept in memory, by their file's
 * random name: the largest logo allowed takes most of a second to read, and a company with one can
 * issue many invoices (RATE-1).
 */
export function createPrintLogos(
  store: Pick<ProfileStore, 'logo'>,
  files: Pick<LogoFiles, 'read'>,
) {
  const ready = new Map<string, PrintLogo | undefined>();
  return async (scope: CompanyScope): Promise<PrintLogo | undefined> => {
    const logo = await store.logo(scope);
    if (logo === null) return undefined;
    if (ready.has(logo.file)) return ready.get(logo.file);
    let bytes: Buffer;
    try {
      bytes = await files.read(scope.companyId, logo.file);
    } catch (error) {
      // Replaced at this very moment, or lost from the disk.
      if (isMissing(error)) return undefined;
      throw error;
    }
    const print = logoForPrint(bytes, logo.type);
    const [oldest] = ready.keys();
    if (ready.size >= maxReady && oldest !== undefined) ready.delete(oldest);
    ready.set(logo.file, print);
    return print;
  };
}

/** Baseline or progressive, 8 bits, in greys or colours: what every PDF reader can show. */
function plainJpeg(bytes: Buffer): PrintLogo | undefined {
  let at = 2;
  while (at + 10 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0;
    // The start of a frame: C0 to CF, but for the tables C4, C8 and CC.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const precision = bytes[at + 4];
      const components = bytes[at + 9];
      const isPlain = marker <= 0xc2 && precision === 8 && (components === 1 || components === 3);
      if (!isPlain) return undefined;
      return { bytes, width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
    }
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return undefined;
}

interface Png {
  readonly width: number;
  readonly height: number;
  /**
   * Calls back with every pixel, or with one in so many each way: 0 to 255 for each of red, green,
   * blue and how solid it is.
   */
  read(
    oneIn: number,
    pixel: (x: number, y: number, r: number, g: number, b: number, a: number) => void,
  ): void;
}

/** The samples a pixel has, by the PNG's colour type. */
const samplesOf: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
/** Where each of an interlaced PNG's seven passes starts, and its steps across and down. */
const passes = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;
const onePass = [[0, 0, 1, 1]] as const;

/** Reads a PNG by its specification (ISO/IEC 15948). Throws on one that isn't right. */
function readPng(bytes: Buffer): Png {
  const chunks = new Map<string, Buffer[]>();
  for (let at = 8; at < bytes.length;) {
    const end = at + 8 + bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    chunks.set(type, [...(chunks.get(type) ?? []), bytes.subarray(at + 8, end)]);
    at = end + 4;
  }
  const header = chunks.get('IHDR')?.[0];
  if (header === undefined) throw new Error('a PNG without its header');
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const depth = header.readUInt8(8);
  const colour = header.readUInt8(9);
  const samples = samplesOf[colour];
  if (samples === undefined) throw new Error('not a PNG colour type');
  const palette = chunks.get('PLTE')?.[0];
  const see = chunks.get('tRNS')?.[0];

  const parts = (header.readUInt8(12) === 1 ? passes : onePass)
    .map(([left, top, across, down]) => ({
      left,
      top,
      across,
      down,
      columns: Math.ceil((width - left) / across),
      rows: Math.ceil((height - top) / down),
    }))
    .filter(({ columns, rows }) => columns > 0 && rows > 0)
    .map((part) => ({ ...part, bytes: Math.ceil((part.columns * samples * depth) / 8) }));
  const size = parts.reduce((sum, part) => sum + part.rows * (1 + part.bytes), 0);
  // No further than the size the header gives, however far a crafted file would go.
  const data = inflateSync(Buffer.concat(chunks.get('IDAT') ?? []), { maxOutputLength: size });
  if (data.length !== size) throw new Error('a PNG with too few pixels');

  /** The see-through colour of a PNG without an alpha channel, sample by sample. */
  const key =
    see !== undefined && (colour === 0 || colour === 2)
      ? Array.from({ length: samples }, (_, i) => see.readUInt16BE(i * 2))
      : undefined;
  const most = 2 ** depth - 1;

  return {
    width,
    height,
    read(oneIn, pixel) {
      const step = Math.max(1, (samples * depth) / 8);
      let from = 0;
      for (const part of parts) {
        const before = Buffer.alloc(part.bytes);
        let above: Uint8Array = before;
        for (let row = 0; row < part.rows; row += 1) {
          const filter = data[from];
          const line = data.subarray(from + 1, from + 1 + part.bytes);
          unfilter(filter, line, above, step);
          from += 1 + part.bytes;
          above = line;
          const y = part.top + row * part.down;
          if (y % oneIn !== 0) continue;
          for (let column = 0; column < part.columns; column += 1) {
            const x = part.left + column * part.across;
            if (x % oneIn !== 0) continue;
            const sample = (i: number): number => {
              const place = column * samples + i;
              if (depth === 8) return line[place] ?? 0;
              if (depth === 16) return ((line[place * 2] ?? 0) << 8) | (line[place * 2 + 1] ?? 0);
              const bit = place * depth;
              return ((line[bit >> 3] ?? 0) >> (8 - depth - (bit & 7))) & most;
            };
            if (colour === 3) {
              const index = sample(0);
              if (palette === undefined || index * 3 + 2 >= palette.length) {
                throw new Error('a colour that isn’t in the palette');
              }
              const [r = 0, g = 0, b = 0] = palette.subarray(index * 3, index * 3 + 3);
              pixel(x, y, r, g, b, see?.[index] ?? 255);
              continue;
            }
            const inByte = (value: number) => (depth === 8 ? value : (value / most) * 255);
            const grey = samples < 3;
            const first = sample(0);
            const second = grey ? first : sample(1);
            const third = grey ? first : sample(2);
            const isClear =
              key !== undefined &&
              first === key[0] &&
              (grey || (second === key[1] && third === key[2]));
            const solid = colour === 4 ? sample(1) : colour === 6 ? sample(3) : isClear ? 0 : most;
            pixel(x, y, inByte(first), inByte(second), inByte(third), inByte(solid));
          }
        }
      }
    },
  };
}

/** Undoes a line's filter, in place: each byte was written as its distance from its neighbours. */
function unfilter(
  filter: number | undefined,
  line: Uint8Array,
  above: Uint8Array,
  step: number,
): void {
  if (filter === undefined || filter > 4) throw new Error('not a PNG filter');
  const { length } = line;
  // The bytes before the line's start count as zero. A loop for each filter, as a large logo has
  // millions of bytes.
  if (filter === 1) {
    for (let i = step; i < length; i += 1) line[i] = (line[i] ?? 0) + (line[i - step] ?? 0);
  } else if (filter === 2) {
    for (let i = 0; i < length; i += 1) line[i] = (line[i] ?? 0) + (above[i] ?? 0);
  } else if (filter === 3) {
    for (let i = 0; i < length; i += 1) {
      const left = i < step ? 0 : (line[i - step] ?? 0);
      line[i] = (line[i] ?? 0) + ((left + (above[i] ?? 0)) >> 1);
    }
  } else if (filter === 4) {
    for (let i = 0; i < length; i += 1) {
      const left = i < step ? 0 : (line[i - step] ?? 0);
      const corner = i < step ? 0 : (above[i - step] ?? 0);
      const up = above[i] ?? 0;
      const toLeft = Math.abs(up - corner);
      const toUp = Math.abs(left - corner);
      const toCorner = Math.abs(left + up - 2 * corner);
      const nearest = toLeft <= toUp && toLeft <= toCorner ? left : toUp <= toCorner ? up : corner;
      line[i] = (line[i] ?? 0) + nearest;
    }
  }
}

interface Pixels {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and how solid it is, for each pixel. */
  readonly data: Uint8Array;
}

/** The image at the size it's printed, each pixel the average of some it stands for. */
function shrink(png: Png): Pixels {
  const scale = Math.min(1, maxWidth / png.width, maxHeight / png.height);
  const width = Math.max(1, Math.round(png.width * scale));
  const height = Math.max(1, Math.round(png.height * scale));
  // Colours count by how solid they are, so a see-through pixel's colour doesn't bleed into an edge.
  const sums = new Float64Array(width * height * 5);
  // Four each way are plenty for an average, and a large logo has hundreds.
  const oneIn = Math.max(1, Math.floor(Math.min(png.width / width, png.height / height) / 4));
  png.read(oneIn, (x, y, r, g, b, a) => {
    const at =
      (Math.floor((y * height) / png.height) * width + Math.floor((x * width) / png.width)) * 5;
    sums[at] = (sums[at] ?? 0) + r * a;
    sums[at + 1] = (sums[at + 1] ?? 0) + g * a;
    sums[at + 2] = (sums[at + 2] ?? 0) + b * a;
    sums[at + 3] = (sums[at + 3] ?? 0) + a;
    sums[at + 4] = (sums[at + 4] ?? 0) + 1;
  });
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const [r = 0, g = 0, b = 0, solid = 0, count = 0] = sums.subarray(i * 5, i * 5 + 5);
    if (solid === 0) continue;
    data.set([r / solid, g / solid, b / solid, solid / count].map(Math.round), i * 4);
  }
  return { width, height, data };
}

/** A plain PNG: 8 bits, no filters, and transparency only where there is some. */
function writePng({ width, height, data }: Pixels): Buffer {
  const isClear = data.some((value, i) => i % 4 === 3 && value < 255);
  const samples = isClear ? 4 : 3;
  const lines = Buffer.alloc(height * (1 + width * samples));
  for (let i = 0; i < width * height; i += 1) {
    const at = Math.floor(i / width) * (1 + width * samples) + 1 + (i % width) * samples;
    lines.set(data.subarray(i * 4, i * 4 + samples), at);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, isClear ? 6 : 2], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(lines)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, sum]);
}
