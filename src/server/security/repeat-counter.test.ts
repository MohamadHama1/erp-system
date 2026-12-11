// The in-memory counters behind repeated-input events and the flood guard (LOG-1, T24).
import { describe, expect, it } from 'vitest';
import { createRepeatCounter } from './repeat-counter.ts';
import { createFloodGuard } from './security-log.ts';

describe('createRepeatCounter', () => {
  it('counts hits per key within the window, then starts again', () => {
    const counter = createRepeatCounter(1_000);
    expect([counter.hit('a', 0), counter.hit('a', 500), counter.hit('b', 600)]).toEqual([1, 2, 1]);
    expect(counter.hit('a', 999)).toBe(3);
    expect(counter.hit('a', 1_000)).toBe(1);
  });

  it('stays within its memory cap, forgetting old keys rather than growing', () => {
    const counter = createRepeatCounter(1_000, 3);
    for (const key of ['a', 'b', 'c']) counter.hit(key, 0);
    expect(counter.hit('a', 1)).toBe(2);
    expect(counter.hit('d', 1)).toBe(1); // over the cap: everything starts again
    expect(counter.hit('a', 2)).toBe(1);
  });
});

describe('createFloodGuard', () => {
  it('lets a key through once a minute', () => {
    const first = createFloodGuard();
    const at = (ms: number) => new Date(Date.UTC(2026, 11, 11, 12, 0, 0) + ms);
    expect(first('csrf|1.2.3.4|', at(0))).toBe(true);
    expect(first('csrf|1.2.3.4|', at(59_000))).toBe(false);
    expect(first('csrf|5.6.7.8|', at(59_000))).toBe(true);
    expect(first('csrf|1.2.3.4|', at(60_000))).toBe(true);
  });
});
