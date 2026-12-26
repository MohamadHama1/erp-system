// INP-5 and SPEC-finance §7: a PDF by its start, its end and its size, and never opened.
import { describe, expect, it } from 'vitest';
import { makePdf } from '../../../tests/fixtures/pdfs.ts';
import { pdfProblem } from './pdf.ts';

const max = 5 * 1024 * 1024;
const problem = (bytes: Buffer) => pdfProblem(bytes, max);

describe('a PDF', () => {
  it('is accepted, whatever program ended it how', () => {
    expect(problem(makePdf())).toBeUndefined();
    expect(problem(makePdf({ version: '2.0' }))).toBeUndefined();
    for (const ending of ['', '\n', '\r\n', '\n\0\0\0', '\n\n  \t\n']) {
      expect(problem(makePdf({ ending })), JSON.stringify(ending)).toBeUndefined();
    }
  });

  it('is refused with a script or another file after its end', () => {
    for (const ending of [
      '\n<script>alert(1)</script>',
      '<?php system($_GET[1]); ?>',
      '\nPK\x03\x04',
    ]) {
      expect(problem(makePdf({ ending })), ending).toBe('structure');
    }
  });

  it('is refused cut short, or padded so far that its end is out of sight', () => {
    const pdf = makePdf();
    expect(problem(pdf.subarray(0, pdf.length - 12))).toBe('structure');
    expect(problem(makePdf({ ending: '\0'.repeat(2000) }))).toBe('structure');
  });

  it('is refused when anything comes before its header', () => {
    const page = Buffer.from('<!doctype html><script>alert(1)</script>');
    expect(problem(Buffer.concat([page, makePdf()]))).toBe('type');
    expect(problem(Buffer.concat([Buffer.from('\n'), makePdf()]))).toBe('type');
  });

  it('is refused when it only says so in its name', () => {
    for (const bytes of [
      Buffer.from('MZ\x90\0\x03\0\0\0'),
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      Buffer.from('%PDF'),
      Buffer.from('%PDF-9.9\n%%EOF'),
      Buffer.alloc(0),
    ]) {
      expect(problem(bytes)).toBe('type');
    }
  });

  it('is accepted at exactly the most it may have, and refused one byte over', () => {
    const pdf = makePdf();
    expect(pdfProblem(pdf, pdf.length)).toBeUndefined();
    expect(pdfProblem(pdf, pdf.length - 1)).toBe('size');
  });
});
