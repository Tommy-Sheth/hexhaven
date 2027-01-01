/** Vegetation, animals and landmark miniatures used by the terrain builder. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createBoulderMaterial, createFoliageMaterial } from './materials';
import { PartBin, trs, type ArtKit, type SurfaceKey } from './modelRegistry';
import { seededRng } from './noise';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Accumulates cards with authored normals, tint and atlas cell (4 x 3 cells). */
class CardSheet {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];

  tri(p: THREE.Vector3[], n: THREE.Vector3[], uv: number[][], shade: number[]) {
    for (let i = 0; i < 3; i++) {
      this.pos.push(p[i].x, p[i].y, p[i].z);
      this.nor.push(n[i].x, n[i].y, n[i].z);
      this.uv.push(uv[i][0], uv[i][1]);
      this.col.push(shade[i], shade[i], shade[i]);
    }
  }
  quad(p: THREE.Vector3[], n: THREE.Vector3[], uv: number[][], s: number[]) {
    this.tri([p[0], p[1], p[2]], [n[0], n[1], n[2]], [uv[0], uv[1], uv[2]], [s[0], s[1], s[2]]);
    this.tri([p[0], p[2], p[3]], [n[0], n[2], n[3]], [uv[0], uv[2], uv[3]], [s[0], s[2], s[3]]);
  }
  /** Solid brown tube mapped to the darkest bark pixel; used for trunks inside a foliage batch. */
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return g;
  }
}

const cellUV = (cell: number, u: number, v: number): number[] => {
  const c = cell % 4;
  const r = Math.floor(cell / 4);
  const pad = 0.02;
  return [(c + pad + u * (1 - 2 * pad)) / 4, 1 - (r + pad + (1 - v) * (1 - 2 * pad)) / 3];
};

/** Conifer: drooping tiers baked from a scanned fir seen from above, plus crossed side views for low cameras. */
function coniferGeometry(seed: string, slim = 1): THREE.BufferGeometry {
  const rng = seededRng(seed);
  const s = new CardSheet();
  const tiers = 7;
  for (let t = 0; t < tiers; t++) {
    const f = t / (tiers - 1);
    const y = 0.2 + f * 0.7;
    const r = (0.31 * Math.pow(1 - f, 0.85) + 0.045) * slim * (0.92 + rng() * 0.16);
    const droop = r * (0.42 + 0.25 * f);
    const cell = Math.min(3, Math.floor(f * 3.4));
    const spin = rng() * Math.PI * 2;
    const seg = 9;
    const top = V(0, y + droop * 0.55, 0);
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const wob = (k: number) => 1 + 0.1 * Math.sin(k * 7.1 + t * 2);
      const at = (a: number, k: number) => V(Math.cos(a) * r * wob(k), y - droop * 0.45, Math.sin(a) * r * wob(k));
      const nn = (a: number) => V(Math.cos(a) * 0.72, 0.7, Math.sin(a) * 0.72).normalize();
      const uv = (a: number) => cellUV(cell, 0.5 + Math.cos(a + spin) * 0.47, 0.5 + Math.sin(a + spin) * 0.47);
      const dark = 0.5 + 0.34 * f;
      s.tri([top, at(a1, i + 1), at(a0, i)], [V(0, 1, 0), nn(a1), nn(a0)], [cellUV(cell, 0.5, 0.5), uv(a1), uv(a0)], [dark * 0.72, dark + 0.3, dark + 0.3]);
    }
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + rng();
    const dx = Math.cos(a) * 0.5 * slim;
    const dz = Math.sin(a) * 0.5 * slim;
    const n = V(-Math.sin(a) * 0.5, 0.8, Math.cos(a) * 0.5).normalize();
    const c = 4 + (k % 2);
    s.quad([V(-dx, 0, -dz), V(dx, 0, dz), V(dx, 1.02, dz), V(-dx, 1.02, -dz)], [n, n, n, n],
      [cellUV(c, 0, 0), cellUV(c, 1, 0), cellUV(c, 1, 1), cellUV(c, 0, 1)], [0.5, 0.5, 0.95, 0.95]);
  }
  return s.geometry();
}

/** Broadleaf crown: leaf-cluster cards wrapped around a lobed ellipsoid with spherical normals. */
function crownGeometry(
  seed: string, cells: number[], cards: number, r: [number, number], cy: number, size: number, lobes = 3,
): THREE.BufferGeometry {
  const rng = seededRng(seed);
  const s = new CardSheet();
  const centres: Array<[THREE.Vector3, number]> = [[V(0, cy, 0), 1]];
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2 + rng();
    centres.push([V(Math.cos(a) * r[0] * 0.5, cy - r[1] * (0.05 + rng() * 0.25), Math.sin(a) * r[0] * 0.5), 0.62 + rng() * 0.16]);
  }
  for (let i = 0; i < cards; i++) {
    const [c, k] = centres[i % centres.length];
    const u = (i + 0.5) / cards;
    const phi = Math.acos(1 - 1.62 * u);
    const th = i * 2.39996 + rng() * 0.5;
    const d = V(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
    const p = V(d.x * r[0] * k * 0.78, d.y * r[1] * k * 0.78, d.z * r[0] * k * 0.78).add(c);
    const q = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d.clone().add(V((rng() - 0.5) * 0.9, (rng() - 0.2) * 0.7, (rng() - 0.5) * 0.9)).normalize());
    const roll = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), rng() * Math.PI * 2);
    q.multiply(roll);
    const h = size * (0.82 + rng() * 0.4) * 0.5;
    const cell = cells[Math.floor(rng() * cells.length)];
    const corners = [V(-h, -h, 0), V(h, -h, 0), V(h, h, 0), V(-h, h, 0)].map((v) => v.applyQuaternion(q).add(p));
    const normals = corners.map((v) => v.clone().sub(V(0, cy - r[1] * 0.35, 0)).normalize());
    // cheap crown occlusion: undersides and the heart of the crown stay dark
    const shade = corners.map((v) => 0.52 + 0.78 * THREE.MathUtils.clamp((v.y - (cy - r[1])) / (2 * r[1]), 0, 1));
    s.quad(corners, normals, [cellUV(cell, 0, 0), cellUV(cell, 1, 0), cellUV(cell, 1, 1), cellUV(cell, 0, 1)], shade);
  }
  return s.geometry();
}

function trunkGeometry(h: number, r0: number, r1: number, bend = 0.04): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, 7, 3);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const f = p.getY(i) / h;
    p.setX(i, p.getX(i) * (1 + (1 - f) * (1 - f) * 0.5) + Math.sin(f * 2.4) * bend);
    p.setZ(i, p.getZ(i) * (1 + (1 - f) * (1 - f) * 0.5));
  }
  g.computeVertexNormals();
  return g;
}

function drawTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d')!;
  draw(c);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A tuft of ripe wheat: thin stalks with bearded, grain-by-grain ears. */
function wheatTexture(): THREE.CanvasTexture {
  return drawTexture(256, 256, (c) => {
    const rng = seededRng('wheat-tuft');
    for (let i = 0; i < 40; i++) {
      const x = 14 + rng() * 228;
      const h = 150 + rng() * 84;
      const lean = (rng() - 0.5) * 46;
      const l = 33 + (i / 40) * 15 + rng() * 9; // back of the tuft in shade, front in light
      c.strokeStyle = `hsl(${36 + rng() * 6} 52% ${l - 9}%)`;
      c.lineWidth = 2.6;
      c.beginPath();
      c.moveTo(x, 256);
      c.quadraticCurveTo(x, 256 - h * 0.6, x + lean, 256 - h);
      c.stroke();
      const grains = 9;
      for (let g = 0; g < grains; g++) {
        const gy = 256 - h + g * 6.2;
        const gx = x + lean * (1 - (g * 6.2) / h);
        c.fillStyle = `hsl(${35 + rng() * 7} 66% ${l + 2 + rng() * 9}%)`;
        for (const sd of [-1, 1]) {
          c.beginPath();
          c.ellipse(gx + sd * 3.2, gy, 2.9, 5.2, sd * 0.5, 0, Math.PI * 2);
          c.fill();
        }
        if (g < 4) {
          c.strokeStyle = `hsl(41 58% ${l + 7}%)`;
          c.lineWidth = 1.2;
          c.beginPath();
          c.moveTo(gx, gy);
          c.lineTo(gx + (g % 2 ? 6 : -6), gy - 12);
          c.stroke();
        }
      }
    }
  });
}

function grassTexture(): THREE.CanvasTexture {
  return drawTexture(128, 128, (c) => {
    const rng = seededRng('grass-tuft');
    for (let i = 0; i < 46; i++) {
      const x = 14 + rng() * 100;
      const h = 46 + rng() * 74;
      const lean = (x - 64) * 0.5 + (rng() - 0.5) * 30;
      c.fillStyle = `hsl(${76 + rng() * 20} ${42 + rng() * 18}% ${30 + rng() * 22}%)`;
      c.beginPath();
      c.moveTo(x - 2.8, 128);
      c.quadraticCurveTo(x - 1, 128 - h * 0.6, x + lean, 128 - h);
      c.quadraticCurveTo(x + 2.4, 128 - h * 0.5, x + 2.8, 128);
      c.fill();
    }
    for (let i = 0; i < 4; i++) {
      c.fillStyle = ['#f6f0dc', '#f2d64b', '#c6a6e2', '#f6f0dc'][i];
      c.beginPath();
      c.arc(26 + i * 25, 40 + rng() * 30, 4, 0, Math.PI * 2);
      c.fill();
    }
  });
}

function frondTexture(): THREE.CanvasTexture {
  return drawTexture(256, 96, (c) => {
    c.strokeStyle = '#8c8a46';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(0, 48);
    c.lineTo(252, 48);
    c.stroke();
    for (let i = 0; i < 52; i++) {
      const x = 8 + i * 4.7;
      const l = 42 * Math.sin(Math.min(1, (x + 30) / 120) * Math.PI * 0.5) * (1 - Math.pow(x / 262, 3));
      for (const sd of [-1, 1]) {
        c.strokeStyle = `hsl(${74 + ((i * 7) % 5) * 3} 34% ${21 + ((i * 5) % 7) * 1.6}%)`;
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(x, 48);
        c.quadraticCurveTo(x + 10, 48 + sd * l * 0.6, x + 20, 48 + sd * l);
        c.stroke();
      }
    }
  });
}

function crossedCards(w: number, h: number, planes: number): THREE.BufferGeometry {
  const s = new CardSheet();
  const up = V(0, 1, 0);
  for (let i = 0; i < planes; i++) {
    const a = (i / planes) * Math.PI;
    const dx = (Math.cos(a) * w) / 2;
    const dz = (Math.sin(a) * w) / 2;
    s.quad([V(-dx, 0, -dz), V(dx, 0, dz), V(dx * 1.1, h, dz * 1.1), V(-dx * 1.1, h, -dz * 1.1)], [up, up, up, up],
      [[0, 0], [1, 0], [1, 1], [0, 1]], [0.55, 0.55, 1.08, 1.08]);
  }
  return s.geometry();
}

function palmCrownGeometry(): THREE.BufferGeometry {
  const s = new CardSheet();
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (i % 2) * 0.2;
    const rise = i % 2 ? 0.2 : 0.07;
    const len = 0.36 + (i % 3) * 0.035;
    const seg = 5;
    const dir = V(Math.cos(a), 0, Math.sin(a));
    const side = V(-Math.sin(a), 0, Math.cos(a));
    const at = (f: number) => V(0, 0.62, 0).addScaledVector(dir, f * len).add(V(0, rise * Math.sin(f * 2.2) - f * f * 0.26, 0));
    for (let k = 0; k < seg; k++) {
      const f0 = k / seg;
      const f1 = (k + 1) / seg;
      const w = 0.085;
      const p0 = at(f0);
      const p1 = at(f1);
      const mk = (p: THREE.Vector3, sd: number) => p.clone().addScaledVector(side, sd * w).add(V(0, -0.02, 0));
      const nn = V(0, 1, 0).addScaledVector(dir, 0.4).normalize();
      s.quad([mk(p0, -1), mk(p1, -1), mk(p1, 1), mk(p0, 1)], [nn, nn, nn, nn], [[f0, 0], [f1, 0], [f1, 1], [f0, 1]], [0.8, 1, 1, 0.8]);
    }
  }
  return s.geometry();
}

function colourGeo(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

/** Sheep facing +X, hooves on y = 0: lumpy fleece, tapered head, ears, legs. One merged vertex-coloured mesh. */
function sheepGeometry(): { body: THREE.BufferGeometry; head: THREE.BufferGeometry } {
  const fleece = new THREE.IcosahedronGeometry(1, 3);
  const p = fleece.attributes.position;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const v = V(p.getX(i), p.getY(i), p.getZ(i));
    const b = 1 + 0.07 * Math.sin(v.x * 11 + 1) * Math.sin(v.y * 12) * Math.sin(v.z * 11 + 2) + 0.05 * Math.sin(v.x * 23) * Math.sin(v.z * 21 + 1) * Math.sin(v.y * 19);
    p.setXYZ(i, v.x * 0.098 * b * (1 - 0.1 * v.x), v.y * 0.066 * b + 0.108, v.z * 0.064 * b);
    const sh = 0.66 + 0.34 * THREE.MathUtils.smoothstep(v.y, -0.9, 0.2) + (b - 1) * 1.2;
    col.set([0.93 * sh, 0.89 * sh, 0.79 * sh], i * 3);
  }
  fleece.setAttribute('color', new THREE.BufferAttribute(col, 3));
  fleece.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [fleece];
  for (const [x, z] of [[0.052, 0.03], [0.052, -0.03], [-0.052, 0.03], [-0.052, -0.03]]) {
    const leg = new THREE.CylinderGeometry(0.011, 0.009, 0.064, 5).toNonIndexed();
    leg.translate(x, 0.032, z);
    parts.push(colourGeo(leg, 0x2f2823));
  }
  const clean = (list: THREE.BufferGeometry[]) => {
    const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
    for (const g of flat) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
    return mergeGeometries(flat, false)!;
  };
  const head: THREE.BufferGeometry[] = [];
  const skull = new THREE.SphereGeometry(0.03, 9, 7);
  skull.scale(1.45, 0.95, 0.82);
  skull.rotateZ(-0.42);
  skull.translate(0.03, -0.006, 0);
  head.push(colourGeo(skull, 0x3a302a));
  const poll = new THREE.SphereGeometry(0.026, 7, 6);
  poll.translate(0.004, 0.016, 0);
  head.push(colourGeo(poll, 0xe6dcc6));
  for (const sd of [-1, 1]) {
    const ear = new THREE.SphereGeometry(0.014, 5, 4);
    ear.scale(0.7, 0.45, 1.5);
    ear.translate(0.008, 0.008, sd * 0.031);
    head.push(colourGeo(ear, 0x3a302a));
  }
  return { body: clean(parts), head: clean(head) };
}

export type FlatMat = 'timber' | 'plank' | 'castle' | 'plaster' | 'roof' | 'cobble' | 'brick' | 'sandstone' | 'hay' | 'cloth' | 'iron' | 'glow' | 'dark' | 'water' | 'gold';

export interface PropKit {
  conifers: THREE.BufferGeometry[];
  crowns: THREE.BufferGeometry[];
  olives: THREE.BufferGeometry[];
  cypress: THREE.BufferGeometry;
  shrub: THREE.BufferGeometry;
  trunk: THREE.BufferGeometry;
  palmTrunk: THREE.BufferGeometry;
  palmCrown: THREE.BufferGeometry;
  wheat: THREE.BufferGeometry;
  grass: THREE.BufferGeometry;
  sheepBody: THREE.BufferGeometry;
  sheepHead: THREE.BufferGeometry;
  rocks: THREE.BufferGeometry[];
  decal: THREE.BufferGeometry;
  foliageMat: THREE.MeshStandardMaterial;
  wheatMat: THREE.MeshStandardMaterial;
  grassMat: THREE.MeshStandardMaterial;
  palmMat: THREE.MeshStandardMaterial;
  barkMat: THREE.MeshStandardMaterial;
  sheepMat: THREE.MeshStandardMaterial;
  boulderMat: THREE.MeshStandardMaterial;
  decalMat: THREE.MeshBasicMaterial;
  flat: Record<FlatMat, THREE.MeshStandardMaterial>;
  dispose: () => void;
}

export function surfaceMaterial(
  kit: ArtKit, key: SurfaceKey, color: number | string | THREE.Color, extra: THREE.MeshStandardMaterialParameters = {}, normal = 1,
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: kit.surfaces[key].map, normalMap: kit.surfaces[key].normal, normalScale: new THREE.Vector2(normal, normal),
    color, roughness: 0.88, envMapIntensity: 0.8, ...extra,
  });
}

/** Geometry and materials that do not depend on the board; built once per renderer. */
export function createPropKit(kit: ArtKit): PropKit {
  const wheatTex = wheatTexture();
  const grassTex = grassTexture();
  const frondTex = frondTexture();
  const decalTex = drawTexture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(18,16,12,0.72)');
    g.addColorStop(0.45, 'rgba(18,16,12,0.36)');
    g.addColorStop(1, 'rgba(18,16,12,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const decal = new THREE.PlaneGeometry(1, 1);
  decal.rotateX(-Math.PI / 2);
  const sheep = sheepGeometry();
  const overrideRock = kit.overrides.mountain_rock;
  const rocks = [...kit.rocks];
  if (overrideRock) {
    overrideRock.updateMatrixWorld(true);
    overrideRock.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) rocks.unshift(m.geometry.clone().applyMatrix4(m.matrixWorld).scale(2, 2, 2).translate(0, -0.5, 0));
    });
  }
  const k: PropKit = {
    conifers: [coniferGeometry('fir-a'), coniferGeometry('fir-b', 0.82)],
    crowns: [crownGeometry('oak-a', [7, 8], 30, [0.25, 0.2], 0.46, 0.3), crownGeometry('oak-b', [7, 8], 26, [0.2, 0.22], 0.44, 0.27, 2)],
    olives: [crownGeometry('olive', [9, 10, 11], 24, [0.23, 0.15], 0.34, 0.25, 4)],
    cypress: crownGeometry('cypress', [7, 8], 26, [0.085, 0.4], 0.46, 0.17, 0),
    shrub: crownGeometry('shrub', [9, 10, 7], 9, [0.1, 0.07], 0.06, 0.15, 2),
    trunk: trunkGeometry(0.34, 0.036, 0.022),
    palmTrunk: trunkGeometry(0.64, 0.03, 0.019, 0.05),
    palmCrown: palmCrownGeometry(),
    wheat: crossedCards(0.27, 0.19, 2),
    grass: crossedCards(0.12, 0.075, 2),
    sheepBody: sheep.body,
    sheepHead: sheep.head,
    rocks,
    decal,
    foliageMat: createFoliageMaterial(kit.foliage, { sway: 0.07, flutter: 0.006, key: 'tree', translucency: 0.16 }),
    wheatMat: createFoliageMaterial(wheatTex, { sway: 0.9, flutter: 0.02, key: 'wheat', translucency: 0.14, wave: 1.1, alphaTest: 0.36 }),
    grassMat: createFoliageMaterial(grassTex, { sway: 2.2, flutter: 0.03, key: 'grass', translucency: 0.1, wave: 0.7, alphaTest: 0.36 }),
    palmMat: createFoliageMaterial(frondTex, { sway: 0.14, flutter: 0.04, key: 'palm', translucency: 0.14, alphaTest: 0.3 }),
    barkMat: surfaceMaterial(kit, 'planks', 0x9a7a5c),
    sheepMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96 }),
    boulderMat: createBoulderMaterial(kit),
    decalMat: new THREE.MeshBasicMaterial({ map: decalTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    flat: {
      timber: surfaceMaterial(kit, 'planks', new THREE.Color(0.72, 0.5, 0.34)),
      plank: surfaceMaterial(kit, 'planks', new THREE.Color(1.5, 1.22, 0.94)),
      castle: surfaceMaterial(kit, 'castle', 0xf0e2c8),
      plaster: surfaceMaterial(kit, 'plaster', 0xfff3dc),
      roof: surfaceMaterial(kit, 'roof', 0xe2b096),
      cobble: surfaceMaterial(kit, 'cobble', 0xd8d0c0),
      brick: surfaceMaterial(kit, 'plaster', 0xc98a62),
      sandstone: surfaceMaterial(kit, 'coast', 0xf2bf82),
      hay: new THREE.MeshStandardMaterial({ color: 0xd0a040, roughness: 1, normalMap: kit.surfaces.grass.normal }),
      cloth: new THREE.MeshStandardMaterial({ color: 0xf3e9d2, roughness: 0.92, side: THREE.DoubleSide }),
      iron: new THREE.MeshStandardMaterial({ color: 0x4a4c50, roughness: 0.5, metalness: 0.7 }),
      glow: new THREE.MeshStandardMaterial({ color: 0xffc468, emissive: 0xf08a28, emissiveIntensity: 1.1, roughness: 0.6 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x17120e, roughness: 1 }),
      water: new THREE.MeshStandardMaterial({ color: 0x1f6f78, roughness: 0.08, metalness: 0.1 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd8a640, roughness: 0.34, metalness: 0.85 }),
    },
    dispose: () => {
      for (const v of Object.values(k)) {
        for (const item of Array.isArray(v) ? v : [v]) {
          if (item instanceof THREE.BufferGeometry || item instanceof THREE.Material) item.dispose();
        }
      }
      for (const m of Object.values(k.flat)) m.dispose();
      for (const t of [wheatTex, grassTex, frondTex, decalTex]) t.dispose();
    },
  };
  if (k.foliageMat.map) k.foliageMat.alphaToCoverage = true;
  return k;
}

// ---------------------------------------------------------------------------
// Shared building parts
// ---------------------------------------------------------------------------

/** Ridged roof prism along X with overhanging eaves; UVs run down the slope so the tiles lie correctly. */
export function gableRoof(w: number, d: number, h: number, t = 0.022): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const slope = Math.hypot(d / 2, h);
  const ang = Math.atan2(h, d / 2);
  for (const sd of [-1, 1]) {
    const g = new THREE.BoxGeometry(w, t, slope + 0.03, 6, 1, 4);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // old roofs sag a little between the gables
      const f = 1 - Math.pow(p.getX(i) / (w / 2), 2);
      p.setY(i, p.getY(i) - f * 0.012);
    }
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) * 3.2, (p.getZ(i) * -sd) * 3.2);
    g.computeVertexNormals();
    g.rotateX(sd * ang);
    g.translate(0, h / 2, (sd * d) / 4);
    parts.push(g.toNonIndexed());
  }
  return mergeGeometries(parts, false)!;
}

/** Triangular gable infill facing +X / -X. */
export function gableEnds(w: number, d: number, h: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const x = w / 2;
  const z = d / 2;
  g.setAttribute('position', new THREE.Float32BufferAttribute([x, 0, z, x, 0, -z, x, h, 0, -x, 0, -z, -x, 0, z, -x, h, 0], 3));
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(12).fill(0), 2));
  return g;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Half-timbered house, ground floor in stone. Front faces +Z, footprint w x d. */
export function addHouse(
  b: PartBin, f: PropKit['flat'], roof: THREE.Material, at: THREE.Matrix4, w: number, d: number, h: number, rh: number, opts: { chimney?: boolean; door?: boolean } = {},
) {
  const M = (m: THREE.Matrix4) => at.clone().multiply(m);
  const base = h * 0.3;
  b.add(f.castle, box(w + 0.02, base, d + 0.02), M(trs(0, base / 2, 0)), 2.6);
  b.add(f.plaster, box(w, h - base, d), M(trs(0, base + (h - base) / 2, 0)), 3);
  b.add(f.plaster, gableEnds(w, d, rh), M(trs(0, h, 0)), 3);
  const beam = 0.02;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add(f.timber, box(beam, h - base, beam), M(trs((sx * w) / 2, base + (h - base) / 2, (sz * d) / 2)), 5);
  for (const sz of [-1, 1]) {
    for (const y of [base + 0.008, h - 0.01]) b.add(f.timber, box(w + 0.03, beam, beam), M(trs(0, y, (sz * d) / 2 + sz * 0.003)), 5);
    for (const sx of [-1, 1]) b.add(f.timber, box(beam * 0.8, (h - base) * 1.1, beam * 0.7), M(trs(sx * w * 0.34, base + (h - base) / 2, (sz * d) / 2 + sz * 0.003, 0, 0, sx * 0.5)), 5);
  }
  for (const sx of [-1, 1]) {
    b.add(f.timber, box(beam, beam, d + 0.03), M(trs((sx * w) / 2 + sx * 0.003, h - 0.01, 0)), 5);
    b.add(f.timber, box(beam * 0.9, rh * 0.92, beam), M(trs((sx * w) / 2 + sx * 0.005, h + rh * 0.42, 0)), 5);
    b.add(f.glow, box(0.008, h * 0.2, d * 0.2), M(trs((sx * w) / 2 + sx * 0.004, h * 0.64, 0)));
  }
  for (const sx of [-0.24, 0.24]) {
    b.add(f.glow, box(w * 0.15, h * 0.2, 0.008), M(trs(sx * w, h * 0.66, d / 2 + 0.006)));
    b.add(f.timber, box(w * 0.2, 0.012, 0.016), M(trs(sx * w, h * 0.54, d / 2 + 0.008)), 5);
  }
  if (opts.door !== false) {
    b.add(f.timber, box(w * 0.2, h * 0.46, 0.014), M(trs(0, h * 0.23, d / 2 + 0.012)), 4);
    b.add(f.castle, box(w * 0.34, 0.02, 0.05), M(trs(0, 0.01, d / 2 + 0.03)), 3);
  }
  b.add(roof, gableRoof(w + 0.07, d + 0.09, rh + 0.03), M(trs(0, h - 0.012, 0)));
  b.add(roof, box(w + 0.075, 0.02, 0.026), M(trs(0, h + rh + 0.016, 0)), 3);
  if (opts.chimney) {
    b.add(f.castle, box(0.05, rh * 1.25, 0.05), M(trs(w * 0.26, h + rh * 0.62, -d * 0.18)), 4);
    b.add(f.cobble, box(0.062, 0.014, 0.062), M(trs(w * 0.26, h + rh * 1.26, -d * 0.18)), 4);
  }
}

export interface Landmark {
  group: THREE.Group;
  blades?: THREE.Group;
}

export function buildLandmark(
  kind: 'windmill' | 'barn' | 'cabin' | 'logs' | 'kiln' | 'cart' | 'well' | 'pen' | 'arch' | 'mine',
  k: PropKit, geos: THREE.BufferGeometry[], rng: () => number,
): Landmark {
  const b = new PartBin();
  const f = k.flat;
  let blades: THREE.Group | undefined;
  switch (kind) {
    case 'windmill': {
      const tower = new THREE.LatheGeometry([[0.0, 0], [0.155, 0], [0.15, 0.05], [0.118, 0.34], [0.106, 0.45], [0.0, 0.45]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
      b.add(f.plaster, tower, undefined, 3);
      b.add(f.castle, new THREE.CylinderGeometry(0.158, 0.17, 0.07, 14), trs(0, 0.035, 0), 3);
      b.add(f.timber, new THREE.CylinderGeometry(0.15, 0.13, 0.018, 14), trs(0, 0.25, 0), 5);
      b.add(f.roof, new THREE.ConeGeometry(0.142, 0.16, 14, 3), trs(0, 0.53, 0), 3.4);
      b.add(f.timber, box(0.06, 0.1, 0.02), trs(0, 0.06, 0.158), 5);
      b.add(f.glow, box(0.03, 0.035, 0.01), trs(0, 0.33, 0.121));
      b.add(f.timber, new THREE.CylinderGeometry(0.016, 0.016, 0.1, 7), trs(0, 0.44, 0.13, Math.PI / 2), 5);
      const bb = new PartBin();
      for (let i = 0; i < 4; i++) {
        const r = trs(0, 0, 0, 0, 0, (i * Math.PI) / 2);
        bb.add(f.timber, box(0.016, 0.34, 0.014), r.clone().multiply(trs(0, 0.17, 0)), 5);
        for (let j = 0; j < 5; j++) bb.add(f.timber, box(0.082, 0.006, 0.006), r.clone().multiply(trs(0.042, 0.09 + j * 0.056, 0)), 5);
        const sail = new THREE.PlaneGeometry(0.076, 0.25, 2, 5);
        const p = sail.attributes.position;
        for (let j = 0; j < p.count; j++) p.setZ(j, 0.014 * Math.sin((p.getX(j) / 0.076 + 0.5) * Math.PI));
        sail.computeVertexNormals();
        bb.add(f.cloth, sail, r.clone().multiply(trs(0.046, 0.205, 0.004)));
      }
      bb.add(f.timber, new THREE.SphereGeometry(0.024, 8, 6), undefined, 5);
      blades = bb.build(geos);
      blades.position.set(0, 0.44, 0.185);
      break;
    }
    case 'barn': {
      addHouse(b, f, f.roof, trs(0, 0, 0), 0.34, 0.23, 0.16, 0.13, { chimney: false });
      const stack = new THREE.LatheGeometry([[0.0, 0], [0.066, 0], [0.072, 0.045], [0.05, 0.098], [0.016, 0.13], [0, 0.136]].map(([x, y]) => new THREE.Vector2(x, y)), 11);
      b.add(f.hay, stack.clone(), trs(0.29, 0, 0.06), 4);
      b.add(f.hay, stack, trs(0.26, 0, -0.1, 0, 1, 0, 0.8), 4);
      break;
    }
    case 'cabin': {
      const w = 0.27;
      const d = 0.2;
      for (let i = 0; i < 6; i++) {
        const y = 0.018 + i * 0.03;
        for (const sz of [-1, 1]) b.add(f.timber, new THREE.CylinderGeometry(0.017, 0.017, w + 0.06, 6), trs(0, y, (sz * d) / 2, 0, 0, Math.PI / 2), 5);
        for (const sx of [-1, 1]) b.add(f.timber, new THREE.CylinderGeometry(0.017, 0.017, d + 0.06, 6), trs((sx * w) / 2, y + 0.012, 0, Math.PI / 2), 5);
      }
      b.add(f.dark, box(w - 0.02, 0.17, d - 0.02), trs(0, 0.09, 0));
      b.add(f.timber, gableEnds(w, d, 0.12), trs(0, 0.185, 0), 5);
      b.add(f.plank, gableRoof(w + 0.08, d + 0.1, 0.14), trs(0, 0.178, 0));
      b.add(f.castle, box(0.05, 0.2, 0.05), trs(0.08, 0.3, -0.05), 4);
      b.add(f.glow, box(0.05, 0.05, 0.01), trs(-0.06, 0.11, d / 2 + 0.018));
      b.add(f.plank, box(0.055, 0.11, 0.01), trs(0.05, 0.06, d / 2 + 0.02), 5);
      break;
    }
    case 'logs':
      for (const [z, y] of [[-0.055, 0.03], [0.01, 0.03], [0.075, 0.03], [-0.022, 0.084], [0.043, 0.084], [0.01, 0.138]]) {
        const l = 0.26 + rng() * 0.05;
        b.add(f.timber, new THREE.CylinderGeometry(0.031, 0.033, l, 9), trs(rng() * 0.02, y, z, 0, 0, Math.PI / 2), 5);
        for (const sx of [-1, 1]) b.add(f.plank, new THREE.CircleGeometry(0.028, 9), trs((sx * l) / 2 + sx * 0.012, y, z, 0, (sx * Math.PI) / 2, 0), 8);
      }
      break;
    case 'kiln': {
      b.add(f.brick, new THREE.LatheGeometry([[0.0, 0], [0.155, 0], [0.16, 0.08], [0.145, 0.16], [0.1, 0.235], [0.06, 0.27], [0.055, 0.34], [0.064, 0.345], [0.064, 0.36], [0.0, 0.36]].map(([x, y]) => new THREE.Vector2(x, y)), 16), undefined, 2.4);
      b.add(f.brick, new THREE.TorusGeometry(0.052, 0.016, 6, 10, Math.PI), trs(0, 0.045, 0.152), 3);
      b.add(f.glow, new THREE.CircleGeometry(0.046, 10, 0, Math.PI), trs(0, 0.04, 0.162));
      for (let i = 0; i < 9; i++) b.add(f.brick, box(0.07, 0.028, 0.034), trs(0.25 + (i % 3) * 0.002, 0.015 + Math.floor(i / 3) * 0.029, -0.045 + (i % 3) * 0.042), 4);
      break;
    }
    case 'cart': {
      for (const z of [-0.05, 0.05]) b.add(f.iron, box(0.46, 0.012, 0.014), trs(0, 0.02, z));
      for (let i = -3; i <= 3; i++) b.add(f.timber, box(0.03, 0.014, 0.15), trs(i * 0.066, 0.008, 0), 5);
      const tub = new THREE.CylinderGeometry(0.1, 0.074, 0.1, 4);
      tub.rotateY(Math.PI / 4);
      b.add(f.plank, tub, trs(0, 0.105, 0, 0, 0, 0, 1.15, 1, 0.85), 5);
      for (const x of [-0.05, 0.05]) for (const z of [-0.056, 0.056]) b.add(f.iron, new THREE.CylinderGeometry(0.028, 0.028, 0.014, 10), trs(x, 0.04, z, Math.PI / 2));
      for (let i = 0; i < 6; i++) b.add(f.brick, box(0.06, 0.03, 0.034), trs(-0.04 + rng() * 0.08, 0.158 + (i > 3 ? 0.02 : 0), -0.03 + rng() * 0.06, rng(), rng() * 3, 0), 4);
      break;
    }
    case 'well': {
      for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 10; i++) {
        const a = ((i + ring * 0.5) / 10) * Math.PI * 2;
        b.add(f.castle, box(0.058, 0.03, 0.034), trs(Math.cos(a) * 0.088, 0.016 + ring * 0.031, Math.sin(a) * 0.088, 0, -a + Math.PI / 2, 0), 5);
      }
      b.add(f.water, new THREE.CircleGeometry(0.075, 14), trs(0, 0.07, 0, -Math.PI / 2));
      for (const sx of [-1, 1]) b.add(f.timber, box(0.018, 0.25, 0.018), trs(sx * 0.09, 0.15, 0), 5);
      b.add(f.timber, new THREE.CylinderGeometry(0.01, 0.01, 0.2, 6), trs(0, 0.21, 0, 0, 0, Math.PI / 2), 5);
      b.add(f.roof, gableRoof(0.25, 0.19, 0.08), trs(0, 0.262, 0));
      break;
    }
    case 'pen':
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 1.7 + 0.3;
        const x = Math.cos(a) * 0.21;
        const z = Math.sin(a) * 0.17;
        b.add(f.timber, new THREE.CylinderGeometry(0.009, 0.011, 0.1, 5), trs(x, 0.05, z, (rng() - 0.5) * 0.15, 0, (rng() - 0.5) * 0.15), 5);
        if (i < 15) {
          const a2 = ((i + 1) / 16) * Math.PI * 1.7 + 0.3;
          const x2 = Math.cos(a2) * 0.21;
          const z2 = Math.sin(a2) * 0.17;
          for (const y of [0.04, 0.078]) b.add(f.plank, box(Math.hypot(x2 - x, z2 - z) + 0.01, 0.012, 0.008), trs((x + x2) / 2, y, (z + z2) / 2, 0, -Math.atan2(z2 - z, x2 - x), 0), 5);
        }
      }
      b.add(f.plank, box(0.1, 0.03, 0.04), trs(0, 0.02, 0, 0, 0.6, 0), 5);
      break;
    case 'arch': {
      // wind-cut sandstone arch: one swept body with a thinning span
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI;
        pts.push(V(-Math.cos(a) * 0.17, Math.sin(a) * 0.2, Math.sin(a * 2) * 0.02));
      }
      const tube = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, 0.05, 9);
      const p = tube.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = Math.max(0, p.getY(i));
        const fat = 1.55 - y * 3.4 + 0.16 * Math.sin(p.getX(i) * 31 + p.getZ(i) * 23) + 0.1 * Math.sin(y * 60);
        p.setZ(i, p.getZ(i) * fat);
        p.setX(i, p.getX(i) * (1 + 0.05 * Math.sin(y * 47)));
      }
      tube.computeVertexNormals();
      b.add(f.sandstone, tube, undefined, 2.2);
      break;
    }
    case 'mine':
      for (const sx of [-1, 1]) b.add(f.timber, box(0.024, 0.17, 0.03), trs(sx * 0.07, 0.085, 0, 0, 0, sx * 0.07), 5);
      b.add(f.timber, box(0.2, 0.028, 0.034), trs(0, 0.175, 0), 5);
      b.add(f.dark, box(0.13, 0.16, 0.02), trs(0, 0.08, -0.018));
      b.add(f.glow, new THREE.SphereGeometry(0.014, 6, 5), trs(0.085, 0.13, 0.03));
      for (const z of [-0.028, 0.028]) b.add(f.iron, box(0.01, 0.008, 0.2), trs(z, 0.008, 0.1));
      break;
  }
  const group = b.build(geos);
  if (blades) group.add(blades);
  return { group, blades };
}
