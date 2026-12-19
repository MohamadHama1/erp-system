// The camera path (SPEC-website §3.1): one stop per timeline stop, in order, and each station framed
// beside its copy, in front of the screen and within the view.
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cameraLeg, ranges, stopIds } from '../timeline.ts';
import { EYE, FLOOR_H, Y0, stations, stationIds } from './layout.ts';
import { buildPath, frameStation, placeOnPath, type Side } from './path.ts';

const desktop = 1440 / 900;
const phone = 390 / 844;

/** Where a point lands in the view, from -1 (left) to 1 (right) and -1 (bottom) to 1 (top). */
function project(
  point: THREE.Vector3,
  frame: { pos: THREE.Vector3; target: THREE.Vector3 },
  aspect: number,
  fov: number,
) {
  const camera = new THREE.PerspectiveCamera(fov, aspect, 0.12, 3600);
  camera.position.copy(frame.pos);
  camera.lookAt(frame.target);
  camera.updateMatrixWorld();
  return point.clone().project(camera);
}

describe('the camera path', () => {
  it.each([
    ['a wide view', desktop, false],
    ['a wide view in Arabic', desktop, true],
    ['a phone', phone, false],
  ] as const)('has one keyframe per stop, in the timeline’s order, on %s', (_view, aspect, rtl) => {
    const path = buildPath(aspect, {}, rtl);
    expect(path.stops.map((stop) => stop.id)).toEqual(stopIds);
    const keys = path.stops.map((stop) => stop.key);
    expect(keys).toEqual([...keys].sort((a, b) => a - b));
    expect(path.keys).toBe(path.pos.points.length - 1);
  });

  it('keeps the camera at eye height on the office floor from the lift on', () => {
    const path = buildPath(desktop, {}, false);
    for (const stop of path.stops.slice(1)) {
      expect(path.pos.points[stop.key]?.y, stop.id).toBeCloseTo(Y0 + EYE);
    }
  });

  it('stays inside the office between the stops on the top floor', () => {
    const path = buildPath(desktop, {}, false);
    const list = ranges();
    const lift = list.find((range) => range.id === 'lift');
    const pos = new THREE.Vector3();
    const target = new THREE.Vector3();
    for (let s = lift?.end ?? 0; s <= list.at(-1)!.end; s += 0.05) {
      placeOnPath(path, cameraLeg(s, list), pos, target);
      expect(pos.y).toBeGreaterThan(Y0);
      expect(pos.y).toBeLessThan(Y0 + FLOOR_H);
    }
  });
});

describe('a station’s framing', () => {
  const fov = 42;

  it.each(stationIds)('puts %s in front of its screen and inside the view', (id) => {
    const station = stations[id];
    const centre = new THREE.Vector3(station.p[0], Y0 + station.p[1], station.p[2]);
    const normal = new THREE.Vector3(...station.n).normalize();
    for (const aspect of [desktop, phone]) {
      const viewFov = aspect < 0.9 ? 55 : fov;
      const frame = frameStation(id, aspect, 'lead', viewFov, false);
      const toCamera = frame.pos.clone().sub(centre);
      expect(toCamera.dot(normal), 'faces the camera').toBeGreaterThan(0);
      expect(toCamera.length()).toBeGreaterThanOrEqual(station.minD ?? 1.6);
      const seen = project(centre, frame, aspect, viewFov);
      expect(Math.abs(seen.x)).toBeLessThan(1);
      expect(Math.abs(seen.y)).toBeLessThan(1);
    }
  });

  it.each([
    ['lead', false, 'right'],
    ['trail', false, 'left'],
    ['lead', true, 'left'],
    ['trail', true, 'right'],
  ] as const)(
    'puts the screen opposite %s copy (Arabic: %s), on the %s',
    (side: Side, rtl, where) => {
      for (const id of stationIds) {
        const station = stations[id];
        const centre = new THREE.Vector3(station.p[0], Y0 + station.p[1], station.p[2]);
        const frame = frameStation(id, desktop, side, fov, rtl);
        const seen = project(centre, frame, desktop, fov);
        expect(seen.x > 0 ? 'right' : 'left', id).toBe(where);
      }
    },
  );

  it('centres the screen above the copy on a phone', () => {
    const station = stations.invoices;
    const centre = new THREE.Vector3(station.p[0], Y0 + station.p[1], station.p[2]);
    const frame = frameStation('invoices', phone, 'trail', 55, false);
    const seen = project(centre, frame, phone, 55);
    expect(Math.abs(seen.x)).toBeLessThan(0.05);
    expect(seen.y).toBeGreaterThan(0.2);
  });
});
