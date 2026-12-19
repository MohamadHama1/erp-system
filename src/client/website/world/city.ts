// The city at blue hour: the sky, the ground, the water, an instanced grid of buildings kept low
// between the tower and the water so the view stays open, the tower itself and the plaza's lamps.
import * as THREE from 'three';
import { HALF, TOWER_H, mulberry32 } from './layout.ts';
import { buildingMaterial, skyMaterial, waterMaterial, type Uniforms } from './shaders.ts';

export interface City {
  readonly sky: THREE.Mesh;
  readonly group: THREE.Group;
}

export function buildCity(u: Uniforms): City {
  const group = new THREE.Group();

  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 32, 16), skyMaterial(u));
  sky.renderOrder = -1;

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(7000, 7000),
    new THREE.MeshBasicMaterial({ color: '#0b0f18' }),
  );
  ground.rotation.x = -Math.PI / 2;

  const water = new THREE.Mesh(new THREE.PlaneGeometry(7000, 190), waterMaterial(u));
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0.3, -345);
  group.add(sky, ground, water);

  // The blocks, placed by a seeded random generator, so the city is the same on every visit.
  const rand = mulberry32(7);
  const blockGeometry = new THREE.BoxGeometry(1, 1, 1);
  blockGeometry.translate(0, 0.5, 0);
  const max = 1700;
  const seeds = new Float32Array(max);
  const city = new THREE.InstancedMesh(
    blockGeometry,
    buildingMaterial(u, { base: '#121826', lit: 0.2 }),
    max,
  );
  const block = new THREE.Object3D();
  let count = 0;
  for (let i = -26; i <= 26 && count < max; i += 1) {
    for (let j = -26; j <= 26 && count < max; j += 1) {
      const x = i * 46 + (rand() - 0.5) * 10;
      const z = j * 46 + (rand() - 0.5) * 10;
      const r = Math.hypot(x, z);
      if (r < 75 || r > 1200 || rand() < 0.14) continue;
      if (x > -130 && x < 90 && z > 25 && z < 360) continue; // the plaza and avenue in front of the tower
      if (z < -240 && z > -450) continue; // the water
      if (x > 60 && x < 280 && z < -450 && z > -640) continue; // the landmark's grounds
      const width = 16 + rand() * 24;
      const depth = 16 + rand() * 24;
      let height = 14 + Math.pow(rand(), 2.4) * 150;
      if (z < -30 && z > -240 && Math.abs(x) < 420) height = Math.min(height, 26 + rand() * 18); // the low old town
      block.position.set(x, 0, z);
      block.scale.set(width, height, depth);
      block.updateMatrix();
      city.setMatrixAt(count, block.matrix);
      seeds[count] = rand();
      count += 1;
    }
  }
  city.count = count;
  blockGeometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
  group.add(city);

  // The tower. Its top floor is glass all round, so the office shows through.
  const towerGeometry = new THREE.BoxGeometry(HALF * 2, TOWER_H, HALF * 2);
  towerGeometry.translate(0, TOWER_H / 2, 0);
  const tower = new THREE.Mesh(
    towerGeometry,
    buildingMaterial(u, {
      base: '#141b29',
      lit: 0.16,
      seed: 0.37,
      band: true,
      lobby: true,
      pane: [0.04, 0.24, 0.96, 0.97],
    }),
  );
  group.add(tower);

  // Street lamps on the plaza, for depth in the first view.
  const pole = new THREE.MeshLambertMaterial({ color: '#1b2029' });
  const light = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
  const poleGeometry = new THREE.CylinderGeometry(0.12, 0.16, 6, 8);
  const headGeometry = new THREE.SphereGeometry(0.35, 12, 8);
  for (const [x, z] of [
    [-70, 150],
    [-70, 95],
    [-70, 45],
    [36, 150],
    [36, 95],
    [36, 45],
  ] as const) {
    const lampPole = new THREE.Mesh(poleGeometry, pole);
    lampPole.position.set(x, 3, z);
    const head = new THREE.Mesh(headGeometry, light);
    head.position.set(x, 6.1, z);
    group.add(lampPole, head);
  }

  return { sky, group };
}
