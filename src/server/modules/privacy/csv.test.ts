import { describe, expect, it } from 'vitest';
import { csvCell, toCsv } from './csv.ts';

describe('CSV cells', () => {
  it('quotes commas, quotes and line breaks as RFC 4180 says', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('Lund, Skåne')).toBe('"Lund, Skåne"');
    expect(csvCell('the "best"')).toBe('"the ""best"""');
    expect(csvCell('two\nlines')).toBe('"two\nlines"');
    expect(csvCell('two\r\nlines')).toBe('"two\r\nlines"');
  });

  it('defuses everything a spreadsheet would read as a formula (CSV injection)', () => {
    expect(csvCell('=HYPERLINK("https://evil.example","x")')).toBe(
      '"\'=HYPERLINK(""https://evil.example"",""x"")"',
    );
    expect(csvCell('+46 8 123 456')).toBe("'+46 8 123 456");
    expect(csvCell('-2+3')).toBe("'-2+3");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell('\tcmd')).toBe("'\tcmd");
    // A carriage return also needs quotes, so it's defused and then quoted.
    expect(csvCell('\r=1')).toBe('"\'\r=1"');
    // Only the start counts.
    expect(csvCell('a=b')).toBe('a=b');
  });

  it('writes our own numbers, booleans, dates and empty values as they are', () => {
    expect(csvCell(-12.5)).toBe('-12.5');
    expect(csvCell(true)).toBe('true');
    expect(csvCell(new Date('2026-12-21T10:00:00.000Z'))).toBe('2026-12-21T10:00:00.000Z');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });
});

describe('CSV files', () => {
  it('starts with a byte-order mark and ends every row with CRLF', () => {
    const file = toCsv(
      ['name', 'city'],
      [
        ['Åsa Öberg', 'Malmö'],
        ['ليلى', 'Köln'],
      ],
    );
    expect([...file.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(file.toString('utf8')).toBe('\uFEFFname,city\r\nÅsa Öberg,Malmö\r\nليلى,Köln\r\n');
  });

  it('refuses a row that doesn’t match the header', () => {
    expect(() => toCsv(['a', 'b'], [['only one']])).toThrow(/1 cells, the header 2/);
  });
});
