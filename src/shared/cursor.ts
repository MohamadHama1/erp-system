// Where a list's next page starts: the last line's time in ms, a dot, and its ID, as
// `?before=<cursor>`. Shared by the browser and the server for the lists that load older lines as
// they're asked for: the security log, notifications and customer notes.
import { z } from 'zod';

export const pageCursor = z.string().regex(/^\d{1,15}\.[0-9a-f-]{36}$/);

/** The cursor of a page that ended with this line. `at` is ISO 8601. */
export function cursorOf(last: { at: string; id: string }): string {
  return `${Date.parse(last.at)}.${last.id}`;
}

/** The time and ID in a cursor. The schema has already checked its shape. */
export function parseCursor(value: string): { at: Date; id: string } {
  const dot = value.indexOf('.');
  return { at: new Date(Number(value.slice(0, dot))), id: value.slice(dot + 1) };
}
