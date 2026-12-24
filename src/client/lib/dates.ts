// Dates as the reader writes them. Shared by the app and the legal pages (SPEC-privacy §8.1).

/**
 * A YYYY-MM-DD day as the reader writes dates, without shifting it by their time zone. In a table,
 * where a month's whole name takes too much room, it's `medium`.
 */
export function formatDay(
  day: string,
  locale: string,
  dateStyle: 'long' | 'medium' = 'long',
): string {
  const [year, month, date] = day.split('-').map(Number);
  if (year === undefined || month === undefined || date === undefined) return day;
  const at = new Date(Date.UTC(year, month - 1, date));
  // A month or day out of range rolls over (2027-13-45 would be a day in 2028): not a day.
  if (Number.isNaN(at.getTime()) || at.getUTCMonth() !== month - 1 || at.getUTCDate() !== date) {
    return day;
  }
  return new Intl.DateTimeFormat(locale, { dateStyle, timeZone: 'UTC' }).format(at);
}
