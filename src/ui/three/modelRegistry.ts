/**
 * Local art kit loader.
 *
 * Everything comes from public/assets (no CDN, no runtime downloads). The list of available files is
 * produced at build time by the `hexhaven-assets` Vite plugin, so the game never requests a file that
 * is not there (no 404 noise) and picks up a new .glb/.hdr as soon as it is dropped in the folder.
 *
 * Drop-in overrides: put settlement.glb, city.glb, road.glb, robber.glb, sheep.glb, windmill.glb,
 * pine_tree.glb or mountain_rock.glb into public/assets/models and restart. Each is centred, grounded
 * at y = 0, scaled to its slot size and given shadows. Materials whose name contains "team", "player"
 * or "faction" take the owner's colour.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import assetList from 'virtual:hexhaven-assets';
import type { ResourceType } from '../../types';

const BASE = `${import.meta.env.BASE_URL}assets/`;
const available = new Set<string>(assetList);

export const SURFACES = [
  'path', 'cliff', 'coast', 'clay', 'castle', 'cobble', 'roof', 'planks', 'ripples', 'sand', 'plaster', 'grass',
] as const;
export type SurfaceKey = (typeof SURFACES)[number];
export interface Surface {
  map: THREE.Texture;
  normal: THREE.Texture;
}

export type OverrideSlot =
  | 'settlement' | 'city' | 'road' | 'robber' | 'sheep' | 'windmill' | 'pine_tree' | 'mountain_rock';
const SLOT_SIZE: Record<OverrideSlot, number> = {
  settlement: 0.72, city: 1.05, road: 1.5, robber: 1.0, sheep: 0.24, windmill: 0.95, pine_tree: 0.8, mountain_rock: 0.5,
};

export interface TilePaint {
  map: THREE.Texture;
  normal: THREE.Texture;
  /** 128x128 RGB samples of the painting, used to grow props where the artwork shows them. */
  pixels: Uint8ClampedArray | null;
}

export interface ArtKit {
  tiles: Record<ResourceType, TilePaint>;
  surfaces: Record<SurfaceKey, Surface>;
  foliage: THREE.Texture | null;
  sky: THREE.DataTexture | null;
  ship: THREE.Group | null;
  fort: { tower: THREE.Group; wall: THREE.Group; gate: THREE.Group } | null;
  pier: THREE.Group | null;
  rocks: THREE.BufferGeometry[];
  overrides: Partial<Record<OverrideSlot, THREE.Group>>;
  /** Files that were listed but failed to load (kept for the diagnostics drawer). */
  failed: string[];
  dispose: () => void;
}

const TILE_FILE: Record<ResourceType, string> = {
  wood: 'forest', brick: 'hills', wheat: 'fields', sheep: 'pasture', ore: 'mountains', desert: 'desert',
};
const TILE_FALLBACK: Record<ResourceType, number> = {
  wood: 0x3f5f2c, brick: 0xb0643c, wheat: 0xcf9f3a, sheep: 0x76a83f, ore: 0x7b818a, desert: 0xd9b273,
};
const SURFACE_FALLBACK: Record<SurfaceKey, number> = {
  path: 0x9a8a72, cliff: 0xa99c90, coast: 0xa08a68, clay: 0x8a4c30, castle: 0xb09c7c, cobble: 0x8f8d86,
  roof: 0xa8673f, planks: 0x6b5a4a, ripples: 0xb8ab9a, sand: 0xd0a775, plaster: 0xe2d6c0, grass: 0x5d6a30,
};

function solid(hex: number, srgb: boolean): THREE.DataTexture {
  const d = new Uint8Array([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255]);
  const t = new THREE.DataTexture(d, 1, 1);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

/** Centre on XZ, rest on y = 0, scale the longest horizontal side (or height) to `size`, enable shadows. */
export function normalizeModel(model: THREE.Object3D, size: number, by: 'max' | 'height' = 'max'): THREE.Group {
  const box = new THREE.Box3().setFromObject(model);
  const dim = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const s = size / Math.max(1e-6, by === 'height' ? dim.y : Math.max(dim.x, dim.z));
  const holder = new THREE.Group();
  model.position.sub(new THREE.Vector3(centre.x, box.min.y, centre.z));
  holder.add(model);
  holder.scale.setScalar(s);
  const out = new THREE.Group();
  out.add(holder);
  out.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      m.raycast = () => {};
    }
  });
  return out;
}

/** Clone an override, tinting team-coloured sub-materials. Cloned materials are pushed to `mats` for disposal. */
export function cloneOverride(src: THREE.Group, teamHex: string | null, mats: THREE.Material[]): THREE.Group {
  const g = src.clone(true);
  if (teamHex) {
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material) || !/team|player|faction/i.test(m.material.name)) return;
      const c = m.material.clone() as THREE.MeshStandardMaterial;
      c.color.set(teamHex);
      mats.push(c);
      m.material = c;
    });
  }
  return g;
}

function disposeObject(o: THREE.Object3D | null) {
  o?.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry.dispose();
    for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
      for (const v of Object.values(mat)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose();
      mat.dispose();
    }
  });
}

/** Clamp the sun disc out of the sky: the directional light already provides it, with real shadows. */
function clampSky(t: THREE.DataTexture, max: number) {
  const data = t.image.data as unknown as Uint16Array | Float32Array;
  const half = data instanceof Uint16Array;
  for (let i = 0; i < data.length; i += 4) {
    let peak = 0;
    for (let c = 0; c < 3; c++) {
      const v = half ? THREE.DataUtils.fromHalfFloat(data[i + c]) : data[i + c];
      if (v > peak) peak = v;
    }
    if (peak <= max) continue;
    const k = max / peak;
    for (let c = 0; c < 3; c++) {
      const v = half ? THREE.DataUtils.fromHalfFloat(data[i + c]) : data[i + c];
      data[i + c] = half ? THREE.DataUtils.toHalfFloat(v * k) : v * k;
    }
  }
}

export async function loadArtKit(maxAnisotropy: number, onProgress?: (done: number, total: number) => void): Promise<ArtKit> {
  const textures: THREE.Texture[] = [];
  const failed: string[] = [];
  let done = 0;
  let total = 0;
  const step = <T,>(p: Promise<T>): Promise<T> => {
    total += 1;
    return p.finally(() => onProgress?.(++done, total));
  };
  const texLoader = new THREE.TextureLoader();
  const gltf = new GLTFLoader();

  const tex = async (file: string, srgb: boolean, repeat: boolean, fallback: number): Promise<THREE.Texture> => {
    let t: THREE.Texture;
    if (!available.has(file)) t = solid(fallback, srgb);
    else {
      try {
        t = await step(texLoader.loadAsync(BASE + file));
        t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        t.anisotropy = Math.min(8, maxAnisotropy);
      } catch {
        failed.push(file);
        t = solid(fallback, srgb);
      }
    }
    t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    textures.push(t);
    return t;
  };
  const model = async (file: string): Promise<THREE.Group | null> => {
    if (!available.has(file)) return null;
    try {
      return (await step(gltf.loadAsync(BASE + file))).scene;
    } catch {
      failed.push(file);
      return null;
    }
  };

  const readPixels = (t: THREE.Texture): Uint8ClampedArray | null => {
    try {
      const img = t.image as CanvasImageSource & { width: number };
      if (!img || img.width < 8) return null;
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const ctx = c.getContext('2d', { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0, 128, 128);
      return ctx.getImageData(0, 0, 128, 128).data;
    } catch {
      return null;
    }
  };

  const tileEntries = (Object.keys(TILE_FILE) as ResourceType[]).map(async (res) => {
    const f = TILE_FILE[res];
    // .webp is the light web copy of the painted .png; the .png stays the source of truth and the fallback.
    const colour = available.has(`tiles/${f}.webp`) ? `tiles/${f}.webp` : `tiles/${f}.png`;
    const [map, normal] = await Promise.all([
      tex(colour, true, false, TILE_FALLBACK[res]),
      tex(`tiles/${f}_normal.webp`, false, false, 0x8080ff),
    ]);
    return [res, { map, normal, pixels: readPixels(map) }] as const;
  });
  const surfaceEntries = SURFACES.map(async (k) => {
    const [map, normal] = await Promise.all([
      tex(`surfaces/${k}_diff.webp`, true, true, SURFACE_FALLBACK[k]),
      tex(`surfaces/${k}_normal.webp`, false, true, 0x8080ff),
    ]);
    return [k, { map, normal }] as const;
  });
  const skyPromise = (async () => {
    const file = [...available].find((f) => f.startsWith('env/') && f.endsWith('.hdr'));
    if (!file) return null;
    try {
      const t = await step(new HDRLoader().loadAsync(BASE + file));
      clampSky(t as THREE.DataTexture, 6);
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.needsUpdate = true;
      textures.push(t);
      return t as THREE.DataTexture;
    } catch {
      failed.push(file);
      return null;
    }
  })();
  const slots = Object.keys(SLOT_SIZE) as OverrideSlot[];

  const [tiles, surfaces, foliageTex, sky, ship, fortScene, pier, rockScene, ...slotModels] = await Promise.all([
    Promise.all(tileEntries),
    Promise.all(surfaceEntries),
    available.has('foliage/foliage_atlas.webp') ? tex('foliage/foliage_atlas.webp', true, false, 0x48602c) : Promise.resolve(null),
    skyPromise,
    model('models/ship.glb'),
    model('models/fort.glb'),
    model('models/pier.glb'),
    model('models/rocks.glb'),
    ...slots.map((s) => model(`models/${s}.glb`)),
  ]);

  const rocks: THREE.BufferGeometry[] = [];
  rockScene?.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let g = m.geometry.clone();
    m.updateWorldMatrix(true, false);
    g.applyMatrix4(m.matrixWorld);
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    const s = 1 / Math.max(size.x, size.y, size.z);
    g.translate(-c.x, -c.y, -c.z);
    g.scale(s, s, s);
    g = g.toNonIndexed();
    g.computeVertexNormals();
    rocks.push(g);
  });
  disposeObject(rockScene);
  if (rocks.length === 0) rocks.push(new THREE.DodecahedronGeometry(0.5, 0));

  let fort: ArtKit['fort'] = null;
  if (fortScene) {
    const grab = (n: string) => {
      const o = fortScene.getObjectByName(n);
      if (!o) return null;
      const g = new THREE.Group();
      g.add(o);
      o.traverse((c) => {
        const m = c as THREE.Mesh;
        if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.raycast = () => {}; }
      });
      return g;
    };
    const tower = grab('modular_fort_01_tower_round');
    const wall = grab('modular_fort_01_wall_thin_straight_02');
    const gate = grab('modular_fort_01_wall_thin_gate_01');
    if (tower && wall && gate) fort = { tower, wall, gate };
  }

  const overrides: ArtKit['overrides'] = {};
  slotModels.forEach((m, i) => {
    if (m) overrides[slots[i]] = normalizeModel(m as THREE.Group, SLOT_SIZE[slots[i]], slots[i] === 'pine_tree' ? 'height' : 'max');
  });
  if (failed.length) console.warn('[Hexhaven] Art files that could not be decoded, fallbacks in use:', failed);

  return {
    tiles: Object.fromEntries(tiles) as ArtKit['tiles'],
    surfaces: Object.fromEntries(surfaces) as ArtKit['surfaces'],
    foliage: foliageTex,
    sky,
    ship,
    fort,
    pier,
    rocks,
    overrides,
    failed,
    dispose: () => {
      for (const t of textures) t.dispose();
      for (const g of rocks) g.dispose();
      for (const o of [ship, pier, fort?.tower ?? null, fort?.wall ?? null, fort?.gate ?? null, ...Object.values(overrides)]) disposeObject(o);
    },
  };
}

/**
 * Collects many small parts and emits one mesh per material, so a detailed landmark or
 * building costs as few draw calls as a single box.
 */
export class PartBin {
  private bins = new Map<THREE.Material, THREE.BufferGeometry[]>();

  /** `uvScale` > 0 replaces UVs with world-scale box projection so scanned textures keep a constant texel size. */
  add(mat: THREE.Material, geo: THREE.BufferGeometry, m?: THREE.Matrix4, uvScale = 0): this {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    geo.dispose();
    if (m) g.applyMatrix4(m);
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (uvScale > 0 || !g.attributes.uv) boxProjectUV(g, uvScale || 1);
    const list = this.bins.get(mat);
    if (list) list.push(g);
    else this.bins.set(mat, [g]);
    return this;
  }

  build(geos: THREE.BufferGeometry[], opts: { cast?: boolean } = {}): THREE.Group {
    const out = new THREE.Group();
    for (const [mat, list] of this.bins) {
      const g = mergeGeometries(list, false)!;
      for (const l of list) l.dispose();
      geos.push(g);
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = opts.cast ?? true;
      mesh.receiveShadow = true;
      mesh.raycast = () => {};
      out.add(mesh);
    }
    this.bins.clear();
    return out;
  }
}

export function boxProjectUV(g: THREE.BufferGeometry, scale: number) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    // one projection axis per triangle keeps textures from smearing across edges
    const ax = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2));
    const ay = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2));
    const az = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let k = 0; k < 3; k++) {
      const x = p.getX(i + k);
      const y = p.getY(i + k);
      const z = p.getZ(i + k);
      const [u, v] = ay > ax && ay > az ? [x, -z] : ax > az ? [z, y] : [x, y];
      uv[(i + k) * 2] = u * scale;
      uv[(i + k) * 2 + 1] = v * scale;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

export function trs(
  x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx,
): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(sx, sy, sz),
  );
}
