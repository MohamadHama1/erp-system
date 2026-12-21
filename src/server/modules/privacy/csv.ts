// CSV for exports (SPEC-privacy §5.2): UTF-8 with a byte-order mark, so Excel reads å, ä, ö and
// Arabic; commas; CRLF line ends; quoted as RFC 4180 says. A cell that a spreadsheet would read as
// a formula gets a leading ' (CSV injection), so a customer named =HYPERLINK(…) can't run when the
// Owner opens the file.

/** What a cell can hold. Dates are written as ISO 8601 in UTC; empty values as empty cells. */
export type CsvValue = string | number | boolean | Date | null | undefined;

const byteOrderMark = '\uFEFF';
/** What a spreadsheet treats as the start of a formula: = + - @, a tab and a carriage return. */
const formulaStart = /^[=+\-@\t\r]/;
const needsQuotes = /[",\r\n]/;

/** One cell, defused and quoted where needed. */
export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  // Numbers and booleans are ours, never typed by a person, and a negative number isn't a formula.
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  let text = value instanceof Date ? value.toISOString() : value;
  if (formulaStart.test(text)) text = `'${text}`;
  return needsQuotes.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** A whole file: a header row, then one row per record, every row as long as the header. */
export function toCsv(header: readonly string[], rows: readonly (readonly CsvValue[])[]): Buffer {
  const lines = [header.map(csvCell).join(',')];
  for (const row of rows) {
    if (row.length !== header.length) {
      throw new Error(`a CSV row has ${row.length} cells, the header ${header.length}`);
    }
    lines.push(row.map(csvCell).join(','));
  }
  return Buffer.from(`${byteOrderMark}${lines.join('\r\n')}\r\n`, 'utf8');
}
