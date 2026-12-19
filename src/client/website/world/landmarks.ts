// The landmark across the water: Stockholm's City Hall for Sweden, Berlin's TV tower for Germany.
// The country switch fades one out and the other in.
import * as THREE from 'three';
import { landmarkAt } from './layout.ts';

export interface Landmark {
  readonly group: THREE.Group;
  /** 0 hides it below the skyline; 1 shows it in full. */
  setOpacity(opacity: number): void;
}

type FadeableMaterial = THREE.MeshLambertMaterial | THREE.MeshBasicMaterial;

function fadeable<M extends FadeableMaterial>(material: M): M {
  material.transparent = true;
  return material;
}

function landmark(
  position: readonly [number, number, number],
  parts: THREE.Mesh<THREE.BufferGeometry, FadeableMaterial>[],
): Landmark {
  const group = new THREE.Group();
  group.position.set(...position);
  group.scale.setScalar(1.35);
  const materials = new Set<FadeableMaterial>();
  for (const mesh of parts) {
    group.add(mesh);
    materials.add(mesh.material);
  }
  return {
    group,
    setOpacity(opacity) {
      group.visible = opacity > 0.003;
      group.position.y = (1 - opacity) * -18;
      for (const material of materials) {
        material.opacity = opacity;
        material.depthWrite = opacity > 0.99;
      }
    },
  };
}

/** Stockholm across the water: a brick city-hall tower with a lantern, a spire and three crowns. */
export function buildStockholm(): Landmark {
  const brick = fadeable(new THREE.MeshLambertMaterial({ color: '#6a2f20', emissive: '#3b1408' }));
  const stone = fadeable(new THREE.MeshLambertMaterial({ color: '#8c5a40', emissive: '#40200f' }));
  const gold = fadeable(new THREE.MeshBasicMaterial({ color: '#ffcf6b' }));
  const lit = fadeable(new THREE.MeshBasicMaterial({ color: '#ffd59a' }));
  const box = (
    w: number,
    h: number,
    d: number,
    material: FadeableMaterial,
    x: number,
    y: number,
    z: number,
  ) => {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, FadeableMaterial>(
      new THREE.BoxGeometry(w, h, d),
      material,
    );
    mesh.position.set(x, y, z);
    return mesh;
  };
  const parts = [
    box(110, 28, 64, brick, -30, 14, 0),
    box(112, 1.4, 66, lit, -30, 28.6, 0),
    box(18, 100, 18, brick, 30, 50, -6),
    box(21, 5, 21, stone, 30, 102, -6),
    box(10, 16, 10, stone, 30, 112, -6),
    box(10.4, 4, 10.4, lit, 30, 108, -6),
  ];
  const spire = new THREE.Mesh<THREE.BufferGeometry, FadeableMaterial>(
    new THREE.ConeGeometry(3.2, 18, 12),
    stone,
  );
  spire.position.set(30, 129, -6);
  parts.push(spire);
  const crownGeometry = new THREE.TorusGeometry(0.9, 0.28, 6, 16);
  for (const [dx, dy] of [
    [0, 141],
    [-1.6, 139.2],
    [1.6, 139.2],
  ] as const) {
    const crown = new THREE.Mesh<THREE.BufferGeometry, FadeableMaterial>(crownGeometry, gold);
    crown.position.set(30 + dx, dy, -6);
    parts.push(crown);
  }
  return landmark(landmarkAt.SE, parts);
}

/** Berlin across the water: the television tower, its sphere and its antenna. */
export function buildBerlin(): Landmark {
  const concrete = fadeable(
    new THREE.MeshLambertMaterial({ color: '#a6acb6', emissive: '#262a33' }),
  );
  const sphere = fadeable(new THREE.MeshLambertMaterial({ color: '#c3cad6', emissive: '#353c4a' }));
  const lit = fadeable(new THREE.MeshBasicMaterial({ color: '#ffd59a' }));
  const red = fadeable(new THREE.MeshBasicMaterial({ color: '#ff4a3d' }));
  const white = fadeable(new THREE.MeshLambertMaterial({ color: '#e9ecf1', emissive: '#30343c' }));
  const part = (geometry: THREE.BufferGeometry, material: FadeableMaterial, y: number) => {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, FadeableMaterial>(geometry, material);
    mesh.position.y = y;
    return mesh;
  };
  return landmark(landmarkAt.DE, [
    part(new THREE.CylinderGeometry(4.2, 9, 200, 32), concrete, 100),
    part(new THREE.SphereGeometry(17, 48, 32), sphere, 214),
    part(new THREE.CylinderGeometry(17.15, 17.15, 2.4, 48, 1, true), lit, 210),
    part(new THREE.CylinderGeometry(2.4, 3.2, 26, 16), concrete, 242),
    part(new THREE.CylinderGeometry(1.1, 1.6, 30, 12), white, 270),
    part(new THREE.CylinderGeometry(0.6, 1.0, 22, 12), red, 296),
    part(new THREE.SphereGeometry(0.9, 12, 8), red, 308),
  ]);
}
