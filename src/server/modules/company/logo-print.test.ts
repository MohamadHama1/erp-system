// The logo on its way into a PDF (SPEC-sales §9, SPEC-company §6, T44): every kind of image the upload
// takes comes out as it looks, small enough to print, and a crafted one costs nothing.
import { deflateSync, inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { jpegFixture, makePng, pngChunk } from '../../../../tests/fixtures/images.ts';
import type { CompanyScope } from '../identity/scope.ts';
import { createPrintLogos, logoForPrint } from './logo-print.ts';
import type { StoredLogo } from './store.ts';

type Pixel = readonly [r: number, g: number, b: number, a: number];
const red: Pixel = [255, 0, 0, 255];
const blue: Pixel = [0, 0, 255, 255];
const clear: Pixel = [255, 255, 255, 0];

const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const adam7 = [
  [0, 0, 8, 8],
  [4, 0, 8, 8],
  [0, 4, 4, 8],
  [2, 0, 4, 4],
  [0, 2, 2, 4],
  [1, 0, 2, 2],
  [0, 1, 1, 2],
] as const;

interface Kind {
  colour: 0 | 2 | 3 | 4 | 6;
  depth: 1 | 2 | 4 | 8 | 16;
  /** The samples of the pixel at a place, at this depth. */
  at: (x: number, y: number) => readonly number[];
  chunks?: Buffer[];
  interlaced?: boolean;
  width?: number;
  height?: number;
  filter?: 0 | 1 | 2 | 3 | 4;
}

const paeth = (a: number, b: number, c: number) => {
  const [toA, toB, toC] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
  if (toA <= toB && toA <= toC) return a;
  return toB <= toC ? b : c;
};

/** A PNG of any kind, written by the specification: packed samples, filters and interlacing. */
function png({
  colour,
  depth,
  at,
  chunks = [],
  interlaced = false,
  width = 8,
  height = 8,
  filter = 0,
}: Kind): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, colour, 0, 0, interlaced ? 1 : 0], 8);
  const samples = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colour];
  const step = Math.max(1, (samples * depth) / 8);
  const written: number[] = [];
  for (const [left, top, right, down] of interlaced ? adam7 : ([[0, 0, 1, 1]] as const)) {
    let above: number[] = [];
    for (let y = top; y < height; y += down) {
      let bits = '';
      for (let x = left; x < width; x += right) {
        for (const sample of at(x, y)) bits += sample.toString(2).padStart(depth, '0');
      }
      if (bits === '') continue;
      const row = (bits.match(/.{1,8}/g) ?? []).map((byte) => parseInt(byte.padEnd(8, '0'), 2));
      const before = (i: number, from: number[]) => (i < step ? 0 : (from[i - step] ?? 0));
      written.push(
        filter,
        ...row.map((byte, i) => {
          const guess = [
            0,
            before(i, row),
            above[i] ?? 0,
            (before(i, row) + (above[i] ?? 0)) >> 1,
            paeth(before(i, row), above[i] ?? 0, before(i, above)),
          ][filter];
          return (byte - (guess ?? 0)) & 0xff;
        }),
      );
      above = row;
    }
  }
  return Buffer.concat([
    signature,
    pngChunk('IHDR', header),
    ...chunks,
    pngChunk('IDAT', deflateSync(Buffer.from(written))),
    pngChunk('IEND'),
  ]);
}

/** Reads back what `logoForPrint` wrote: 8 bits a sample, no filter, no interlacing. */
function pixelsOf(image: Buffer) {
  const width = image.readUInt32BE(16);
  const height = image.readUInt32BE(20);
  expect([...image.subarray(24, 29)]).toEqual([8, image[25], 0, 0, 0]);
  const samples = image[25] === 6 ? 4 : 3;
  const start = image.indexOf('IDAT', 0, 'latin1');
  const raw = inflateSync(image.subarray(start + 4, start + 4 + image.readUInt32BE(start - 4)));
  return {
    width,
    height,
    transparent: samples === 4,
    at: (x: number, y: number) => {
      const from = y * (1 + width * samples) + 1 + x * samples;
      return [...raw.subarray(from, from + samples), 255].slice(0, 4);
    },
  };
}
const drawn = (image: Buffer) => {
  const out = logoForPrint(image, 'png');
  if (out === undefined) throw new Error('left out');
  const pixels = pixelsOf(out.bytes);
  expect([out.width, out.height]).toEqual([pixels.width, pixels.height]);
  return pixels;
};

/** The left half red, the right half blue, and the top row see-through where the kind can be. */
const colours = Buffer.from([255, 255, 255, 255, 0, 0, 0, 0, 255]);
const palette = [pngChunk('PLTE', colours), pngChunk('tRNS', Buffer.from([0]))];
const inPalette = (x: number, y: number) => [y === 0 ? 0 : x < 4 ? 1 : 2];
const scaled = (pixel: Pixel, depth: number) =>
  pixel.map((sample) => (depth === 16 ? sample * 257 : sample));
const inColour = (depth: 8 | 16) => (x: number, y: number) =>
  scaled(y === 0 ? clear : x < 4 ? red : blue, depth);

describe('a PNG logo (§9)', () => {
  const kinds: [string, Kind][] = [
    // PDFKit takes the small palettes' packed pixels for whole bytes, and draws them squashed.
    ...([2, 4, 8] as const).map((depth): [string, Kind] => [
      `a palette of ${depth} bits with a see-through colour`,
      { colour: 3, depth, at: inPalette, chunks: palette },
    ]),
    ['8 bits with transparency', { colour: 6, depth: 8, at: inColour(8) }],
    ['16 bits with transparency', { colour: 6, depth: 16, at: inColour(16) }],
  ];
  it.each(kinds.flatMap(([name, kind]) => [false, true].map((on) => [name, on, kind] as const)))(
    'of %s, interlaced: %s, looks as it did',
    (_name, interlaced, kind) => {
      const logo = drawn(png({ ...kind, interlaced }));
      expect(logo).toMatchObject({ width: 8, height: 8, transparent: true });
      expect(logo.at(0, 0)[3]).toBe(0);
      for (const y of [1, 7]) {
        expect([logo.at(0, y), logo.at(3, y)]).toEqual([red, red]);
        expect([logo.at(4, y), logo.at(7, y)]).toEqual([blue, blue]);
      }
    },
  );

  it('in greys looks as it did, at every depth', () => {
    for (const depth of [1, 2, 4, 8, 16] as const) {
      const most = 2 ** depth - 1;
      const logo = drawn(png({ colour: 0, depth, at: (x) => [x < 4 ? 0 : most] }));
      expect(logo.transparent).toBe(false);
      expect([logo.at(3, 5), logo.at(4, 5)]).toEqual([
        [0, 0, 0, 255],
        [255, 255, 255, 255],
      ]);
    }
    const half = drawn(png({ colour: 4, depth: 8, at: () => [100, 128] }));
    expect(half.at(2, 2)).toEqual([100, 100, 100, 128]);
    const middle = drawn(png({ colour: 0, depth: 2, at: () => [1] }));
    expect(middle.at(2, 2)).toEqual([85, 85, 85, 255]);
  });

  it('in plain colours can have one that’s see-through', () => {
    const key = Buffer.from([0, 255, 0, 0, 0, 0]);
    const at = (x: number) => (x < 4 ? [255, 0, 0] : [0, 0, 255]);
    const logo = drawn(png({ colour: 2, depth: 8, at, chunks: [pngChunk('tRNS', key)] }));
    expect([logo.at(1, 1)[3], logo.at(6, 1)]).toEqual([0, blue]);
    const grey = pngChunk('tRNS', Buffer.from([0, 3]));
    const small = drawn(png({ colour: 0, depth: 2, at: (x) => [x < 4 ? 3 : 0], chunks: [grey] }));
    expect([small.at(1, 1)[3], small.at(6, 1)[3]]).toEqual([0, 255]);
  });

  it('is read with each of the five filters', () => {
    const at = (x: number, y: number) => [x * 30, y * 30, (x * y) % 256];
    for (const filter of [0, 1, 2, 3, 4] as const) {
      const logo = drawn(png({ colour: 2, depth: 8, at, filter }));
      for (const [x, y] of [
        [0, 0],
        [3, 5],
        [7, 7],
      ] as const) {
        expect(logo.at(x, y), `filter ${filter}`).toEqual([...at(x, y), 255]);
      }
    }
  });

  it('is made no bigger than it’s printed, in its own shape', () => {
    expect(drawn(makePng({ width: 1000, height: 250 }))).toMatchObject({ width: 667, height: 167 });
    expect(drawn(makePng({ width: 250, height: 1000 }))).toMatchObject({ width: 59, height: 234 });
    expect(drawn(makePng({ width: 4096, height: 16 }))).toMatchObject({ width: 667, height: 3 });
    expect(drawn(makePng({ width: 64, height: 32 }))).toMatchObject({ width: 64, height: 32 });
  });

  it('keeps its colour at an edge that’s made smaller', () => {
    // Half red, half see-through green: what's between is red, never a muddy mix of both.
    const at = (x: number) => (x < 1001 ? [255, 0, 0, 255] : [0, 255, 0, 0]);
    const logo = drawn(png({ colour: 6, depth: 8, at, width: 2001, height: 16 }));
    const edge = Array.from({ length: logo.width }, (_, x) => logo.at(x, 1)).find(
      ([, , , a]) => a !== undefined && a > 0 && a < 255,
    );
    expect(edge?.slice(0, 3)).toEqual([255, 0, 0]);
  });

  it('is left out when it can’t be read, or unpacks to more than its size', () => {
    const header = makePng().subarray(0, 33);
    const withData = (data: Buffer) =>
      Buffer.concat([header, pngChunk('IDAT', data), pngChunk('IEND')]);
    expect(logoForPrint(withData(Buffer.from('not deflated')), 'png')).toBeUndefined();
    expect(logoForPrint(withData(deflateSync(Buffer.alloc(10))), 'png')).toBeUndefined();
    // 200 MB of nothing in 200 KB: it stops at the size the header gives.
    const before = performance.now();
    expect(logoForPrint(withData(deflateSync(Buffer.alloc(200_000_000))), 'png')).toBeUndefined();
    expect(performance.now() - before).toBeLessThan(2_000);
    expect(logoForPrint(Buffer.from('junk'), 'png')).toBeUndefined();
    expect(
      logoForPrint(png({ colour: 3, depth: 8, at: () => [9], chunks: palette }), 'png'),
    ).toBeUndefined();
    const oddFilter = Buffer.alloc((32 * 3 + 1) * 32, 7);
    expect(logoForPrint(withData(deflateSync(oddFilter)), 'png')).toBeUndefined();
  });
});

describe('a JPEG logo (§9)', () => {
  it('goes in as it is', () => {
    expect(logoForPrint(jpegFixture, 'jpeg')).toEqual({
      bytes: jpegFixture,
      width: 32,
      height: 32,
    });
  });

  it('is left out in print colours (CMYK), which this kind of PDF can’t hold', () => {
    const frame = jpegFixture.indexOf(Buffer.from([0xff, 0xc0]));
    const change = (at: number, value: number) => {
      const copy = Buffer.from(jpegFixture);
      copy[frame + at] = value;
      return logoForPrint(copy, 'jpeg');
    };
    expect(change(9, 4)).toBeUndefined();
    // Lossless or 12 bits a sample: readers can't show those.
    expect(change(1, 0xc3)).toBeUndefined();
    expect(change(4, 12)).toBeUndefined();
    expect(change(1, 0xc2)).toBeDefined();
    expect(logoForPrint(Buffer.from('junk'), 'jpeg')).toBeUndefined();
  });
});

describe('a company’s logo for its PDFs', () => {
  const scope = { companyId: 'one' } as CompanyScope;
  const stored = (file: string): StoredLogo => ({ file, type: 'png', hash: '' });
  const missing = Object.assign(new Error('gone'), { code: 'ENOENT' });

  /** Counts how often a file is read from the disk. */
  function setUp(files: Record<string, Buffer>) {
    const state = { logo: null as StoredLogo | null, reads: 0 };
    const logoOf = createPrintLogos(
      { logo: () => Promise.resolve(state.logo) },
      {
        read(_company, file) {
          state.reads += 1;
          const bytes = files[file];
          return bytes === undefined ? Promise.reject(missing) : Promise.resolve(bytes);
        },
      },
    );
    return { state, logoOf: () => logoOf(scope) };
  }

  it('is read once, however many documents it’s on, and again when it’s replaced', async () => {
    const { state, logoOf } = setUp({ a: makePng(), b: makePng({ width: 64 }) });
    expect(await logoOf()).toBeUndefined();
    state.logo = stored('a');
    expect(await logoOf()).toMatchObject({ width: 32 });
    expect(await logoOf()).toMatchObject({ width: 32 });
    expect(state.reads).toBe(1);
    state.logo = stored('b');
    expect(await logoOf()).toMatchObject({ width: 64 });
    expect(state.reads).toBe(2);
  });

  it('is left out when its file is gone, and looked for again the next time', async () => {
    const files: Record<string, Buffer> = {};
    const { state, logoOf } = setUp(files);
    state.logo = stored('a');
    expect(await logoOf()).toBeUndefined();
    files.a = makePng();
    expect(await logoOf()).toMatchObject({ width: 32 });
  });

  it('remembers the last twenty, and no more', async () => {
    const names = Array.from({ length: 21 }, (_, i) => `logo-${String(i)}`);
    const { state, logoOf } = setUp(Object.fromEntries(names.map((name) => [name, makePng()])));
    for (const name of [...names, 'logo-20', 'logo-0']) {
      state.logo = stored(name);
      await logoOf();
    }
    expect(state.reads).toBe(22);
  });
});
