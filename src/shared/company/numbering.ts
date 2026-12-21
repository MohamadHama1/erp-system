// Quote and invoice number patterns (SPEC-company §5). `{YYYY}` is the year a document is issued
// and `{0001}` the counter, as wide as its digits (3 to 6); everything else prints as it stands.
// `jurisdiction` holds each country's defaults; `sales` (T43) assigns the counter.
import { z } from 'zod';

export const maxPatternLength = 30;

/** Why a pattern was refused: a code, so the reason never repeats the input. */
export type PatternProblem = 'length' | 'characters' | 'counter' | 'year';

type Part =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'year' }
  | { readonly kind: 'counter'; readonly width: number };

const yearToken = '{YYYY}';
/** `{001}` to `{000001}`. */
const counterToken = /^\{(0{2,5}1)\}/;
const literal = /^[A-Za-z0-9\-/_.]+/;

/** Splits a pattern into its parts, or says what's wrong with it. */
export function parsePattern(
  pattern: string,
): { ok: true; parts: Part[] } | { ok: false; problem: PatternProblem } {
  if (pattern.length === 0 || pattern.length > maxPatternLength) {
    return { ok: false, problem: 'length' };
  }
  const parts: Part[] = [];
  let rest = pattern;
  while (rest.length > 0) {
    const text = literal.exec(rest)?.[0];
    const counter = counterToken.exec(rest)?.[1];
    if (text !== undefined) {
      parts.push({ kind: 'text', text });
      rest = rest.slice(text.length);
    } else if (rest.startsWith(yearToken)) {
      parts.push({ kind: 'year' });
      rest = rest.slice(yearToken.length);
    } else if (counter !== undefined) {
      parts.push({ kind: 'counter', width: counter.length });
      rest = rest.slice(counter.length + 2);
    } else {
      return { ok: false, problem: 'characters' };
    }
  }
  if (parts.filter((part) => part.kind === 'counter').length !== 1) {
    return { ok: false, problem: 'counter' };
  }
  if (parts.filter((part) => part.kind === 'year').length > 1)
    return { ok: false, problem: 'year' };
  return { ok: true, parts };
}

/**
 * The number a pattern makes for a year and a counter, like `F-2027-0001`. A counter wider than
 * its token prints in full: `{0001}` with 12345 is `12345`. Throws on a pattern that isn't valid,
 * which the schema below has already refused.
 */
export function formatNumber(pattern: string, at: { year: number; counter: number }): string {
  const parsed = parsePattern(pattern);
  if (!parsed.ok) throw new RangeError('Invalid number pattern.');
  return parsed.parts
    .map((part) => {
      if (part.kind === 'text') return part.text;
      if (part.kind === 'year') return String(at.year);
      return String(at.counter).padStart(part.width, '0');
    })
    .join('');
}

/** With `{YYYY}` in it, the counter starts again at 1 each year; without it, it never restarts. */
export function restartsEachYear(pattern: string): boolean {
  return pattern.includes(yearToken);
}

/** A pattern from a form: trimmed, then checked. The issue's message is the problem's code. */
export const numberingPattern = z
  .string()
  .max(200)
  .transform((value, context) => {
    const pattern = value.trim();
    const parsed = parsePattern(pattern);
    if (parsed.ok) return pattern;
    context.issues.push({ code: 'custom', message: parsed.problem, input: '' });
    return z.NEVER;
  });
