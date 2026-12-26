// INP-5 and SPEC-company §6: PNG and JPEG only, by their bytes; checked whole; 16–4,096 pixels a
// side, read from the header first; at most 1 MB; metadata removed.
import { describe, expect, it } from 'vitest';
import {
  exifWithGps,
  gpsMarker,
  jpegFixture,
  jpegSegment,
  jpegSized,
  jpegWith,
  makePng,
  pngChunk,
  pngText,
} from '../../../../tests/fixtures/images.ts';
import type { ImageCheck } from '../../files/images.ts';
import { checkLogo, maxLogoBytes } from './logo-image.ts';

const problem = (check: ImageCheck) => (check.ok ? 'accepted' : check.problem);

/** The PNG chunk types in a file, in order. */
function chunkTypes(png: Buffer): string[] {
  const types: string[] = [];
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    types.push(png.toString('latin1', at + 4, at + 8));
  }
  return types;
}

describe('a PNG logo', () => {
  it('is accepted with its size', () => {
    const check = checkLogo(makePng({ width: 64, height: 16 }));
    expect(check).toMatchObject({ ok: true, type: 'png', width: 64, height: 16 });
  });

  it('keeps only what drawing needs', () => {
    const png = makePng({
      before: [
        pngChunk('gAMA', Buffer.from([0, 0, 0xb1, 0x8f])),
        pngChunk('sRGB', Buffer.from([0])),
        pngChunk('pHYs', Buffer.alloc(9)),
        pngText('Author', 'Jonas Hansen'),
        pngChunk('eXIf', Buffer.from(`MM\0*${gpsMarker}`, 'latin1')),
        pngChunk('tIME', Buffer.alloc(7)),
        pngChunk('acTL', Buffer.alloc(8)),
      ],
      after: [pngChunk('iTXt', Buffer.from('Comment\0\0\0\0\0hello', 'latin1'))],
    });
    const check = checkLogo(png);
    if (!check.ok) throw new Error(check.problem);
    expect(chunkTypes(check.bytes)).toEqual(['IHDR', 'gAMA', 'sRGB', 'IDAT', 'IEND']);
    expect(check.bytes.toString('latin1')).not.toContain('GPS');
    expect(check.bytes.toString('latin1')).not.toContain('Jonas');
  });

  it.each([
    ['15 pixels wide', { width: 15 }],
    ['10,000 pixels wide', { width: 10_000 }],
    ['4,097 pixels high', { height: 4097 }],
  ])('is refused at %s', (_, size) => {
    expect(problem(checkLogo(makePng(size)))).toBe('dimensions');
  });

  it('is accepted at 16 and at 4,096 pixels a side', () => {
    expect(problem(checkLogo(makePng({ width: 16, height: 4096 })))).toBe('accepted');
  });

  it('is refused with a script after its end', () => {
    const png = makePng({ trailing: Buffer.from('<script>alert(1)</script>') });
    expect(problem(checkLogo(png))).toBe('structure');
  });

  it('is refused cut short, with a wrong CRC, or with an unknown critical chunk', () => {
    const png = makePng();
    expect(problem(checkLogo(png.subarray(0, png.length - 20)))).toBe('structure');
    const badCrc = Buffer.from(png);
    badCrc[40] = (badCrc[40] ?? 0) ^ 1;
    expect(problem(checkLogo(badCrc))).toBe('structure');
    expect(problem(checkLogo(makePng({ before: [pngChunk('ABCD', Buffer.alloc(1))] })))).toBe(
      'structure',
    );
  });

  it('is refused without image data, or with a second header', () => {
    const header = makePng().subarray(8, 33);
    const noData = Buffer.concat([makePng().subarray(0, 33), pngChunk('IEND')]);
    expect(problem(checkLogo(noData))).toBe('structure');
    expect(problem(checkLogo(makePng({ before: [header] })))).toBe('structure');
  });
});

describe('a JPEG logo', () => {
  it('is accepted with its size, keeping JFIF, the colour profile and the tables', () => {
    const check = checkLogo(jpegFixture);
    expect(check).toMatchObject({ ok: true, type: 'jpeg', width: 32, height: 32 });
    if (check.ok) expect(check.bytes.equals(jpegFixture)).toBe(true);
  });

  it('comes back without EXIF and its GPS position, XMP, IPTC or comments', () => {
    const jpeg = jpegWith(
      exifWithGps,
      jpegSegment(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>', 'latin1')),
      jpegSegment(0xed, Buffer.from('Photoshop 3.0\0IPTC', 'latin1')),
      jpegSegment(0xe2, Buffer.from('FPXR\0flashpix', 'latin1')),
      jpegSegment(0xfe, Buffer.from('a comment', 'latin1')),
    );
    const check = checkLogo(jpeg);
    if (!check.ok) throw new Error(check.problem);
    const text = check.bytes.toString('latin1');
    for (const gone of ['Exif', 'GPS', 'xmpmeta', 'IPTC', 'FPXR', 'a comment']) {
      expect(text).not.toContain(gone);
    }
    expect(check.bytes.equals(jpegFixture)).toBe(true);
  });

  it('is refused at 15 or 5,000 pixels, read from the frame header', () => {
    expect(problem(checkLogo(jpegSized(15, 32)))).toBe('dimensions');
    expect(problem(checkLogo(jpegSized(32, 5000)))).toBe('dimensions');
  });

  it('is refused cut short, with anything after its end, or without a frame', () => {
    expect(problem(checkLogo(jpegFixture.subarray(0, jpegFixture.length - 2)))).toBe('structure');
    expect(problem(checkLogo(jpegFixture.subarray(0, 600)))).toBe('structure');
    const appended = Buffer.concat([jpegFixture, Buffer.from('<?php system($_GET[1]); ?>')]);
    expect(problem(checkLogo(appended))).toBe('structure');
    const frame = jpegFixture.indexOf(Buffer.from([0xff, 0xc0]));
    const noFrame = Buffer.concat([
      jpegFixture.subarray(0, frame),
      jpegFixture.subarray(frame + 2 + jpegFixture.readUInt16BE(frame + 2)),
    ]);
    expect(problem(checkLogo(noFrame))).toBe('structure');
  });
});

// Security pass 3: 5 MB of empty segments took half a second and 290 MB of memory to walk, and 5 MB
// can hold 130,000 scans of the same picture for a browser to draw.
describe('a picture in far too many parts', () => {
  const comment = jpegSegment(0xfe, Buffer.alloc(0));
  const scanAt = jpegFixture.indexOf(Buffer.from([0xff, 0xda]));
  const scan = jpegFixture.subarray(scanAt, -2);
  const scans = (count: number) =>
    Buffer.concat([
      jpegFixture.subarray(0, scanAt),
      ...Array.from({ length: count }, () => scan),
      jpegFixture.subarray(-2),
    ]);
  const inParts = (count: number) => jpegWith(...Array.from({ length: count }, () => comment));
  const chunks = (count: number) =>
    makePng({ before: Array.from({ length: count }, () => pngChunk('zzZz')) });

  it('is refused, whichever kind it is', () => {
    for (const file of [inParts(1000), chunks(1000), scans(101)]) {
      expect(file.length).toBeLessThan(maxLogoBytes);
      expect(problem(checkLogo(file))).toBe('structure');
    }
  });

  it('is accepted with as many as real ones have, and more', () => {
    for (const file of [inParts(900), chunks(900), scans(100)]) {
      expect(problem(checkLogo(file))).toBe('accepted');
    }
  });
});

describe('any other file', () => {
  it.each([
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>')],
    ['HTML named logo.png', Buffer.from('<!doctype html><script>alert(1)</script>')],
    ['a PDF', Buffer.from('%PDF-1.7\n%âãÏÓ\n')],
    ['a GIF', Buffer.from('GIF89a\x01\x00\x01\x00')],
    ['a WebP', Buffer.from('RIFF\x1a\x00\x00\x00WEBPVP8 ')],
    ['an .exe', Buffer.from('MZ\x90\x00\x03\x00\x00\x00')],
    ['nothing', Buffer.alloc(0)],
  ])('is refused: %s', (_, bytes) => {
    expect(problem(checkLogo(bytes))).toBe('type');
  });

  it('is refused over 1 MB, before anything else is read', () => {
    expect(problem(checkLogo(Buffer.alloc(maxLogoBytes + 1)))).toBe('size');
  });
});
