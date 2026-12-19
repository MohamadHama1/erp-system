// The top floor: floor, ceiling and lights, glass mullions, desks, a feature wall for the languages
// sign and the corner office with the keypad. Plus each display's back and stand.
import * as THREE from 'three';
import { FLOOR_H, HALF, Y0, type Station } from './layout.ts';

export function buildOffice(envMap: THREE.Texture): THREE.Group {
  const office = new THREE.Group();
  office.position.y = Y0;
  const standard = (
    color: THREE.ColorRepresentation,
    roughness = 0.6,
    extra: THREE.MeshStandardMaterialParameters = {},
  ) =>
    new THREE.MeshStandardMaterial({ color, roughness, envMap, envMapIntensity: 0.55, ...extra });

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    standard('#2b2420', 0.38),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.01;
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(HALF * 2, HALF * 2),
    standard('#15171d', 0.9),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = FLOOR_H - 0.01;
  office.add(floor, ceiling);

  // Ceiling panel lights on a grid.
  const glow = new THREE.MeshBasicMaterial({ color: '#fff0d8' });
  const xs = [-15, -9, -3, 3, 9, 15];
  const zs = [18, 13, 8, 3, -2, -7, -12, -17];
  const panels = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.2, 0.02, 0.6),
    glow,
    xs.length * zs.length,
  );
  const placed = new THREE.Object3D();
  let index = 0;
  for (const x of xs) {
    for (const z of zs) {
      placed.position.set(x, FLOOR_H - 0.02, z);
      placed.updateMatrix();
      panels.setMatrixAt(index, placed.matrix);
      index += 1;
    }
  }
  office.add(panels);

  // Slab edges and mullions, all round.
  const frame = new THREE.MeshStandardMaterial({
    color: '#0e1117',
    roughness: 0.6,
    metalness: 0.4,
  });
  for (const y of [-0.15, FLOOR_H + 0.15]) {
    for (const [w, d, x, z] of [
      [HALF * 2 + 0.4, 0.4, 0, HALF],
      [HALF * 2 + 0.4, 0.4, 0, -HALF],
      [0.4, HALF * 2, HALF, 0],
      [0.4, HALF * 2, -HALF, 0],
    ] as const) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(w, 0.3, d), frame);
      slab.position.set(x, y, z);
      office.add(slab);
    }
  }
  const mullions = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.09, FLOOR_H, 0.09),
    frame,
    16 * 4,
  );
  index = 0;
  for (let i = 0; i < 16; i += 1) {
    const a = (i + 0.5) * 2.75 - HALF;
    for (const [x, z] of [
      [a, HALF],
      [a, -HALF],
      [HALF, a],
      [-HALF, a],
    ] as const) {
      placed.position.set(x, FLOOR_H / 2, z);
      placed.updateMatrix();
      mullions.setMatrixAt(index, placed.matrix);
      index += 1;
    }
  }
  office.add(mullions);

  // Columns, clear of the walk.
  const column = standard('#3a3632', 0.7);
  const columnGeometry = new THREE.BoxGeometry(0.9, FLOOR_H, 0.9);
  for (const [x, z] of [
    [-16, 16],
    [16, 16],
    [-16, 2],
    [16, 2],
    [-16, -8],
  ] as const) {
    const c = new THREE.Mesh(columnGeometry, column);
    c.position.set(x, FLOOR_H / 2, z);
    office.add(c);
  }

  // Desk clusters along both sides, with small lit monitors.
  const oak = standard('#b9a287', 0.55);
  const metal = standard('#1c1f26', 0.5, { metalness: 0.5 });
  const seat = standard('#30343f', 0.8);
  const monitor = new THREE.MeshBasicMaterial({ color: '#7d93b8' });
  const topGeometry = new THREE.BoxGeometry(1.6, 0.05, 0.8);
  const legGeometry = new THREE.BoxGeometry(0.05, 0.72, 0.7);
  const screenGeometry = new THREE.BoxGeometry(0.62, 0.38, 0.025);
  const seatGeometry = new THREE.BoxGeometry(0.48, 0.07, 0.48);
  const backGeometry = new THREE.BoxGeometry(0.48, 0.5, 0.06);
  const desk = (x: number, z: number, facing: 1 | -1) => {
    const group = new THREE.Group();
    const top = new THREE.Mesh(topGeometry, oak);
    top.position.y = 0.74;
    group.add(top);
    for (const dx of [-0.75, 0.75]) {
      const leg = new THREE.Mesh(legGeometry, metal);
      leg.position.set(dx, 0.36, 0);
      group.add(leg);
    }
    const screen = new THREE.Mesh(screenGeometry, monitor);
    screen.position.set(0, 1.0, -0.22 * facing);
    const chairSeat = new THREE.Mesh(seatGeometry, seat);
    chairSeat.position.set(0, 0.47, 0.7 * facing);
    const chairBack = new THREE.Mesh(backGeometry, seat);
    chairBack.position.set(0, 0.75, 0.95 * facing);
    group.add(screen, chairSeat, chairBack);
    group.position.set(x, 0, z);
    return group;
  };
  for (const z of [16, 11, 6, 1, -4]) {
    for (const x of [-12.5, -10.8]) office.add(desk(x, z, 1), desk(x, z - 1.7, -1));
  }
  for (const z of [16, 11, 6, 1]) {
    for (const x of [10.8, 12.5]) office.add(desk(x, z, 1), desk(x, z - 1.7, -1));
  }

  // The feature wall that carries the languages sign.
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.3, FLOOR_H, 8), standard('#5a544c', 0.85));
  wall.position.set(-14, FLOOR_H / 2, -16);
  office.add(wall);

  // The corner office: glass partitions, a door, and the wall with the keypad.
  const glass = new THREE.MeshStandardMaterial({
    color: '#bcd2ee',
    roughness: 0.05,
    metalness: 0,
    envMap,
    envMapIntensity: 1,
    transparent: true,
    opacity: 0.1,
    depthWrite: false,
  });
  const pane = (w: number, d: number, x: number, z: number) => {
    const sheet = new THREE.Mesh(new THREE.BoxGeometry(w, FLOOR_H - 0.1, d), glass);
    sheet.position.set(x, FLOOR_H / 2, z);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(w + 0.02, 0.06, d + 0.02), frame);
    rail.position.set(x, 0.03, z);
    office.add(sheet, rail);
  };
  pane(0.04, 12, 10, -16); // x = 10, z from -22 to -10
  pane(1.8, 0.04, 10.9, -10); // x from 10 to 11.8
  pane(5, 0.04, 19.5, -10); // x from 17 to 22
  const keyWall = new THREE.Mesh(
    new THREE.BoxGeometry(2.2, FLOOR_H, 0.24),
    standard('#262a33', 0.7),
  );
  keyWall.position.set(15.9, FLOOR_H / 2, -10);
  office.add(keyWall);

  const cornerDesk = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 1), standard('#2a211b', 0.4));
  cornerDesk.position.set(17.5, 0.75, -17.5);
  cornerDesk.rotation.y = Math.PI / 4;
  const lampPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.6, 8), metal);
  lampPole.position.set(20.5, 0.8, -12.2);
  const lampHead = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), glow);
  lampHead.position.set(20.5, 1.62, -12.2);
  office.add(cornerDesk, lampPole, lampHead);
  return office;
}

/** A display's back and, for the module screens, its stand, behind its HTML screen. */
export function panelBody(
  station: Station,
  pos: THREE.Vector3,
  normal: THREE.Vector3,
): THREE.Group {
  const group = new THREE.Group();
  const dark = new THREE.MeshStandardMaterial({ color: '#0d1016', roughness: 0.5, metalness: 0.3 });
  const yaw = Math.atan2(normal.x, normal.z);
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(station.w + 0.08, station.h + 0.08, 0.06),
    dark,
  );
  back.position.copy(pos).addScaledVector(normal, -0.04);
  back.position.y -= Y0;
  back.rotation.y = yaw;
  group.add(back);
  if (station.px === 1200) {
    const height = station.p[1] - station.h / 2;
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.05, height, 0.05), dark);
      const lateral = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(
        side * station.w * 0.35,
      );
      leg.position
        .set(pos.x + lateral.x, height / 2, pos.z + lateral.z)
        .addScaledVector(normal, -0.08);
      group.add(leg);
    }
  }
  return group;
}
