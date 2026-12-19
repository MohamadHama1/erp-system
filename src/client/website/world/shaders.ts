// The world's shaders (SPEC-website §4.2): a blue-hour sky, buildings whose windows light up a room at
// a time, and water. One set of uniforms is shared by every material, so the country switch regrades
// the whole world by changing five colours.
import * as THREE from 'three';
import { FLOOR_H, Y0 } from './layout.ts';

export interface Uniforms {
  readonly uZenith: THREE.IUniform<THREE.Color>;
  readonly uHorizon: THREE.IUniform<THREE.Color>;
  readonly uGlow: THREE.IUniform<THREE.Color>;
  readonly uWindow: THREE.IUniform<THREE.Color>;
  readonly uFogColor: THREE.IUniform<THREE.Color>;
  readonly uFogNear: THREE.IUniform<number>;
  readonly uFogFar: THREE.IUniform<number>;
}

export function createUniforms(): Uniforms {
  return {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uWindow: { value: new THREE.Color() },
    uFogColor: { value: new THREE.Color() },
    uFogNear: { value: 170 },
    uFogFar: { value: 1700 },
  };
}

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const skyFragment = /* glsl */ `
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uGlow; uniform vec3 uFogColor;
  varying vec3 vDir;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uZenith, smoothstep(-0.02, 0.55, h));
    vec3 sunDir = normalize(vec3(0.35, 0.0, -1.0));
    float g = pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), sunDir), 0.0), 3.0);
    col += uGlow * g * (1.0 - smoothstep(0.0, 0.3, h)) * 0.42;
    col = mix(col, uFogColor, 1.0 - smoothstep(-0.06, 0.015, h));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // A little noise, so the gradient doesn't band.
    gl_FragColor.rgb += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  }`;

const buildingVertex = /* glsl */ `
  uniform float uSeed;
  varying vec3 vWorld; varying vec3 vNormalW; varying float vDepth; flat varying float vSeed;
  #ifdef USE_INSTANCING
  attribute float aSeed;
  #endif
  void main() {
    mat4 m = modelMatrix;
    float seed = uSeed;
    #ifdef USE_INSTANCING
    m = modelMatrix * instanceMatrix;
    seed = aSeed;
    #endif
    vec4 wp = m * vec4(position, 1.0);
    vWorld = wp.xyz;
    vNormalW = normalize(mat3(m) * normal);
    vSeed = seed;
    vec4 mv = viewMatrix * wp;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;

const buildingFragment = /* glsl */ `
  uniform vec3 uWindow; uniform vec3 uFogColor; uniform vec3 uBase;
  uniform float uFogNear; uniform float uFogFar; uniform float uLit;
  uniform vec2 uBand; uniform vec4 uPane;
  varying vec3 vWorld; varying vec3 vNormalW; varying float vDepth; flat varying float vSeed;
  float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
  void main() {
    #if DISCARD_BAND
    if (vWorld.y > uBand.x && vWorld.y < uBand.y) discard;
    #endif
    vec3 n = normalize(vNormalW);
    vec3 col = uBase * (0.7 + 0.3 * smoothstep(0.0, 180.0, vWorld.y));
    bool parapet = false;
    #if DISCARD_BAND
    parapet = vWorld.y >= uBand.y;
    #endif
    if (abs(n.y) < 0.5 && !parapet) {
      float along = abs(n.x) > 0.5 ? vWorld.z : vWorld.x;
      float side = abs(n.x) > 0.5 ? sign(n.x) * 2.0 : sign(n.z) * 3.0;
      vec2 g = vec2(along / 2.75, vWorld.y / 3.6);
      vec2 cell = floor(g);
      vec2 f = fract(g);
      vec2 fw = fwidth(g) * 1.3;
      vec2 lo = smoothstep(uPane.xy - fw, uPane.xy + fw, f);
      vec2 hi = 1.0 - smoothstep(uPane.zw - fw, uPane.zw + fw, f);
      float pane = lo.x * lo.y * hi.x * hi.y;
      // Whole offices are lit, not single windows: neighbouring panes share a light.
      vec2 room = vec2(floor(cell.x / 3.0), cell.y);
      float r = hash(room + vec2(fract(vSeed * 31.7) * 97.0 + side, side * 7.1));
      float lit = step(1.0 - uLit, r);
      float warmth = 0.55 + 0.45 * hash(room.yx + fract(vSeed * 3.3) * 53.0);
      vec3 glassTint = mix(uFogColor * 0.22, uFogColor * 0.5, f.y);
      // A lit room is brighter under its ceiling lights and falls off towards the floor.
      vec3 roomLight = uWindow * warmth * mix(0.45, 1.0, smoothstep(0.25, 0.95, f.y));
      vec3 pattern = col + pane * (lit * roomLight + (1.0 - lit) * glassTint);
      vec3 average = col + 0.6 * (uLit * uWindow * 0.6 + (1.0 - uLit) * uFogColor * 0.35);
      // Panes smaller than a few pixels blur into their average, so the city doesn't shimmer.
      col = mix(pattern, average, smoothstep(0.2, 0.55, max(fw.x, fw.y)));
      #if LOBBY
      if (vWorld.y > 0.2 && vWorld.y < 7.2) {
        float mullion = step(0.94, fract(along / 2.75)) + step(0.92, fract(vWorld.y / 3.6));
        col = mix(uWindow * 0.95, uBase, clamp(mullion, 0.0, 1.0));
      }
      #endif
    }
    col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vDepth));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const waterFragment = /* glsl */ `
  uniform vec3 uZenith; uniform vec3 uHorizon; uniform vec3 uWindow; uniform vec3 uFogColor;
  uniform float uFogNear; uniform float uFogFar;
  varying vec3 vWorld; varying vec3 vNormalW; varying float vDepth; flat varying float vSeed;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
  void main() {
    vec3 col = mix(uZenith, uHorizon, 0.45) * 0.55;
    float column = hash(vec2(floor(vWorld.x / 4.0), 1.0));
    float ripple = 0.5 + 0.5 * sin(vWorld.z * 0.9 + column * 40.0);
    col += uWindow * step(0.9, column) * ripple * 0.12;
    col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vDepth));
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function skyMaterial(u: Uniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uZenith: u.uZenith, uHorizon: u.uHorizon, uGlow: u.uGlow, uFogColor: u.uFogColor },
    vertexShader: skyVertex,
    fragmentShader: skyFragment,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

export function waterMaterial(u: Uniforms): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...u, uSeed: { value: 0 } },
    vertexShader: buildingVertex,
    fragmentShader: waterFragment,
  });
}

export interface BuildingLook {
  /** The facade's colour. */
  readonly base: THREE.ColorRepresentation;
  /** The share of rooms with their lights on. */
  readonly lit: number;
  readonly seed?: number;
  /** Leaves out the top floor's band, so the office shows through. */
  readonly band?: boolean;
  /** Lights the two storeys of the lobby. */
  readonly lobby?: boolean;
  /** Where a pane sits in its window cell: left, bottom, right, top. */
  readonly pane?: readonly [number, number, number, number];
}

export function buildingMaterial(u: Uniforms, look: BuildingLook): THREE.ShaderMaterial {
  const [left, bottom, right, top] = look.pane ?? [0.14, 0.2, 0.86, 0.86];
  return new THREE.ShaderMaterial({
    uniforms: {
      uWindow: u.uWindow,
      uFogColor: u.uFogColor,
      uFogNear: u.uFogNear,
      uFogFar: u.uFogFar,
      uBase: { value: new THREE.Color(look.base) },
      uLit: { value: look.lit },
      uSeed: { value: look.seed ?? 0 },
      uBand: { value: new THREE.Vector2(Y0 - 0.02, Y0 + FLOOR_H) },
      uPane: { value: new THREE.Vector4(left, bottom, right, top) },
    },
    defines: { DISCARD_BAND: look.band ? 1 : 0, LOBBY: look.lobby ? 1 : 0 },
    vertexShader: buildingVertex,
    fragmentShader: buildingFragment,
  });
}
