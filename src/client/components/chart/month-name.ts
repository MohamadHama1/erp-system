// A month's name in the reader's language (T51).

/** `2026-12` as "December", "Dec", "D", or "December 2026" with `year`. */
export function monthName(
  month: string,
  locale: string,
  style: 'long' | 'short' | 'narrow' | 'year',
): string {
  return new Intl.DateTimeFormat(locale, {
    month: style === 'year' ? 'long' : style,
    ...(style === 'year' ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(new Date(`${month}-01T00:00:00Z`));
}
