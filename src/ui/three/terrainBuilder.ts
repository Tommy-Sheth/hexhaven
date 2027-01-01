/**
 * Island terrain: sculpted hex ground, continuous coast, vegetation, animals and landmarks.
 *
 * Geometry rules that gameplay depends on:
 *  - r <= 0.34 R is flat so number tokens sit flush;
 *  - hex edge distance >= 0.88 is flat so roads, settlements and cities sit flush;
 *  - props and scenery are never raycast: picking uses the invisible proxies only.
 */

import * as THREE from 'three';
import { createAmbientKit } from './ambient';
import type { BoardState, Hex, ResourceType } from '../../types';
import { createCoastMaterial, createHexGroundMaterial, PAD_RADIUS, SEAM_START, type HexGroundMaterial } from './materials';
import type { ArtKit } from './modelRegistry';
import { clamp01, fbm, mix, noise2, ridged, sdHex, seededRng, smoothstep, waterlineOffset } from './noise';
import { buildLandmark, type PropKit } from './props';

export const BOARD_SCALE = 1 / 28; // 62px hex radius -> ~2.214 world units
export const HEX_TOP_Y = 0.44;
export const HEX_RADIUS_WORLD = 62 * BOARD_SCALE;

/** Inset planar UV radius: keeps the painted PNG corners (and their mark) outside every hexagon. */
const UV_INSET_RADIUS = 0.435;
const RINGS: Record<ResourceType, number> = { ore: 60, brick: 40, desert: 34, wood: 26, sheep: 22, wheat: 22 };
const INR = Math.sqrt(3) / 2;
/** Direction the sunlight travels across the board (matches KEY_LIGHT_DIRECTION). */
const LEE = { x: 0.87, z: -0.49 };

export function boardToWorldXZ(bx: number, by: number): { x: number; z: number } {
  return { x: bx * BOARD_SCALE, z: by * BOARD_SCALE };
}

export function createPointyHexShape(radius: number): THREE.Shape {
  const s = INR * radius;
  const shape = new THREE.Shape();
  const pts: Array<[number, number]> = [[0, radius], [s, radius / 2], [s, -radius / 2], [0, -radius], [-s, -radius / 2], [-s, radius / 2]];
  pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  return shape;
}

/** 0 at the centre, 1 on the hex edge. */
const hexNorm = (x: number, z: number) => Math.max(Math.abs(x), Math.abs(x) * 0.5 + Math.abs(z) * INR) / INR;

interface Relief {
  height: (x: number, z: number) => number;
  /** Points of interest in hex units, used to place props around the landform instead of through it. */
  peaks: Array<{ x: number; z: number; r: number }>;
}

/** Height field per tile, in world units, over hex-normalised coordinates. */
/** Same-type tiles get their own landform: every other one is mirrored, each has its own height. */
function variedRelief(res: ResourceType, seed: string, v: number): Relief {
  const base = createRelief(res, seed);
  const m = res !== 'desert' && v % 2 ? -1 : 1;
  const s = [1, 0.84, 1.16, 0.92, 1.08, 0.76][v % 6];
  return { peaks: base.peaks.map((p) => ({ ...p, x: m * p.x })), height: (x, z) => base.height(m * x, z) * s };
}

function createRelief(res: ResourceType, seed: string): Relief {
  const rng = seededRng(`relief::${seed}`);
  const ox = rng() * 50;
  const oz = rng() * 50;
  const envelope = (x: number, z: number, padOut = 0.5) =>
    smoothstep(PAD_RADIUS, padOut, Math.hypot(x, z)) * (1 - smoothstep(0.66, SEAM_START, hexNorm(x, z)));
  const peaks: Relief['peaks'] = [];

  if (res === 'ore') {
    // A range across the back of the tile: summit behind the number, shoulders falling away to the
    // sides, open scree in front. The number stands in a valley mouth, not a crater.
    const lean = (rng() - 0.5) * 0.24;
    const defs = [
      { x: lean, z: -0.5, h: 1.18 + rng() * 0.2, w: 0.5 },
      { x: -0.46 + rng() * 0.08, z: -0.33, h: 0.72 + rng() * 0.22, w: 0.42 },
      { x: 0.46 - rng() * 0.08, z: -0.3, h: 0.62 + rng() * 0.22, w: 0.4 },
      { x: lean + (rng() < 0.5 ? -0.25 : 0.25), z: -0.58, h: 0.72 + rng() * 0.2, w: 0.3 },
    ];
    for (const p of defs) peaks.push({ x: p.x, z: p.z, r: p.w * 0.6 });
    return {
      peaks,
      height: (x, z) => {
        const env = smoothstep(PAD_RADIUS, 0.47, Math.hypot(x, z)) * (1 - smoothstep(0.54, 0.86, hexNorm(x, z))) * (1 - smoothstep(-0.1, 0.16, z));
        if (env <= 0) return 0;
        const wx = x + (noise2(x * 5 + ox, z * 5 + oz) - 0.5) * 0.18;
        const wz = z + (noise2(x * 5 + oz, z * 5 + ox) - 0.5) * 0.18;
        let m = 0;
        for (const p of defs) {
          const d = Math.hypot(wx - p.x, wz - p.z) / p.w;
          const c = p.h * Math.pow(Math.max(0, 1 - d), 1.1);
          m = Math.max(m, c) + Math.min(m, c) * 0.24;
        }
        const rg = ridged(x * 3.6 + ox, z * 3.6 + oz, 3);
        let h = m * (0.62 + rg * 0.85) + rg * 0.05;
        const st = h * 5.2 + noise2(x * 7 + ox, z * 7) * 0.9;
        const fr = st - Math.floor(st);
        h = mix(h, (Math.floor(st) + smoothstep(0.52, 0.98, fr)) / 5.2, 0.34 * smoothstep(0.1, 0.35, h));
        return Math.max(0, h) * env;
      },
    };
  }

  if (res === 'brick') {
    // A hillside being quarried: benches step up towards one high face at the back, flat floor in front.
    const skew = (rng() - 0.5) * 0.4;
    return {
      peaks: [{ x: skew, z: -0.62, r: 0.25 }],
      height: (x, z) => {
        const env = smoothstep(PAD_RADIUS, 0.45, Math.hypot(x, z)) * (1 - smoothstep(0.56, 0.86, hexNorm(x, z)));
        if (env <= 0) return 0;
        const depth = -z + x * skew + (fbm(x * 2.4 + ox, z * 2.4 + oz, 3) - 0.5) * 0.55;
        const rise = smoothstep(0.02, 0.56, depth);
        const flute = (noise2(x * 13 + ox, z * 3 + oz) - 0.5) * 0.2;
        const st = clamp01(rise + flute * rise) * 4;
        const fr = st - Math.floor(st);
        const step = (Math.floor(st) + smoothstep(0.62, 0.95, fr)) / 4;
        const rubble = (noise2(x * 7 + oz, z * 7 + ox) - 0.5) * 0.05 * smoothstep(0, 0.2, depth + 0.3);
        return Math.max(0, step * 0.7 + rise * 0.06 + rubble) * smoothstep(0, 0.2, env);
      },
    };
  }

  if (res === 'desert') {
    // Transverse dunes: long windward ramp, sharp crest, short slip face falling into shade.
    const wob = rng() * 6;
    return {
      peaks: [],
      height: (x, z) => {
        const env = envelope(x, z, 0.52);
        if (env <= 0) return 0;
        const along = x * LEE.x + z * LEE.z;
        const across = -x * LEE.z + z * LEE.x;
        const s = along * 1.72 + Math.sin(across * 3.1 + wob) * 0.24 + (noise2(x * 2 + ox, z * 2 + oz) - 0.5) * 0.4 + ox;
        const fr = s - Math.floor(s);
        const prof = fr < 0.74 ? Math.pow(fr / 0.74, 1.35) : Math.pow(1 - (fr - 0.74) / 0.26, 1.15);
        const amp = 0.24 + 0.3 * noise2(x * 1.6 + oz, z * 1.6 + ox);
        return prof * amp * env;
      },
    };
  }

  if (res === 'wood') {
    // Chocolate Hills reference: smooth turf cones standing clear of the canopy.
    const n = rng() < 0.6 ? 2 : 1;
    const lead = -Math.PI / 2 + (rng() - 0.5) * 1.3;
    for (let i = 0; i < n; i++) {
      const a = lead + i * (1.25 + rng() * 0.5) * (rng() < 0.5 ? 1 : -1);
      peaks.push({ x: Math.cos(a) * 0.6, z: Math.sin(a) * 0.6, r: i ? 0.2 : 0.26 });
    }
    return {
      peaks,
      height: (x, z) => {
        const env = envelope(x, z, 0.46);
        if (env <= 0) return 0;
        let h = (fbm(x * 2.4 + ox, z * 2.4 + oz, 3) - 0.3) * 0.14;
        peaks.forEach((p, i) => {
          const d = Math.hypot(x - p.x, z - p.z) / p.r;
          if (d < 1) h += (i ? 0.44 : 0.62) * Math.pow(Math.cos((d * Math.PI) / 2), 1.5);
        });
        return Math.max(0, h) * env;
      },
    };
  }

  if (res === 'sheep') {
    const a0 = rng() * Math.PI * 2;
    return {
      peaks: [{ x: Math.cos(a0) * 0.6, z: Math.sin(a0) * 0.6, r: 0.2 }],
      height: (x, z) => {
        const env = envelope(x, z, 0.56);
        if (env <= 0) return 0;
        const sw = 0.5 + 0.5 * Math.sin(Math.atan2(z, x) * 2 + a0);
        return (0.07 + 0.2 * sw + (fbm(x * 2 + ox, z * 2 + oz, 3) - 0.5) * 0.2) * env;
      },
    };
  }

  // wheat: one long swell, rows are carried by the standing crop
  const a1 = rng() * Math.PI * 2;
  return {
    peaks: [],
    height: (x, z) => {
      const env = envelope(x, z, 0.54);
      if (env <= 0) return 0;
      return (0.05 + 0.13 * (0.5 + 0.5 * Math.sin(x * 2.6 * Math.cos(a1) + z * 2.6 * Math.sin(a1) + ox)) + (noise2(x * 3 + ox, z * 3 + oz) - 0.5) * 0.05) * env;
    },
  };
}

interface Occluder { x: number; z: number; r: number; k: number }

/** Concentric hex rings; UVs locked to one orientation so every tile's painted light agrees with the sun. */
function createHexGeometry(R: number, rings: number, relief: Relief, occluders: Occluder[]): THREE.BufferGeometry {
  const corners: Array<[number, number]> = [[0, -1], [INR, -0.5], [INR, 0.5], [0, 1], [-INR, 0.5], [-INR, -0.5]];
  const pos: number[] = [];
  const uv: number[] = [];
  const ao: number[] = [];
  const edge: number[] = [];
  const idx: number[] = [];
  const start = [0];
  const push = (x: number, z: number) => {
    const y = relief.height(x, z);
    pos.push(x * R, y, z * R);
    uv.push(0.5 + x * UV_INSET_RADIUS, 0.5 - z * UV_INSET_RADIUS);
    edge.push(hexNorm(x, z));
    // ambient occlusion: how much higher the surroundings are, plus contact shade under props
    let occ = 0;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      for (const d of [0.05, 0.13]) occ += clamp01((relief.height(x + Math.cos(a) * d, z + Math.sin(a) * d) - y) / (d * R) - 0.12);
    }
    let v = 1 - Math.min(0.66, (occ / 16) * 1.35);
    for (const o of occluders) {
      const d = Math.hypot(x - o.x, z - o.z) / o.r;
      if (d < 1) v *= 1 - o.k * (1 - d) * (1 - d);
    }
    ao.push(Math.max(0.22, v));
  };
  push(0, 0);
  for (let r = 1; r <= rings; r++) {
    start.push(pos.length / 3);
    for (let s = 0; s < 6; s++) {
      const c0 = corners[s];
      const c1 = corners[(s + 1) % 6];
      for (let k = 0; k < r; k++) {
        const f = k / r;
        const t = r / rings;
        push((c0[0] + (c1[0] - c0[0]) * f) * t, (c0[1] + (c1[1] - c0[1]) * f) * t);
      }
    }
  }
  for (let i = 0; i < 6; i++) idx.push(0, start[1] + ((i + 1) % 6), start[1] + i);
  for (let r = 2; r <= rings; r++) {
    const inner = start[r - 1];
    const outer = start[r];
    const il = 6 * (r - 1);
    const ol = 6 * r;
    for (let s = 0; s < 6; s++) {
      for (let k = 0; k < r; k++) {
        const o0 = outer + ((s * r + k) % ol);
        const o1 = outer + ((s * r + k + 1) % ol);
        const i0 = inner + ((s * (r - 1) + k) % il);
        idx.push(i0, o1, o0);
        if (k < r - 1) idx.push(i0, inner + ((s * (r - 1) + k + 1) % il), o1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aAo', new THREE.Float32BufferAttribute(ao, 1));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  // flat ring: identical normals on both sides of a seam, so no lighting step between tiles
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) if (edge[i] > 0.985) n.setXYZ(i, 0, 1, 0);
  g.computeBoundingSphere();
  return g;
}

/** Walk the coastal edges into one closed loop (outward on the left-hand side is resolved per sample). */
function coastLoop(board: BoardState): Array<{ x: number; z: number }> {
  const vById = new Map(board.vertices.map((v) => [v.id, v]));
  const next = new Map<string, string[]>();
  for (const e of board.edges) {
    if (!e.isCoastal) continue;
    next.set(e.v1, [...(next.get(e.v1) ?? []), e.v2]);
    next.set(e.v2, [...(next.get(e.v2) ?? []), e.v1]);
  }
  const first = next.keys().next().value as string | undefined;
  if (!first) return [];
  const loop: string[] = [first];
  let prev = '';
  let cur = first;
  for (let guard = 0; guard < 200; guard++) {
    const n = (next.get(cur) ?? []).find((v) => v !== prev);
    if (!n || n === first) break;
    loop.push(n);
    prev = cur;
    cur = n;
  }
  return loop.map((id) => {
    const v = vById.get(id)!;
    return boardToWorldXZ(v.position.x, v.position.y);
  });
}

const PROFILE = [0, 0.03, 0.07, 0.12, 0.18, 0.25, 0.33, 0.42, 0.52, 0.64, 0.8, 1.0, 1.3, 1.7, 2.3, 3.1];

/** Shore height at a signed distance from the island edge: broken cliff, beach, then a falling shelf. */
function shoreHeight(x: number, z: number, sd: number): number {
  const line = waterlineOffset(x, z);
  const cliffW = 0.1 + 0.1 * noise2(x * 2.1, z * 2.1) + line * 0.12;
  const rough = (noise2(x * 5.3, z * 5.3) - 0.5) * 0.1 + (noise2(x * 11, z * 11) - 0.5) * 0.05;
  const beachTop = 0.13;
  if (sd <= 0.001) return HEX_TOP_Y;
  const c = clamp01(sd / cliffW);
  const cliff = HEX_TOP_Y - (HEX_TOP_Y - beachTop) * (c * c * (3 - 2 * c)) + rough * Math.sin(c * Math.PI) * 1.5;
  if (sd < cliffW) return cliff;
  if (sd < line) return beachTop * (1 - Math.pow((sd - cliffW) / (line - cliffW), 0.85)) + rough * 0.14;
  const out = sd - line;
  return -(out * 0.3 + out * out * 0.07) + rough * 0.25 * clamp01(out * 2);
}

function createCoastGeometry(board: BoardState, centres: Array<{ x: number; z: number }>, R: number): THREE.BufferGeometry {
  const loop = coastLoop(board);
  const inr = R * INR;
  const islandSd = (x: number, z: number) => {
    let d = 1e9;
    for (const c of centres) d = Math.min(d, sdHex(x - c.x, z - c.z, inr));
    return d;
  };
  // orientation: make (dz, -dx) point away from the island
  let area = 0;
  loop.forEach((p, i) => {
    const q = loop[(i + 1) % loop.length];
    area += p.x * q.z - q.x * p.z;
  });
  const sgn = area > 0 ? 1 : -1;
  const samples: Array<{ x: number; z: number; nx: number; nz: number }> = [];
  const nOf = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    return { x: (sgn * (b.z - a.z)) / l, z: (-sgn * (b.x - a.x)) / l };
  };
  const N = loop.length;
  for (let i = 0; i < N; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % N];
    const n = nOf(a, b);
    const n1 = nOf(b, loop[(i + 2) % N]);
    const steps = 18;
    for (let k = 0; k < steps; k++) {
      const f = k / steps;
      samples.push({ x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, nx: n.x, nz: n.z });
    }
    // fan around the corner (convex corners need it; on concave ones it collapses harmlessly)
    for (let k = 0; k < 7; k++) {
      const t = k / 7;
      const x = mix(n.x, n1.x, t);
      const z = mix(n.z, n1.z, t);
      const l = Math.hypot(x, z) || 1;
      samples.push({ x: b.x, z: b.z, nx: x / l, nz: z / l });
    }
  }
  const cols = PROFILE.length;
  const pos = new Float32Array(samples.length * cols * 3);
  const nor = new Float32Array(samples.length * cols * 3);
  const heightAt = (x: number, z: number) => shoreHeight(x, z, Math.max(0, islandSd(x, z)));
  samples.forEach((s, i) => {
    PROFILE.forEach((d, j) => {
      const x = s.x + s.nx * d;
      const z = s.z + s.nz * d;
      const sd = Math.max(0, islandSd(x, z));
      pos.set([x, j === 0 ? HEX_TOP_Y : shoreHeight(x, z, sd), z], (i * cols + j) * 3);
      // normals come from the height field, because the strip folds over itself in the coves
      const e = 0.025;
      const gx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
      const gz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
      const l = Math.hypot(gx, 1, gz);
      nor.set([-gx / l, 1 / l, -gz / l], (i * cols + j) * 3);
    });
  });
  const idx: number[] = [];
  for (let i = 0; i < samples.length; i++) {
    const i2 = (i + 1) % samples.length;
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = i2 * cols + j;
      if (sgn > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
      else idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

interface HexAnimState {
  hex: Hex;
  ground: HexGroundMaterial;
  props: THREE.Group;
  pulse: number;
  blocked: number;
}

interface SheepItem {
  hexId: string;
  i: number;
  cx: number;
  cz: number;
  r: number;
  speed: number;
  phase: number;
  scale: number;
  ground: (x: number, z: number) => number;
}

export interface WindmillAnimItem { blades: THREE.Group; phase: number }

export interface TerrainDioramaHandle {
  root: THREE.Group;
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
  triggerRollPulse: (diceValue: number, animationsEnabled: boolean, liveBoard?: BoardState | null) => void;
  updateHexAnimations: (dt: number, elapsed: number, animationsEnabled: boolean) => void;
  dispose: () => void;
}

const PULSE_SECONDS = 1.35;

export function buildTerrainDiorama(board: BoardState, kit: ArtKit, props: PropKit): TerrainDioramaHandle {
  const root = new THREE.Group();
  root.name = 'hexhaven_island';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const instanced: THREE.InstancedMesh[] = [];
  const windmills: WindmillAnimItem[] = [];
  const hexHighlightRings = new Map<string, THREE.Mesh>();
  const hexRobberRings = new Map<string, THREE.Mesh>();
  const hexHitMeshes: THREE.Mesh[] = [];
  const vertexHitMeshes: THREE.Mesh[] = [];
  const topPipRings: THREE.Group[] = [];
  const anims = new Map<string, HexAnimState>();
  const hexLiftMap = new Map<string, number>();
  const tokenPopMap = new Map<string, number>();
  const hexCentersXZ = board.hexes.map((h) => boardToWorldXZ(h.center.x, h.center.y));
  const flock: SheepItem[] = [];
  const ambient = createAmbientKit();
  const R = board.stats.hexSize * BOARD_SCALE;
  let radius = 0;

  const portVertices = new Set(board.ports.flatMap((p) => p.vertexIds));

  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  const hexHitGeo = new THREE.CylinderGeometry(R * 0.96, R * 0.96, 0.24, 6);
  const ringShape = createPointyHexShape(R * 0.925);
  ringShape.holes.push(new THREE.Path(createPointyHexShape(R * 0.87).getPoints().reverse()));
  const robberShape = createPointyHexShape(R * 0.925);
  robberShape.holes.push(new THREE.Path(createPointyHexShape(R * 0.9).getPoints().reverse()));
  const robberGeo = new THREE.ShapeGeometry(robberShape);
  robberGeo.rotateX(-Math.PI / 2);
  const ringGeo = new THREE.ShapeGeometry(ringShape);
  ringGeo.rotateX(-Math.PI / 2);
  const portRingMat = new THREE.MeshBasicMaterial({ color: 0x3fd6ea, transparent: true, opacity: 0.85, depthWrite: false });
  const robberRingMat = new THREE.MeshBasicMaterial({ color: 0xa31d17, transparent: true, opacity: 0.78, depthWrite: false });
  mats.push(hitMat, portRingMat, robberRingMat);
  geos.push(hexHitGeo, ringGeo, robberGeo);

  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const _c = new THREE.Color();

  interface Inst { x: number; y: number; z: number; ry: number; rx?: number; rz?: number; sx: number; sy?: number; sz?: number; color?: THREE.Color }
  const addInstances = (parent: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, list: Inst[], cast = true, receive = true) => {
    if (!list.length) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((o, i) => {
      _e.set(o.rx ?? 0, o.ry, o.rz ?? 0);
      _m.compose(_p.set(o.x, o.y, o.z), _q.setFromEuler(_e), _s.set(o.sx, o.sy ?? o.sx, o.sz ?? o.sx));
      mesh.setMatrixAt(i, _m);
      if (o.color) mesh.setColorAt(i, o.color);
    });
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    mesh.raycast = () => {};
    mesh.computeBoundingSphere();
    parent.add(mesh);
    instanced.push(mesh);
    return mesh;
  };

  const seen: Partial<Record<ResourceType, number>> = {};
  for (const hex of board.hexes) {
    const v = seen[hex.resource] ?? 0;
    seen[hex.resource] = v + 1;
    const { x: hx, z: hz } = boardToWorldXZ(hex.center.x, hex.center.y);
    radius = Math.max(radius, Math.hypot(hx, hz) + R);
    const seed = `${board.seed}::${hex.q},${hex.r}::${hex.id}`;
    const rng = seededRng(seed);
    const res = hex.resource;
    const relief = variedRelief(res, seed, v);
    const occluders: Occluder[] = [];
    const group = new THREE.Group();
    group.position.set(hx, HEX_TOP_Y, hz);
    root.add(group);

    /** local hex units -> local world position resting on the ground */
    const ground = (x: number, z: number) => relief.height(x, z);
    const free = (x: number, z: number, edgeMax = 0.84, padMin = 0.4) => hexNorm(x, z) < edgeMax && Math.hypot(x, z) > padMin;
    const ringPoint = (a: number, rMin: number, rMax: number) => {
      const r = rMin + rng() * (rMax - rMin);
      return { x: Math.cos(a) * r, z: Math.sin(a) * r };
    };
    /** keep tall props out of the line of sight to the number token (camera looks from +Z) */
    const hidesToken = (x: number, z: number) => z > 0.2 && Math.abs(x) < 0.34 && z < 0.66;
    const decals: Inst[] = [];
    const shade = (x: number, z: number, r: number, k = 0.55) => {
      occluders.push({ x, z, r: r * 1.15, k });
      decals.push({ x: x * R + LEE.x * r * R * 0.16, y: ground(x, z) + 0.012, z: z * R + LEE.z * r * R * 0.16, ry: 0, sx: r * R * 2.1 });
    };
    const place = (kind: Parameters<typeof buildLandmark>[0], x: number, z: number, scale: number, ry: number) => {
      const lm = buildLandmark(kind, props, geos, rng);
      lm.group.position.set(x * R, ground(x, z) - 0.008, z * R);
      lm.group.rotation.y = ry;
      lm.group.scale.setScalar(scale);
      group.add(lm.group);
      if (lm.blades) windmills.push({ blades: lm.blades, phase: rng() * 6 });
      shade(x, z, 0.13 * scale, 0.6);
    };

    const pond = (cx: number, cz: number, size: number) => {
      const pool = new THREE.CircleGeometry(size, 26);
      const pp = pool.attributes.position;
      for (let i = 1; i < pp.count; i++) {
        const k = 0.82 + 0.3 * noise2(i * 0.5, 3 + v);
        pp.setXY(i, pp.getX(i) * k * 1.2, pp.getY(i) * k * 0.8);
      }
      pool.rotateX(-Math.PI / 2);
      geos.push(pool);
      const water = new THREE.Mesh(pool, props.flat.water);
      water.position.set(cx * R, ground(cx, cz) + 0.045, cz * R);
      water.receiveShadow = true;
      water.raycast = () => {};
      group.add(water);
    };
    const mound = (x: number, z: number, s: number, mat: THREE.Material) => {
      const geo = new THREE.LatheGeometry([[0.085, 0], [0.09, 0.05], [0.066, 0.11], [0.03, 0.145], [0, 0.155]].map(([a, b]) => new THREE.Vector2(a, b)), 12);
      geos.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x * R, ground(x, z) - 0.008, z * R);
      m.scale.setScalar(s);
      m.castShadow = m.receiveShadow = true;
      m.raycast = () => {};
      group.add(m);
      shade(x, z, 0.08 * s, 0.6);
    };
    /** a free spot on the front flank, clear of the number token */
    const side = v % 2 ? -1 : 1;

    const conifers: Inst[][] = [[], []];
    const crowns: Inst[][] = [[], []];
    const olives: Inst[] = [];
    const cypresses: Inst[] = [];
    const trunks: Inst[] = [];
    const shrubs: Inst[] = [];
    const rocks: Inst[][] = props.rocks.map(() => []);
    const tint = (h: number, s: number, l: number) => new THREE.Color().setHSL(h, s, l);
    const rock = (x: number, z: number, size: number, color: number, flat = 0.75, sink = 0.22) => {
      const i = Math.floor(rng() * rocks.length);
      rocks[i].push({
        x: x * R, y: ground(x, z) + size * flat * (0.5 - sink), z: z * R, ry: rng() * 6.28, rx: (rng() - 0.5) * 0.5, rz: (rng() - 0.5) * 0.5,
        sx: size, sy: size * flat, sz: size * (0.8 + rng() * 0.35), color: _c.set(color).clone().offsetHSL((rng() - 0.5) * 0.02, 0, (rng() - 0.5) * 0.09),
      });
      occluders.push({ x, z, r: (size / R) * 0.95, k: 0.5 });
    };
    const broadleaf = (x: number, z: number, s: number, warm: number) => {
      const y = ground(x, z) - 0.02;
      const ry = rng() * 6.28;
      crowns[Math.floor(rng() * 2)].push({ x: x * R, y, z: z * R, ry, sx: s, sy: s * (0.9 + rng() * 0.25), color: tint(0.2 + (1 - warm) * 0.075 + rng() * 0.02, 0.34 + rng() * 0.14, 0.72 + rng() * 0.14) });
      trunks.push({ x: x * R, y, z: z * R, ry, sx: s * 1.15, sy: s });
      shade(x, z, 0.1 * s, 0.5);
    };
    const conifer = (x: number, z: number, s: number) => {
      const y = ground(x, z) - 0.015;
      conifers[Math.floor(rng() * 2)].push({ x: x * R, y, z: z * R, ry: rng() * 6.28, rx: (rng() - 0.5) * 0.06, rz: (rng() - 0.5) * 0.06, sx: s, sy: s * (0.95 + rng() * 0.25), color: tint(0.25 + rng() * 0.07, 0.3 + rng() * 0.16, 0.74 + rng() * 0.16) });
      shade(x, z, 0.1 * s, 0.5);
    };

    if (res === 'wood') {
      const placed: Array<[number, number, number]> = [];
      const style = v % 4; // 0 lodge, 1 autumn logging camp, 2 dense pines, 3 forest pond
      const broad = style === 2 ? 0 : style === 3 ? 0.85 : style === 1 ? 0.75 : 0.3;
      const target = style === 2 ? 38 : style === 3 ? 24 : 30;
      if (style === 3) pond(0.5 * side, 0.3, 0.2);
      for (let t = 0; t < 420 && placed.length < target; t++) {
        const a = rng() * 6.283;
        const p = ringPoint(a, 0.4, 0.95);
        if (!free(p.x, p.z, 0.85, 0.42)) continue;
        if (style === 3 && Math.hypot(p.x - 0.5 * side, p.z - 0.3) < 0.27) continue;
        // leave the turf cones standing proud of the canopy
        if (relief.peaks.some((k) => Math.hypot(p.x - k.x, p.z - k.z) < k.r * 0.72)) continue;
        const front = hidesToken(p.x, p.z);
        const s = (front ? 0.52 : 0.78) + rng() * (front ? 0.14 : 0.42);
        if (placed.some((q) => Math.hypot(q[0] - p.x, q[1] - p.z) < 0.105 * (s + q[2]) * 0.62)) continue;
        placed.push([p.x, p.z, s]);
        if (rng() < broad) {
          broadleaf(p.x, p.z, s * 0.95, rng());
          if (style === 1) crowns.forEach((l) => l.length && l[l.length - 1].color!.setHSL(0.055 + rng() * 0.08, 0.75, 0.62));
        }
        else conifer(p.x, p.z, s * 0.98);
      }
      for (let i = 0; i < 9; i++) {
        const p = ringPoint(rng() * 6.283, 0.4, 0.84);
        if (free(p.x, p.z, 0.84, 0.38)) shrubs.push({ x: p.x * R, y: ground(p.x, p.z), z: p.z * R, ry: rng() * 6, sx: 0.8 + rng() * 0.5, color: tint(0.22 + rng() * 0.06, 0.4, 0.8) });
      }
      // scrub climbing the flanks of the turf cones
      for (const pk of relief.peaks) for (let i = 0; i < 16; i++) {
        const sa = rng() * 6.283;
        const sr = pk.r * (0.42 + rng() * 0.62);
        const x = pk.x + Math.cos(sa) * sr;
        const z = pk.z + Math.sin(sa) * sr;
        if (!free(x, z, 0.86, 0.4)) continue;
        shrubs.push({ x: x * R, y: ground(x, z) - 0.015, z: z * R, ry: rng() * 6, sx: 0.42 + rng() * 0.4, color: tint(0.23 + rng() * 0.05, 0.4, 0.66) });
      }
      const a = Math.PI * (0.18 + rng() * 0.12);
      const sd = rng() < 0.5 ? 1 : -1;
      if (style === 0 || style === 1) place(style === 0 ? 'cabin' : 'logs', Math.cos(a) * 0.54 * sd, Math.sin(a) * 0.54, style === 0 ? 1.15 : 1.1, sd * -0.5 + rng() * 0.4);
      for (let i = 0; i < 3; i++) {
        const p = ringPoint(rng() * 6.283, 0.42, 0.78);
        if (free(p.x, p.z)) rock(p.x, p.z, 0.1 + rng() * 0.07, 0x8d9180);
      }
    } else if (res === 'ore') {
      // talus: big blocks at the foot of the walls, finer scree towards the token clearing
      for (let i = 0; i < 26; i++) {
        const p = ringPoint(rng() * 6.283, 0.38, 0.86);
        if (!free(p.x, p.z, 0.87, 0.38) || ground(p.x, p.z) > 0.24) continue;
        rock(p.x, p.z, 0.05 + Math.pow(rng(), 2.2) * 0.19, 0xaca8a2, 0.8);
      }
      for (let i = 0; i < 16; i++) {
        const p = ringPoint(rng() * 6.283, 0.46, 0.86);
        const y = ground(p.x, p.z);
        if (free(p.x, p.z, 0.84, 0.44) && y < 0.2) conifer(p.x, p.z, 0.32 + rng() * 0.2);
      }
      if (v % 3 === 1) pond(0.5 * side, 0.24, 0.17); // mountain tarn
      if (v % 3 === 2) for (let i = 0; i < 14; i++) {
        const x = side * (0.42 + rng() * 0.34);
        const z = 0.05 + rng() * 0.5;
        if (free(x, z, 0.85, 0.44)) conifer(x, z, 0.42 + rng() * 0.28);
      }
      const a = -Math.PI * (rng() < 0.5 ? 0.04 : 0.96);
      if (v % 3 !== 1) place('mine', Math.cos(a) * 0.5, Math.sin(a) * 0.5, 1.05, Math.PI / 2 - a + (rng() - 0.5) * 0.4);
    } else if (res === 'brick') {
      const a = Math.PI * (rng() < 0.5 ? 0.2 : 0.8) + (rng() - 0.5) * 0.3;
      place(v % 3 === 1 ? 'cart' : 'kiln', Math.cos(a) * 0.56, Math.sin(a) * 0.56, v % 3 === 0 ? 1.15 : 0.95, rng() * 0.8 - 0.4);
      if (v % 3 === 2) pond(-0.48 * side, 0.34, 0.16); // flooded clay pit
      if (v % 3 !== 0) {
        // stacks of fired bricks waiting for the cart
        const brickGeo = new THREE.BoxGeometry(0.07, 0.032, 0.036);
        geos.push(brickGeo);
        const stack: Inst[] = [];
        for (let i = 0; i < 24; i++) {
          const x = 0.5 * side + ((i % 4) - 1.5) * 0.074;
          const z = 0.3 + (Math.floor(i / 12) - 0.5) * 0.05;
          stack.push({ x: x * R, y: ground(0.5 * side, 0.3) + 0.018 + (Math.floor(i / 4) % 3) * 0.034, z: z * R, ry: 0, sx: 1.25 });
        }
        addInstances(group, brickGeo, props.flat.brick, stack);
        shade(0.5 * side, 0.3, 0.12, 0.55);
      }
      for (let i = 0; i < 13; i++) {
        const p = ringPoint(rng() * 6.283, 0.4, 0.86);
        if (free(p.x, p.z, 0.86, 0.4)) rock(p.x, p.z, 0.05 + Math.pow(rng(), 2) * 0.13, 0xc9784e, 0.75);
      }
      for (let i = 0; i < 16; i++) {
        const p = ringPoint(rng() * 6.283, 0.42, 0.88);
        if (!free(p.x, p.z, 0.87, 0.4)) continue;
        const s = 0.5 + rng() * 0.55;
        shrubs.push({ x: p.x * R, y: ground(p.x, p.z) - 0.01, z: p.z * R, ry: rng() * 6, sx: s, color: tint(0.19 + rng() * 0.05, 0.34, 0.74) });
        occluders.push({ x: p.x, z: p.z, r: 0.05, k: 0.4 });
      }
    } else if (res === 'wheat') {
      const a = -Math.PI * (0.25 + rng() * 0.5);
      const lx = Math.cos(a) * 0.6;
      const lz = Math.sin(a) * 0.6;
      const style = v % 4; // 0 windmill, 1 barn yard, 2 haystacks, 3 part-harvested
      if (style === 0) place('windmill', lx, lz, 1.3, 0.35 - lx * 0.5);
      if (style === 1) {
        place('barn', lx, lz, 1.15, rng() * 1.2 - 0.6);
        mound(0.52, 0.3, 0.8, props.flat.hay);
      }
      if (style === 2) for (const [x, z, s] of [[-0.55, -0.22, 1.15], [0.54, -0.3, 1.3], [0.56, 0.28, 0.95], [-0.3, -0.62, 1]]) mound(x, z, s, props.flat.hay);
      if (style === 3) for (const [x, z] of [[0.42, -0.05], [0.56, 0.12], [0.4, 0.3], [0.6, -0.24]]) mound(x * side, z, 0.62, props.flat.hay);
      const px = kit.tiles.wheat.pixels;
      const crop: Inst[] = [];
      const step = 0.05;
      for (let gx = -0.9; gx < 0.9; gx += step) {
        for (let gz = -1; gz < 1; gz += step) {
          const x = gx + (rng() - 0.5) * step * 0.8;
          const z = gz + (rng() - 0.5) * step * 0.8;
          if (!free(x, z, 0.885, 0.36) || (style < 2 && Math.hypot(x - lx, z - lz) < 0.15)) continue;
          if (style === 3 && x * side > 0.28) continue; // the mown half
          if (px) {
            // the crop grows only where the painting shows crop, so lanes and hedges stay open
            const ix = Math.min(127, Math.floor((0.5 + x * UV_INSET_RADIUS) * 128));
            const iy = Math.min(127, Math.floor((0.5 + z * UV_INSET_RADIUS) * 128));
            const o = (iy * 128 + ix) * 4;
            const sat = px[o] - px[o + 2];
            if (px[o] < 118 || sat < 72 || px[o + 1] > px[o] * 0.86) continue;
          } else if (Math.sin(Math.hypot(x, z) * 26) < -0.2) continue;
          const lum = 0.92 + rng() * 0.16;
          crop.push({ x: x * R, y: ground(x, z) - 0.01, z: z * R, ry: rng() * 3.14, sx: 0.72 + rng() * 0.3, sy: 0.72 + rng() * 0.34, color: new THREE.Color(lum, lum * (0.93 + rng() * 0.05), lum * (style === 1 ? 0.95 : 0.82)) });
        }
      }
      addInstances(group, props.wheat, props.wheatMat, crop, false);
      for (let i = 0; i < 5; i++) {
        const p = ringPoint(a + 0.3 + i * 0.13, 0.66, 0.74);
        if (free(p.x, p.z, 0.86, 0.5)) cypresses.push({ x: p.x * R, y: ground(p.x, p.z), z: p.z * R, ry: rng() * 6, sx: 0.5 + rng() * 0.16, sy: 0.55 + rng() * 0.18, color: tint(0.27, 0.34, 0.6) });
      }
    } else if (res === 'sheep') {
      const a = rng() * 6.283;
      const style = v % 4; // 0 fenced pen, 1 well and olives, 2 watering pond, 3 shepherd's cottage
      const kind = style === 3 ? 'cabin' : style === 1 ? 'well' : 'pen';
      const spot = { x: Math.cos(a) * 0.58, z: Math.sin(a) * 0.58 };
      if (style === 2) pond(spot.x, spot.z, 0.2);
      else place(kind, spot.x, spot.z, kind === 'pen' ? 1.3 : 1.05, style === 3 ? rng() * 0.8 - 0.4 : rng() * 6);
      // dry-stone wall wandering across the slope (Hadrian's Wall reference)
      const w0 = a + 1.9;
      for (let i = 0; i < (style === 1 || style === 3 ? 0 : 62); i++) {
        const f = i / 62;
        const wa = w0 + f * 1.9;
        const r = 0.66 + 0.07 * Math.sin(f * 9 + a);
        const x = Math.cos(wa) * r;
        const z = Math.sin(wa) * r;
        if (!free(x, z, 0.87, 0.4)) continue;
        rocks[i % rocks.length].push({
          x: x * R, y: ground(x, z) + 0.022 + (i % 2) * 0.03, z: z * R, ry: rng() * 6, sx: 0.062 + rng() * 0.026, sy: 0.05 + rng() * 0.016, sz: 0.055,
          color: _c.set(0xb7b1a2).clone().offsetHSL(0, 0, (rng() - 0.5) * 0.14),
        });
        if (i % 4 === 0) occluders.push({ x, z, r: 0.06, k: 0.45 });
      }
      for (let i = 0; i < 4; i++) {
        const p = ringPoint(a + 3.6 + rng() * 1.4, 0.44, 0.76);
        if (free(p.x, p.z)) rock(p.x, p.z, 0.09 + rng() * 0.1, 0xc8c6ba, 0.5, 0.3);
      }
      const tuft: Inst[] = [];
      for (let i = 0; i < 150; i++) {
        const p = ringPoint(rng() * 6.283, 0.3, 0.98);
        if (free(p.x, p.z, 0.89, 0.33)) tuft.push({ x: p.x * R, y: ground(p.x, p.z) - 0.004, z: p.z * R, ry: rng() * 3, sx: 0.6 + rng() * 0.6, color: tint(0.22 + rng() * 0.05, 0.5, 0.82) });
      }
      addInstances(group, props.grass, props.grassMat, tuft, false);
      for (let i = 0; i < [0, 4, 1, 2][style]; i++) {
        const p = ringPoint(a + 2.6 + i * 1.1, 0.56, 0.72);
        if (free(p.x, p.z) && !hidesToken(p.x, p.z)) {
          const s = 0.8 + rng() * 0.2;
          olives.push({ x: p.x * R, y: ground(p.x, p.z) - 0.01, z: p.z * R, ry: rng() * 6, sx: s, color: tint(0.19, 0.24, 0.84) });
          trunks.push({ x: p.x * R, y: ground(p.x, p.z) - 0.01, z: p.z * R, ry: 0, sx: s * 1.5, sy: s * 0.8 });
          shade(p.x, p.z, 0.12, 0.5);
        }
      }
      for (let i = 0; i < [8, 4, 6, 3][style]; i++) {
        const sa = a + 0.9 + i * 0.86 + rng() * 0.4;
        const r = 0.5 + rng() * 0.16;
        flock.push({ hexId: hex.id, i: flock.length, cx: Math.cos(sa) * r, cz: Math.sin(sa) * r, r: 0.03 + rng() * 0.05, speed: 0.1 + rng() * 0.1, phase: rng() * 6.28, scale: 0.92 + rng() * 0.3, ground });
      }
    } else {
      const a = -Math.PI / 2 + (rng() - 0.5) * 2.4;
      if (v % 2 === 0) place('arch', Math.cos(a) * 0.58, Math.sin(a) * 0.58, 1.35, rng() * 1 - 0.5);
      else {
        const cx = Math.cos(a) * 0.58;
        const cz = Math.sin(a) * 0.58;
        pond(cx, cz, 0.25);
        const crownList: Inst[] = [];
        const trunkList: Inst[] = [];
        for (let i = 0; i < 5; i++) {
          const pa = (i / 5) * 6.283 + rng() * 0.6;
          const x = cx + Math.cos(pa) * 0.14;
          const z = cz + Math.sin(pa) * 0.11;
          const s = 0.85 + rng() * 0.45;
          const o: Inst = { x: x * R, y: ground(x, z) - 0.01, z: z * R, ry: rng() * 6, rx: Math.sin(pa) * 0.16, rz: -Math.cos(pa) * 0.16, sx: s };
          trunkList.push(o);
          crownList.push({ ...o, color: tint(0.21, 0.4, 0.86) });
          shade(x, z, 0.11, 0.45);
        }
        addInstances(group, props.palmTrunk, props.barkMat, trunkList);
        addInstances(group, props.palmCrown, props.palmMat, crownList);
        for (let i = 0; i < 9; i++) {
          const pa = rng() * 6.283;
          const x = cx + Math.cos(pa) * 0.15;
          const z = cz + Math.sin(pa) * 0.12;
          shrubs.push({ x: x * R, y: ground(x, z), z: z * R, ry: pa, sx: 0.5 + rng() * 0.3, color: tint(0.22, 0.5, 0.86) });
        }
      }
      for (let i = 0; i < 9; i++) {
        const p = ringPoint(rng() * 6.283, 0.4, 0.84);
        if (free(p.x, p.z)) rock(p.x, p.z, 0.05 + Math.pow(rng(), 2) * 0.15, 0xd59c68, 0.7, 0.28);
      }
    }

    const over = kit.overrides.pine_tree;
    if (over) {
      for (const list of conifers) for (const o of list) {
        const t = over.clone(true);
        t.position.set(o.x, o.y, o.z);
        t.rotation.y = o.ry;
        t.scale.setScalar(o.sx);
        group.add(t);
      }
    } else conifers.forEach((l, i) => addInstances(group, props.conifers[i], props.foliageMat, l));
    crowns.forEach((l, i) => addInstances(group, props.crowns[i], props.foliageMat, l));
    addInstances(group, props.olives[0], props.foliageMat, olives);
    addInstances(group, props.cypress, props.foliageMat, cypresses);
    addInstances(group, props.shrub, props.foliageMat, shrubs, false);
    addInstances(group, props.trunk, props.barkMat, trunks);
    rocks.forEach((l, i) => addInstances(group, props.rocks[i], props.boulderMat, l));
    addInstances(group, props.decal, props.decalMat, decals, false, false);

    ambient.populate(group, res, R, ground, seededRng(`life::${seed}`));

    // ground last: it bakes the occlusion of everything placed above
    const k = 0.98 + rng() * 0.04;
    const [cr, cg, cb] = [[1, 1, 1], [1.12, 1.04, 0.86], [0.85, 0.93, 1.03], [1.05, 0.92, 0.84], [0.92, 1.08, 0.9], [1.14, 1.12, 1.08]][v % 6];
    const tileTint = new THREE.Color(k * cr, k * cg, k * cb);
    const mat = createHexGroundMaterial(kit, res, R, tileTint);
    const geo = createHexGeometry(R, RINGS[res], relief, occluders);
    geos.push(geo);
    mats.push(mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(hx, HEX_TOP_Y, hz);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.raycast = () => {};
    root.add(mesh);

    const mkRing = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => {
      const r = new THREE.Mesh(g, m);
      r.position.set(hx, HEX_TOP_Y + y, hz);
      r.visible = false;
      r.renderOrder = 3;
      r.raycast = () => {};
      root.add(r);
      return r;
    };
    hexHighlightRings.set(hex.id, mkRing(ringGeo, portRingMat, 0.02));
    hexRobberRings.set(hex.id, mkRing(robberGeo, robberRingMat, 0.024));

    const hit = new THREE.Mesh(hexHitGeo, hitMat);
    hit.position.set(hx, HEX_TOP_Y + 0.08, hz);
    hit.userData = { hexId: hex.id };
    root.add(hit);
    hexHitMeshes.push(hit);

    anims.set(hex.id, { hex, ground: mat, props: group, pulse: -1, blocked: 0 });
    hexLiftMap.set(hex.id, 0);
    tokenPopMap.set(hex.id, 1);
  }

  // ---- coast ----------------------------------------------------------------
  const coastGeo = createCoastGeometry(board, hexCentersXZ, R);
  const coastMat = createCoastMaterial(kit);
  geos.push(coastGeo);
  mats.push(coastMat);
  const coast = new THREE.Mesh(coastGeo, coastMat);
  coast.receiveShadow = true; // it never casts: the strip folds over itself in the coves
  coast.raycast = () => {};
  root.add(coast);

  const loop = coastLoop(board);
  const cRng = seededRng(`coast::${board.seed}`);
  const shoreRocks: Inst[][] = props.rocks.map(() => []);
  const shorePlants: Inst[] = [];
  const portPts = board.vertices.filter((v) => portVertices.has(v.id)).map((v) => boardToWorldXZ(v.position.x, v.position.y));
  const islandSd = (x: number, z: number) => hexCentersXZ.reduce((d, c) => Math.min(d, sdHex(x - c.x, z - c.z, R * INR)), 1e9);
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i];
    const b = loop[(i + 1) % loop.length];
    for (let k = 0; k < 15; k++) {
      const f = cRng();
      const ex = mix(a.x, b.x, f);
      const ez = mix(a.z, b.z, f);
      const d = 0.12 + Math.pow(cRng(), 1.3) * 0.85;
      const l = Math.hypot(ex, ez) || 1;
      const x = ex + (ex / l) * d;
      const z = ez + (ez / l) * d;
      const sd = islandSd(x, z);
      if (sd < 0.1 || portPts.some((p) => Math.hypot(p.x - ex, p.z - ez) < 0.55 && d > 0.2)) continue;
      // boulders gather on headlands; coves stay sandy
      const head = 1 - smoothstep(0.28, 0.5, waterlineOffset(x, z));
      if (cRng() > 0.25 + head * 0.75) continue;
      const s = (0.07 + Math.pow(cRng(), 2) * 0.3) * (0.55 + head * 0.7);
      shoreRocks[Math.floor(cRng() * shoreRocks.length)].push({
        x, y: Math.max(-0.1, shoreHeight(x, z, sd)) + s * 0.16, z, ry: cRng() * 6.28, rx: (cRng() - 0.5) * 0.6, rz: (cRng() - 0.5) * 0.6,
        sx: s, sy: s * (0.6 + cRng() * 0.3), sz: s * (0.75 + cRng() * 0.4), color: new THREE.Color(0xd8c6a4).offsetHSL((cRng() - 0.5) * 0.02, 0, (cRng() - 0.5) * 0.1),
      });
    }
    for (let k = 0; k < 4; k++) {
      const f = cRng();
      const ex = mix(a.x, b.x, f);
      const ez = mix(a.z, b.z, f);
      const l = Math.hypot(ex, ez) || 1;
      const x = ex + (ex / l) * (0.1 + cRng() * 0.12);
      const z = ez + (ez / l) * (0.1 + cRng() * 0.12);
      const sd = islandSd(x, z);
      if (sd > 0.03) shorePlants.push({ x, y: shoreHeight(x, z, sd) - 0.02, z, ry: cRng() * 6, sx: 0.45 + cRng() * 0.5, color: new THREE.Color().setHSL(0.21 + cRng() * 0.05, 0.36, 0.78) });
    }
  }
  const shore = new THREE.Group();
  root.add(shore);
  shoreRocks.forEach((l, i) => addInstances(shore, props.rocks[i], props.boulderMat, l));
  addInstances(shore, props.shrub, props.foliageMat, shorePlants, false);

  // ---- flock ----------------------------------------------------------------
  let sheepBody: THREE.InstancedMesh | null = null;
  let sheepHead: THREE.InstancedMesh | null = null;
  if (flock.length) {
    const fg = new THREE.Group();
    root.add(fg);
    const seedList = flock.map(() => ({ x: 0, y: 0, z: 0, ry: 0, sx: 1 }));
    sheepBody = addInstances(fg, props.sheepBody, props.sheepMat, seedList);
    sheepHead = addInstances(fg, props.sheepHead, props.sheepMat, seedList);
    sheepBody!.frustumCulled = sheepHead!.frustumCulled = false;
  }
  const centreOf = new Map(board.hexes.map((h, i) => [h.id, hexCentersXZ[i]]));
  const _mb = new THREE.Matrix4();
  const poseFlock = (t: number) => {
    if (!sheepBody || !sheepHead) return;
    for (const s of flock) {
      const c = centreOf.get(s.hexId)!;
      // walk a few steps, stop, graze; each animal on its own clock
      const clock = t * s.speed + s.phase;
      const cycle = clock / 6.2832;
      const walk = smoothstep(0.0, 0.12, cycle % 1) * (1 - smoothstep(0.42, 0.54, cycle % 1));
      const prog = Math.floor(cycle) + smoothstep(0.02, 0.52, cycle % 1);
      const ang = prog * 2.1 + s.phase;
      const x = s.cx + Math.cos(ang) * s.r;
      const z = s.cz + Math.sin(ang) * s.r;
      const yaw = -(ang + Math.PI / 2);
      const graze = 1 - walk;
      const step = Math.sin(t * 9 + s.phase) * walk;
      const y = HEX_TOP_Y + s.ground(x, z) + (hexLiftMap.get(s.hexId) ?? 0) + Math.abs(step) * 0.006;
      _e.set(0, yaw, step * 0.03, 'YXZ');
      _m.compose(_p.set(c.x + x * R, y, c.z + z * R), _q.setFromEuler(_e), _s.setScalar(s.scale));
      sheepBody.setMatrixAt(s.i, _m);
      const nod = graze * (0.5 + 0.1 * Math.sin(t * 3.1 + s.phase * 3));
      _e.set(0, Math.sin(t * 0.5 + s.phase) * 0.25 * graze, -nod * 1.15);
      _mb.compose(_p.set(0.092, 0.135 - nod * 0.07, 0), _q.setFromEuler(_e), _s.setScalar(1));
      sheepHead.setMatrixAt(s.i, _mb.premultiply(_m));
    }
    sheepBody.instanceMatrix.needsUpdate = true;
    sheepHead.instanceMatrix.needsUpdate = true;
  };
  poseFlock(0);
  ambient.update(0);

  // ---- picking proxies and markers --------------------------------------------
  const vHitGeo = new THREE.SphereGeometry(0.32, 10, 8);
  const hoverGeo = new THREE.TorusGeometry(0.27, 0.028, 10, 36);
  hoverGeo.rotateX(-Math.PI / 2);
  const topGeo = new THREE.TorusGeometry(0.3, 0.03, 10, 36);
  topGeo.rotateX(-Math.PI / 2);
  const gemGeo = new THREE.OctahedronGeometry(0.1, 0);
  geos.push(vHitGeo, hoverGeo, topGeo, gemGeo);
  for (const v of board.vertices) {
    const xz = boardToWorldXZ(v.position.x, v.position.y);
    const h = new THREE.Mesh(vHitGeo, hitMat);
    h.position.set(xz.x, HEX_TOP_Y + 0.14, xz.z);
    h.userData = { vertexId: v.id };
    root.add(h);
    vertexHitMeshes.push(h);
  }
  const hoverMat = new THREE.MeshBasicMaterial({ color: 0xffe9a6, transparent: true, opacity: 0.95 });
  const topMat = new THREE.MeshStandardMaterial({ color: 0xf2c14a, emissive: 0xc07d12, emissiveIntensity: 0.7, metalness: 0.7, roughness: 0.28 });
  mats.push(hoverMat, topMat);
  const vertexHoverRing = new THREE.Mesh(hoverGeo, hoverMat);
  vertexHoverRing.visible = false;
  root.add(vertexHoverRing);
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  for (const id of board.stats.topPipVertexIds) {
    const v = vertexById.get(id);
    if (!v) continue;
    const xz = boardToWorldXZ(v.position.x, v.position.y);
    const g = new THREE.Group();
    g.position.set(xz.x, HEX_TOP_Y + 0.05, xz.z);
    const gem = new THREE.Mesh(gemGeo, topMat);
    gem.position.y = 0.3;
    gem.castShadow = true;
    g.add(new THREE.Mesh(topGeo, topMat), gem);
    g.visible = false;
    root.add(g);
    topPipRings.push(g);
  }

  // ---- behaviour ----------------------------------------------------------------
  let blockedId: string | null = null;
  let impact = { id: '', t: -1 };
  const setBlockedHex = (id: string) => {
    if (blockedId) {
      const r = hexRobberRings.get(blockedId);
      if (r) r.visible = false;
    }
    blockedId = id;
    const r = hexRobberRings.get(id);
    if (r) r.visible = true;
  };
  setBlockedHex(board.robberHexId);
  const start = anims.get(board.robberHexId);
  if (start) start.blocked = 1;

  return {
    root,
    windmills,
    hexHighlightRings,
    hexRobberRings,
    hexHitMeshes,
    topPipRings,
    vertexHitMeshes,
    vertexHoverRing,
    hexLiftMap,
    tokenPopMap,
    radiusWorld: radius + 0.6,
    hexCentersXZ,
    setBlockedHex,
    triggerRobberImpact: (id, on) => {
      if (on) impact = { id, t: 0 };
    },
    triggerRollPulse: (value, on) => {
      if (!on || value === 7) return;
      for (const a of anims.values()) if (a.hex.numberToken === value && a.hex.id !== blockedId) a.pulse = 0;
    },
    updateHexAnimations: (dt, elapsed, on) => {
      if (on) ambient.update(elapsed);
      if (impact.t >= 0) {
        impact.t += dt;
        if (!on || impact.t > 0.5) impact.t = -1;
      }
      for (const [id, a] of anims) {
        const goal = id === blockedId ? 1 : 0;
        a.blocked = on ? THREE.MathUtils.damp(a.blocked, goal, 5, dt) : goal;
        a.ground.userData.uDim.value = a.blocked * 0.42;
        let lift = 0;
        let pop = 1;
        let glow = 0;
        if (a.pulse >= 0) {
          a.pulse += dt;
          const t = a.pulse / PULSE_SECONDS;
          if (!on || t >= 1) a.pulse = -1;
          else {
            // quick swell, slow settle; the token answers with one damped bounce
            lift = 0.13 * Math.sin(Math.min(1, t * 2.4) * Math.PI * 0.5) * (1 - smoothstep(0.45, 1, t));
            pop = 1 + 0.24 * Math.exp(-t * 5) * Math.sin(t * 15 + 0.2);
            glow = Math.sin(clamp01(t * 1.15) * Math.PI);
          }
        }
        if (impact.t >= 0 && impact.id === id) lift = -0.05 * Math.exp(-impact.t * 9) * Math.cos(impact.t * 26);
        a.ground.userData.uLift.value = lift;
        a.ground.userData.uGlow.value = glow;
        a.props.position.y = HEX_TOP_Y + lift;
        hexLiftMap.set(id, lift);
        tokenPopMap.set(id, pop);
      }
      if (on) poseFlock(elapsed);
    },
    dispose: () => {
      ambient.dispose();
      for (const m of instanced) m.dispose();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
