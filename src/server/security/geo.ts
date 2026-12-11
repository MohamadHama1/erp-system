// The country of an IP address (SPEC-identity "T24: design", part 3), for the Owner's new-country
// alert. From DB-IP's free country data (CC BY 4.0, data/README.md), committed as a compact file
// and read once into memory: no network calls, and the address never leaves the server.
// - IPv4: every range, by its first address. IPv6: ranges by their first 64 bits, which is how
//   networks hand addresses out.
// - Private, reserved and unknown addresses are `ZZ` in the data, and have no country here.
//
// The file (scripts/geo-update.ts writes it), gzipped, big-endian:
//   "ERPGEO1\n" · countries: u16 count, 2 ASCII letters each · IPv4: u32 count, u32 starts, u8
//   country indexes · IPv6: u32 count, u64 starts, u8 country indexes
// Each range runs from its start to the next one's; the starts cover the whole address space.
import { readFileSync } from 'node:fs';
import { isIPv4, isIPv6 } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

export const countryDataFile = fileURLToPath(
  new URL('../../../data/dbip-country-lite.bin.gz', import.meta.url),
);

export const geoMagic = 'ERPGEO1\n';
export const unknownCountry = 'ZZ';

/** A country code for an IP address, or undefined for private and unknown ones. */
export type CountryLookup = (ip: string) => string | undefined;

/** An IPv4 address as a number, or undefined if it isn't one. */
export function ipv4Number(ip: string): number | undefined {
  if (!isIPv4(ip)) return undefined;
  return ip.split('.').reduce((value, part) => value * 256 + Number(part), 0);
}

/** An IPv6 address as a 128-bit number, or undefined if it isn't one. */
export function ipv6Number(ip: string): bigint | undefined {
  const address = ip.split('%', 1)[0] ?? '';
  if (!isIPv6(address)) return undefined;
  let text = address;
  // A dotted IPv4 tail, as in ::ffff:192.0.2.1, is two more groups.
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (dotted?.[1] !== undefined) {
    const v4 = ipv4Number(dotted[1]) ?? 0;
    text = `${text.slice(0, dotted.index)}${(v4 >>> 16).toString(16)}:${(v4 & 0xffff).toString(16)}`;
  }
  const [head = '', tail] = text.split('::');
  const headGroups = head === '' ? [] : head.split(':');
  const tailGroups = tail === undefined || tail === '' ? [] : tail.split(':');
  const missing = 8 - headGroups.length - tailGroups.length;
  const groups = [
    ...headGroups,
    ...Array<string>(tail === undefined ? 0 : missing).fill('0'),
    ...tailGroups,
  ];
  return groups.reduce((value, group) => (value << 16n) | BigInt(Number.parseInt(group, 16)), 0n);
}

/** The last index whose start is at or below `value`. */
function rangeOf<T extends number | bigint>(starts: ArrayLike<T>, value: T): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((starts[middle] as T) <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** Reads the compact file into a lookup. Throws if it's missing or not in this format. */
export function countryLookupFrom(gzipped: Buffer): CountryLookup {
  const data = gunzipSync(gzipped);
  if (data.subarray(0, geoMagic.length).toString('latin1') !== geoMagic) {
    throw new Error('The country data file is not in the ERPGEO1 format (data/README.md)');
  }
  let at = geoMagic.length;
  const countryCount = data.readUInt16BE(at);
  at += 2;
  const countries: string[] = [];
  for (let i = 0; i < countryCount; i += 1) {
    countries.push(data.subarray(at, at + 2).toString('latin1'));
    at += 2;
  }
  const v4Count = data.readUInt32BE(at);
  at += 4;
  const v4Starts = new Uint32Array(v4Count);
  for (let i = 0; i < v4Count; i += 1, at += 4) v4Starts[i] = data.readUInt32BE(at);
  const v4Countries = data.subarray(at, at + v4Count);
  at += v4Count;
  const v6Count = data.readUInt32BE(at);
  at += 4;
  const v6Starts = new BigUint64Array(v6Count);
  for (let i = 0; i < v6Count; i += 1, at += 8) v6Starts[i] = data.readBigUInt64BE(at);
  const v6Countries = data.subarray(at, at + v6Count);
  if (at + v6Count !== data.length || v4Count === 0 || v6Count === 0) {
    throw new Error('The country data file is cut short or too long (data/README.md)');
  }

  const known = (index: number | undefined) => {
    const code = index === undefined ? undefined : countries[index];
    return code === undefined || code === unknownCountry ? undefined : code;
  };
  return (ip) => {
    const v4 = ipv4Number(ip);
    if (v4 !== undefined) return known(v4Countries[rangeOf(v4Starts, v4)]);
    const v6 = ipv6Number(ip);
    if (v6 === undefined) return undefined;
    // An IPv4 address written as IPv6 (::ffff:a.b.c.d) is looked up as IPv4.
    if (v6 >> 32n === 0xffffn)
      return known(v4Countries[rangeOf(v4Starts, Number(v6 & 0xffffffffn))]);
    return known(v6Countries[rangeOf(v6Starts, v6 >> 64n)]);
  };
}

let loaded: CountryLookup | undefined;

/** The committed data, read once. A missing or broken file stops the app at startup. */
export function loadCountryLookup(): CountryLookup {
  loaded ??= countryLookupFrom(readFileSync(countryDataFile));
  return loaded;
}
