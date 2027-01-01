/**
 * High-relief sculpted 3D hex diorama terrain for Hexhaven:
 * - Zero glitter, zero floating motes, zero sparkles, zero smoke/dust sprites.
 * - Locked UV orientation (0° rotation) aligned with the single 32° amber sun so
 *   painted micro-shadows and 3D cast shadows fall in ONE unified direction.
 * - 12-ring radial hex subdivision with biome-aware 128×128 PNG luminance height
 *   displacement (Safeguard 2: Forest/Pasture dark canopies never sink into pits,
 *   and computeVertexNormals() runs after every displacement update).
 * - Rich deterministic per-hex variety (soil/foliage tints + unique seeded outer-ring
 *   miniature landmarks + multi-tiered spruce/pine trees + faceted granite cliffs +
 *   grounded radial AO contact shadows under every prop).
 * - Strictly keeps center token clearing (r <= 0.34) and outer road/vertex seams
 *   (r >= 0.88) flat so tokens sit flush and roads/buildings align cleanly.
 */

import * as THREE from 'three';
import type { BoardState, Hex, ResourceType } from '../../types';
import type { TextureBundle } from './textures';

export const BOARD_SCALE = 1 / 28; // 62px hex radius -> ~2.214 Three.js units
export const HEX_TOP_Y = 0.44; // Plateau sits gracefully above y=0 Aegean sea
export const HEX_RADIUS_WORLD = 62 * BOARD_SCALE;

/** Inset planar UV radius (< 0.49 guarantees square corner margins stay cropped cleanly) */
const UV_INSET_RADIUS = 0.435;
const HEX_RINGS = 12; // High radial subdivision for bold sculpted 3D relief

/** Deterministic PRNG per hex/board seed */
export function seededRng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h |= 0;
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function boardToWorldXZ(bx: number, by: number): { x: number; z: number } {
  return { x: bx * BOARD_SCALE, z: by * BOARD_SCALE };
}

/** Pointy-top hex Shape oriented so rotateX(-PI/2) matches backend (q, r) coords 1:1 */
export function createPointyHexShape(radius: number): THREE.Shape {
  const s = (Math.sqrt(3) / 2) * radius;
  const h = radius / 2;
  const shape = new THREE.Shape();
  shape.moveTo(0, radius);
  shape.lineTo(s, h);
  shape.lineTo(s, -h);
  shape.lineTo(0, -radius);
  shape.lineTo(-s, -h);
  shape.lineTo(-s, h);
  shape.closePath();
  return shape;
}

interface HexAnimState {
  hex: Hex;
  group: THREE.Group;
  flashRing: THREE.Mesh;
  flashMat: THREE.MeshBasicMaterial;
  dimVeil: THREE.Mesh;
  pulseTimer: number; // < 0 when idle
  pulseDuration: number;
}

interface HexSurfaceRecord {
  hex: Hex;
  geo: THREE.BufferGeometry;
  mat: THREE.MeshStandardMaterial;
  topVertexCount: number;
  baseT: Float32Array;
  baseAng: Float32Array;
  reliefSeed: number;
}

interface SheepLoopItem {
  bodyIndex: number;
  headIndex: number;
  shadowIndex: number;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  speed: number;
  phase: number;
  scale: number;
}

export interface SwayGroup {
  mesh: THREE.InstancedMesh;
  baseMatrices: Float32Array;
  phases: Float32Array;
  kind: 'pine' | 'palm';
}

export interface WindmillAnimItem {
  blades: THREE.Group;
  phase: number;
}

export interface TerrainDioramaHandle {
  root: THREE.Group;
  swayGroups: SwayGroup[];
  windmills: WindmillAnimItem[];
  hexHighlightRings: Map<string, THREE.Mesh>;
  hexRobberRings: Map<string, THREE.Mesh>;
  hexHitMeshes: THREE.Mesh[];
  topPipRings: THREE.Group[];
  vertexHitMeshes: THREE.Mesh[];
  vertexHoverRing: THREE.Mesh;
  hexLiftMap: Map<string, number>;
  tokenPopMap: Map<string, number>;
  radiusWorld: number;
  hexCentersXZ: Array<{ x: number; z: number }>;
  setBlockedHex: (hexId: string) => void;
  triggerRobberImpact: (hexId: string, animationsEnabled: boolean) => void;
  triggerRollPulse: (
    diceValue: number,
    animationsEnabled: boolean,
    liveBoard?: BoardState | null,
  ) => void;
  updateHexAnimations: (dt: number, elapsed: number, animationsEnabled: boolean) => void;
  dispose: () => void;
}

/**
 * Dominant biome-aware 3D height function along normalized hex radius t in [0..1].
 * Strictly flat (0) inside center token clearing (t <= 0.34) and outer road seam (t >= 0.88).
 * Safeguard 2: Forest & Pasture invert/positive-blend dark canopy luminance so nothing sinks!
 */
function sampleDominantHexHeight(
  resource: ResourceType,
  ang: number,
  t: number,
  reliefSeed: number,
  u: number,
  v: number,
  textures: TextureBundle,
  hasRealHeight: boolean,
): number {
  if (t <= 0.34 || t >= 0.88) return 0;
  const uEnv = (t - 0.34) / 0.54;
  // Smooth bell envelope keeping seams crisp and zero
  const env = Math.sin(uEnv * Math.PI);
  const sharpEnv = Math.pow(env, 0.88);
  const smoothEnv = env * env;

  const lum = hasRealHeight ? textures.sampleBiomeHeight(resource, u, v) : 0.5;

  if (resource === 'ore') {
    // Bold craggy alpine ridges matching bright snow peaks in mountains.png
    const ridge = Math.pow(0.5 + 0.5 * Math.cos(ang * 3.0 + reliefSeed), 1.25);
    const spire = Math.pow(0.5 + 0.5 * Math.sin(ang * 5.0 - reliefSeed * 1.4), 1.6);
    const base = (0.28 + ridge * 0.28 + spire * 0.16) * sharpEnv;
    const pngRelief = hasRealHeight ? (lum * 0.58 - 0.08) * sharpEnv : 0;
    return Math.max(0, base * (hasRealHeight ? 0.55 : 1.0) + pngRelief);
  }

  if (resource === 'brick') {
    // Deep stepped Tuscan clay quarry terraces
    const wave = (0.55 + 0.45 * Math.sin(ang * 3.0 + reliefSeed)) * sharpEnv;
    const blend = hasRealHeight ? wave * 0.52 + lum * sharpEnv * 0.48 : wave;
    const step = Math.floor(blend * 4.0) / 4.0;
    return Math.max(0, (step * 0.62 + blend * 0.38) * 0.46);
  }

  if (resource === 'desert') {
    // Sweeping curved Sahara-style dunes
    const dune = 0.5 + 0.5 * Math.sin(ang * 2.0 + t * 5.8 + reliefSeed);
    const ridge = Math.pow(dune, 1.35);
    const base = (0.08 + ridge * 0.24) * smoothEnv;
    const pngRelief = hasRealHeight ? (lum - 0.2) * 0.24 * smoothEnv : 0;
    return Math.max(0, base * 0.72 + pngRelief);
  }

  if (resource === 'wood') {
    // Safeguard 2: Dark pine canopies MUST rise upward, NEVER sink into pits!
    const hill = (0.55 + 0.45 * Math.sin(ang * 3.0 - reliefSeed)) * 0.20 * smoothEnv;
    const canopyLift = hasRealHeight ? (1.0 - lum) * 0.14 * sharpEnv : 0.04 * smoothEnv;
    return Math.max(0, hill + canopyLift);
  }

  if (resource === 'sheep') {
    // Safeguard 2: Gently rolling emerald pastures (strictly positive swells)
    const meadow = (0.58 + 0.42 * Math.cos(ang * 2.0 + reliefSeed)) * 0.14 * smoothEnv;
    const subtle = hasRealHeight ? Math.max(0, 0.75 - lum) * 0.04 * smoothEnv : 0;
    return Math.max(0, meadow + subtle);
  }

  // wheat: Undulating sunlit grain ridges
  const furrow = (0.52 + 0.48 * Math.sin(ang * 4.0 + reliefSeed)) * 0.13 * smoothEnv;
  const grainLift = hasRealHeight ? lum * 0.08 * smoothEnv : 0;
  return Math.max(0, furrow + grainLift);
}

/**
 * Create a high-subdivision (12-ring) pointy-top sculpted hex geometry with
 * LOCKED 0° UV orientation so every tile shares one unified sun lighting direction.
 */
function createSculptedHexGeometry(
  radius: number,
  resource: ResourceType,
  reliefSeed: number,
  textures: TextureBundle,
): {
  geo: THREE.BufferGeometry;
  topVertexCount: number;
  baseT: Float32Array;
  baseAng: Float32Array;
} {
  const corners: Array<[number, number]> = [];
  const s = (Math.sqrt(3) / 2) * radius;
  const h = radius / 2;
  corners.push([0, -radius]); // 0: N
  corners.push([s, -h]); // 1: NE
  corners.push([s, h]); // 2: SE
  corners.push([0, radius]); // 3: S
  corners.push([-s, h]); // 4: SW
  corners.push([-s, -h]); // 5: NW

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const tList: number[] = [];
  const angList: number[] = [];

  const hasRealHeight = textures.biomes[resource].heightField !== null;

  const pushVertex = (x: number, y: number, z: number, tVal: number, angVal: number) => {
    positions.push(x, y, z);
    // LOCKED 0° planar UV mapping -> zero rotated baked shadows!
    const u = 0.5 + (x / radius) * UV_INSET_RADIUS;
    const v = 0.5 - (z / radius) * UV_INSET_RADIUS;
    uvs.push(u, v);
    tList.push(tVal);
    angList.push(angVal);
    return { u, v };
  };

  pushVertex(0, 0, 0, 0, 0);

  const ringStarts: number[] = [0];
  for (let r = 1; r <= HEX_RINGS; r++) {
    const t = r / HEX_RINGS;
    ringStarts.push(positions.length / 3);
    for (let side = 0; side < 6; side++) {
      const c0 = corners[side];
      const c1 = corners[(side + 1) % 6];
      for (let k = 0; k < r; k++) {
        const f = k / r;
        const x = (c0[0] + (c1[0] - c0[0]) * f) * t;
        const z = (c0[1] + (c1[1] - c0[1]) * f) * t;
        const ang = Math.atan2(z, x);
        const u = 0.5 + (x / radius) * UV_INSET_RADIUS;
        const v = 0.5 - (z / radius) * UV_INSET_RADIUS;
        const y = sampleDominantHexHeight(
          resource,
          ang,
          t,
          reliefSeed,
          u,
          v,
          textures,
          hasRealHeight,
        );
        pushVertex(x, y, z, t, ang);
      }
    }
  }

  const topVertexCount = positions.length / 3;

  for (let i = 0; i < 6; i++) {
    const a = ringStarts[1] + i;
    const b = ringStarts[1] + ((i + 1) % 6);
    indices.push(0, b, a);
  }

  for (let r = 2; r <= HEX_RINGS; r++) {
    const innerStart = ringStarts[r - 1];
    const outerStart = ringStarts[r];
    const innerLen = 6 * (r - 1);
    const outerLen = 6 * r;
    for (let side = 0; side < 6; side++) {
      const iBase = side * (r - 1);
      const oBase = side * r;
      for (let k = 0; k < r; k++) {
        const o0 = outerStart + ((oBase + k) % outerLen);
        const o1 = outerStart + ((oBase + k + 1) % outerLen);
        const i0 = innerStart + ((iBase + Math.min(k, r - 1)) % innerLen);
        indices.push(i0, o1, o0);
        if (k < r - 1) {
          const i1 = innerStart + ((iBase + k + 1) % innerLen);
          indices.push(i0, i1, o1);
        }
      }
    }
  }

  // Tight beveled side lip sealing adjacent tiles with zero dark seam gaps
  const skirtStart = positions.length / 3;
  const outerStart = ringStarts[HEX_RINGS];
  const outerLen = 6 * HEX_RINGS;
  const bevelDrop = -0.11;
  for (let i = 0; i < outerLen; i++) {
    const ox = positions[(outerStart + i) * 3];
    const oz = positions[(outerStart + i) * 3 + 2];
    pushVertex(ox * 1.003, bevelDrop, oz * 1.003, 1, 0);
  }
  for (let i = 0; i < outerLen; i++) {
    const iNext = (i + 1) % outerLen;
    const o0 = outerStart + i;
    const o1 = outerStart + iNext;
    const s0 = skirtStart + i;
    const s1 = skirtStart + iNext;
    indices.push(o0, o1, s1);
    indices.push(o0, s1, s0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  return {
    geo,
    topVertexCount,
    baseT: new Float32Array(tList),
    baseAng: new Float32Array(angList),
  };
}

function reapplyHexHeightField(rec: HexSurfaceRecord, textures: TextureBundle) {
  const posAttr = rec.geo.attributes.position as THREE.BufferAttribute;
  const uvAttr = rec.geo.attributes.uv as THREE.BufferAttribute;
  const hasReal = textures.biomes[rec.hex.resource].heightField !== null;

  for (let i = 0; i < rec.topVertexCount; i++) {
    const t = rec.baseT[i];
    if (t <= 0.34 || t >= 0.88) {
      posAttr.setY(i, 0);
      continue;
    }
    const u = uvAttr.getX(i);
    const v = uvAttr.getY(i);
    const y = sampleDominantHexHeight(
      rec.hex.resource,
      rec.baseAng[i],
      t,
      rec.reliefSeed,
      u,
      v,
      textures,
      hasReal,
    );
    posAttr.setY(i, y);
  }
  posAttr.needsUpdate = true;
  // Safeguard 2: Recompute vertex normals so 32° amber sun rakes crisp relief shadows
  rec.geo.computeVertexNormals();
  rec.geo.computeBoundingSphere();
}

interface InstEntry {
  matrix: THREE.Matrix4;
  color?: THREE.Color;
  phase?: number;
}

function makeInstanceStore(
  entries: InstEntry[],
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  opts: {
    castShadow?: boolean;
    receiveShadow?: boolean;
    parent: THREE.Group;
    geos: THREE.BufferGeometry[];
    mats: THREE.Material[];
    swayGroups?: SwayGroup[];
    swayKind?: SwayGroup['kind'];
  },
): THREE.InstancedMesh | null {
  if (entries.length === 0) return null;
  opts.geos.push(geo);
  opts.mats.push(mat);
  const mesh = new THREE.InstancedMesh(geo, mat, entries.length);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  const baseMatrices = new Float32Array(entries.length * 16);
  const phases = new Float32Array(entries.length);
  let hasColors = false;

  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    mesh.setMatrixAt(i, e.matrix);
    e.matrix.toArray(baseMatrices, i * 16);
    phases[i] = e.phase ?? i * 0.73;
    if (e.color) {
      mesh.setColorAt(i, e.color);
      hasColors = true;
    }
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (hasColors && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  if (opts.swayKind) {
    mesh.frustumCulled = false;
    opts.swayGroups?.push({
      mesh,
      baseMatrices,
      phases,
      kind: opts.swayKind,
    });
  }
  opts.parent.add(mesh);
  return mesh;
}

function composeMatrix(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz));
  m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz));
  return m;
}

// Reusable scratch objects (zero GC inside animation loop)
const _tmpMat = new THREE.Matrix4();
const _tmpPos = new THREE.Vector3();
const _tmpQuat = new THREE.Quaternion();
const _tmpScale = new THREE.Vector3();
const _tmpEuler = new THREE.Euler();

// ============================================================================
// Miniature Biome Landmarks (multi-part handcrafted diorama accents)
// ============================================================================

function buildWindmillLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  phase: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  windmills: WindmillAnimItem[],
  textures: TextureBundle,
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const baseGeo = new THREE.CylinderGeometry(0.11, 0.165, 0.42, 8);
  const galleryGeo = new THREE.CylinderGeometry(0.135, 0.135, 0.032, 8);
  const capGeo = new THREE.ConeGeometry(0.132, 0.14, 8);
  const doorGeo = new THREE.BoxGeometry(0.065, 0.11, 0.03);
  const hubGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.065, 8);
  hubGeo.rotateX(Math.PI / 2);
  const armGeo = new THREE.BoxGeometry(0.02, 0.40, 0.015);
  const sailGeo = new THREE.BoxGeometry(0.088, 0.30, 0.008);
  geos.push(baseGeo, galleryGeo, capGeo, doorGeo, hubGeo, armGeo, sailGeo);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xe6d8c0,
    bumpMap: textures.stoneBump,
    bumpScale: 0.025,
    roughness: 0.86,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8f4328, roughness: 0.72 });
  const timberMat = new THREE.MeshStandardMaterial({ color: 0x5c3c24, roughness: 0.84 });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0xfbf5e6, roughness: 0.88 });
  mats.push(stoneMat, roofMat, timberMat, clothMat);

  const tower = new THREE.Mesh(baseGeo, stoneMat);
  tower.position.y = 0.21;
  tower.castShadow = true;
  tower.receiveShadow = true;

  const gallery = new THREE.Mesh(galleryGeo, timberMat);
  gallery.position.y = 0.34;
  gallery.castShadow = true;

  const cap = new THREE.Mesh(capGeo, roofMat);
  cap.position.y = 0.49;
  cap.castShadow = true;

  const door = new THREE.Mesh(doorGeo, timberMat);
  door.position.set(0, 0.055, 0.145);

  const blades = new THREE.Group();
  blades.position.set(0, 0.41, 0.145);

  const hub = new THREE.Mesh(hubGeo, timberMat);
  blades.add(hub);
  for (let i = 0; i < 4; i++) {
    const spoke = new THREE.Group();
    spoke.rotation.z = (i * Math.PI) / 2;
    const arm = new THREE.Mesh(armGeo, timberMat);
    arm.position.y = 0.19;
    arm.castShadow = true;
    const sail = new THREE.Mesh(sailGeo, clothMat);
    sail.position.set(0.05, 0.22, 0.008);
    sail.castShadow = true;
    spoke.add(arm, sail);
    blades.add(spoke);
  }
  windmills.push({ blades, phase });

  g.add(tower, gallery, cap, door, blades);
  return g;
}

function buildBarnAndHaystacksLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const wallGeo = new THREE.BoxGeometry(0.24, 0.17, 0.19);
  const roofGeo = new THREE.ConeGeometry(0.195, 0.14, 4);
  roofGeo.rotateY(Math.PI / 4);
  const doorGeo = new THREE.BoxGeometry(0.08, 0.10, 0.02);
  const baleGeo = new THREE.CylinderGeometry(0.055, 0.06, 0.07, 10);
  geos.push(wallGeo, roofGeo, doorGeo, baleGeo);

  const barnMat = new THREE.MeshStandardMaterial({ color: 0x9b3e28, roughness: 0.78 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x5f4633, roughness: 0.85 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf4e8d2, roughness: 0.82 });
  const hayMat = new THREE.MeshStandardMaterial({ color: 0xdca83b, roughness: 0.92 });
  mats.push(barnMat, roofMat, trimMat, hayMat);

  const wall = new THREE.Mesh(wallGeo, barnMat);
  wall.position.y = 0.085;
  wall.castShadow = true;
  wall.receiveShadow = true;

  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.scale.set(1.18, 0.95, 0.98);
  roof.position.y = 0.23;
  roof.castShadow = true;

  const door = new THREE.Mesh(doorGeo, trimMat);
  door.position.set(0, 0.05, 0.092);

  g.add(wall, roof, door);

  const hayOffsets = [
    [0.20, 0.035, 0.04],
    [0.18, 0.035, -0.09],
    [0.28, 0.035, -0.02],
  ];
  for (const [hx, hy, hz] of hayOffsets) {
    const bale = new THREE.Mesh(baleGeo, hayMat);
    bale.position.set(hx, hy, hz);
    bale.castShadow = true;
    bale.receiveShadow = true;
    g.add(bale);
  }
  return g;
}

function buildForestCabinLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const bodyGeo = new THREE.BoxGeometry(0.22, 0.14, 0.17);
  const roofGeo = new THREE.ConeGeometry(0.185, 0.125, 4);
  roofGeo.rotateY(Math.PI / 4);
  const chimneyGeo = new THREE.BoxGeometry(0.045, 0.12, 0.045);
  const porchGeo = new THREE.BoxGeometry(0.20, 0.022, 0.07);
  const doorGeo = new THREE.BoxGeometry(0.05, 0.085, 0.015);
  geos.push(bodyGeo, roofGeo, chimneyGeo, porchGeo, doorGeo);

  const logMat = new THREE.MeshStandardMaterial({ color: 0x6e472b, roughness: 0.86 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x3b4d37, roughness: 0.82 });
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x858077, roughness: 0.90 });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xf7b955,
    emissive: 0xd97706,
    emissiveIntensity: 0.48,
    roughness: 0.5,
  });
  mats.push(logMat, roofMat, stoneMat, glowMat);

  const body = new THREE.Mesh(bodyGeo, logMat);
  body.position.y = 0.07;
  body.castShadow = true;
  body.receiveShadow = true;

  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.scale.set(1.16, 1.0, 0.94);
  roof.position.y = 0.19;
  roof.castShadow = true;

  const chim = new THREE.Mesh(chimneyGeo, stoneMat);
  chim.position.set(0.07, 0.21, -0.04);
  chim.castShadow = true;

  const porch = new THREE.Mesh(porchGeo, logMat);
  porch.position.set(0, 0.011, 0.115);

  const door = new THREE.Mesh(doorGeo, glowMat);
  door.position.set(-0.02, 0.045, 0.086);

  g.add(body, roof, chim, porch, door);
  return g;
}

function buildLogStackLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const logGeo = new THREE.CylinderGeometry(0.032, 0.034, 0.26, 7);
  logGeo.rotateZ(Math.PI / 2);
  geos.push(logGeo);
  const barkMat = new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.9 });
  mats.push(barkMat);

  const rows = [
    [-0.048, 0.032],
    [0.015, 0.032],
    [0.075, 0.032],
    [-0.016, 0.086],
    [0.045, 0.086],
    [0.015, 0.138],
  ];
  for (const [rz, ry] of rows) {
    const m = new THREE.Mesh(logGeo, barkMat);
    m.position.set(0, ry, rz);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

function buildKilnLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const domeGeo = new THREE.SphereGeometry(0.15, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const baseGeo = new THREE.CylinderGeometry(0.155, 0.175, 0.08, 10);
  const flueGeo = new THREE.CylinderGeometry(0.042, 0.056, 0.26, 8);
  const mouthGeo = new THREE.BoxGeometry(0.085, 0.075, 0.04);
  geos.push(domeGeo, baseGeo, flueGeo, mouthGeo);

  const clayMat = new THREE.MeshStandardMaterial({ color: 0x9b4d31, roughness: 0.86 });
  const darkClayMat = new THREE.MeshStandardMaterial({ color: 0x6e3522, roughness: 0.9 });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xff8b3d,
    emissive: 0xea580c,
    emissiveIntensity: 0.85,
    roughness: 0.5,
  });
  mats.push(clayMat, darkClayMat, emberMat);

  const base = new THREE.Mesh(baseGeo, clayMat);
  base.position.y = 0.04;
  base.castShadow = true;
  base.receiveShadow = true;

  const dome = new THREE.Mesh(domeGeo, clayMat);
  dome.position.y = 0.075;
  dome.castShadow = true;

  const flue = new THREE.Mesh(flueGeo, darkClayMat);
  flue.position.set(-0.02, 0.22, -0.04);
  flue.castShadow = true;

  const mouth = new THREE.Mesh(mouthGeo, emberMat);
  mouth.position.set(0, 0.05, 0.145);

  g.add(base, dome, flue, mouth);
  return g;
}

function buildQuarryCartLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const railGeo = new THREE.BoxGeometry(0.42, 0.015, 0.02);
  const sleeperGeo = new THREE.BoxGeometry(0.03, 0.012, 0.14);
  const tubGeo = new THREE.BoxGeometry(0.18, 0.095, 0.12);
  const wheelGeo = new THREE.CylinderGeometry(0.028, 0.028, 0.02, 8);
  wheelGeo.rotateX(Math.PI / 2);
  const brickGeo = new THREE.BoxGeometry(0.075, 0.042, 0.04);
  geos.push(railGeo, sleeperGeo, tubGeo, wheelGeo, brickGeo);

  const ironMat = new THREE.MeshStandardMaterial({ color: 0x454a52, roughness: 0.45, metalness: 0.65 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b472a, roughness: 0.84 });
  const brickMat = new THREE.MeshStandardMaterial({ color: 0xc25432, roughness: 0.78 });
  mats.push(ironMat, woodMat, brickMat);

  for (const rz of [-0.048, 0.048]) {
    const r = new THREE.Mesh(railGeo, ironMat);
    r.position.set(0, 0.018, rz);
    g.add(r);
  }
  for (let i = -2; i <= 2; i++) {
    const s = new THREE.Mesh(sleeperGeo, woodMat);
    s.position.set(i * 0.085, 0.008, 0);
    g.add(s);
  }

  const tub = new THREE.Mesh(tubGeo, woodMat);
  tub.position.set(0, 0.085, 0);
  tub.castShadow = true;
  g.add(tub);

  for (const wx of [-0.055, 0.055]) {
    for (const wz of [-0.055, 0.055]) {
      const w = new THREE.Mesh(wheelGeo, ironMat);
      w.position.set(wx, 0.032, wz);
      g.add(w);
    }
  }
  for (const [bx, by, bz] of [
    [-0.035, 0.14, 0],
    [0.035, 0.14, 0],
    [0, 0.175, 0],
  ]) {
    const br = new THREE.Mesh(brickGeo, brickMat);
    br.position.set(bx, by, bz);
    br.castShadow = true;
    g.add(br);
  }
  return g;
}

function buildStoneWellLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const rimGeo = new THREE.CylinderGeometry(0.105, 0.115, 0.09, 10);
  const waterGeo = new THREE.CircleGeometry(0.078, 10);
  waterGeo.rotateX(-Math.PI / 2);
  const postGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.22, 6);
  const roofGeo = new THREE.ConeGeometry(0.135, 0.095, 4);
  roofGeo.rotateY(Math.PI / 4);
  geos.push(rimGeo, waterGeo, postGeo, roofGeo);

  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xa69f92, roughness: 0.88 });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x2688a8, roughness: 0.18, metalness: 0.15 });
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x624127, roughness: 0.84 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x8b4628, roughness: 0.78 });
  mats.push(stoneMat, waterMat, woodMat, roofMat);

  const rim = new THREE.Mesh(rimGeo, stoneMat);
  rim.position.y = 0.045;
  rim.castShadow = true;
  rim.receiveShadow = true;
  const w = new THREE.Mesh(waterGeo, waterMat);
  w.position.y = 0.092;
  const p1 = new THREE.Mesh(postGeo, woodMat);
  p1.position.set(-0.088, 0.16, 0);
  p1.castShadow = true;
  const p2 = new THREE.Mesh(postGeo, woodMat);
  p2.position.set(0.088, 0.16, 0);
  p2.castShadow = true;
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = 0.28;
  roof.castShadow = true;

  g.add(rim, w, p1, p2, roof);
  return g;
}

function buildSheepPenLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const postGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.095, 6);
  const railGeo = new THREE.BoxGeometry(0.32, 0.016, 0.016);
  geos.push(postGeo, railGeo);
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x7c5838, roughness: 0.88 });
  mats.push(woodMat);

  const half = 0.16;
  const corners = [
    [-half, -half],
    [half, -half],
    [half, half],
    [-half, half],
  ];
  for (const [px, pz] of corners) {
    const p = new THREE.Mesh(postGeo, woodMat);
    p.position.set(px, 0.048, pz);
    p.castShadow = true;
    g.add(p);
  }
  // 3 enclosed sides leaving one open gate facing the meadow
  const rails: Array<[number, number, number]> = [
    [0, -half, 0],
    [-half, 0, Math.PI / 2],
    [half, 0, Math.PI / 2],
  ];
  for (const [rx, rz, ry] of rails) {
    for (const h of [0.036, 0.074]) {
      const bar = new THREE.Mesh(railGeo, woodMat);
      bar.position.set(rx, h, rz);
      bar.rotation.y = ry;
      bar.castShadow = true;
      g.add(bar);
    }
  }
  return g;
}

function buildSandstoneArchLandmark(
  x: number,
  y: number,
  z: number,
  rotY: number,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): THREE.Group {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;

  const archGeo = new THREE.TorusGeometry(0.16, 0.055, 6, 12, Math.PI);
  const baseGeo = new THREE.CylinderGeometry(0.068, 0.095, 0.14, 7);
  geos.push(archGeo, baseGeo);
  const sandMat = new THREE.MeshStandardMaterial({ color: 0xc98b55, roughness: 0.90 });
  mats.push(sandMat);

  const arch = new THREE.Mesh(archGeo, sandMat);
  arch.position.y = 0.12;
  arch.castShadow = true;
  arch.receiveShadow = true;
  const p1 = new THREE.Mesh(baseGeo, sandMat);
  p1.position.set(-0.16, 0.07, 0);
  p1.castShadow = true;
  const p2 = new THREE.Mesh(baseGeo, sandMat);
  p2.position.set(0.16, 0.07, 0);
  p2.castShadow = true;

  g.add(arch, p1, p2);
  return g;
}

export function buildTerrainDiorama(
  board: BoardState,
  textures: TextureBundle,
): TerrainDioramaHandle {
  const root = new THREE.Group();
  root.name = 'hexhaven_realism_diorama';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const swayGroups: SwayGroup[] = [];
  const windmills: WindmillAnimItem[] = [];
  const hexHighlightRings = new Map<string, THREE.Mesh>();
  const hexRobberRings = new Map<string, THREE.Mesh>();
  const hexHitMeshes: THREE.Mesh[] = [];
  const topPipRings: THREE.Group[] = [];
  const vertexHitMeshes: THREE.Mesh[] = [];
  const hexAnimMap = new Map<string, HexAnimState>();
  const hexLiftMap = new Map<string, number>();
  const tokenPopMap = new Map<string, number>();
  const hexCentersXZ: Array<{ x: number; z: number }> = [];
  const hexSurfaceRecords: HexSurfaceRecord[] = [];
  const hexMatsByResource: Record<ResourceType, THREE.MeshStandardMaterial[]> = {
    wood: [],
    brick: [],
    wheat: [],
    sheep: [],
    ore: [],
    desert: [],
  };
  let currentBlockedHexId: string | null = board.robberHexId;

  const R = board.stats.hexSize * BOARD_SCALE;

  // Shared coastal cliff & sandy beach geometry
  const cliffShape = createPointyHexShape(R * 1.008);
  const cliffGeo = new THREE.ExtrudeGeometry(cliffShape, {
    depth: HEX_TOP_Y + 0.36,
    bevelEnabled: false,
  });
  cliffGeo.rotateX(-Math.PI / 2);
  cliffGeo.translate(0, -0.36, 0);
  geos.push(cliffGeo);

  const cliffMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.cliffRock.map,
    bumpMap: textures.cliffRock.bumpMap,
    bumpScale: 0.08,
    roughnessMap: textures.cliffRock.roughnessMap,
    roughness: 0.9,
    metalness: 0.03,
  });
  mats.push(cliffMat);

  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  mats.push(hitMat);

  const hexHitGeo = new THREE.CylinderGeometry(R * 0.96, R * 0.96, 0.24, 6);
  geos.push(hexHitGeo);

  const borderShape = createPointyHexShape(R * 0.97);
  const borderHole = new THREE.Path(createPointyHexShape(R * 0.87).getPoints(6).reverse());
  borderShape.holes.push(borderHole);
  const borderRingGeo = new THREE.ShapeGeometry(borderShape);
  borderRingGeo.rotateX(-Math.PI / 2);
  geos.push(borderRingGeo);

  const dimHexShape = createPointyHexShape(R * 0.96);
  const dimHexGeo = new THREE.ShapeGeometry(dimHexShape);
  dimHexGeo.rotateX(-Math.PI / 2);
  geos.push(dimHexGeo);

  const dimVeilMat = new THREE.MeshBasicMaterial({
    color: 0x161210,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  mats.push(dimVeilMat);

  const hlRingMat = new THREE.MeshBasicMaterial({
    color: 0x22d3ee,
    transparent: true,
    opacity: 0.86,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const robberRingMat = new THREE.MeshBasicMaterial({
    color: 0xdc2626,
    transparent: true,
    opacity: 0.88,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  mats.push(hlRingMat, robberRingMat);

  // Subtle instanced prop collectors (zero sparkles/motes/smoke!)
  const trunkEntries: InstEntry[] = [];
  const tier1Entries: InstEntry[] = [];
  const tier2Entries: InstEntry[] = [];
  const tier3Entries: InstEntry[] = [];
  const graniteRockEntries: InstEntry[] = [];
  const snowPeakEntries: InstEntry[] = [];
  const snowCapEntries: InstEntry[] = [];
  const cliffBoulderEntries: InstEntry[] = [];
  const palmTrunkEntries: InstEntry[] = [];
  const palmFrondEntries: InstEntry[] = [];
  const sheepBodyEntries: InstEntry[] = [];
  const sheepHeadEntries: InstEntry[] = [];
  const sheepShadowEntries: InstEntry[] = [];
  const sheepLoops: SheepLoopItem[] = [];
  const beachEntries: InstEntry[] = [];
  const contactShadowEntries: InstEntry[] = [];

  const addContactShadow = (wx: number, wy: number, wz: number, radius: number) => {
    contactShadowEntries.push({
      matrix: composeMatrix(wx, wy + 0.015, wz, -Math.PI / 2, 0, 0, radius, radius, 1),
    });
  };

  let maxDistWorld = 0;

  for (const hex of board.hexes) {
    const xz = boardToWorldXZ(hex.center.x, hex.center.y);
    hexCentersXZ.push(xz);
    const d = Math.hypot(xz.x, xz.z) + R;
    if (d > maxDistWorld) maxDistWorld = d;

    const rng = seededRng(`${board.seed}::${hex.q},${hex.r}::${hex.id}`);
    const reliefSeed = rng() * Math.PI * 2;
    const isBlocked = hex.id === board.robberHexId;

    const hexGroup = new THREE.Group();
    hexGroup.position.set(xz.x, 0, xz.z);
    root.add(hexGroup);

    // Subtle deterministic natural tint shift per hex (breaks repetition WITHOUT rotating shadows!)
    const tintShift = 0.94 + rng() * 0.13;
    const tileTint = new THREE.Color(tintShift, tintShift, tintShift);
    if (hex.resource === 'wood') {
      tileTint.offsetHSL((rng() - 0.5) * 0.035, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.03);
    } else if (hex.resource === 'wheat') {
      tileTint.offsetHSL((rng() - 0.5) * 0.02, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.025);
    } else if (hex.resource === 'brick') {
      tileTint.offsetHSL((rng() - 0.5) * 0.025, (rng() - 0.5) * 0.05, (rng() - 0.5) * 0.03);
    } else if (hex.resource === 'ore') {
      tileTint.offsetHSL(0, 0, (rng() - 0.5) * 0.05);
    }

    // Coastal limestone cliff base
    const cliffMesh = new THREE.Mesh(cliffGeo, cliffMat);
    cliffMesh.receiveShadow = true;
    cliffMesh.castShadow = true;
    hexGroup.add(cliffMesh);

    // Sculpted 12-ring top terrain with LOCKED 0° UV orientation
    const pbr = textures.biomes[hex.resource];
    const hexMat = new THREE.MeshStandardMaterial({
      color: tileTint,
      map: pbr.map,
      bumpMap: pbr.bumpMap,
      bumpScale:
        hex.resource === 'ore'
          ? 0.16
          : hex.resource === 'brick'
            ? 0.12
            : hex.resource === 'wood'
              ? 0.095
              : 0.075,
      roughnessMap: pbr.roughnessMap,
      roughness: 0.9,
      metalness: 0.02,
      envMapIntensity: 0.36,
    });
    mats.push(hexMat);
    hexMatsByResource[hex.resource].push(hexMat);

    const builtGeo = createSculptedHexGeometry(R * 0.998, hex.resource, reliefSeed, textures);
    geos.push(builtGeo.geo);
    hexSurfaceRecords.push({
      hex,
      geo: builtGeo.geo,
      mat: hexMat,
      topVertexCount: builtGeo.topVertexCount,
      baseT: builtGeo.baseT,
      baseAng: builtGeo.baseAng,
      reliefSeed,
    });

    const topMesh = new THREE.Mesh(builtGeo.geo, hexMat);
    topMesh.position.y = HEX_TOP_Y;
    topMesh.receiveShadow = true;
    topMesh.castShadow = true;
    hexGroup.add(topMesh);

    // Port highlight ring, Robber blocked ring & subtle dimming veil
    const hlRing = new THREE.Mesh(borderRingGeo, hlRingMat);
    hlRing.position.y = HEX_TOP_Y + 0.045;
    hlRing.visible = false;
    hexGroup.add(hlRing);
    hexHighlightRings.set(hex.id, hlRing);

    const robRing = new THREE.Mesh(borderRingGeo, robberRingMat);
    robRing.position.y = HEX_TOP_Y + 0.05;
    robRing.visible = isBlocked;
    hexGroup.add(robRing);
    hexRobberRings.set(hex.id, robRing);

    const dimVeil = new THREE.Mesh(dimHexGeo, dimVeilMat);
    dimVeil.position.y = HEX_TOP_Y + 0.032;
    dimVeil.visible = isBlocked;
    hexGroup.add(dimVeil);

    // Clean warm amber rim flash ring for dice-roll feedback (zero glitter/particles!)
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    mats.push(flashMat);
    const flashRing = new THREE.Mesh(borderRingGeo, flashMat);
    flashRing.position.y = HEX_TOP_Y + 0.058;
    flashRing.visible = false;
    hexGroup.add(flashRing);

    hexAnimMap.set(hex.id, {
      hex,
      group: hexGroup,
      flashRing,
      flashMat,
      dimVeil,
      pulseTimer: -1,
      pulseDuration: 0.95,
    });
    hexLiftMap.set(hex.id, 0);
    tokenPopMap.set(hex.id, 1);

    // Isolated invisible raycast proxy (tall props NEVER block pointer clicks)
    const hitMesh = new THREE.Mesh(hexHitGeo, hitMat);
    hitMesh.position.set(xz.x, HEX_TOP_Y + 0.08, xz.z);
    hitMesh.userData = { hexId: hex.id };
    root.add(hitMesh);
    hexHitMeshes.push(hitMesh);

    // Helper: sample height on this tile for flush prop grounding
    const hasRealH = textures.biomes[hex.resource].heightField !== null;
    const sampleLocalY = (lx: number, lz: number) => {
      const distNorm = Math.min(1, Math.hypot(lx, lz) / (R * 0.866));
      const ang = Math.atan2(lz, lx);
      const u = 0.5 + (lx / R) * UV_INSET_RADIUS;
      const v = 0.5 - (lz / R) * UV_INSET_RADIUS;
      return (
        HEX_TOP_Y +
        sampleDominantHexHeight(
          hex.resource,
          ang,
          distNorm,
          reliefSeed,
          u,
          v,
          textures,
          hasRealH,
        )
      );
    };

    const pickRingPos = (rMin: number, rMax: number, angle: number) => {
      const dist = R * (rMin + rng() * (rMax - rMin));
      const lx = Math.cos(angle) * dist;
      const lz = Math.sin(angle) * dist;
      return { lx, lz, wx: xz.x + lx, wz: xz.z + lz, wy: sampleLocalY(lx, lz) };
    };

    // Unique per-tile archetype flag so matching biomes look genuinely distinct
    const variant = Math.floor(rng() * 2);

    if (hex.resource === 'wood') {
      // Lush multi-tiered irregular pine/spruce groves (NEVER single cones!)
      const treeCount = 7 + Math.floor(rng() * 3);
      for (let i = 0; i < treeCount; i++) {
        const ang = (i / treeCount) * Math.PI * 2 + (rng() - 0.5) * 0.42;
        const p = pickRingPos(0.49, 0.78, ang);
        const sc = 0.82 + rng() * 0.44;
        const phase = rng() * Math.PI * 2;
        const hueShift = (rng() - 0.5) * 0.05;
        const basePine = new THREE.Color(variant === 0 ? 0x265429 : 0x356431);
        const crownCol1 = basePine.clone().offsetHSL(hueShift, (rng() - 0.5) * 0.06, -0.02);
        const crownCol2 = basePine.clone().offsetHSL(hueShift, 0.02, 0.04);
        const crownCol3 = basePine.clone().offsetHSL(hueShift, 0.04, 0.08);

        // Dark bark trunk
        trunkEntries.push({
          matrix: composeMatrix(p.wx, p.wy + 0.14 * sc, p.wz, 0, rng() * Math.PI, 0, sc, sc, sc),
          phase,
          color: new THREE.Color(0x5b3c24),
        });
        // 3 stacked irregular foliage bough tiers
        const rY = rng() * Math.PI * 2;
        tier1Entries.push({
          matrix: composeMatrix(p.wx, p.wy + 0.28 * sc, p.wz, 0, rY, 0, sc * 1.05, sc, sc * 1.05),
          color: crownCol1,
          phase,
        });
        tier2Entries.push({
          matrix: composeMatrix(
            p.wx,
            p.wy + 0.42 * sc,
            p.wz,
            0,
            rY + 0.52,
            0,
            sc * 0.82,
            sc * 0.92,
            sc * 0.82,
          ),
          color: crownCol2,
          phase,
        });
        tier3Entries.push({
          matrix: composeMatrix(
            p.wx,
            p.wy + 0.54 * sc,
            p.wz,
            0,
            rY + 1.05,
            0,
            sc * 0.56,
            sc * 0.86,
            sc * 0.56,
          ),
          color: crownCol3,
          phase,
        });
        addContactShadow(p.wx, p.wy, p.wz, 0.34 * sc);
      }

      // Unique landmark: Timber Log Cabin OR Logging Timber Stack + Mossy Granite Boulders
      const lAng = rng() * Math.PI * 2;
      const lp = pickRingPos(0.54, 0.68, lAng);
      if (variant === 0) {
        root.add(buildForestCabinLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.44);
      } else {
        root.add(buildLogStackLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.36);
        const bp = pickRingPos(0.54, 0.72, lAng + Math.PI);
        graniteRockEntries.push({
          matrix: composeMatrix(bp.wx, bp.wy + 0.08, bp.wz, rng() * 0.4, rng() * Math.PI, 0, 1.1, 0.75, 1.0),
          color: new THREE.Color(0x6d7568),
        });
        addContactShadow(bp.wx, bp.wy, bp.wz, 0.28);
      }
    } else if (hex.resource === 'ore') {
      // Towering craggy multi-peak alpine spires with snow caps + dark granite scree
      const peakCount = 3 + (variant === 0 ? 1 : 0);
      for (let i = 0; i < peakCount; i++) {
        const ang = (i / peakCount) * Math.PI * 2 + rng() * 0.55;
        const p = pickRingPos(0.50, 0.68, ang);
        const hScale = 0.92 + rng() * 0.52;
        const wScale = 0.85 + rng() * 0.36;
        const ry = rng() * Math.PI * 2;
        const rockTone = new THREE.Color(0x5c6470).offsetHSL(0, 0, (rng() - 0.5) * 0.08);
        snowPeakEntries.push({
          matrix: composeMatrix(p.wx, p.wy + 0.30 * hScale, p.wz, 0, ry, 0, wScale, hScale, wScale),
          color: rockTone,
        });
        snowCapEntries.push({
          matrix: composeMatrix(
            p.wx,
            p.wy + 0.54 * hScale,
            p.wz,
            0,
            ry,
            0,
            wScale * 0.58,
            hScale * 0.46,
            wScale * 0.58,
          ),
          color: new THREE.Color(0xf2f6fa),
        });
        addContactShadow(p.wx, p.wy, p.wz, 0.56 * wScale);
      }
      // Faceted granite scree boulders around alpine base
      for (let i = 0; i < 4; i++) {
        const bp = pickRingPos(0.48, 0.78, rng() * Math.PI * 2);
        const rs = 0.65 + rng() * 0.65;
        graniteRockEntries.push({
          matrix: composeMatrix(bp.wx, bp.wy + 0.06 * rs, bp.wz, rng() * 0.6, rng() * Math.PI, 0, rs, rs * 0.72, rs * 0.9),
          color: new THREE.Color(0x4a525e).offsetHSL(0, 0, (rng() - 0.5) * 0.08),
        });
        addContactShadow(bp.wx, bp.wy, bp.wz, 0.24 * rs);
      }
    } else if (hex.resource === 'wheat') {
      // Unique landmark: Tall Spinning Windmill OR Harvest Barn + Golden Haystacks
      const lAng = -Math.PI * 0.35 + (rng() - 0.5) * 0.85;
      const lp = pickRingPos(0.55, 0.70, lAng);
      if (variant === 0) {
        root.add(buildWindmillLandmark(lp.wx, lp.wy - 0.01, lp.wz, 0.42 + (rng() - 0.5) * 0.4, rng() * Math.PI * 2, geos, mats, windmills, textures));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.40);
      } else {
        root.add(buildBarnAndHaystacksLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.48);
      }
      // Accent rock / boundary boulder opposite landmark
      const op = pickRingPos(0.60, 0.76, lAng + Math.PI);
      graniteRockEntries.push({
        matrix: composeMatrix(op.wx, op.wy + 0.04, op.wz, rng() * 0.3, rng() * Math.PI, 0, 0.65, 0.45, 0.62),
        color: new THREE.Color(0xb29972),
      });
    } else if (hex.resource === 'sheep') {
      // Unique landmark: Circular Stone Well OR Wooden Split-Rail Sheep Pen
      const lAng = rng() * Math.PI * 2;
      const lp = pickRingPos(0.56, 0.70, lAng);
      if (variant === 0) {
        root.add(buildStoneWellLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.28);
      } else {
        root.add(buildSheepPenLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
      }

      // 3 sculpted white sheep grazing on gentle meadow loops
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2 + rng() * 0.7;
        const p = pickRingPos(0.50, 0.72, ang);
        const sc = 0.90 + rng() * 0.28;
        const phase = rng() * Math.PI * 2;
        const bodyIdx = sheepBodyEntries.length;
        const headIdx = sheepHeadEntries.length;
        const shIdx = sheepShadowEntries.length;

        sheepBodyEntries.push({
          matrix: composeMatrix(p.wx, p.wy + 0.078 * sc, p.wz, 0, ang, 0, sc * 1.15, sc * 0.85, sc * 0.82),
          color: new THREE.Color(0xf8f4e8),
        });
        sheepHeadEntries.push({
          matrix: composeMatrix(p.wx + Math.cos(ang) * 0.1 * sc, p.wy + 0.095 * sc, p.wz + Math.sin(ang) * 0.1 * sc, 0, ang, 0, sc, sc, sc),
          color: new THREE.Color(0x3a2f26),
        });
        sheepShadowEntries.push({
          matrix: composeMatrix(p.wx, p.wy + 0.016, p.wz, -Math.PI / 2, 0, 0, 0.24 * sc, 0.20 * sc, 1),
        });
        sheepLoops.push({
          bodyIndex: bodyIdx,
          headIndex: headIdx,
          shadowIndex: shIdx,
          cx: p.wx,
          cz: p.wz,
          rx: 0.13 + rng() * 0.07,
          rz: 0.09 + rng() * 0.06,
          speed: 0.26 + rng() * 0.14,
          phase,
          scale: sc,
        });
      }
    } else if (hex.resource === 'brick') {
      // Unique landmark: Arched Brick Kiln OR Quarry Cart on Rails
      const lAng = rng() * Math.PI * 2;
      const lp = pickRingPos(0.55, 0.68, lAng);
      if (variant === 0) {
        root.add(buildKilnLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.36);
      } else {
        root.add(buildQuarryCartLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.36);
      }
      // Terracotta quarry boulders
      for (let i = 0; i < 3; i++) {
        const bp = pickRingPos(0.50, 0.78, lAng + 1.4 + i * 1.3);
        const rs = 0.72 + rng() * 0.55;
        graniteRockEntries.push({
          matrix: composeMatrix(bp.wx, bp.wy + 0.07 * rs, bp.wz, rng() * 0.35, rng() * Math.PI, 0, rs * 1.1, rs * 0.68, rs),
          color: new THREE.Color(0xa85636).offsetHSL(0, 0, (rng() - 0.5) * 0.07),
        });
        addContactShadow(bp.wx, bp.wy, bp.wz, 0.28 * rs);
      }
    } else if (hex.resource === 'desert') {
      // Unique landmark: Carved Sandstone Arch OR Date-Palm Oasis
      const lAng = rng() * Math.PI * 2;
      if (variant === 0) {
        const lp = pickRingPos(0.52, 0.66, lAng);
        root.add(buildSandstoneArchLandmark(lp.wx, lp.wy - 0.01, lp.wz, rng() * Math.PI * 2, geos, mats));
        addContactShadow(lp.wx, lp.wy, lp.wz, 0.42);
      } else {
        // Sunken turquoise oasis pool + swaying multi-frond date palms
        const op = pickRingPos(0.54, 0.64, lAng);
        const poolGeo = new THREE.CircleGeometry(0.24, 16);
        poolGeo.rotateX(-Math.PI / 2);
        geos.push(poolGeo);
        const poolMat = new THREE.MeshStandardMaterial({
          color: 0x1ca3b8,
          roughness: 0.14,
          metalness: 0.12,
        });
        mats.push(poolMat);
        const pool = new THREE.Mesh(poolGeo, poolMat);
        pool.position.set(op.wx, op.wy + 0.025, op.wz);
        root.add(pool);

        for (let i = 0; i < 3; i++) {
          const pa = lAng + (i - 1) * 0.9;
          const px = op.wx + Math.cos(pa) * 0.26;
          const pz = op.wz + Math.sin(pa) * 0.26;
          const py = sampleLocalY(px - xz.x, pz - xz.z);
          const sc = 0.85 + rng() * 0.36;
          const tilt = 0.18 + rng() * 0.14;
          const phase = rng() * Math.PI * 2;
          palmTrunkEntries.push({
            matrix: composeMatrix(px, py + 0.26 * sc, pz, tilt * Math.sin(pa), pa, tilt * Math.cos(pa), sc, sc, sc),
            color: new THREE.Color(0x7c5938),
          });
          palmFrondEntries.push({
            matrix: composeMatrix(px + Math.sin(pa) * 0.04, py + 0.50 * sc, pz + Math.cos(pa) * 0.04, 0, rng() * Math.PI * 2, 0, sc, sc, sc),
            color: new THREE.Color(0x4b7f36),
            phase,
          });
          addContactShadow(px, py, pz, 0.26 * sc);
        }
      }
      // Subtle desert scree boulders
      for (let i = 0; i < 2; i++) {
        const bp = pickRingPos(0.54, 0.78, lAng + Math.PI + (i - 0.5) * 0.8);
        graniteRockEntries.push({
          matrix: composeMatrix(bp.wx, bp.wy + 0.05, bp.wz, rng() * 0.3, rng() * Math.PI, 0, 0.85, 0.52, 0.78),
          color: new THREE.Color(0xc2935c),
        });
      }
    }
  }

  // Subscribe so async 128×128 PNG heightfields & bump maps snap in seamlessly
  textures.onBiomeTextureUpdate((res, pbr) => {
    for (const m of hexMatsByResource[res]) {
      m.map = pbr.map;
      m.bumpMap = pbr.bumpMap;
      m.roughnessMap = pbr.roughnessMap;
      m.needsUpdate = true;
    }
    if (pbr.heightField) {
      for (const rec of hexSurfaceRecords) {
        if (rec.hex.resource === res) {
          reapplyHexHeightField(rec, textures);
        }
      }
    }
  });

  // ============================================================================
  // Tactile Sandstone Inner Hex Footpaths + Dual Dark Edge Creases & Vertex Pads
  // ============================================================================
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const hexCoordSet = new Set(board.hexes.map((h) => `${h.q},${h.r}`));
  const neighborDirs: Array<[number, number]> = [
    [1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1],
  ];

  const innerEdgeEntries: InstEntry[] = [];
  const innerCreaseEntries: InstEntry[] = [];
  const vertexPadEntries: InstEntry[] = [];
  const vertexRimEntries: InstEntry[] = [];

  for (const edge of board.edges) {
    if (edge.isCoastal) continue;
    const v1 = vertexById.get(edge.v1);
    const v2 = vertexById.get(edge.v2);
    if (!v1 || !v2) continue;
    const p1 = boardToWorldXZ(v1.position.x, v1.position.y);
    const p2 = boardToWorldXZ(v2.position.x, v2.position.y);
    const mx = (p1.x + p2.x) / 2;
    const mz = (p1.z + p2.z) / 2;
    const dx = p2.x - p1.x;
    const dz = p2.z - p1.z;
    const len = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx);

    const pathWidth = R * 0.056;
    const creaseWidth = 0.025;
    innerEdgeEntries.push({
      matrix: composeMatrix(mx, HEX_TOP_Y + 0.016, mz, 0, -angle, 0, len * 0.99, 1, pathWidth),
    });
    const nx = -dz / Math.max(0.001, len);
    const nz = dx / Math.max(0.001, len);
    const offset = pathWidth * 0.5 + creaseWidth * 0.42;
    innerCreaseEntries.push({
      matrix: composeMatrix(mx + nx * offset, HEX_TOP_Y + 0.011, mz + nz * offset, 0, -angle, 0, len * 0.99, 1, creaseWidth),
    });
    innerCreaseEntries.push({
      matrix: composeMatrix(mx - nx * offset, HEX_TOP_Y + 0.011, mz - nz * offset, 0, -angle, 0, len * 0.99, 1, creaseWidth),
    });
  }

  for (const v of board.vertices) {
    const xz = boardToWorldXZ(v.position.x, v.position.y);
    vertexPadEntries.push({
      matrix: composeMatrix(xz.x, HEX_TOP_Y + 0.015, xz.z, 0, 0, 0, 1, 1, 1),
    });
    vertexRimEntries.push({
      matrix: composeMatrix(xz.x, HEX_TOP_Y + 0.008, xz.z, 0, 0, 0, 1, 1, 1),
    });
  }

  // Coastal rocky boulders & warm sandy beach coves around outer island perimeter
  for (const hex of board.hexes) {
    const xz = boardToWorldXZ(hex.center.x, hex.center.y);
    const cRng = seededRng(`coast::${board.seed}::${hex.q},${hex.r}`);
    for (let dir = 0; dir < 6; dir++) {
      const [dq, dr] = neighborDirs[dir];
      if (hexCoordSet.has(`${hex.q + dq},${hex.r + dr}`)) continue;
      const edgeAngle = -dir * (Math.PI / 3);
      const ex = xz.x + Math.cos(edgeAngle) * (R * 0.96);
      const ez = xz.z + Math.sin(edgeAngle) * (R * 0.96);
      const bScale = 0.72 + cRng() * 0.34;
      cliffBoulderEntries.push({
        matrix: composeMatrix(ex, 0.07, ez, 0.25, -edgeAngle + cRng() * 0.5, 0, 0.44 * bScale, 0.30 * bScale, 0.36 * bScale),
        color: new THREE.Color(0xb6a184).offsetHSL(0, 0, (cRng() - 0.5) * 0.08),
      });
      if (cRng() < 0.7) {
        beachEntries.push({
          matrix: composeMatrix(
            ex + Math.cos(edgeAngle) * 0.36,
            0.032,
            ez + Math.sin(edgeAngle) * 0.36,
            0,
            -edgeAngle,
            0,
            0.96,
            0.09,
            0.46,
          ),
        });
      }
    }
  }

  // ============================================================================
  // Build InstancedMesh Batches (strictly excluded from raycast hit arrays!)
  // ============================================================================
  const footpathGeo = new THREE.BoxGeometry(1, 0.022, 1);
  const footpathMat = new THREE.MeshStandardMaterial({
    color: 0xdcc39a,
    bumpMap: textures.stoneBump,
    bumpScale: 0.032,
    roughness: 0.9,
  });
  makeInstanceStore(innerEdgeEntries, footpathGeo, footpathMat, {
    castShadow: false,
    receiveShadow: true,
    parent: root,
    geos,
    mats,
  });

  const creaseGeo = new THREE.BoxGeometry(1, 0.014, 1);
  const creaseMat = new THREE.MeshStandardMaterial({ color: 0x4b3b2c, roughness: 0.96 });
  makeInstanceStore(innerCreaseEntries, creaseGeo, creaseMat, {
    castShadow: false,
    receiveShadow: true,
    parent: root,
    geos,
    mats,
  });

  const padGeo = new THREE.CylinderGeometry(0.18, 0.20, 0.026, 16);
  const padMat = new THREE.MeshStandardMaterial({
    color: 0xd4c2a3,
    bumpMap: textures.stoneBump,
    bumpScale: 0.025,
    roughness: 0.85,
  });
  makeInstanceStore(vertexPadEntries, padGeo, padMat, {
    castShadow: false,
    receiveShadow: true,
    parent: root,
    geos,
    mats,
  });

  const rimGeo = new THREE.CylinderGeometry(0.21, 0.225, 0.014, 16);
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x514132, roughness: 0.96 });
  makeInstanceStore(vertexRimEntries, rimGeo, rimMat, {
    castShadow: false,
    receiveShadow: true,
    parent: root,
    geos,
    mats,
  });

  // Grounded radial AO contact shadows under every prop
  const csGeo = new THREE.PlaneGeometry(1, 1);
  const csMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  makeInstanceStore(contactShadowEntries, csGeo, csMat, {
    castShadow: false,
    receiveShadow: false,
    parent: root,
    geos,
    mats,
  });

  // Multi-tiered spruce/pine foliage crowns + trunks
  const trunkGeo = new THREE.CylinderGeometry(0.028, 0.044, 0.28, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x624026, roughness: 0.92 });
  makeInstanceStore(trunkEntries, trunkGeo, trunkMat, {
    parent: root,
    geos,
    mats,
  });

  const tier1Geo = new THREE.ConeGeometry(0.20, 0.24, 7);
  const tier2Geo = new THREE.ConeGeometry(0.16, 0.22, 7);
  const tier3Geo = new THREE.ConeGeometry(0.115, 0.20, 6);
  const foliageMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.02,
    flatShading: true,
  });
  makeInstanceStore(tier1Entries, tier1Geo, foliageMat, {
    parent: root,
    geos,
    mats,
    swayGroups,
    swayKind: 'pine',
  });
  makeInstanceStore(tier2Entries, tier2Geo, foliageMat, {
    parent: root,
    geos,
    mats,
    swayGroups,
    swayKind: 'pine',
  });
  makeInstanceStore(tier3Entries, tier3Geo, foliageMat, {
    parent: root,
    geos,
    mats,
    swayGroups,
    swayKind: 'pine',
  });

  // Faceted granite boulders & alpine mountain peaks with snow caps
  const rockGeo = new THREE.DodecahedronGeometry(0.13, 0);
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    bumpMap: textures.stoneBump,
    bumpScale: 0.04,
    roughness: 0.9,
    flatShading: true,
  });
  makeInstanceStore(graniteRockEntries, rockGeo, rockMat, { parent: root, geos, mats });

  const peakGeo = new THREE.ConeGeometry(0.38, 0.68, 7);
  const peakMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    bumpMap: textures.stoneBump,
    bumpScale: 0.06,
    roughness: 0.86,
    flatShading: true,
  });
  makeInstanceStore(snowPeakEntries, peakGeo, peakMat, { parent: root, geos, mats });

  const capGeo = new THREE.ConeGeometry(0.28, 0.42, 7);
  const capMat = new THREE.MeshStandardMaterial({
    color: 0xf4f7fb,
    roughness: 0.72,
    flatShading: true,
  });
  makeInstanceStore(snowCapEntries, capGeo, capMat, { parent: root, geos, mats });

  // Date palms (desert oasis)
  const pTrunkGeo = new THREE.CylinderGeometry(0.025, 0.042, 0.52, 6);
  const pTrunkMat = new THREE.MeshStandardMaterial({ color: 0x7c5938, roughness: 0.9 });
  makeInstanceStore(palmTrunkEntries, pTrunkGeo, pTrunkMat, { parent: root, geos, mats });

  const frondGeo = new THREE.ConeGeometry(0.20, 0.14, 6);
  frondGeo.scale(1.2, 0.48, 1.2);
  const frondMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, flatShading: true });
  makeInstanceStore(palmFrondEntries, frondGeo, frondMat, {
    parent: root,
    geos,
    mats,
    swayGroups,
    swayKind: 'palm',
  });

  // Animated grazing sheep (body, head, grounded shadow disc)
  const sBodyGeo = new THREE.SphereGeometry(0.072, 10, 8);
  const sHeadGeo = new THREE.SphereGeometry(0.036, 8, 6);
  const sMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const sheepBodyMesh = makeInstanceStore(sheepBodyEntries, sBodyGeo, sMat, {
    parent: root,
    geos,
    mats,
  });
  const sheepHeadMesh = makeInstanceStore(sheepHeadEntries, sHeadGeo, sMat, {
    parent: root,
    geos,
    mats,
  });
  const sheepShMesh = makeInstanceStore(sheepShadowEntries, csGeo, csMat, {
    castShadow: false,
    receiveShadow: false,
    parent: root,
    geos,
    mats,
  });
  if (sheepBodyMesh) sheepBodyMesh.frustumCulled = false;
  if (sheepHeadMesh) sheepHeadMesh.frustumCulled = false;
  if (sheepShMesh) sheepShMesh.frustumCulled = false;

  // Coastal cliff boulders & sandy beach coves
  const cbGeo = new THREE.DodecahedronGeometry(0.62, 0);
  makeInstanceStore(cliffBoulderEntries, cbGeo, cliffMat, { parent: root, geos, mats });

  const beachGeo = new THREE.BoxGeometry(1, 1, 1);
  const beachMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: textures.sandSkirt.map,
    bumpMap: textures.sandSkirt.bumpMap,
    bumpScale: 0.03,
    roughness: 0.94,
  });
  makeInstanceStore(beachEntries, beachGeo, beachMat, {
    castShadow: false,
    receiveShadow: true,
    parent: root,
    geos,
    mats,
  });

  // Vertex hit proxies & hover ring (isolated from all props)
  const vHitGeo = new THREE.SphereGeometry(0.32, 10, 8);
  geos.push(vHitGeo);
  for (const v of board.vertices) {
    const xz = boardToWorldXZ(v.position.x, v.position.y);
    const vHit = new THREE.Mesh(vHitGeo, hitMat);
    vHit.position.set(xz.x, HEX_TOP_Y + 0.14, xz.z);
    vHit.userData = { vertexId: v.id };
    root.add(vHit);
    vertexHitMeshes.push(vHit);
  }

  const hoverRingGeo = new THREE.TorusGeometry(0.28, 0.045, 10, 26);
  hoverRingGeo.rotateX(-Math.PI / 2);
  geos.push(hoverRingGeo);
  const hoverRingMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.92,
  });
  mats.push(hoverRingMat);
  const vertexHoverRing = new THREE.Mesh(hoverRingGeo, hoverRingMat);
  vertexHoverRing.visible = false;
  root.add(vertexHoverRing);

  // Top-pip vertex indicator rings
  const topRingGeo = new THREE.TorusGeometry(0.34, 0.042, 10, 24);
  topRingGeo.rotateX(-Math.PI / 2);
  const topGemGeo = new THREE.OctahedronGeometry(0.11, 0);
  geos.push(topRingGeo, topGemGeo);
  const topMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    emissive: 0xd99b26,
    emissiveIntensity: 0.85,
    metalness: 0.72,
    roughness: 0.24,
  });
  mats.push(topMat);
  for (const vid of board.stats.topPipVertexIds) {
    const v = vertexById.get(vid);
    if (!v) continue;
    const xz = boardToWorldXZ(v.position.x, v.position.y);
    const g = new THREE.Group();
    g.position.set(xz.x, HEX_TOP_Y + 0.085, xz.z);
    const rMesh = new THREE.Mesh(topRingGeo, topMat);
    const gem = new THREE.Mesh(topGemGeo, topMat);
    gem.position.y = 0.28;
    g.add(rMesh, gem);
    g.visible = false;
    root.add(g);
    topPipRings.push(g);
  }

  const setBlockedHex = (hexId: string) => {
    if (currentBlockedHexId && currentBlockedHexId !== hexId) {
      const prevRing = hexRobberRings.get(currentBlockedHexId);
      if (prevRing) prevRing.visible = false;
      const prevAnim = hexAnimMap.get(currentBlockedHexId);
      if (prevAnim) prevAnim.dimVeil.visible = false;
    }
    currentBlockedHexId = hexId;
    const nextRing = hexRobberRings.get(hexId);
    if (nextRing) nextRing.visible = true;
    const nextAnim = hexAnimMap.get(hexId);
    if (nextAnim) nextAnim.dimVeil.visible = true;
  };

  // No dust burst particles — clean grounded arrival
  const triggerRobberImpact = (_hexId: string, _animationsEnabled: boolean) => {
    // Intentionally silent (zero glitter/dust sprite clutter per user brief)
  };

  // Clean classy tabletop dice-roll feedback: amber border rim glow + gentle lift + token pop
  const triggerRollPulse = (
    diceValue: number,
    animationsEnabled: boolean,
    _liveBoard?: BoardState | null,
  ) => {
    if (!animationsEnabled || diceValue === 7) return;
    for (const anim of hexAnimMap.values()) {
      if (anim.hex.numberToken !== diceValue) continue;
      if (anim.hex.id === currentBlockedHexId) continue;
      anim.pulseTimer = 0;
      anim.flashRing.visible = true;
    }
  };

  const updateHexAnimations = (dt: number, elapsed: number, animationsEnabled: boolean) => {
    for (const [hexId, anim] of hexAnimMap) {
      if (anim.pulseTimer >= 0) {
        if (!animationsEnabled) {
          anim.pulseTimer = -1;
          anim.group.position.y = 0;
          anim.flashRing.visible = false;
          hexLiftMap.set(hexId, 0);
          tokenPopMap.set(hexId, 1);
          continue;
        }
        anim.pulseTimer += dt;
        const t = Math.min(1, anim.pulseTimer / anim.pulseDuration);
        const liftEnv = Math.sin(t * Math.PI);
        const lift = liftEnv * 0.14;
        anim.group.position.y = lift;
        hexLiftMap.set(hexId, lift);

        // Crisp elastic pop on the ivory number token
        const pop =
          t < 0.42
            ? 1 + Math.sin((t / 0.42) * Math.PI * 0.5) * 0.22
            : 1 + Math.cos(((t - 0.42) / 0.58) * Math.PI * 0.5) * 0.22 * (1 - t);
        tokenPopMap.set(hexId, pop);

        anim.flashMat.opacity = liftEnv * 0.88;
        if (t >= 1) {
          anim.pulseTimer = -1;
          anim.group.position.y = 0;
          anim.flashRing.visible = false;
          hexLiftMap.set(hexId, 0);
          tokenPopMap.set(hexId, 1);
        }
      } else {
        hexLiftMap.set(hexId, 0);
        tokenPopMap.set(hexId, 1);
      }
    }

    // Subtle grounded grazing sheep loops on Pasture tiles
    if (animationsEnabled && sheepBodyMesh && sheepHeadMesh && sheepShMesh) {
      for (const sl of sheepLoops) {
        const a = elapsed * sl.speed + sl.phase;
        const sx = sl.cx + Math.cos(a) * sl.rx;
        const sz = sl.cz + Math.sin(a) * sl.rz;
        const tx = -Math.sin(a) * sl.rx;
        const tz = Math.cos(a) * sl.rz;
        const yaw = Math.atan2(tz, tx);
        const bob = Math.abs(Math.sin(a * 4.0)) * 0.014;
        const baseY = HEX_TOP_Y + 0.04;

        _tmpPos.set(sx, baseY + 0.072 * sl.scale + bob, sz);
        _tmpEuler.set(0, -yaw, 0);
        _tmpQuat.setFromEuler(_tmpEuler);
        _tmpScale.set(sl.scale * 1.15, sl.scale * 0.85, sl.scale * 0.82);
        _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
        sheepBodyMesh.setMatrixAt(sl.bodyIndex, _tmpMat);

        _tmpPos.set(
          sx + Math.cos(yaw) * 0.095 * sl.scale,
          baseY + (0.088 - Math.max(0, Math.sin(a * 2.2)) * 0.022) * sl.scale,
          sz + Math.sin(yaw) * 0.095 * sl.scale,
        );
        _tmpScale.set(sl.scale, sl.scale, sl.scale);
        _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
        sheepHeadMesh.setMatrixAt(sl.headIndex, _tmpMat);

        _tmpPos.set(sx, baseY + 0.016, sz);
        _tmpEuler.set(-Math.PI / 2, 0, 0);
        _tmpQuat.setFromEuler(_tmpEuler);
        _tmpScale.set(0.24 * sl.scale, 0.20 * sl.scale, 1);
        _tmpMat.compose(_tmpPos, _tmpQuat, _tmpScale);
        sheepShMesh.setMatrixAt(sl.shadowIndex, _tmpMat);
      }
      sheepBodyMesh.instanceMatrix.needsUpdate = true;
      sheepHeadMesh.instanceMatrix.needsUpdate = true;
      sheepShMesh.instanceMatrix.needsUpdate = true;
    }
  };

  return {
    root,
    swayGroups,
    windmills,
    hexHighlightRings,
    hexRobberRings,
    hexHitMeshes,
    topPipRings,
    vertexHitMeshes,
    vertexHoverRing,
    hexLiftMap,
    tokenPopMap,
    radiusWorld: maxDistWorld + 0.6,
    hexCentersXZ,
    setBlockedHex,
    triggerRobberImpact,
    triggerRollPulse,
    updateHexAnimations,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
