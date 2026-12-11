// The country of an IP address (T24): the committed DB-IP data, read from its compact file.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import {
  countryDataFile,
  countryLookupFrom,
  geoMagic,
  ipv4Number,
  ipv6Number,
  loadCountryLookup,
} from './geo.ts';

/** A compact file by hand: the countries, then IPv4 starts and countries, then IPv6. */
function compact(
  countries: string[],
  v4: [number, number][],
  v6: [bigint, number][],
  extra = Buffer.alloc(0),
): Buffer {
  const parts = [Buffer.from(geoMagic, 'latin1')];
  const u16 = Buffer.alloc(2);
  u16.writeUInt16BE(countries.length);
  parts.push(u16, Buffer.from(countries.join(''), 'latin1'));
  const v4Head = Buffer.alloc(4);
  v4Head.writeUInt32BE(v4.length);
  parts.push(v4Head);
  for (const [start] of v4) {
    const b = Buffer.alloc(4);
    b.writeUInt32BE(start);
    parts.push(b);
  }
  parts.push(Buffer.from(v4.map(([, country]) => country)));
  const v6Head = Buffer.alloc(4);
  v6Head.writeUInt32BE(v6.length);
  parts.push(v6Head);
  for (const [start] of v6) {
    const b = Buffer.alloc(8);
    b.writeBigUInt64BE(start);
    parts.push(b);
  }
  parts.push(Buffer.from(v6.map(([, country]) => country)), extra);
  return gzipSync(Buffer.concat(parts));
}

describe('the committed country data', () => {
  it('is the reviewed copy: its SHA-256 is the one in data/README.md', () => {
    const digest = createHash('sha256').update(readFileSync(countryDataFile)).digest('hex');
    expect(digest).toBe('4ad8731976ba49b6b6171cc84fa46148eb4be7334410d5d374d2d292ea633085');
  });

  it('knows public addresses, IPv4 and IPv6, by the ranges in DB-IP', () => {
    const countryOf = loadCountryLookup();
    // From the CSV: 1.0.1.0-1.0.3.255 CN, 1.0.4.0-1.0.7.255 AU, 2000::/16 CH.
    expect(countryOf('1.0.1.0')).toBe('CN');
    expect(countryOf('1.0.3.255')).toBe('CN');
    expect(countryOf('1.0.4.0')).toBe('AU');
    expect(countryOf('2000:1234::5')).toBe('CH');
    expect(countryOf('::ffff:1.0.1.5')).toBe('CN');
  });

  it('gives no country for private, reserved or malformed addresses', () => {
    const countryOf = loadCountryLookup();
    for (const ip of [
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '127.0.0.1',
      '0.0.0.0',
      '::1',
      'fe80::1%eth0',
      'fd00::1',
      'not an address',
      '',
      '1.2.3',
      '999.1.1.1',
    ]) {
      expect(countryOf(ip), ip).toBeUndefined();
    }
  });
});

describe('countryLookupFrom', () => {
  const lookup = countryLookupFrom(
    compact(
      ['SE', 'DE', 'ZZ'],
      [
        [0, 2],
        [ipv4Number('5.0.0.0') ?? 0, 0],
        [ipv4Number('6.0.0.0') ?? 0, 1],
        [ipv4Number('7.0.0.0') ?? 0, 2],
      ],
      [
        [0n, 2],
        [0x2a00_0000_0000_0000n, 1],
        [0x2a00_0000_0000_0001n, 0],
        [0x2a00_0000_0000_0002n, 2],
      ],
    ),
  );

  it('finds the range an address falls in, up to the next range', () => {
    expect(lookup('4.255.255.255')).toBeUndefined();
    expect(lookup('5.0.0.0')).toBe('SE');
    expect(lookup('5.255.255.255')).toBe('SE');
    expect(lookup('6.0.0.0')).toBe('DE');
    expect(lookup('255.255.255.255')).toBeUndefined();
  });

  it('looks IPv6 up by its first 64 bits', () => {
    expect(lookup('2a00::')).toBe('DE');
    expect(lookup('2a00::ffff:ffff:ffff:ffff')).toBe('DE');
    expect(lookup('2a00:0:0:1::7')).toBe('SE');
    expect(lookup('2a00:0:0:2::')).toBeUndefined();
    expect(lookup('29ff:ffff:ffff:ffff::')).toBeUndefined();
  });

  it('refuses a file in another format, or cut short, or too long', () => {
    expect(() => countryLookupFrom(gzipSync(Buffer.from('id,country\n')))).toThrow(/ERPGEO1/);
    const good = compact(['SE'], [[0, 0]], [[0n, 0]]);
    expect(() => countryLookupFrom(good)).not.toThrow();
    expect(() => countryLookupFrom(compact(['SE'], [[0, 0]], [[0n, 0]], Buffer.from('x')))).toThrow(
      /cut short or too long/,
    );
    expect(() => countryLookupFrom(compact(['SE'], [[0, 0]], []))).toThrow(/cut short or too long/);
  });
});

describe('ipv4Number and ipv6Number', () => {
  it('read addresses as numbers', () => {
    expect(ipv4Number('0.0.0.0')).toBe(0);
    expect(ipv4Number('1.2.3.4')).toBe(0x01020304);
    expect(ipv4Number('255.255.255.255')).toBe(0xffffffff);
    expect(ipv4Number('1.2.3.4.5')).toBeUndefined();
    expect(ipv6Number('::')).toBe(0n);
    expect(ipv6Number('::1')).toBe(1n);
    expect(ipv6Number('1::')).toBe(1n << 112n);
    expect(ipv6Number('2001:db8::8:800:200c:417a')).toBe(0x20010db8000000000008_0800_200c_417an);
    expect(ipv6Number('::ffff:192.0.2.1')).toBe(0xffff_c000_0201n);
    expect(ipv6Number('fe80::1%eth0')).toBe((0xfe80n << 112n) | 1n);
    expect(ipv6Number('1.2.3.4')).toBeUndefined();
    expect(ipv6Number('1:2:3')).toBeUndefined();
  });
});
