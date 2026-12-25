// Clock time at a company, to and from the moment it stands for (SPEC-calendar §5, T47).
// - A clock time is written `2027-03-28T09:00`, to the minute and without a zone. Written this way,
//   two of them compare as text.
// - `Intl` knows the zones and when their clocks change, so this needs no package. The server does
//   the converting: a browser with old time zone data can't shift an appointment.
const minuteMs = 60_000;
const dayMs = 86_400_000;

/** Making a formatter is slow and using one is quick, so there's one for each zone. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = formatters.get(timeZone);
  if (formatter === undefined) {
    formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** What the clock shows in `timeZone` at a moment. */
export function clockIn(timeZone: string, at: Date): string {
  const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const { type, value } of formatterFor(timeZone).formatToParts(at)) parts[type] = value;
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** A clock time read as if it were UTC, in milliseconds. */
const asUtc = (clock: string) => Date.parse(`${clock}:00.000Z`);

/**
 * The moment a clock in `timeZone` shows this time. Undefined for a time that doesn't exist: one the
 * clocks skip in spring, or no time at all, such as 30 February. A time that comes twice, in autumn,
 * is the first of the two.
 */
export function momentAt(timeZone: string, clock: string): Date | undefined {
  const utc = asUtc(clock);
  // Date.parse turns some impossible dates into the next real one.
  if (Number.isNaN(utc) || new Date(utc).toISOString().slice(0, 16) !== clock) return undefined;
  // How far the zone is ahead of UTC a day before and a day after: the two differ only when its
  // clocks change in between.
  const [before, after] = [utc - dayMs, utc + dayMs].map(
    (at) => asUtc(clockIn(timeZone, new Date(at))) - Math.floor(at / minuteMs) * minuteMs,
  ) as [number, number];
  // The larger one gives the earlier moment, which is the first of a time that comes twice.
  for (const ahead of [Math.max(before, after), Math.min(before, after)]) {
    const moment = new Date(utc - ahead);
    if (clockIn(timeZone, moment) === clock) return moment;
  }
  return undefined;
}
