/** Text that reads from left to right, kept in one piece inside a sentence that may run the other way. */
export const apart = (text: string): string => `\u2066${text}\u2069`;

/** A name or a title that people wrote: it reads the way it's written, whichever way the sentence runs. */
export const asWritten = (text: string): string => `\u2068${text}\u2069`;

/** Which way a text runs, by its first letter, as `dir="auto"` finds it for a whole element. */
export function directionOf(text: string): 'ltr' | 'rtl' {
  const letter = /\p{L}/u.exec(text)?.[0] ?? '';
  return /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(letter) ? 'rtl' : 'ltr';
}
