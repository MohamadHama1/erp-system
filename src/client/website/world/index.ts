// The world (SPEC-website §3, §4.2): a glass tower at blue hour, the city around it and an office on
// its top floor. One fixed WebGL stage; the scroll moves one camera along one path through it. The
// screens are real HTML placed in 3D (CSS3DRenderer), so they stay sharp, readable and translated.
// Frames are drawn only when something changes (§7).
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CSS3DObject, CSS3DRenderer } from 'three/addons/renderers/CSS3DRenderer.js';
import type { CountryCode } from '../../../shared/jurisdiction/types.ts';
import { cameraLeg, type Range } from '../timeline.ts';
import { buildCity } from './city.ts';
import { buildBerlin, buildStockholm } from './landmarks.ts';
import { EYE, FLOOR_H, TOP_FLOOR, Y0, grades, stations, type StationId } from './layout.ts';
import { buildOffice, panelBody } from './office.ts';
import { buildPath, placeOnPath, type CameraPath, type Sides } from './path.ts';
import { createUniforms } from './shaders.ts';

export type { Side, Sides } from './path.ts';

export interface WorldOptions {
  readonly canvas: HTMLCanvasElement;
  /** Where the screens' HTML layer goes. */
  readonly screensHost: HTMLElement;
  readonly country: CountryCode;
  /** The calm version: one still frame of the tower, with no screens and no motion. */
  readonly still: boolean;
  /** Builds a station's screen in the current language and country. */
  readonly screen: (id: StationId) => HTMLElement;
}

export interface World {
  /** Lays the camera path out again for a new view shape or reading direction. */
  rebuild(aspect: number, sides: Sides, rtl: boolean): void;
  resize(width: number, height: number): void;
  setCountry(country: CountryCode, options: { animate: boolean }): void;
  /** Builds every screen again, for a new language. */
  refreshScreens(): void;
  /** Draws the frame for scroll position `s`, if anything changed. True while something is still animating. */
  frame(s: number, list: readonly Range[], dt: number): boolean;
  /** The floor the camera is at, for the lift's display: 0 is the lobby. */
  floor(): number;
  /** Fades the canvas in over the poster. */
  ready(): void;
}

/** How long the country switch regrades the world for, in seconds (§3.3). */
const regradeSeconds = 1.4;
/** How long a screen is dark while its content changes country, in milliseconds. */
const screenSwapMs = 270;

interface PlacedStation {
  readonly id: StationId;
  readonly pos: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly radius: number;
  readonly slot: HTMLDivElement;
  readonly object: CSS3DObject;
}

export function createWorld({ canvas, screensHost, country, still, screen }: WorldOptions): World {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  // At most twice the CSS pixels (§7), less for the still frame.
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, still ? 1.5 : 1.75));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.05;

  const u = createUniforms();
  const scene = new THREE.Scene();
  const fog = new THREE.Fog(0x000000, u.uFogNear.value, u.uFogFar.value);
  scene.fog = fog;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.12, 3600);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomLight = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#7f97c2', '#1a1410', 1.1);
  const moon = new THREE.DirectionalLight('#c9d6f2', 0.7);
  moon.position.set(-1, 2, 1.4);
  scene.add(hemi, moon);

  const city = buildCity(u);
  scene.add(city.group);
  const landmarks = { SE: buildStockholm(), DE: buildBerlin() };
  scene.add(landmarks.SE.group, landmarks.DE.group);
  const office = buildOffice(roomLight);
  scene.add(office);

  // ---------- The screens, as real HTML in 3D ----------
  const placed: PlacedStation[] = [];
  const cssScene = new THREE.Scene();
  const cssRenderer = still ? undefined : new CSS3DRenderer();
  if (cssRenderer) {
    for (const [id, station] of Object.entries(stations) as [
      StationId,
      (typeof stations)[StationId],
    ][]) {
      const pos = new THREE.Vector3(station.p[0], Y0 + station.p[1], station.p[2]);
      const normal = new THREE.Vector3(...station.n).normalize();
      const slot = document.createElement('div');
      slot.className = 'screen-slot';
      slot.append(screen(id));
      const object = new CSS3DObject(slot);
      slot.style.pointerEvents = 'none';
      object.position.copy(pos);
      object.rotation.y = Math.atan2(normal.x, normal.z);
      object.scale.setScalar(station.w / station.px);
      cssScene.add(object);
      office.add(panelBody(station, pos, normal));
      placed.push({ id, pos, normal, radius: station.w * 0.6, slot, object });
    }
    screensHost.append(cssRenderer.domElement);
  }

  // ---------- The country switch: regrade everything ----------
  const from = new THREE.Color();
  const to = new THREE.Color();
  let grade = country === 'DE' ? 1 : 0;
  let gradeTarget = grade;

  function applyGrade(k: number): void {
    const eased = k * k * (3 - 2 * k);
    for (const [key, uniform] of [
      ['zenith', u.uZenith],
      ['horizon', u.uHorizon],
      ['glow', u.uGlow],
      ['windows', u.uWindow],
      ['fog', u.uFogColor],
    ] as const) {
      from.set(grades.SE[key]);
      to.set(grades.DE[key]);
      uniform.value.copy(from).lerp(to, eased);
    }
    fog.color.copy(u.uFogColor.value);
    hemi.color.copy(u.uGlow.value).multiplyScalar(0.8);
    landmarks.SE.setOpacity(1 - eased);
    landmarks.DE.setOpacity(eased);
  }
  applyGrade(grade);

  let path: CameraPath = buildPath(1, {}, false);
  let dirty = true;
  let lastS = -1;
  const timers = new Set<number>();

  function swapScreens(animate: boolean): void {
    for (const timer of timers) window.clearTimeout(timer);
    timers.clear();
    for (const station of placed) {
      if (!animate) {
        station.slot.replaceChildren(screen(station.id));
        continue;
      }
      station.slot.classList.add('is-swapping');
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        station.slot.replaceChildren(screen(station.id));
        station.slot.classList.remove('is-swapping');
      }, screenSwapMs);
      timers.add(timer);
    }
  }

  // ---------- Per frame ----------
  const frustum = new THREE.Frustum();
  const viewProjection = new THREE.Matrix4();
  const toStation = new THREE.Vector3();
  const looking = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const sphere = new THREE.Sphere();

  /** How lit each station is: the one the camera is at is on, the rest wait on standby. */
  function stationWeights(s: number, list: readonly Range[]): Map<string, number> {
    const leg = cameraLeg(s, list);
    const weights = new Map<string, number>();
    const fromId = list[leg.from]?.id;
    const toId = list[leg.to]?.id;
    if (fromId) weights.set(fromId, 1 - leg.t);
    if (toId) weights.set(toId, Math.max(weights.get(toId) ?? 0, leg.t));
    return weights;
  }

  function updateScreens(weights: Map<string, number>): void {
    camera.updateMatrixWorld();
    viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(viewProjection);
    camera.getWorldDirection(looking);
    const onTheFloor = camera.position.y > Y0 - 0.5 && camera.position.y < Y0 + FLOOR_H + 0.5;
    for (const station of placed) {
      toStation.subVectors(station.pos, camera.position);
      const distance = toStation.length();
      const facing = toStation.dot(station.normal) < 0;
      const ahead = toStation.dot(looking) > distance * 0.15;
      const inView = frustum.intersectsSphere(sphere.set(station.pos, station.radius));
      const show = onTheFloor && facing && ahead && inView && distance < 48;
      const el = station.object.element;
      el.style.display = show ? '' : 'none';
      if (!show) continue;
      el.style.opacity = String(Math.min(1, (48 - distance) / 10));
      const brightness = (0.16 + 0.84 * (weights.get(station.id) ?? 0)).toFixed(2);
      if (el.dataset.brightness !== brightness) {
        el.dataset.brightness = brightness;
        el.style.filter = brightness === '1.00' ? '' : `brightness(${brightness})`;
      }
    }
  }

  if (import.meta.env.DEV) {
    // For looking around while developing; never in the built site.
    Object.assign(window, {
      __world: { scene, camera, renderer, invalidate: () => (dirty = true) },
    });
  }

  return {
    rebuild(aspect, sides, rtl) {
      path = buildPath(aspect, sides, rtl);
      camera.fov = path.fov;
      camera.updateProjectionMatrix();
      dirty = true;
    },
    resize(width, height) {
      renderer.setSize(width, height, false);
      cssRenderer?.setSize(width, height);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      dirty = true;
    },
    setCountry(next, { animate }) {
      gradeTarget = next === 'DE' ? 1 : 0;
      if (!animate || still) {
        grade = gradeTarget;
        applyGrade(grade);
      }
      swapScreens(animate);
      dirty = true;
    },
    refreshScreens() {
      swapScreens(false);
      dirty = true;
    },
    frame(s, list, dt) {
      let busy = false;
      if (grade !== gradeTarget) {
        const step = dt / regradeSeconds;
        grade =
          gradeTarget > grade
            ? Math.min(gradeTarget, grade + step)
            : Math.max(gradeTarget, grade - step);
        applyGrade(grade);
        busy = grade !== gradeTarget;
        dirty = true;
      }
      if (s !== lastS) dirty = true;
      if (!dirty) return busy;
      lastS = s;
      placeOnPath(path, cameraLeg(s, list), camera.position, lookAt);
      camera.lookAt(lookAt);
      city.sky.position.copy(camera.position);
      renderer.render(scene, camera);
      if (cssRenderer) {
        updateScreens(stationWeights(s, list));
        cssRenderer.render(cssScene, camera);
      }
      dirty = false;
      return busy;
    },
    floor() {
      return Math.max(0, Math.min(TOP_FLOOR, Math.round((camera.position.y - EYE) / FLOOR_H)));
    },
    ready() {
      canvas.classList.add('is-ready');
    },
  };
}
