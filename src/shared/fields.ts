// The text fields the forms share (INP-1), for the browser and the server alike: the company
// profile's (T27) and the customers' (T32).
import { z } from 'zod';
import type { Validator } from './jurisdiction/types.ts';

/** Unicode's control characters (Cc), such as line breaks and NUL. */
const controlCharacter = /\p{Cc}/u;
/** One line of plain text. */
export const plain = (value: string) => !controlCharacter.test(value);

/** Accents are stored one way (NFC), however they were typed, so the same name is the same text. */
const text = () => z.string().normalize('NFC').trim();

export const requiredText = (max: number) => text().min(1).max(max).refine(plain);

/** Control characters that don't belong in a text of several lines: all but line breaks and tabs. */
const controlInLines = /[^\P{Cc}\n\t]/u;

/** A text of several lines, such as a note (T33). Every line break is stored as `\n`. */
export const requiredLines = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(/\r\n?/g, '\n'))
    .pipe(
      text()
        .min(1)
        .max(max)
        .refine((value) => !controlInLines.test(value)),
    );

/** An optional text: an empty one is stored as nothing. */
export const optionalText = (max: number) =>
  text()
    .max(max)
    .refine(plain)
    .nullable()
    .transform((value) => (value === '' ? null : value));

export const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .nullable()
  .transform((value) => (value === '' || value === null ? null : value.toLowerCase()))
  .pipe(z.email().nullable());

/**
 * A number checked by one of `jurisdiction`'s validators and saved in its standard form. An empty
 * one is nothing. A refusal's message is the validator's reason code, never the input.
 */
export function checked(validator: Validator) {
  return z
    .string()
    .max(64)
    .nullable()
    .transform((value, context) => {
      if (value === null || value.trim() === '') return null;
      const result = validator(value);
      if (result.ok) return result.normalized;
      context.issues.push({ code: 'custom', message: result.reason, input: '' });
      return z.NEVER;
    });
}
