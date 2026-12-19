// The camera's one path through the world (SPEC-website §3.1): up the facade, along the office past
// each station, to the window at the peak, and into the corner office. Pure geometry, so it's tested
// without WebGL (path.test.ts).
import * as THREE from 'three';
import type { Leg, StopId } from '../timeline.ts';
import { EYE, Y0, stations, type StationId } from './layout.ts';

export type Side = 'lead' | 'trail' | 'centre';
export type Sides = Partial<Record<StopId, Side>>;

export interface Frame {
  readonly pos: THREE.Vector3;
  readonly target: THREE.Vector3;
}

export interface CameraPath {
  /** The camera's vertical field of view, in degrees. */
  readonly fov: number;
  /** Each stop's keyframe, in the timeline's order. Keys between them shape the travel. */
  readonly stops: readonly { readonly id: StopId; readonly key: number }[];
  readonly pos: THREE.CatmullRomCurve3;
  readonly target: THREE.CatmullRomCurve3;
  readonly keys: number;
}

const up = new THREE.Vector3(0, 1, 0);
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Phones and other tall views: the screen goes below the middle and the copy sits under it. */
export const isNarrow = (aspect: number) => aspect < 0.9;

/**
 * Where the camera stands to show a station, and where it looks. The screen fills a set share of the
 * view and sits beside the copy, clear of it and of the lift panel (on the left in Arabic).
 */
export function frameStation(
  id: StationId,
  aspect: number,
  side: Side,
  fov: number,
  rtl: boolean,
): Frame {
  const station = stations[id];
  const pos = v(station.p[0], Y0 + station.p[1], station.p[2]);
  const normal = v(...station.n).normalize();
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
  const narrow = isNarrow(aspect);
  const fracH = narrow ? station.fill * 0.85 : station.fill;
  const fracW = narrow ? 0.9 : 0.38;
  const distance = Math.max(
    station.h / (fracH * 2 * tanHalf),
    station.w / (fracW * 2 * tanHalf * aspect),
    station.minD ?? 1.6,
  );
  const forward = normal.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, up).normalize();
  const visibleW = 2 * distance * tanHalf * aspect;
  const visibleH = 2 * distance * tanHalf;
  const target = pos.clone();
  if (narrow) {
    target.y -= visibleH * 0.2;
  } else {
    // Where the screen's centre sits across the view, from 0 at the left edge to 1 at the right.
    const screenOnLeft = (side === 'trail') !== rtl;
    const across = rtl ? (screenOnLeft ? 0.36 : 0.74) : screenOnLeft ? 0.26 : 0.64;
    target.addScaledVector(right, -(across - 0.5) * visibleW);
  }
  const camera = target.clone().addScaledVector(normal, distance);
  camera.y = Y0 + EYE;
  return { pos: camera, target };
}

const moduleStations = [
  'dashboard',
  'tasks',
  'customers',
  'invoices',
  'expenses',
  'calendar',
  'staff',
] as const;

export function buildPath(aspect: number, sides: Sides, rtl: boolean): CameraPath {
  const narrow = isNarrow(aspect);
  const fov = narrow ? 55 : 42;
  const mirror = rtl ? -1 : 1;
  const keys: Frame[] = [];
  const stopsAt: { id: StopId; key: number }[] = [];
  const stop = (id: StopId, frame: Frame) => {
    stopsAt.push({ id, key: keys.length });
    keys.push(frame);
  };
  const station = (id: StationId) => frameStation(id, aspect, sides[id] ?? 'lead', fov, rtl);

  // Arrival at the street: the tower stands to the side of the headline.
  if (narrow) stop('lobby', { pos: v(0, 2, 330), target: v(0, 58, 0) });
  else stop('lobby', { pos: v(-70 * mirror, 2, 300), target: v(90 * -mirror, 66, 0) });
  // The ride up the facade, then a breath outside the glass of the top floor.
  keys.push({ pos: v(-34 * mirror, 36, 130), target: v(0, 70, 0) });
  keys.push({ pos: v(-8 * mirror, 114, 46), target: v(0, 134, 0) });
  stop('lift', { pos: v(0, Y0 + EYE, 40), target: v(0, Y0 + 1.4, 0) });

  for (const id of moduleStations) stop(id, station(id));

  // The peak: at the window wall, the other country's landmark across the water.
  const peakTarget = narrow
    ? v(9, Y0 + 2.2, -40)
    : rtl
      ? v(2 + 26.5 * Math.tan(THREE.MathUtils.degToRad(36)), Y0 + 0.6, -40)
      : v(2, Y0 + 0.6, -40);
  stop('rules', { pos: v(2, Y0 + EYE, -13.5), target: peakTarget });

  stop('languages', station('languages'));
  keys.push({ pos: v(6, Y0 + EYE, -8.4), target: v(15.9, Y0 + 1.4, -10) });
  stop('security', station('security'));

  // Through the door into the corner office, and the city at the end.
  keys.push({ pos: v(13.3, Y0 + EYE, -8.4), target: v(13.4, Y0 + 1.4, -20) });
  const yaw = narrow ? 0.3 : 0.66;
  stop('close', {
    pos: v(14.3, Y0 + EYE, -14.5),
    target: v(14.3 + yaw * 30, Y0 + (narrow ? 1.6 : 3.2), -14.5 - 0.9 * 30),
  });

  return {
    fov,
    stops: stopsAt,
    pos: new THREE.CatmullRomCurve3(
      keys.map((key) => key.pos),
      false,
      'centripetal',
    ),
    target: new THREE.CatmullRomCurve3(
      keys.map((key) => key.target),
      false,
      'centripetal',
    ),
    keys: keys.length - 1,
  };
}

/** Where the camera is, and where it looks, on a leg of the timeline. */
export function placeOnPath(
  path: CameraPath,
  leg: Leg,
  pos: THREE.Vector3,
  target: THREE.Vector3,
): void {
  const from = (path.stops[leg.from]?.key ?? 0) / path.keys;
  const to = (path.stops[leg.to]?.key ?? 0) / path.keys;
  const u = from + (to - from) * leg.t;
  path.pos.getPoint(u, pos);
  path.target.getPoint(u, target);
}
