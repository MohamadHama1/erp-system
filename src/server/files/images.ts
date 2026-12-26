// The checks for uploaded images (INP-5): the company's logo (SPEC-company §6, T27) and photos of
// receipts (SPEC-finance §7, T50). There's no image library: PNG and JPEG are read by their own
// structure, never by a file name or a declared type, and anything malformed is refused.
// - The size is checked first, then the dimensions from the header, before the rest is read, so a
//   small file that would decode into gigabytes is refused early.
// - The whole file is walked: every PNG chunk with its length and CRC up to IEND, and every JPEG
//   segment with its length, through the scan data, to EOI. Nothing may follow the end, so a file
//   with a script appended is refused.
// - It may only have so many parts. Real files have a few dozen, up to a few hundred. 5 MB of empty
//   ones took the server half a second and 290 MB of memory (security pass 3).
// - Only what drawing needs is kept: text, EXIF (with any GPS position), XMP, IPTC, times,
//   comments and animation are dropped (SPEC-company §6 lists what stays).
import { crc32 } from 'node:zlib';

export const minImageSide = 16;
export const maxImageSide = 4096;

/** PNG chunks or JPEG segments in one file. */
const maxParts = 1000;
/** Scans in one JPEG. Each makes the browser that shows it go over the whole picture once more. */
const maxScans = 100;

export type ImageType = 'png' | 'jpeg';

/** Why an uploaded file was refused, as the security log records it. */
export type FileProblem = 'type' | 'size' | 'dimensions' | 'structure';

export type ImageCheck<Type extends ImageType = ImageType> =
  | {
      readonly ok: true;
      readonly type: Type;
      readonly width: number;
      readonly height: number;
      /** The file with its metadata removed: what's stored and served. */
      readonly bytes: Buffer;
    }
  | { readonly ok: false; readonly problem: FileProblem };

const refused = (problem: FileProblem) => ({ ok: false, problem }) as const;

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const isPng = (bytes: Buffer) => bytes.length >= 8 && bytes.subarray(0, 8).equals(pngSignature);
const isJpeg = (bytes: Buffer) =>
  bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/** Checks an image that may be one of `types`, with at most `maxBytes` bytes. */
export function checkImage<Type extends ImageType>(
  bytes: Buffer,
  { types, maxBytes }: { types: readonly Type[]; maxBytes: number },
): ImageCheck<Type> {
  if (bytes.length > maxBytes) return refused('size');
  // The check of each type gives that type, which TypeScript can't follow through the lookup.
  const check = { png: isPng, jpeg: isJpeg };
  const type = types.find((one) => check[one](bytes));
  if (type === undefined) return refused('type');
  return (type === 'png' ? checkPng(bytes) : checkJpeg(bytes)) as ImageCheck<Type>;
}

const sideOk = (side: number) => side >= minImageSide && side <= maxImageSide;

// PNG (ISO/IEC 15948, W3C PNG). Chunks: length (4), type (4), data, CRC of type and data (4).
/** The chunks kept: the critical ones, then transparency and colour. */
const keptPngChunks = new Set([
  'IHDR',
  'PLTE',
  'IDAT',
  'IEND',
  'tRNS',
  'gAMA',
  'cHRM',
  'sRGB',
  'iCCP',
]);
const criticalPngChunks = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND']);
/** Colour type → the bit depths it allows. */
const pngBitDepths = new Map([
  [0, [1, 2, 4, 8, 16]],
  [2, [8, 16]],
  [3, [1, 2, 4, 8]],
  [4, [8, 16]],
  [6, [8, 16]],
]);

function checkPng(bytes: Buffer): ImageCheck {
  const kept: Buffer[] = [pngSignature];
  let offset = 8;
  let width = 0;
  let height = 0;
  let seenIdat = false;
  let idatEnded = false;
  let first = true;
  for (let part = 1; offset < bytes.length; part += 1) {
    if (part > maxParts) return refused('structure');
    if (offset + 12 > bytes.length) return refused('structure');
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('latin1', offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (length > 0x7fffffff || end > bytes.length || !/^[A-Za-z]{4}$/.test(type)) {
      return refused('structure');
    }
    const body = bytes.subarray(offset + 4, offset + 8 + length);
    if (crc32(body) !== bytes.readUInt32BE(offset + 8 + length)) return refused('structure');

    if (first) {
      if (type !== 'IHDR' || length !== 13) return refused('structure');
      width = bytes.readUInt32BE(offset + 8);
      height = bytes.readUInt32BE(offset + 12);
      if (!sideOk(width) || !sideOk(height)) return refused('dimensions');
      const depth = bytes[offset + 16] ?? 0;
      const colour = bytes[offset + 17] ?? 0;
      const rest = bytes.subarray(offset + 18, offset + 21);
      if (!(pngBitDepths.get(colour) ?? []).includes(depth)) return refused('structure');
      if (rest[0] !== 0 || rest[1] !== 0 || (rest[2] ?? 2) > 1) return refused('structure');
      first = false;
    } else if (type === 'IHDR') {
      return refused('structure');
    }
    if (type === 'IDAT') {
      if (idatEnded) return refused('structure'); // IDAT chunks must follow one another
      seenIdat = true;
    } else if (seenIdat) {
      idatEnded = true;
    }
    if (type === 'PLTE' && seenIdat) return refused('structure');
    // An unknown critical chunk (upper-case first letter) means the image can't be drawn without it.
    if (/^[A-Z]/.test(type) && !criticalPngChunks.has(type)) return refused('structure');
    if (keptPngChunks.has(type)) kept.push(bytes.subarray(offset, end));

    offset = end;
    if (type === 'IEND') {
      if (offset !== bytes.length || length !== 0 || !seenIdat) return refused('structure');
      return { ok: true, type: 'png', width, height, bytes: Buffer.concat(kept) };
    }
  }
  return refused('structure');
}

// JPEG (ITU-T T.81, JFIF). Markers are FF xx; most have a 2-byte length that counts itself.
/** Start-of-frame markers, which hold the dimensions: C0–CF except DHT, JPG and DAC. */
const frameMarkers = new Set([
  0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
]);
/** Kept besides the frame: Huffman (DHT) and quantisation (DQT) tables, arithmetic (DAC) and restart (DRI). */
const tableMarkers = new Set([0xc4, 0xdb, 0xcc, 0xdd]);
const sos = 0xda;
const eoi = 0xd9;

/** APPn segments kept, by marker and the identifier they start with. */
const keptAppSegments = new Map([
  [0xe0, Buffer.from('JFIF\0', 'latin1')],
  [0xe2, Buffer.from('ICC_PROFILE\0', 'latin1')],
  [0xee, Buffer.from('Adobe', 'latin1')],
]);

function checkJpeg(bytes: Buffer): ImageCheck {
  const kept: Buffer[] = [bytes.subarray(0, 2)];
  let offset = 2;
  let width = 0;
  let height = 0;
  let scans = 0;
  for (let part = 1; offset < bytes.length; part += 1) {
    if (part > maxParts) return refused('structure');
    if (bytes[offset] !== 0xff) return refused('structure');
    // Fill bytes: any number of FF may come before a marker.
    let markerAt = offset + 1;
    while (bytes[markerAt] === 0xff) markerAt += 1;
    const marker = bytes[markerAt];
    if (marker === undefined) return refused('structure');
    const segmentStart = markerAt + 1;

    if (marker === eoi) {
      if (segmentStart !== bytes.length || scans === 0) return refused('structure');
      kept.push(Buffer.from([0xff, eoi]));
      return { ok: true, type: 'jpeg', width, height, bytes: Buffer.concat(kept) };
    }
    if (segmentStart + 2 > bytes.length) return refused('structure');
    const length = bytes.readUInt16BE(segmentStart);
    const end = segmentStart + length;
    if (length < 2 || end > bytes.length) return refused('structure');
    const segment = Buffer.concat([Buffer.from([0xff, marker]), bytes.subarray(segmentStart, end)]);
    const data = bytes.subarray(segmentStart + 2, end);

    if (frameMarkers.has(marker)) {
      if (width !== 0 || length < 8) return refused('structure');
      height = data.readUInt16BE(1);
      width = data.readUInt16BE(3);
      if (!sideOk(width) || !sideOk(height)) return refused('dimensions');
      kept.push(segment);
      offset = end;
    } else if (tableMarkers.has(marker)) {
      kept.push(segment);
      offset = end;
    } else if (marker === sos) {
      if (width === 0 || scans === maxScans) return refused('structure');
      const scanEnd = endOfScan(bytes, end);
      if (scanEnd === undefined) return refused('structure');
      kept.push(segment, bytes.subarray(end, scanEnd));
      scans += 1;
      offset = scanEnd;
    } else if (marker >= 0xe0 && marker <= 0xef) {
      const identifier = keptAppSegments.get(marker);
      if (identifier !== undefined && data.subarray(0, identifier.length).equals(identifier)) {
        kept.push(segment);
      }
      offset = end; // other APPn: EXIF, XMP, IPTC and the like
    } else if (marker === 0xfe) {
      offset = end; // a comment
    } else {
      return refused('structure');
    }
  }
  return refused('structure');
}

/**
 * Where a scan's entropy-coded data ends: at the first marker other than a stuffed byte (FF 00)
 * or a restart marker (FF D0–D7). Undefined if the file ends first.
 */
function endOfScan(bytes: Buffer, from: number): number | undefined {
  for (let at = from; at + 1 < bytes.length; at += 1) {
    if (bytes[at] !== 0xff) continue;
    const next = bytes[at + 1] ?? 0;
    if (next === 0x00 || (next >= 0xd0 && next <= 0xd7) || next === 0xff) continue;
    return at;
  }
  return undefined;
}
