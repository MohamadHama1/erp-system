// pnpm geo:update <file>: turns DB-IP's free country CSV (dbip-country-lite-YYYY-MM.csv.gz, CC BY
// 4.0) into data/dbip-country-lite.bin.gz, the compact file src/server/security/geo.ts reads.
// Run once a quarter with a freshly downloaded file, then update the date, size and SHA-256 in
// data/README.md and the hash test, and open a pull request (SPEC-identity "T24: design").
// - IPv4 ranges are kept whole. IPv6 ranges are kept by their first 64 bits: a range that starts
//   inside a /64 begins at the next one, and one that fits inside a single /64 is left out.
// - Neighbouring ranges of the same country are merged, and gaps become ZZ (unknown).
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip, gzipSync } from 'node:zlib';
import {
  countryDataFile,
  countryLookupFrom,
  geoMagic,
  ipv4Number,
  ipv6Number,
  unknownCountry,
} from '../src/server/security/geo.ts';

interface Range<T> {
  start: T;
  country: string;
}

/** Adds a range that starts at `start`, merging it into the last one when the country is the same. */
function add<T>(ranges: Range<T>[], start: T, country: string): void {
  if (ranges.at(-1)?.country !== country) ranges.push({ start, country });
}

async function main(): Promise<void> {
  const input = process.argv[2];
  if (input === undefined)
    throw new Error('Usage: pnpm geo:update <dbip-country-lite-YYYY-MM.csv.gz>');
  const raw = createReadStream(input);
  const lines = createInterface({ input: input.endsWith('.gz') ? raw.pipe(createGunzip()) : raw });

  const v4: Range<number>[] = [];
  const v6: Range<bigint>[] = [];
  let nextV4 = 0;
  let nextV6 = 0n;
  let read = 0;
  for await (const line of lines) {
    if (line.trim() === '') continue;
    const [first = '', last = '', country = ''] = line.split(',');
    if (!/^[A-Z]{2}$/.test(country)) throw new Error(`Line ${read + 1}: no country in "${line}"`);
    read += 1;
    const v4Start = ipv4Number(first);
    if (v4Start !== undefined) {
      const v4End = ipv4Number(last);
      if (v4End === undefined || v4Start < nextV4) throw new Error(`Line ${read}: out of order`);
      if (v4Start > nextV4) add(v4, nextV4, unknownCountry);
      add(v4, v4Start, country);
      nextV4 = v4End + 1;
      continue;
    }
    const v6Start = ipv6Number(first);
    const v6End = ipv6Number(last);
    if (v6Start === undefined || v6End === undefined) throw new Error(`Line ${read}: "${line}"`);
    const prefix = (v6Start + (1n << 64n) - 1n) >> 64n; // the first /64 it covers whole
    const lastPrefix = v6End >> 64n;
    // The /64 it ends in counts only if it's covered to its end.
    const endPrefix =
      (v6End & ((1n << 64n) - 1n)) === (1n << 64n) - 1n ? lastPrefix : lastPrefix - 1n;
    if (prefix > endPrefix) continue;
    if (prefix < nextV6) throw new Error(`Line ${read}: out of order`);
    if (prefix > nextV6) add(v6, nextV6, unknownCountry);
    add(v6, prefix, country);
    nextV6 = endPrefix + 1n;
  }

  const countries = [...new Set([...v4, ...v6].map((range) => range.country))].sort();
  if (countries.length > 255) throw new Error('More than 255 countries: the format needs a change');
  const indexOf = new Map(countries.map((code, index) => [code, index]));
  const size = geoMagic.length + 2 + countries.length * 2 + 4 + v4.length * 5 + 4 + v6.length * 9;
  const out = Buffer.alloc(size);
  let at = out.write(geoMagic, 0, 'latin1');
  at = out.writeUInt16BE(countries.length, at);
  for (const code of countries) at += out.write(code, at, 'latin1');
  at = out.writeUInt32BE(v4.length, at);
  for (const range of v4) at = out.writeUInt32BE(range.start, at);
  for (const range of v4) at = out.writeUInt8(indexOf.get(range.country) ?? 0, at);
  at = out.writeUInt32BE(v6.length, at);
  for (const range of v6) at = out.writeBigUInt64BE(range.start, at);
  for (const range of v6) at = out.writeUInt8(indexOf.get(range.country) ?? 0, at);

  const gzipped = gzipSync(out, { level: 9 });
  countryLookupFrom(gzipped); // reads back, or throws
  const target = process.argv[3] ?? countryDataFile;
  writeFileSync(target, gzipped);
  const written = readFileSync(target);
  console.log(
    [
      `Read ${read} ranges.`,
      `Wrote ${target}: ${v4.length} IPv4 and ${v6.length} IPv6 ranges, ${countries.length} countries.`,
      `Size: ${written.length} bytes. SHA-256: ${createHash('sha256').update(written).digest('hex')}`,
    ].join('\n'),
  );
}

await main();
