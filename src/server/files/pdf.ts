// The check for uploaded PDFs (SPEC-finance §7, INP-5, T50). A PDF is stored exactly as it came, which
// is what both countries' laws ask of a receipt that came as a file, and the server never opens one:
// it can hold scripts or attachments, and nothing free can find all of them for certain. So this only
// makes sure that it is one, with nothing in front of it and nothing after its end. What keeps people
// safe from the rest is that a PDF is only ever served as a download.
import type { FileProblem } from './images.ts';

/** `%PDF-1.7`: the header, at the very start. Readers accept it later on, and so do disguises. */
const header = /^%PDF-[12]\.\d/;
/** The end marker, with nothing after it but the line breaks and padding some programs add. */
const end = /%%EOF[\s\0]*$/;
/** How far from the end the marker may be. */
const endLength = 1024;

/** Why it isn't a PDF that can be stored, or undefined when it is. */
export function pdfProblem(bytes: Buffer, maxBytes: number): FileProblem | undefined {
  if (bytes.length > maxBytes) return 'size';
  if (!header.test(bytes.toString('latin1', 0, 8))) return 'type';
  const last = bytes.toString('latin1', Math.max(0, bytes.length - endLength));
  return end.test(last) ? undefined : 'structure';
}
