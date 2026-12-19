// The scroll timeline (SPEC-website §3.2): one stop per place in the building, measured in screen
// heights. `travel` is the share of a stop's span spent moving in from the stop before; the rest is
// the dwell, where the camera holds and the copy is fully readable.

export const stopIds = [
  'lobby',
  'lift',
  'dashboard',
  'tasks',
  'customers',
  'invoices',
  'expenses',
  'calendar',
  'staff',
  'rules',
  'languages',
  'security',
  'close',
] as const;

export type StopId = (typeof stopIds)[number];

export interface Stop {
  readonly id: StopId;
  /** How long the stop lasts, in screen heights. */
  readonly span: number;
  /** The share of the span spent travelling in. */
  readonly travel: number;
  /** A stretch with no text: the ride up the facade. */
  readonly silent?: boolean;
}

export const stops: readonly Stop[] = [
  { id: 'lobby', span: 0.75, travel: 0 },
  { id: 'lift', span: 1.9, travel: 1, silent: true },
  { id: 'dashboard', span: 1.2, travel: 0.5 },
  { id: 'tasks', span: 1.05, travel: 0.45 },
  { id: 'customers', span: 1.05, travel: 0.45 },
  { id: 'invoices', span: 1.2, travel: 0.4 },
  { id: 'expenses', span: 1.05, travel: 0.45 },
  { id: 'calendar', span: 1.05, travel: 0.45 },
  { id: 'staff', span: 1.0, travel: 0.45 },
  { id: 'rules', span: 2.6, travel: 0.3 }, // the peak gets the most room
  { id: 'languages', span: 1.1, travel: 0.45 },
  { id: 'security', span: 1.2, travel: 0.5 },
  { id: 'close', span: 1.4, travel: 0.5 },
];

export interface Range extends Stop {
  readonly index: number;
  readonly start: number;
  /** Where the travel ends and the dwell begins. */
  readonly travelEnd: number;
  readonly end: number;
}

export function ranges(list: readonly Stop[] = stops): Range[] {
  let start = 0;
  return list.map((stop, index) => {
    const range = {
      ...stop,
      index,
      start,
      travelEnd: start + stop.span * stop.travel,
      end: start + stop.span,
    };
    start += stop.span;
    return range;
  });
}

/** The whole walk, in screen heights. */
export const totalLength = stops.reduce((sum, stop) => sum + stop.span, 0);

export const clamp = (value: number, low = 0, high = 1): number =>
  Math.min(high, Math.max(low, value));

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

const smootherstep = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

export interface Leg {
  /** The index of the stop the camera comes from. */
  readonly from: number;
  /** The index of the stop it's going to. The same as `from` while it holds. */
  readonly to: number;
  /** How far along the leg it is, eased, from 0 to 1. */
  readonly t: number;
}

/** Where the camera is at scroll position `s`: travelling from one stop to the next, or holding at one. */
export function cameraLeg(s: number, list: readonly Range[]): Leg {
  for (const range of list) {
    if (s < range.end || range.index === list.length - 1) {
      if (range.index > 0 && s < range.travelEnd) {
        const t = clamp((s - range.start) / (range.travelEnd - range.start));
        return { from: range.index - 1, to: range.index, t: smootherstep(t) };
      }
      return { from: range.index, to: range.index, t: 0 };
    }
  }
  return { from: 0, to: 0, t: 0 };
}

/** A stop's copy fades in at the end of the travel, holds, then leaves at the start of the next stop. */
export function copyState(
  s: number,
  range: Range,
  isLast: boolean,
): { opacity: number; shift: number } {
  const travelLength = range.travelEnd - range.start;
  const fadeIn = Math.min(0.32, travelLength * 0.7);
  const up = fadeIn === 0 ? 1 : smoothstep(range.travelEnd - fadeIn, range.travelEnd, s);
  const down = isLast ? 1 : 1 - smoothstep(range.end, range.end + 0.22, s);
  return { opacity: up * down, shift: (1 - up) * 3 - (1 - down) * 3 };
}

/** The scroll position where a stop's dwell begins, which a link to the stop scrolls to. */
export function arrivalOf(range: Range): number {
  return range.travelEnd + (range.end - range.travelEnd) * 0.12;
}

/** The stop the visitor is at: the last one whose travel has (nearly) ended. Silent stops don't count. */
export function currentStop(s: number, list: readonly Range[]): StopId {
  let id: StopId = 'lobby';
  for (const range of list) {
    if (s >= range.travelEnd - 0.05 && !range.silent) id = range.id;
  }
  return id;
}

/**
 * The calm version's stop: the last section whose top has passed the reading line, or the last
 * section once the page can scroll no further. A short section scrolled to the top counts too.
 */
export function stopAtLine(
  sections: readonly { readonly id: StopId; readonly top: number }[],
  line: number,
  atEnd = false,
): StopId {
  let id: StopId = sections[0]?.id ?? 'lobby';
  for (const section of sections) {
    if (atEnd || section.top <= line) id = section.id;
  }
  return id;
}
