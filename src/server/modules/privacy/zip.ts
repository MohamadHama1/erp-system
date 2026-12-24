// A ZIP writer for exports (SPEC-privacy §5.3), with no new dependency: Node's zlib deflates and
// computes the CRC-32, and this file writes the headers (PKWARE's APPNOTE.TXT, §4.3).
// - Written while it downloads: each file goes out as soon as it's added, so nothing is stored on
//   the server. Only the central directory, a few dozen bytes a file, waits for the end.
// - File names are ours, checked against a strict pattern: nothing a person typed becomes a path,
//   so the archive can't point outside its folder when it's unpacked.
// - No ZIP64: an export stays below 4 GB and 65,535 files, and the writer refuses anything bigger. The
//   most of them are the PDFs of quotes and invoices (T44): decades of a small business's.
import { once } from 'node:events';
import type { Writable } from 'node:stream';
import { promisify } from 'node:util';
import { crc32, deflateRaw } from 'node:zlib';

const deflate = promisify(deflateRaw);

/** Folders and names of ASCII letters, digits, . _ and -, separated by /, none starting with a dot. */
const namePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const maxNameLength = 200;
const maxEntries = 0xffff;
const maxSize = 0xffffffff;

const utf8Names = 0x0800; // general purpose flag bit 11: names are UTF-8
const versionNeeded = 20; // 2.0: deflate
const stored = 0;
const deflated = 8;

export interface ZipWriter {
  /** Adds one file, deflated unless that would make it bigger. Resolves once it's written. */
  add(name: string, data: Buffer, modified: Date): Promise<void>;
  /** Writes the central directory and ends the stream. Nothing can be added afterwards. */
  finish(): Promise<void>;
}

interface Written {
  name: Buffer;
  method: number;
  time: number;
  date: number;
  crc: number;
  compressedSize: number;
  size: number;
  offset: number;
}

/** The date and time as MS-DOS writes them, in UTC: 2-second steps, years from 1980. */
function dosDateTime(at: Date): { time: number; date: number } {
  const year = Math.max(at.getUTCFullYear(), 1980);
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2),
    date: ((year - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}

function localHeader(entry: Written): Buffer {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(versionNeeded, 4);
  header.writeUInt16LE(utf8Names, 6);
  header.writeUInt16LE(entry.method, 8);
  header.writeUInt16LE(entry.time, 10);
  header.writeUInt16LE(entry.date, 12);
  header.writeUInt32LE(entry.crc, 14);
  header.writeUInt32LE(entry.compressedSize, 18);
  header.writeUInt32LE(entry.size, 22);
  header.writeUInt16LE(entry.name.length, 26);
  header.writeUInt16LE(0, 28); // no extra field
  return Buffer.concat([header, entry.name]);
}

function centralHeader(entry: Written): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(versionNeeded, 4); // made by: MS-DOS attributes, version 2.0
  header.writeUInt16LE(versionNeeded, 6);
  header.writeUInt16LE(utf8Names, 8);
  header.writeUInt16LE(entry.method, 10);
  header.writeUInt16LE(entry.time, 12);
  header.writeUInt16LE(entry.date, 14);
  header.writeUInt32LE(entry.crc, 16);
  header.writeUInt32LE(entry.compressedSize, 20);
  header.writeUInt32LE(entry.size, 24);
  header.writeUInt16LE(entry.name.length, 28);
  // Extra field, comment, disk number, internal and external attributes: all 0.
  header.writeUInt32LE(entry.offset, 42);
  return Buffer.concat([header, entry.name]);
}

function endOfDirectory(entries: number, size: number, offset: number): Buffer {
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  // This disk and the directory's disk: both 0.
  end.writeUInt16LE(entries, 8);
  end.writeUInt16LE(entries, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return end; // no comment
}

/** A ZIP written into `out`, file by file. `out` is ended by finish(). */
export function createZipWriter(out: Writable): ZipWriter {
  const written: Written[] = [];
  const names = new Set<string>();
  let offset = 0;
  let finished = false;

  async function send(chunk: Buffer): Promise<void> {
    offset += chunk.length;
    if (!out.write(chunk)) await once(out, 'drain');
  }

  return {
    async add(name, data, modified) {
      if (finished) throw new Error('the ZIP is already finished');
      if (name.length > maxNameLength || !namePattern.test(name)) {
        throw new Error(`not a file name an export may use: ${JSON.stringify(name)}`);
      }
      if (names.has(name)) throw new Error(`${name} is already in the ZIP`);
      if (written.length === maxEntries) throw new Error('too many files for a ZIP without ZIP64');
      const compressed = await deflate(data);
      const keepDeflated = compressed.length < data.length;
      const body = keepDeflated ? compressed : data;
      if (data.length > maxSize || offset + body.length > maxSize) {
        throw new Error('too big for a ZIP without ZIP64');
      }
      names.add(name);
      const entry: Written = {
        name: Buffer.from(name, 'utf8'),
        method: keepDeflated ? deflated : stored,
        ...dosDateTime(modified),
        crc: crc32(data),
        compressedSize: body.length,
        size: data.length,
        offset,
      };
      written.push(entry);
      await send(localHeader(entry));
      await send(body);
    },
    async finish() {
      if (finished) throw new Error('the ZIP is already finished');
      finished = true;
      const directoryOffset = offset;
      const directory = Buffer.concat(written.map(centralHeader));
      await send(directory);
      await send(endOfDirectory(written.length, directory.length, directoryOffset));
      out.end();
    },
  };
}
