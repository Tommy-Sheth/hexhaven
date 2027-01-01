/**
 * Everything that sits on the island: number tokens, harbours with merchant ships, the robber,
 * and the players' roads, settlements and cities.
 *
 * Detailed pieces are modelled once per colour and cached in PieceKit; the board only places clones,
 * so a full six-player endgame reuses a handful of geometries.
 */

import * as THREE from 'three';
import {
  PLAYER_COLOR_META,
  type BoardState,
  type HoverCoachMarker,
  type Player,
  type Port,
} from '../../types';
import { windTime } from './materials';
import { cloneOverride, PartBin, trs, type ArtKit, type SurfaceKey } from './modelRegistry';
import { addHouse, surfaceMaterial, type PropKit } from './props';
import { boardToWorldXZ, HEX_TOP_Y } from './terrainBuilder';
import type { LetteringKit } from './textures';
import { oceanHeight } from './waterShader';

/** The robber stands beside the number token, towards the back-right of the clearing, never on it. */
export const ROBBER_OFFSET = { x: 0.62, z: -0.42 };

const COACH_RANK_HEX: Record<1 | 2 | 3, string> = { 1: '#F5C451', 2: '#CBD5E1', 3: '#CD7F32' };

export interface BoatAnimItem {
  group: THREE.Group;
  sail: THREE.Group;
  sailSide: number;
  x: number;
  z: number;
  yaw: number;
  phase: number;
}

export interface PortHandle {
  port: Port;
  ring1: THREE.Mesh;
  ring2: THREE.Mesh;
  hitMesh: THREE.Mesh;
}

export interface RobberHandle {
  root: THREE.Group;
  pawnBody: THREE.Group;
  shadow: THREE.Mesh;
  currentHexId: string;
  currentPos: THREE.Vector3;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  hopProgress: number;
  hopDuration: number;
  hopPeak: number;
  landing: number;
}

export interface TokensPortsRobberHandle {
  root: THREE.Group;
  boats: BoatAnimItem[];
  portHandles: PortHandle[];
  portHitMeshes: THREE.Mesh[];
  tokenGroups: Map<string, { group: THREE.Group; baseY: number }>;
  robber: RobberHandle;
  /** Keep numbers upright and sails readable for the current camera azimuth. */
  faceCamera: (cameraX: number, cameraZ: number, dt: number) => void;
  updateBoats: (elapsed: number) => void;
  dispose: () => void;
}

export interface GameplayHighlightSpec {
  legalSettlementVertexIds: string[];
  legalCityVertexIds: string[];
  legalRoadEdgeIds: string[];
  activePlayerColorHex?: string;
  coachMarker?: HoverCoachMarker | null;
}

export interface DropInAnimItem {
  group: THREE.Group;
  baseY: number;
  timer: number;
  duration: number;
}

export interface GameplayLayerHandle {
  root: THREE.Group;
  legalVertexHitMeshes: THREE.Mesh[];
  legalEdgeHitMeshes: THREE.Mesh[];
  pulseMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseOpacity: number }>;
  longestRoadMats: THREE.MeshStandardMaterial[];
  dropIns: DropInAnimItem[];
  coachMarkerLabelPos: { rank: 1 | 2 | 3; world: THREE.Vector3 } | null;
  dispose: () => void;
}

// ---------------------------------------------------------------------------
// Materials that carry a player's colour
// ---------------------------------------------------------------------------

/** Keeps the scan's grain and wear but replaces its hue, so blue tiles are blue and not muddy brown. */
function teamMaterial(kit: ArtKit, key: SurfaceKey, hex: string, gain: number, roughness = 0.72): THREE.MeshStandardMaterial {
  const m = surfaceMaterial(kit, key, hex, { roughness }, 1.1);
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `
      { float l = dot(texture2D(map, vMapUv).rgb, vec3(0.299, 0.587, 0.114)); diffuseColor.rgb *= 0.42 + l * ${gain.toFixed(2)}; }`);
  };
  m.customProgramCacheKey = () => `hexhaven-team-${gain}`;
  return m;
}

/** Cloth that ripples away from its pole (x = 0) in the shared wind. */
function bannerMaterial(hex: string): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.8, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = windTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        { vec3 w = (modelMatrix * vec4(position, 1.0)).xyz; float k = clamp(position.x * 5.0, 0.0, 1.0);
          transformed.z += sin(position.x * 24.0 - uWind * 7.0 + w.x * 3.0) * 0.020 * k;
          transformed.y += sin(position.x * 15.0 - uWind * 5.0 + w.z * 3.0) * 0.007 * k - position.x * position.x * 0.25; }`);
  };
  m.customProgramCacheKey = () => 'hexhaven-banner';
  return m;
}

function bannerGeometry(w: number, h: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h, 10, 3);
  g.translate(w / 2, 0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const f = p.getX(i) / w; // swallow-tail
    const y = p.getY(i) / (h / 2);
    p.setX(i, p.getX(i) * (1 - 0.26 * (1 - Math.abs(y)) * f));
    p.setY(i, p.getY(i) * (1 - f * 0.18));
  }
  return g;
}

/** Geometry of a loaded model flattened per material, ready for a PartBin. */
function partsOf(model: THREE.Group): Array<{ geo: THREE.BufferGeometry; mat: THREE.Material }> {
  const out: Array<{ geo: THREE.BufferGeometry; mat: THREE.Material }> = [];
  model.updateMatrixWorld(true);
  model.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) out.push({ geo: m.geometry.clone().applyMatrix4(m.matrixWorld), mat: m.material as THREE.Material });
  });
  return out;
}

export interface PieceKit {
  settlement: (colorHex: string, darkHex: string) => THREE.Group;
  city: (colorHex: string, darkHex: string) => THREE.Group;
  road: (colorHex: string, darkHex: string, length: number) => THREE.Group;
  ship: () => THREE.Group;
  pier: () => THREE.Group;
  robber: () => THREE.Group;
  dispose: () => void;
}

export function createPieceKit(kit: ArtKit, props: PropKit): PieceKit {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const cache = new Map<string, THREE.Group>();
  const f = props.flat;
  const once = (key: string, make: () => THREE.Group) => {
    let g = cache.get(key);
    if (!g) cache.set(key, (g = make()));
    return g.clone(true);
  };
  const team = (hex: string, key: SurfaceKey, gain: number) => {
    const m = teamMaterial(kit, key, hex, gain);
    mats.push(m);
    return m;
  };
  const withBanner = (g: THREE.Group, hex: string, x: number, y: number, z: number, pole: number, w: number, h: number) => {
    const b = new PartBin();
    b.add(f.timber, new THREE.CylinderGeometry(0.007, 0.009, pole, 6), trs(x, y + pole / 2, z), 5);
    b.add(f.gold, new THREE.SphereGeometry(0.014, 8, 6), trs(x, y + pole, z));
    g.add(b.build(geos));
    const bm = bannerMaterial(hex);
    const bg = bannerGeometry(w, h);
    mats.push(bm);
    geos.push(bg);
    const flag = new THREE.Mesh(bg, bm);
    flag.position.set(x, y + pole - h * 0.6, z);
    flag.castShadow = true;
    flag.raycast = () => {};
    g.add(flag);
  };

  const settlement = (hex: string, dark: string) => once(`s${hex}`, () => {
    if (kit.overrides.settlement) return cloneOverride(kit.overrides.settlement, hex, mats);
    const b = new PartBin();
    const roof = team(hex, 'roof', 1.9);
    // cobbled yard with an irregular kerb
    b.add(f.cobble, new THREE.CylinderGeometry(0.325, 0.35, 0.045, 18), trs(0, 0.022, 0), 2.4);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      b.add(f.castle, new THREE.BoxGeometry(0.095, 0.05 + (i % 3) * 0.008, 0.045), trs(Math.cos(a) * 0.325, 0.032, Math.sin(a) * 0.325, 0, -a + Math.PI / 2 + (i % 2) * 0.1, 0), 3);
    }
    addHouse(b, f, roof, trs(-0.03, 0.045, -0.04, 0, 0.0, 0), 0.34, 0.235, 0.2, 0.17, { chimney: true });
    addHouse(b, f, roof, trs(0.15, 0.045, 0.09, 0, Math.PI / 2, 0), 0.2, 0.16, 0.13, 0.11, { door: false });
    // team-painted shutters band keeps ownership readable from straight above and from the side
    const paint = team(dark, 'plaster', 1.1);
    for (const x of [-0.16, 0.1]) b.add(paint, new THREE.BoxGeometry(0.02, 0.07, 0.008), trs(x, 0.17, 0.083));
    // woodpile and barrels
    for (let i = 0; i < 3; i++) b.add(f.timber, new THREE.CylinderGeometry(0.014, 0.014, 0.1, 6), trs(-0.24, 0.06 + (i === 2 ? 0.024 : 0), -0.02 + (i === 2 ? 0.014 : i * 0.028), 0, 0, Math.PI / 2), 5);
    for (const [x, z] of [[-0.2, 0.13], [-0.155, 0.155]]) b.add(f.plank, new THREE.CylinderGeometry(0.022, 0.022, 0.055, 9), trs(x, 0.072, z), 5);
    const g = b.build(geos);
    withBanner(g, hex, 0.02, 0.37, -0.04, 0.2, 0.15, 0.085);
    g.rotation.y = 0.42;
    const out = new THREE.Group();
    out.add(g);
    out.scale.setScalar(1.7);
    return wrap(out);
  });

  const city = (hex: string, dark: string) => once(`c${hex}`, () => {
    if (kit.overrides.city) return cloneOverride(kit.overrides.city, hex, mats);
    const b = new PartBin();
    const roof = team(hex, 'roof', 1.9);
    const paint = team(dark, 'plaster', 1.2);
    b.add(f.cobble, new THREE.CylinderGeometry(0.43, 0.47, 0.06, 24), trs(0, 0.03, 0), 2.2);
    const tower = (x: number, z: number, r: number, h: number, spire: number) => {
      if (kit.fort) for (const p of partsOf(kit.fort.tower)) b.add(p.mat, p.geo, trs(x, 0.05, z, 0, x * 9, 0, r / 7.92, h / 13.5, r / 7.92));
      else b.add(f.castle, new THREE.CylinderGeometry(r * 0.85, r, h, 12), trs(x, 0.05 + h / 2, z), 2.6);
      const y = 0.05 + h * 0.9;
      b.add(f.castle, new THREE.CylinderGeometry(r * 0.6, r * 0.62, h * 0.2, 12), trs(x, y + h * 0.1, z), 3);
      b.add(roof, new THREE.ConeGeometry(r * 0.86, spire, 14, 4), trs(x, y + h * 0.2 + spire / 2 - 0.01, z), 3);
      b.add(f.gold, new THREE.SphereGeometry(0.013, 8, 6), trs(x, y + h * 0.2 + spire, z));
      for (let i = 0; i < 3; i++) {
        const a = i * 2.1 + 0.6;
        b.add(f.glow, new THREE.BoxGeometry(0.018, 0.04, 0.008), trs(x + Math.sin(a) * r * 0.9, 0.05 + h * 0.62, z + Math.cos(a) * r * 0.9, 0, a, 0));
      }
    };
    const wall = (x: number, z: number, ry: number, len: number, h: number, gate: boolean) => {
      const src = kit.fort ? (gate ? kit.fort.gate : kit.fort.wall) : null;
      if (src) {
        // source segment runs 0..7.41 along +Z, 2.55 thick along +X, 8.6 high
        const m = trs(x, 0.05, z, 0, ry, 0).multiply(trs(-0.03, 0, -len / 2, 0, 0, 0, 0.06 / 2.55, h / 8.6, len / 7.41));
        for (const p of partsOf(src)) b.add(p.mat, p.geo, m);
      } else b.add(f.castle, new THREE.BoxGeometry(0.06, h, len), trs(x, 0.05 + h / 2, z, 0, ry, 0), 2.6);
    };
    const s = 0.27;
    wall(0.14, s, -Math.PI / 2, 0.27, 0.2, false);
    wall(-0.14, s, -Math.PI / 2, 0.27, 0.235, true);
    for (const d of [-0.14, 0.14]) {
      wall(s, d, 0, 0.27, 0.2, false);
      wall(-s, d, Math.PI, 0.27, 0.2, false);
      wall(d, -s, Math.PI / 2, 0.27, 0.2, false);
    }
    tower(s, s, 0.085, 0.3, 0.15);
    tower(-s, s, 0.085, 0.3, 0.15);
    tower(-s, -s, 0.095, 0.36, 0.17);
    tower(0.2, -0.2, 0.14, 0.62, 0.26);
    addHouse(b, f, roof, trs(-0.06, 0.05, -0.02, 0, 0.2, 0), 0.32, 0.22, 0.3, 0.19, { chimney: true });
    addHouse(b, f, roof, trs(0.13, 0.05, 0.11, 0, 1.5, 0), 0.17, 0.14, 0.16, 0.11, { door: false });
    for (const x of [-0.24, -0.04]) b.add(paint, new THREE.BoxGeometry(0.05, 0.085, 0.01), trs(x, 0.18, s + 0.04));
    const g = b.build(geos);
    withBanner(g, hex, 0.2, 1.0, -0.2, 0.2, 0.22, 0.11);
    g.rotation.y = -0.3;
    const out = new THREE.Group();
    out.add(g);
    out.scale.setScalar(1.42);
    return wrap(out);
  });

  const road = (hex: string, _dark: string, len: number) => once(`r${hex}${len.toFixed(2)}`, () => {
    if (kit.overrides.road) {
      const g = cloneOverride(kit.overrides.road, hex, mats);
      return wrap(g);
    }
    const b = new PartBin();
    const coat = team(hex, 'castle', 1.5);
    // cambered cobble deck
    const deck = new THREE.BoxGeometry(len, 0.05, 0.17, 12, 1, 6);
    const p = deck.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, 0.025 + 0.014 * Math.cos((p.getZ(i) / 0.085) * 1.4));
    deck.computeVertexNormals();
    b.add(f.cobble, deck, trs(0, 0.03, 0), 2.6);
    for (const sd of [-1, 1]) {
      b.add(coat, new THREE.BoxGeometry(len + 0.03, 0.085, 0.052), trs(0, 0.045, sd * 0.108), 3);
      const n = Math.round(len / 0.118);
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * (len / n);
        b.add(coat, new THREE.BoxGeometry(0.066, 0.046, 0.054), trs(x, 0.108 + ((i * 7) % 3) * 0.003, sd * 0.108, 0, 0, (((i * 13) % 5) - 2) * 0.012), 3);
      }
    }
    for (const sx of [-1, 1]) for (const sd of [-1, 1]) {
      b.add(coat, new THREE.BoxGeometry(0.075, 0.15, 0.075), trs((sx * len) / 2, 0.075, sd * 0.108), 3);
      b.add(f.castle, new THREE.ConeGeometry(0.056, 0.035, 4), trs((sx * len) / 2, 0.167, sd * 0.108, 0, Math.PI / 4, 0), 3);
    }
    const deckOut = b.build(geos);
    deckOut.scale.set(1.04, 1.7, 1.55);
    return wrap(deckOut);
  });

  const ship = () => once('ship', () => {
    const g = new THREE.Group();
    if (kit.ship) {
      const m = kit.ship.clone(true);
      m.traverse((o) => {
        const c = o as THREE.Mesh;
        if (!c.isMesh) return;
        c.castShadow = c.receiveShadow = true;
        c.raycast = () => {};
        const mat = c.material as THREE.MeshStandardMaterial;
        mat.color.setScalar(/sail/.test(mat.name) ? 2.2 : 1.9); // the scan is a sea-worn dark oak; lift it for board scale
        mat.envMapIntensity = 0.9;
        if (/sail/.test(mat.name)) mat.side = THREE.DoubleSide;
      });
      // 24 m hull -> 2.3 units, beamier and with shorter masts than the real ship so it reads as a game piece
      m.scale.set(0.094, 0.088, 0.142);
      m.position.set(0.05, 0.02, 0);
      g.add(m);
    } else {
      const b = new PartBin();
      const hull = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
      hull.scale(1.1, 0.42, 0.36);
      b.add(f.timber, hull, trs(0, 0.3, 0), 2);
      b.add(f.plank, new THREE.BoxGeometry(1.5, 0.03, 0.5), trs(0, 0.28, 0), 3);
      b.add(f.timber, new THREE.BoxGeometry(0.42, 0.24, 0.5), trs(-0.72, 0.42, 0), 3);
      b.add(f.timber, new THREE.CylinderGeometry(0.03, 0.045, 1.7, 8), trs(0, 1.05, 0), 3);
      g.add(b.build(geos));
    }
    return g;
  });

  const pier = () => once('pier', () => {
    const g = new THREE.Group();
    if (kit.pier) {
      const m = kit.pier.clone(true);
      const box = new THREE.Box3().setFromObject(m);
      const c = box.getCenter(new THREE.Vector3());
      const s = 0.145;
      m.position.set(-c.x * s, -0.045, -c.z * s);
      m.scale.setScalar(s);
      m.traverse((o) => {
        const k = o as THREE.Mesh;
        if (k.isMesh) {
          k.castShadow = k.receiveShadow = true;
          k.raycast = () => {};
          (k.material as THREE.MeshStandardMaterial).color.setRGB(1.5, 1.32, 1.1);
        }
      });
      g.add(m);
    } else {
      const b = new PartBin();
      for (let i = 0; i < 6; i++) b.add(f.plank, new THREE.BoxGeometry(0.3, 0.022, 0.07), trs(0, 0.34, -0.2 + i * 0.08), 4);
      for (const x of [-0.13, 0.13]) b.add(f.timber, new THREE.CylinderGeometry(0.02, 0.024, 0.6, 7), trs(x, 0.1, 0), 5);
      g.add(b.build(geos));
    }
    return g;
  });

  const robber = () => once('robber', () => {
    if (kit.overrides.robber) return cloneOverride(kit.overrides.robber, null, mats);
    const cloak = new THREE.MeshStandardMaterial({ color: 0x3a3436, roughness: 0.94, normalMap: kit.surfaces.grass.normal, normalScale: new THREE.Vector2(0.5, 0.5), side: THREE.DoubleSide });
    const lining = new THREE.MeshStandardMaterial({ color: 0x6b1c18, roughness: 0.9 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xa9795a, roughness: 0.8 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x5c3b22, roughness: 0.7 });
    mats.push(cloak, lining, skin, leather);
    const b = new PartBin();
    b.add(f.castle, new THREE.CylinderGeometry(0.2, 0.225, 0.05, 22), trs(0, 0.025, 0), 3);
    // long cloak: lathe body with folds that deepen towards the hem
    const body = new THREE.LatheGeometry([[0.175, 0], [0.16, 0.1], [0.126, 0.28], [0.118, 0.42], [0.136, 0.52], [0.12, 0.585], [0.06, 0.62]].map(([x, y]) => new THREE.Vector2(x, y)), 44);
    const p = body.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const a = Math.atan2(z, x);
      const k = 1 + (1 - y / 0.62) * (0.1 * Math.sin(a * 9 + y * 4) + 0.05 * Math.sin(a * 17 + 1)) + 0.02 * Math.sin(a * 5);
      p.setXYZ(i, x * k * 1.06, y + 0.05, z * k * 0.9);
    }
    body.computeVertexNormals();
    b.add(cloak, body, undefined, 5);
    // red lining showing where the cloak falls open
    b.add(lining, new THREE.BoxGeometry(0.05, 0.42, 0.02), trs(0.015, 0.29, 0.128, -0.1, 0, 0.03));
    b.add(leather, new THREE.TorusGeometry(0.118, 0.012, 6, 26), trs(0, 0.43, 0, Math.PI / 2, 0, 0, 1.08, 0.94, 1));
    b.add(f.gold, new THREE.BoxGeometry(0.034, 0.03, 0.012), trs(0, 0.43, 0.122));
    // shoulders, head in the shade of a pointed hood
    const sh = new THREE.SphereGeometry(0.1, 16, 10);
    b.add(cloak, sh, trs(0, 0.6, 0, 0, 0, 0, 1.55, 0.62, 1.0), 5);
    b.add(skin, new THREE.SphereGeometry(0.058, 14, 10), trs(0, 0.715, 0.022, 0, 0, 0, 0.92, 1.1, 1));
    b.add(f.dark, new THREE.SphereGeometry(0.05, 10, 8), trs(0, 0.69, 0.046, 0, 0, 0, 0.9, 0.6, 0.72)); // beard
    const hood = new THREE.SphereGeometry(0.088, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.74);
    const hp = hood.attributes.position;
    for (let i = 0; i < hp.count; i++) {
      const y = hp.getY(i);
      const z = hp.getZ(i);
      if (z > 0.03) hp.setZ(i, 0.03 + (z - 0.03) * 0.35 + Math.max(0, y) * 0.5); // cut the face opening, keep the brow
      if (z < 0 && y > 0.02) hp.setZ(i, z - (y - 0.02) * 0.9); // hanging tip
    }
    hood.computeVertexNormals();
    b.add(cloak, hood, trs(0, 0.735, -0.008, -0.12, 0, 0, 1, 1.15, 1.05), 5);
    // arm with cudgel, sack of stolen goods
    b.add(cloak, new THREE.CapsuleGeometry(0.036, 0.17, 4, 10), trs(0.155, 0.5, 0.05, -0.75, 0, 0.28), 5);
    b.add(skin, new THREE.SphereGeometry(0.027, 9, 7), trs(0.178, 0.425, 0.125));
    const club = new THREE.CylinderGeometry(0.03, 0.014, 0.4, 9);
    b.add(f.timber, club, trs(0.19, 0.56, 0.155, 0.32, 0, -0.12), 5);
    const sack = new THREE.SphereGeometry(0.085, 14, 11);
    const sp = sack.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const a = Math.atan2(sp.getZ(i), sp.getX(i));
      const y = sp.getY(i);
      const k = 1 + 0.06 * Math.sin(a * 7) * (y > 0 ? 1.6 : 0.5) - Math.max(0, y) * 2.6;
      sp.setX(i, sp.getX(i) * k);
      sp.setZ(i, sp.getZ(i) * k);
    }
    sack.computeVertexNormals();
    b.add(leather, sack, trs(-0.15, 0.49, -0.045, 0, 0, 0.35, 1, 1.25, 1));
    const g = b.build(geos);
    g.scale.setScalar(1.6);
    const out = new THREE.Group();
    out.add(g);
    return out;
  });

  return {
    settlement, city, road, ship, pier, robber,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      cache.clear();
    },
  };
}

/** Outer group is what the board moves and animates; inner transforms stay untouched. */
export function wrap(inner: THREE.Object3D): THREE.Group {
  const g = new THREE.Group();
  g.add(inner);
  return g;
}

// ---------------------------------------------------------------------------
// Tokens, harbours, robber
// ---------------------------------------------------------------------------

const SAIL_W = 1.3;
const SAIL_H = 1.16;

function sailGeometry(belly: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(SAIL_W, SAIL_H, 16, 14);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / SAIL_W;
    const v = p.getY(i) / SAIL_H + 0.5;
    const puff = Math.cos(u * Math.PI) * Math.sin(Math.pow(v, 0.8) * Math.PI) ** 0.8;
    p.setX(i, p.getX(i) * (0.94 + 0.06 * (1 - v)));
    // foot of the sail curves up between the two sheets
    p.setY(i, p.getY(i) + (1 - v) * 0.09 * Math.cos(u * Math.PI));
    p.setZ(i, belly * puff);
  }
  g.computeVertexNormals();
  return g;
}

export function buildTokensPortsAndRobber(board: BoardState, kit: ArtKit, props: PropKit, pieces: PieceKit, lettering: LetteringKit): TokensPortsRobberHandle {
  const root = new THREE.Group();
  root.name = 'hexhaven_tokens_harbours';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const boats: BoatAnimItem[] = [];
  const portHandles: PortHandle[] = [];
  const portHitMeshes: THREE.Mesh[] = [];
  const tokenGroups = new Map<string, { group: THREE.Group; baseY: number }>();
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const f = props.flat;

  // --- number tokens ---
  const body = new THREE.LatheGeometry([[0, 0], [0.49, 0], [0.515, 0.02], [0.515, 0.05], [0.49, 0.078], [0.455, 0.084], [0, 0.084]].map(([x, y]) => new THREE.Vector2(x, y)), 56);
  const face = new THREE.CircleGeometry(0.475, 56);
  face.rotateX(-Math.PI / 2); // u to the right (+X), v away from the viewer (-Z): upright by construction
  geos.push(body, face);
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdcc69a, roughness: 0.62 });
  mats.push(bodyMat);
  const tokenY = HEX_TOP_Y + 0.006;
  for (const hex of board.hexes) {
    if (hex.numberToken === null) continue;
    const xz = boardToWorldXZ(hex.center.x, hex.center.y);
    const faceMat = new THREE.MeshStandardMaterial({ map: lettering.token(hex.numberToken, hex.pips), roughness: 0.66, emissive: 0xffffff, emissiveMap: lettering.token(hex.numberToken, hex.pips), emissiveIntensity: 0.16 });
    mats.push(faceMat);
    const g = new THREE.Group();
    g.position.set(xz.x, tokenY, xz.z);
    const disc = new THREE.Mesh(body, bodyMat);
    disc.castShadow = disc.receiveShadow = true;
    const top = new THREE.Mesh(face, faceMat);
    top.position.y = 0.0852;
    top.receiveShadow = true;
    const sh = new THREE.Mesh(props.decal, props.decalMat);
    sh.position.y = 0.004;
    sh.scale.set(1.36, 1, 1.36);
    for (const m of [disc, top, sh]) m.raycast = () => {};
    g.add(sh, disc, top);
    root.add(g);
    tokenGroups.set(hex.id, { group: g, baseY: tokenY });
  }

  // --- harbours ---
  const ringGeo = new THREE.TorusGeometry(0.3, 0.032, 10, 36);
  ringGeo.rotateX(-Math.PI / 2);
  const hitGeo = new THREE.BoxGeometry(1.7, 2.3, 1.7);
  const frontSail = sailGeometry(0.2);
  const backSail = sailGeometry(-0.2);
  geos.push(ringGeo, hitGeo, frontSail, backSail);
  const ringMat = new THREE.MeshStandardMaterial({ color: 0xf4c552, emissive: 0xd98a14, emissiveIntensity: 0.9, roughness: 0.3, metalness: 0.5 });
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
  mats.push(ringMat, hitMat);

  board.ports.forEach((port, i) => {
    const v1 = vertexById.get(port.vertexIds[0]);
    const v2 = vertexById.get(port.vertexIds[1]);
    if (!v1 || !v2) return;
    const p1 = boardToWorldXZ(v1.position.x, v1.position.y);
    const p2 = boardToWorldXZ(v2.position.x, v2.position.y);
    const mid = { x: (p1.x + p2.x) / 2, z: (p1.z + p2.z) / 2 };
    // true edge normal (not the direction from the board centre), so piers leave the coast squarely
    const ex = p2.x - p1.x;
    const ez = p2.z - p1.z;
    const el = Math.hypot(ex, ez);
    let nx = ez / el;
    let nz = -ex / el;
    if (nx * mid.x + nz * mid.z < 0) { nx = -nx; nz = -nz; }

    // Square-rigged ships show their sail along the keel, so they ride roughly bow-on or stern-on to the
    // default camera: outward bound, swung a little towards their own stretch of coast.
    const sgn = nz >= -0.05 ? 1 : -1;
    let hx = nx * 0.42;
    let hz = sgn;
    const hl = Math.hypot(hx, hz);
    hx /= hl;
    hz /= hl;
    const along = Math.abs(hx * nx + hz * nz);
    const halfHull = 1.12 * along + 0.42 * (1 - along);
    const dist = 0.98 + halfHull;
    const sx = mid.x + nx * dist;
    const sz = mid.z + nz * dist;
    const dock = { x: mid.x + nx * 1.0, z: mid.z + nz * 1.0 };

    const group = new THREE.Group();
    root.add(group);
    for (const p of [p1, p2]) {
      // start at the foot of the coastal plaza and run to the shared quay
      const from = { x: p.x + nx * 0.16 + (mid.x - p.x) * 0.1, z: p.z + nz * 0.16 + (mid.z - p.z) * 0.1 };
      const dx = dock.x - from.x;
      const dz = dock.z - from.z;
      const len = Math.hypot(dx, dz);
      const n = Math.max(2, Math.round(len / 0.44));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n;
        const s = pieces.pier();
        s.position.set(from.x + dx * t, 0.0, from.z + dz * t);
        s.rotation.y = Math.atan2(dx, dz);
        s.scale.z = (len / n / 0.49) * 1.06;
        group.add(s);
      }
    }
    const quay = new PartBin();
    quay.add(f.plank, new THREE.BoxGeometry(0.46, 0.03, 0.34), trs(0, 0.355, 0), 4);
    for (const a of [-1, 1]) for (const c of [-1, 1]) quay.add(f.timber, new THREE.CylinderGeometry(0.026, 0.03, 0.72, 8), trs(a * 0.21, 0.1, c * 0.15), 4);
    quay.add(f.timber, new THREE.CylinderGeometry(0.036, 0.04, 0.1, 9), trs(-0.14, 0.41, 0.08), 4);
    quay.add(f.plank, new THREE.BoxGeometry(0.1, 0.085, 0.085), trs(0.12, 0.412, -0.04, 0, 0.3, 0), 5);
    quay.add(f.plank, new THREE.CylinderGeometry(0.036, 0.036, 0.09, 10), trs(0.04, 0.415, 0.08), 5);
    const q = quay.build(geos);
    q.position.set(dock.x, 0, dock.z);
    q.rotation.y = Math.atan2(nx, nz);
    group.add(q);

    const boat = new THREE.Group();
    const yaw = -Math.atan2(hz, hx); // model bow points along +X
    boat.position.set(sx, 0, sz);
    boat.rotation.y = yaw;
    boat.add(pieces.ship());

    // Trade sail: two single-sided faces share one curved surface, each with its own forward-reading UVs.
    const sail = new THREE.Group();
    sail.position.set(0.14, 1.02, 0);
    const mat = new THREE.MeshStandardMaterial({ map: lettering.sail(port.type), roughness: 0.86, emissive: 0xffffff, emissiveMap: lettering.sail(port.type), emissiveIntensity: 0.14 });
    mats.push(mat);
    const front = new THREE.Mesh(frontSail, mat);
    front.position.z = 0.03;
    const back = new THREE.Mesh(backSail, mat);
    back.rotation.y = Math.PI;
    back.position.z = 0.024;
    const yard = new PartBin();
    yard.add(f.timber, new THREE.CylinderGeometry(0.02, 0.02, SAIL_W + 0.16, 8), trs(0, SAIL_H / 2 + 0.015, 0.02, 0, 0, Math.PI / 2), 4);
    sail.add(front, back, yard.build(geos));
    for (const m of [front, back]) {
      m.castShadow = m === front;
      m.raycast = () => {};
    }
    boat.add(sail);
    group.add(boat);
    boats.push({ group: boat, sail, sailSide: 1, x: sx, z: sz, yaw, phase: i * 1.17 });

    const ring = (p: { x: number; z: number }) => {
      const r = new THREE.Mesh(ringGeo, ringMat);
      r.position.set(p.x, HEX_TOP_Y + 0.05, p.z);
      r.visible = false;
      r.raycast = () => {};
      group.add(r);
      return r;
    };
    const hit = new THREE.Mesh(hitGeo, hitMat);
    hit.position.set(sx, 1.0, sz);
    hit.userData = { portId: port.id };
    group.add(hit);
    portHitMeshes.push(hit);
    portHandles.push({ port, ring1: ring(p1), ring2: ring(p2), hitMesh: hit });
  });

  // --- robber ---
  const startHex = board.hexes.find((h) => h.id === board.robberHexId) ?? board.hexes[0];
  const startPos = robberSpot(startHex);
  const rRoot = new THREE.Group();
  rRoot.position.copy(startPos);
  const pawn = new THREE.Group();
  pawn.add(pieces.robber());
  const shadow = new THREE.Mesh(props.decal, props.decalMat);
  shadow.position.y = 0.008;
  shadow.scale.set(0.72, 1, 0.72);
  shadow.raycast = () => {};
  rRoot.add(shadow, pawn);
  root.add(rRoot);

  const sailYaw = new Map<BoatAnimItem, number>();
  let tokenYaw: number | null = null;
  const damp = THREE.MathUtils.damp;
  const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

  return {
    root,
    boats,
    portHandles,
    portHitMeshes,
    tokenGroups,
    robber: {
      root: rRoot, pawnBody: pawn, shadow, currentHexId: startHex.id,
      currentPos: startPos.clone(), startPos: startPos.clone(), targetPos: startPos.clone(),
      hopProgress: 1, hopDuration: 0.45, hopPeak: 1.5, landing: 1,
    },
    faceCamera: (cx, cz, dt) => {
      const goal = Math.hypot(cx, cz) < 0.05 ? tokenYaw ?? 0 : Math.atan2(cx, cz);
      tokenYaw = tokenYaw === null ? goal : tokenYaw + wrapAngle(goal - tokenYaw) * (1 - Math.exp(-9 * dt));
      for (const t of tokenGroups.values()) t.group.rotation.y = tokenYaw;
      pawn.rotation.y = tokenYaw - 0.25;
      for (const b of boats) {
        // the bow is at +90 deg in ship space; past the beam the other face of the sail is the readable one
        let off = wrapAngle(Math.atan2(cx - b.x, cz - b.z) - b.yaw - Math.PI / 2);
        if (Math.abs(off) > Math.PI / 2) off = wrapAngle(off - Math.PI);
        const goalYaw = Math.PI / 2 + THREE.MathUtils.clamp(off, -1.05, 1.05); // yards brace up to 60 deg
        const cur = sailYaw.get(b) ?? goalYaw;
        const next = damp(cur, goalYaw, 4, dt);
        sailYaw.set(b, next);
        b.sail.rotation.y = next;
        // hang the sail on whichever side of the mast faces the player, ahead of the other masts
        const side = Math.cos(wrapAngle(Math.atan2(cx - b.x, cz - b.z) - b.yaw - next)) >= 0 ? 1 : -1;
        b.sailSide = damp(b.sailSide, side, 5, dt);
        b.sail.position.x = 0.14 + Math.sin(next) * 0.8 * b.sailSide;
        b.sail.position.z = Math.cos(next) * 0.3 * b.sailSide;
      }
    },
    updateBoats: (t) => {
      for (const b of boats) {
        // sample the drawn swell at bow, stern and beam: heave, pitch and roll come from the same water
        const c = Math.cos(b.yaw);
        const s = Math.sin(b.yaw);
        const bow = oceanHeight(b.x + c * 0.9, b.z - s * 0.9, t);
        const stern = oceanHeight(b.x - c * 0.9, b.z + s * 0.9, t);
        const port = oceanHeight(b.x + s * 0.4, b.z + c * 0.4, t);
        const star = oceanHeight(b.x - s * 0.4, b.z - c * 0.4, t);
        b.group.position.y = (bow + stern) * 0.5 + Math.sin(t * 1.1 + b.phase) * 0.012;
        b.group.rotation.set(
          (star - port) * 0.9 + Math.sin(t * 0.9 + b.phase) * 0.028,
          b.yaw + Math.sin(t * 0.31 + b.phase) * 0.02,
          (bow - stern) * 0.55 + Math.sin(t * 0.7 + b.phase * 1.3) * 0.012,
          'YXZ',
        );
        b.sail.scale.z = 1 + Math.sin(t * 1.7 + b.phase) * 0.1 + Math.sin(t * 4.3 + b.phase) * 0.03;
      }
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export function robberSpot(hex: { center: { x: number; y: number }; numberToken: number | null }): THREE.Vector3 {
  const xz = boardToWorldXZ(hex.center.x, hex.center.y);
  const beside = hex.numberToken !== null;
  return new THREE.Vector3(xz.x + (beside ? ROBBER_OFFSET.x : 0), HEX_TOP_Y + 0.006, xz.z + (beside ? ROBBER_OFFSET.z : 0));
}

// ---------------------------------------------------------------------------
// Player pieces, legal-move targets, coach marker
// ---------------------------------------------------------------------------

function computeLongestRoadEdges(board: BoardState, holderId: string): Set<string> {
  const playerEdges = board.edges.filter((e) => e.hasRoad && e.ownerId === holderId);
  if (playerEdges.length === 0) return new Set();

  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const adj = new Map<string, Array<{ nextV: string; edgeId: string }>>();
  for (const e of playerEdges) {
    if (!adj.has(e.v1)) adj.set(e.v1, []);
    if (!adj.has(e.v2)) adj.set(e.v2, []);
    adj.get(e.v1)!.push({ nextV: e.v2, edgeId: e.id });
    adj.get(e.v2)!.push({ nextV: e.v1, edgeId: e.id });
  }

  let best: string[] = [];
  const used = new Set<string>();
  const path: string[] = [];

  const dfs = (vId: string) => {
    if (path.length > best.length) best = path.slice();
    const list = adj.get(vId);
    if (!list) return;
    for (const step of list) {
      if (used.has(step.edgeId)) continue;
      used.add(step.edgeId);
      path.push(step.edgeId);
      const vObj = vertexById.get(step.nextV);
      const blockedByEnemy =
        vObj && vObj.building !== 'none' && vObj.ownerId && vObj.ownerId !== holderId;
      if (blockedByEnemy) {
        if (path.length > best.length) best = path.slice();
      } else {
        dfs(step.nextV);
      }
      path.pop();
      used.delete(step.edgeId);
    }
  };

  for (const startV of adj.keys()) dfs(startV);
  return new Set(best);
}

export function buildGameplayLayer(
  board: BoardState,
  players: Player[],
  highlights: GameplayHighlightSpec | null,
  pieces: PieceKit,
  options?: { longestRoadHolderId?: string | null; newlyBuiltKeys?: Set<string> },
): GameplayLayerHandle {
  const root = new THREE.Group();
  root.name = 'hexhaven_gameplay_pieces';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const legalVertexHitMeshes: THREE.Mesh[] = [];
  const legalEdgeHitMeshes: THREE.Mesh[] = [];
  const pulseMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseOpacity: number }> = [];
  const longestRoadMats: THREE.MeshStandardMaterial[] = [];
  const dropIns: DropInAnimItem[] = [];
  let coachMarkerLabelPos: { rank: 1 | 2 | 3; world: THREE.Vector3 } | null = null;
  const playerById = new Map(players.map((p) => [p.id, p]));
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const longest = options?.longestRoadHolderId ? computeLongestRoadEdges(board, options.longestRoadHolderId) : new Set<string>();
  const fresh = options?.newlyBuiltKeys ?? new Set<string>();
  const settle = (group: THREE.Group, key: string) => {
    root.add(group);
    if (fresh.has(key)) dropIns.push({ group, baseY: group.position.y, timer: 0, duration: 0.85 });
  };

  let goldGeo: THREE.BufferGeometry | null = null;
  let goldMat: THREE.MeshStandardMaterial | null = null;
  for (const edge of board.edges) {
    if (!edge.hasRoad || !edge.ownerId) continue;
    const owner = playerById.get(edge.ownerId);
    const v1 = vertexById.get(edge.v1);
    const v2 = vertexById.get(edge.v2);
    if (!owner || !v1 || !v2) continue;
    const meta = PLAYER_COLOR_META[owner.color];
    const a = boardToWorldXZ(v1.position.x, v1.position.y);
    const b = boardToWorldXZ(v2.position.x, v2.position.y);
    const len = Math.hypot(b.x - a.x, b.z - a.z) * 0.72;
    const g = pieces.road(meta.hex, meta.darkHex, len);
    g.position.set((a.x + b.x) / 2, HEX_TOP_Y, (a.z + b.z) / 2);
    g.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
    if (longest.has(edge.id)) {
      if (!goldGeo || !goldMat) {
        goldGeo = new THREE.BoxGeometry(len * 0.94, 0.012, 0.03);
        goldMat = new THREE.MeshStandardMaterial({ color: 0xffd25e, emissive: 0xe8920e, emissiveIntensity: 0.6, roughness: 0.26, metalness: 0.85 });
        geos.push(goldGeo);
        mats.push(goldMat);
        longestRoadMats.push(goldMat);
      }
      const inlay = new THREE.Mesh(goldGeo, goldMat);
      inlay.position.y = 0.072;
      inlay.raycast = () => {};
      g.add(inlay);
    }
    settle(g, `road:${edge.id}`);
  }

  for (const v of board.vertices) {
    if (v.building === 'none' || !v.ownerId) continue;
    const owner = playerById.get(v.ownerId);
    if (!owner) continue;
    const meta = PLAYER_COLOR_META[owner.color];
    const xz = boardToWorldXZ(v.position.x, v.position.y);
    const isCity = v.building === 'city';
    const g = isCity ? pieces.city(meta.hex, meta.darkHex) : pieces.settlement(meta.hex, meta.darkHex);
    g.position.set(xz.x, HEX_TOP_Y + 0.004, xz.z);
    settle(g, `${isCity ? 'city' : 'settle'}:${v.id}`);
  }

  // Warm golden translucent legal build targets
  if (highlights) {
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    mats.push(hitMat);

    const legalRingGeo = new THREE.TorusGeometry(0.27, 0.034, 10, 36);
    legalRingGeo.rotateX(-Math.PI / 2);
    const cityRingGeo = new THREE.TorusGeometry(0.52, 0.038, 10, 40);
    cityRingGeo.rotateX(-Math.PI / 2);
    const vHitGeo = new THREE.SphereGeometry(0.42, 10, 8);
    geos.push(legalRingGeo, cityRingGeo, vHitGeo);

    const settleMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      emissive: 0xd99b26,
      emissiveIntensity: 0.72,
      transparent: true,
      opacity: 0.85,
      roughness: 0.28,
    });
    const cityMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xeab308,
      emissiveIntensity: 0.8,
      transparent: true,
      opacity: 0.88,
      roughness: 0.25,
    });
    mats.push(settleMat, cityMat);
    pulseMaterials.push({ mat: settleMat, baseOpacity: 0.85 });
    pulseMaterials.push({ mat: cityMat, baseOpacity: 0.88 });

    for (const vid of highlights.legalSettlementVertexIds) {
      const v = vertexById.get(vid);
      if (!v) continue;
      const xz = boardToWorldXZ(v.position.x, v.position.y);
      const ring = new THREE.Mesh(legalRingGeo, settleMat);
      ring.position.set(xz.x, HEX_TOP_Y + 0.05, xz.z);
      root.add(ring);

      const hit = new THREE.Mesh(vHitGeo, hitMat);
      hit.position.set(xz.x, HEX_TOP_Y + 0.16, xz.z);
      hit.userData = { vertexId: vid, targetKind: 'settlement' };
      root.add(hit);
      legalVertexHitMeshes.push(hit);
    }

    for (const vid of highlights.legalCityVertexIds) {
      const v = vertexById.get(vid);
      if (!v) continue;
      const xz = boardToWorldXZ(v.position.x, v.position.y);
      const ring = new THREE.Mesh(cityRingGeo, cityMat);
      ring.position.set(xz.x, HEX_TOP_Y + 0.12, xz.z);
      root.add(ring);

      const hit = new THREE.Mesh(vHitGeo, hitMat);
      hit.position.set(xz.x, HEX_TOP_Y + 0.34, xz.z);
      hit.userData = { vertexId: vid, targetKind: 'city' };
      root.add(hit);
      legalVertexHitMeshes.push(hit);
    }

    if (highlights.legalRoadEdgeIds.length > 0) {
      const edgeMat = new THREE.MeshStandardMaterial({
        color: 0xfde68a,
        emissive: 0xd99b26,
        emissiveIntensity: 0.68,
        transparent: true,
        opacity: 0.78,
        roughness: 0.3,
      });
      mats.push(edgeMat);
      pulseMaterials.push({ mat: edgeMat, baseOpacity: 0.78 });

      for (const eid of highlights.legalRoadEdgeIds) {
        const e = board.edges.find((item) => item.id === eid);
        if (!e) continue;
        const v1 = vertexById.get(e.v1);
        const v2 = vertexById.get(e.v2);
        if (!v1 || !v2) continue;
        const p1 = boardToWorldXZ(v1.position.x, v1.position.y);
        const p2 = boardToWorldXZ(v2.position.x, v2.position.y);
        const dx = p2.x - p1.x;
        const dz = p2.z - p1.z;
        const len = Math.max(0.45, Math.hypot(dx, dz) * 0.72);
        const angle = Math.atan2(dz, dx);

        const barGeo = new THREE.BoxGeometry(len, 0.05, 0.16);
        const hitGeo = new THREE.BoxGeometry(len + 0.12, 0.34, 0.38);
        geos.push(barGeo, hitGeo);

        const bar = new THREE.Mesh(barGeo, edgeMat);
        bar.position.set((p1.x + p2.x) / 2, HEX_TOP_Y + 0.05, (p1.z + p2.z) / 2);
        bar.rotation.y = -angle;
        root.add(bar);

        const hit = new THREE.Mesh(hitGeo, hitMat);
        hit.position.copy(bar.position);
        hit.rotation.y = -angle;
        hit.userData = { edgeId: eid };
        root.add(hit);
        legalEdgeHitMeshes.push(hit);
      }
    }

    // Hover-only #1 / #2 / #3 Coach Marker
    const cm = highlights.coachMarker;
    if (cm && cm.target.type !== 'none' && cm.target.id) {
      const hexColor = COACH_RANK_HEX[cm.rank];
      const cmMat = new THREE.MeshStandardMaterial({
        color: hexColor,
        emissive: hexColor,
        emissiveIntensity: 0.9,
        roughness: 0.22,
        metalness: 0.5,
      });
      mats.push(cmMat);

      let markerWorld: THREE.Vector3 | null = null;
      if (cm.target.type === 'vertex') {
        const v = vertexById.get(cm.target.id);
        if (v) {
          const xz = boardToWorldXZ(v.position.x, v.position.y);
          markerWorld = new THREE.Vector3(xz.x, HEX_TOP_Y + 0.95, xz.z);
          const rGeo = new THREE.TorusGeometry(0.42, 0.06, 10, 26);
          rGeo.rotateX(-Math.PI / 2);
          geos.push(rGeo);
          const r = new THREE.Mesh(rGeo, cmMat);
          r.position.set(xz.x, HEX_TOP_Y + 0.14, xz.z);
          root.add(r);
        }
      } else if (cm.target.type === 'edge') {
        const e = board.edges.find((item) => item.id === cm.target.id);
        if (e) {
          const v1 = vertexById.get(e.v1);
          const v2 = vertexById.get(e.v2);
          if (v1 && v2) {
            const p1 = boardToWorldXZ(v1.position.x, v1.position.y);
            const p2 = boardToWorldXZ(v2.position.x, v2.position.y);
            const mx = (p1.x + p2.x) / 2;
            const mz = (p1.z + p2.z) / 2;
            markerWorld = new THREE.Vector3(mx, HEX_TOP_Y + 0.85, mz);
            const barGeo = new THREE.BoxGeometry(Math.hypot(p2.x - p1.x, p2.z - p1.z) * 0.78, 0.12, 0.26);
            geos.push(barGeo);
            const b = new THREE.Mesh(barGeo, cmMat);
            b.position.set(mx, HEX_TOP_Y + 0.16, mz);
            b.rotation.y = -Math.atan2(p2.z - p1.z, p2.x - p1.x);
            root.add(b);
          }
        }
      } else if (cm.target.type === 'hex') {
        const h = board.hexes.find((item) => item.id === cm.target.id);
        if (h) {
          const xz = boardToWorldXZ(h.center.x, h.center.y);
          markerWorld = new THREE.Vector3(xz.x, HEX_TOP_Y + 1.25, xz.z);
          const rGeo = new THREE.TorusGeometry(1.1, 0.08, 10, 32);
          rGeo.rotateX(-Math.PI / 2);
          geos.push(rGeo);
          const r = new THREE.Mesh(rGeo, cmMat);
          r.position.set(xz.x, HEX_TOP_Y + 0.12, xz.z);
          root.add(r);
        }
      }

      if (markerWorld) {
        const gemGeo = new THREE.OctahedronGeometry(0.18, 0);
        geos.push(gemGeo);
        const gem = new THREE.Mesh(gemGeo, cmMat);
        gem.position.copy(markerWorld).add(new THREE.Vector3(0, -0.25, 0));
        root.add(gem);
        coachMarkerLabelPos = { rank: cm.rank, world: markerWorld };
      }
    }
  }

  return {
    root,
    legalVertexHitMeshes,
    legalEdgeHitMeshes,
    pulseMaterials,
    longestRoadMats,
    dropIns,
    coachMarkerLabelPos,
    dispose: () => {
      // piece geometry belongs to PieceKit; only targets and markers are owned here
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
