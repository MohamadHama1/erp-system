// Counting something per key in a fixed window, in memory: repeated rejected input from one IP
// (LOG-1), and from T24's alerts, refused sign-ins per IP and 5xx answers (LOG-3). Memory is
// bounded: past the cap it starts again, which can only delay a count, never invent one.

export interface RepeatCounter {
  /** Counts one hit for `key` at `at` (ms), and returns the hits in the key's current window. */
  hit(key: string, at: number): number;
}

export function createRepeatCounter(windowMs: number, maxKeys = 10_000): RepeatCounter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    hit(key, at) {
      const current = windows.get(key);
      if (current !== undefined && at - current.start < windowMs) {
        current.count += 1;
        return current.count;
      }
      if (current === undefined && windows.size >= maxKeys) windows.clear();
      windows.set(key, { start: at, count: 1 });
      return 1;
    },
  };
}
