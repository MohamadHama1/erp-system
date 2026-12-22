// Calendar days as `YYYY-MM-DD`, with no time zone to shift them (T35). Written this way, two days
// compare as text.
import type { IsoDate } from './jurisdiction/types.ts';

const dayMs = 86_400_000;

const written = (time: number) => new Date(time).toISOString().slice(0, 10) as IsoDate;

export function addDays(day: IsoDate, days: number): IsoDate {
  return written(Date.parse(day) + days * dayMs);
}

/** The same day in another year; 29 February becomes 1 March where there is none. */
export function addYears(day: IsoDate, years: number): IsoDate {
  const date = new Date(day);
  return written(date.setUTCFullYear(date.getUTCFullYear() + years));
}

/** The day it is somewhere at a moment, such as today at a company in Stockholm. */
export function dayIn(timeZone: string, at: Date): IsoDate {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(at);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((one) => one.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}` as IsoDate;
}
