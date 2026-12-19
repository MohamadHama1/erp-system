// The scroll timeline (SPEC-website §3.2, §10.4): the spans, the camera's legs, the copy's fades and
// where each stop is reached.
import { describe, expect, it } from 'vitest';
import {
  arrivalOf,
  cameraLeg,
  copyState,
  currentStop,
  ranges,
  stopAtLine,
  stopIds,
  stops,
  totalLength,
} from './timeline.ts';

const list = ranges();
const byId = Object.fromEntries(list.map((range) => [range.id, range]));
const range = (id: string) => {
  const found = byId[id];
  if (!found) throw new Error(`no stop ${id}`);
  return found;
};

describe('the stops', () => {
  it('run in the story order, once each', () => {
    expect(stops.map((stop) => stop.id)).toEqual(stopIds);
  });

  it('last 16.55 screen heights in all', () => {
    expect(totalLength).toBeCloseTo(16.55, 10);
    expect(list.at(-1)?.end).toBeCloseTo(16.55, 10);
  });

  it('give the peak the longest stay', () => {
    const longest = [...stops].sort((a, b) => b.span - a.span)[0];
    expect(longest?.id).toBe('rules');
  });

  it('keep the lift ride as the only silent stretch, right after the lobby', () => {
    expect(stops.filter((stop) => stop.silent).map((stop) => stop.id)).toEqual(['lift']);
  });

  it('follow on without gaps', () => {
    for (const [i, r] of list.entries()) {
      expect(r.start).toBeCloseTo(i === 0 ? 0 : (list[i - 1]?.end ?? NaN), 10);
      expect(r.travelEnd).toBeGreaterThanOrEqual(r.start);
      expect(r.travelEnd).toBeLessThanOrEqual(r.end);
    }
  });
});

describe('the camera', () => {
  it('holds at the lobby at the very top', () => {
    expect(cameraLeg(0, list)).toEqual({ from: 0, to: 0, t: 0 });
  });

  it('travels from the stop before during a stop’s travel', () => {
    const invoices = range('invoices');
    const middle = (invoices.start + invoices.travelEnd) / 2;
    const leg = cameraLeg(middle, list);
    expect(leg.from).toBe(invoices.index - 1);
    expect(leg.to).toBe(invoices.index);
    expect(leg.t).toBeCloseTo(0.5, 10);
  });

  it('moves forward only, and smoothly, through a travel', () => {
    const rules = range('rules');
    let last = -1;
    for (let s = rules.start; s < rules.travelEnd; s += 0.01) {
      const { t } = cameraLeg(s, list);
      expect(t).toBeGreaterThanOrEqual(last);
      expect(t).toBeLessThanOrEqual(1);
      last = t;
    }
  });

  it('holds during each dwell', () => {
    for (const r of list) {
      if (r.end - r.travelEnd < 1e-9) continue;
      expect(cameraLeg((r.travelEnd + r.end) / 2, list)).toEqual({
        from: r.index,
        to: r.index,
        t: 0,
      });
    }
  });

  it('stays at the close past the end', () => {
    const last = list.length - 1;
    expect(cameraLeg(totalLength + 5, list)).toEqual({ from: last, to: last, t: 0 });
  });
});

describe('the copy', () => {
  it('is fully shown on arrival at every stop', () => {
    for (const r of list) {
      if (r.silent) continue;
      expect(copyState(arrivalOf(r), r, r.index === list.length - 1).opacity).toBeCloseTo(1, 5);
    }
  });

  it('is hidden while the camera is still far off, and after it has left', () => {
    const customers = range('customers');
    expect(copyState(customers.start, customers, false).opacity).toBe(0);
    expect(copyState(customers.end + 0.3, customers, false).opacity).toBe(0);
  });

  it('never fades out at the close', () => {
    const close = range('close');
    expect(copyState(totalLength + 3, close, true).opacity).toBe(1);
  });

  it('shows the hero at the top of the page', () => {
    expect(copyState(0, range('lobby'), false).opacity).toBe(1);
  });
});

describe('the current stop', () => {
  it('is the lobby at the top, and through the silent ride', () => {
    expect(currentStop(0, list)).toBe('lobby');
    expect(currentStop(range('lift').travelEnd, list)).toBe('lobby');
  });

  it('is each stop from its arrival', () => {
    for (const r of list) {
      if (r.silent) continue;
      expect(currentStop(arrivalOf(r), list)).toBe(r.id);
    }
  });

  it('places every arrival inside its dwell', () => {
    for (const r of list) {
      expect(arrivalOf(r)).toBeGreaterThanOrEqual(r.travelEnd);
      expect(arrivalOf(r)).toBeLessThanOrEqual(r.end);
    }
  });
});

describe("the calm version's stop", () => {
  // Section tops as the page draws them: a short Languages section scrolled to the top.
  const sections = [
    { id: 'rules', top: -620 },
    { id: 'languages', top: 84 },
    { id: 'security', top: 495 },
    { id: 'close', top: 1052 },
  ] as const;

  it('is the last section whose top has passed the reading line', () => {
    expect(stopAtLine(sections, 450)).toBe('languages');
    expect(stopAtLine(sections, 500)).toBe('security');
  });

  it('counts a top exactly on the line', () => {
    expect(stopAtLine(sections, 495)).toBe('security');
  });

  it('is the first section before any has reached the line', () => {
    expect(stopAtLine([{ id: 'lobby', top: 600 }], 450)).toBe('lobby');
  });

  it('is the last section once the page can scroll no further', () => {
    expect(stopAtLine(sections, 450, true)).toBe('close');
  });
});
