// The world's measurements, in metres, and where things stand in it (SPEC-website §3.1).
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import type { StopId } from '../timeline.ts';

export const FLOOR_H = 3.6;
export const TOP_FLOOR = 42;
/** The office's floor, at the top of the tower. */
export const Y0 = TOP_FLOOR * FLOOR_H;
/** Half the tower's width. */
export const HALF = 22;
export const TOWER_H = Y0 + FLOOR_H + 1.6;
/** The camera's eye height in the office. */
export const EYE = 1.65;

/** Each country's light. The country switch regrades the whole world between these. */
export const grades = {
  SE: {
    zenith: '#07132e',
    horizon: '#2d4f7d',
    glow: '#a3c2e6',
    windows: '#ffe8c8',
    fog: '#1c3456',
  },
  DE: {
    zenith: '#0f0b1f',
    horizon: '#583849',
    glow: '#e7a06c',
    windows: '#ffca8e',
    fog: '#33243a',
  },
} as const satisfies Record<CountryCode, Record<string, string>>;

/** Where each country's landmark stands, across the water. */
export const landmarkAt = {
  SE: [150, 0, -500],
  DE: [170, 0, -540],
} as const satisfies Record<CountryCode, readonly [number, number, number]>;

export type StationId = Extract<
  StopId,
  | 'dashboard'
  | 'tasks'
  | 'customers'
  | 'invoices'
  | 'expenses'
  | 'calendar'
  | 'staff'
  | 'languages'
  | 'security'
>;

export interface Station {
  /** The centre of its screen, in the office's space (y from the office floor). */
  readonly p: readonly [number, number, number];
  /** The way its screen faces. */
  readonly n: readonly [number, number, number];
  /** The screen's size in metres. */
  readonly w: number;
  readonly h: number;
  /** The width of the screen's HTML, in CSS pixels. */
  readonly px: number;
  /** How much of the view's height the screen fills when the camera is there. */
  readonly fill: number;
  /** The closest the camera comes. */
  readonly minD?: number;
}

/** The stations on the office floor: one display per module, the languages sign and the keypad. */
export const stations: Record<StationId, Station> = {
  dashboard: { p: [-4.6, 1.55, 16], n: [1, 0, 0.55], w: 2.4, h: 1.5, px: 1200, fill: 0.56 },
  tasks: { p: [4.6, 1.55, 12], n: [-1, 0, 0.55], w: 2.4, h: 1.5, px: 1200, fill: 0.56 },
  customers: { p: [-4.6, 1.55, 8], n: [1, 0, 0.55], w: 2.4, h: 1.5, px: 1200, fill: 0.56 },
  invoices: { p: [4.6, 1.55, 4], n: [-1, 0, 0.55], w: 2.4, h: 1.5, px: 1200, fill: 0.56 },
  expenses: { p: [-4.6, 1.55, 0], n: [1, 0, 0.55], w: 2.4, h: 1.5, px: 1200, fill: 0.56 },
  calendar: { p: [4.6, 1.55, -4], n: [-1, 0, 0.55], w: 2.4, h: 1.5, px: 1200, fill: 0.56 },
  staff: { p: [-4.6, 1.55, -8], n: [1, 0, 0.55], w: 2.4, h: 1.5, px: 1200, fill: 0.56 },
  languages: {
    p: [-13.84, 1.95, -16],
    n: [1, 0, 0],
    w: 1.9,
    h: 0.62,
    px: 900,
    fill: 0.26,
    minD: 4.2,
  },
  security: {
    p: [15.9, 1.4, -9.86],
    n: [0, 0, 1],
    w: 0.74,
    h: 0.33,
    px: 520,
    fill: 0.3,
    minD: 1.5,
  },
};

export const stationIds = Object.keys(stations) as StationId[];

/** A small seeded random generator, so the city is the same on every visit. */
export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
