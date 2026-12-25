/** Text that reads from left to right, kept in one piece inside a sentence that may run the other way. */
export const apart = (text: string): string => `\u2066${text}\u2069`;

/** A name or a title that people wrote: it reads the way it's written, whichever way the sentence runs. */
export const asWritten = (text: string): string => `\u2068${text}\u2069`;
