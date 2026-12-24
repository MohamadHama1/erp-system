// Test images for the logo checks (SPEC-company §6). PNGs are built here, chunk by chunk; the JPEG
// is a 32 × 32 baseline file with JFIF and an ICC profile, drawn by a browser's canvas.
import { readFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

/** One PNG chunk: length, type, data and its CRC. */
export function pngChunk(type: string, data: Buffer = Buffer.alloc(0)): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

export interface PngOptions {
  width?: number;
  height?: number;
  /** Chunks between IHDR and IDAT. */
  before?: Buffer[];
  /** Chunks between IDAT and IEND. */
  after?: Buffer[];
  /** Bytes after IEND. */
  trailing?: Buffer;
}

/** An 8-bit RGB PNG of one colour. */
export function makePng({
  width = 32,
  height = 32,
  before = [],
  after = [],
  trailing = Buffer.alloc(0),
}: PngOptions = {}): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  // Small images get real pixels; a huge one only needs a header to be refused.
  const rows = width * height <= 4096 * 64 ? height : 1;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x40)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    ...before,
    pngChunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: rows }, () => row)))),
    ...after,
    pngChunk('IEND'),
    trailing,
  ]);
}

/** A tEXt chunk, as cameras and editors write them. */
export const pngText = (keyword: string, text: string) =>
  pngChunk('tEXt', Buffer.from(`${keyword}\0${text}`, 'latin1'));

export const jpegFixture: Buffer = readFileSync(new URL('./logo-32.jpg', import.meta.url));

/** One JPEG segment: marker, length and data. */
export function jpegSegment(marker: number, data: Buffer): Buffer {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([head, data]);
}

/** The JPEG fixture with segments added right after its start marker. */
export function jpegWith(...segments: Buffer[]): Buffer {
  return Buffer.concat([jpegFixture.subarray(0, 2), ...segments, jpegFixture.subarray(2)]);
}

/** The JPEG fixture as if it were in print colours (CMYK): it says it has four channels. */
export function cmykJpeg(): Buffer {
  const copy = Buffer.from(jpegFixture);
  copy[copy.indexOf(Buffer.from([0xff, 0xc0])) + 9] = 4;
  return copy;
}

/** A made-up place, as a phone would write it into a photo's EXIF. */
export const gpsMarker = 'GPSLatitude 59.3293 N GPSLongitude 18.0686 E';

/** An APP1 EXIF segment with a GPS position in it. */
export const exifWithGps = jpegSegment(
  0xe1,
  Buffer.concat([
    Buffer.from('Exif\0\0', 'latin1'),
    Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08]),
    Buffer.from(gpsMarker, 'latin1'),
  ]),
);

/** The JPEG fixture with its frame's height and width set, for the dimension checks. */
export function jpegSized(width: number, height: number): Buffer {
  const copy = Buffer.from(jpegFixture);
  const frame = copy.indexOf(Buffer.from([0xff, 0xc0]));
  copy.writeUInt16BE(height, frame + 5);
  copy.writeUInt16BE(width, frame + 7);
  return copy;
}
