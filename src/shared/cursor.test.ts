import { describe, expect, it } from 'vitest';
import { cursorOf, pageCursor, parseCursor } from './cursor.ts';

const id = '0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9';

describe('a page cursor', () => {
  it('holds the last line’s time and ID, to the millisecond', () => {
    const cursor = cursorOf({ at: '2026-12-22T09:30:15.123Z', id });
    expect(pageCursor.parse(cursor)).toBe(cursor);
    expect(parseCursor(cursor)).toEqual({ at: new Date('2026-12-22T09:30:15.123Z'), id });
  });

  it.each(['', id, `1.${id}'`, `-5.${id}`, `1e3.${id}`, `1234567890123456.${id}`, '1.x'])(
    'refuses %j',
    (value) => {
      expect(pageCursor.safeParse(value).success).toBe(false);
    },
  );
});
