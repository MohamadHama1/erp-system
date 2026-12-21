// A small ZIP reader for tests: it reads what privacy's ZIP writer makes (stored or deflated files,
// no ZIP64) and checks each file's CRC-32, so a test can open an export the way a person would.
import { crc32, inflateRawSync } from 'node:zlib';

export interface UnzippedFile {
  readonly data: Buffer;
  /** The general purpose flags: bit 11 says the name is UTF-8. */
  readonly flags: number;
  readonly method: number;
}

/** The files in a ZIP, by name, in the archive's order. Throws if anything doesn't add up. */
export function unzip(archive: Buffer): Map<string, UnzippedFile> {
  const end = archive.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error('no end of central directory');
  const entries = archive.readUInt16LE(end + 10);
  const directorySize = archive.readUInt32LE(end + 12);
  let at = archive.readUInt32LE(end + 16);
  if (at + directorySize !== end) throw new Error('the central directory is not where it says');
  const files = new Map<string, UnzippedFile>();
  for (let index = 0; index < entries; index += 1) {
    if (archive.readUInt32LE(at) !== 0x02014b50) throw new Error('bad central directory header');
    const flags = archive.readUInt16LE(at + 8);
    const method = archive.readUInt16LE(at + 10);
    const crc = archive.readUInt32LE(at + 16);
    const compressedSize = archive.readUInt32LE(at + 20);
    const size = archive.readUInt32LE(at + 24);
    const nameLength = archive.readUInt16LE(at + 28);
    const extraLength = archive.readUInt16LE(at + 30);
    const commentLength = archive.readUInt16LE(at + 32);
    const local = archive.readUInt32LE(at + 42);
    const name = archive.subarray(at + 46, at + 46 + nameLength).toString('utf8');
    at += 46 + nameLength + extraLength + commentLength;

    if (archive.readUInt32LE(local) !== 0x04034b50) throw new Error(`bad local header: ${name}`);
    const localName = archive.subarray(local + 30, local + 30 + archive.readUInt16LE(local + 26));
    if (localName.toString('utf8') !== name) throw new Error(`the two headers disagree: ${name}`);
    const start = local + 30 + localName.length + archive.readUInt16LE(local + 28);
    const body = archive.subarray(start, start + compressedSize);
    const data = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    if (method !== 0 && method !== 8) throw new Error(`unknown method ${method}: ${name}`);
    if (data.length !== size) throw new Error(`wrong size: ${name}`);
    if (crc32(data) !== crc) throw new Error(`wrong CRC-32: ${name}`);
    if (files.has(name)) throw new Error(`twice in the ZIP: ${name}`);
    files.set(name, { data, flags, method });
  }
  return files;
}
