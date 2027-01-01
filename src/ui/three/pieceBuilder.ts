/**
 * High-craft medieval miniature architecture, 2.4× Mediterranean harbor caravels
 * with non-mirrored 512×512 trade-ratio sails, crisp ivory parchment number tokens,
 * and optional opt-in GLTFLoader swap hook for Hexhaven.
 *
 * Safeguard 1: Each 2.4× caravel uses back-to-back FrontSide curved sail faces
 * (so 2:1 / 3:1 NEVER reads backwards when orbiting behind the ship) and anchors
 * cleanly offshore along the outward coastal normal so bowsprits never clip cliffs
 * or adjacent ships on 6-player maps.
 * Safeguard 4: Large invisible hitboxes wrap each 2.4× ship & jetty cleanly, while
 * Show Ports highlights coastal port vertices unmistakably with dockside brass bollards.
 */

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  PLAYER_COLOR_META,
  type BoardState,
  type HoverCoachMarker,
  type Player,
  type Port,
} from '../../types';
import { boardToWorldXZ, HEX_TOP_Y } from './terrainBuilder';
import type { TextureBundle } from './textures';

export const ROBBER_LEDGE_OFFSET_Z = -0.68;

const COACH_RANK_HEX: Record<1 | 2 | 3, string> = {
  1: '#F5C451',
  2: '#CBD5E1',
  3: '#CD7F32',
};

// ============================================================================
// Optional Opt-In GLTFLoader Hook (zero 404 noise while procedural defaults run)
// ============================================================================

export type CustomModelKey = 'settlement' | 'city' | 'road' | 'ship';
const customModelCache = new Map<CustomModelKey, THREE.Group>();
const gltfLoader = new GLTFLoader();

/**
 * Call with explicit URLs (e.g. { settlement: '/assets/models/settlement.glb' })
 * if custom artist-authored GLB assets are bundled later. Never auto-fetches
 * absent paths so console/network stays 100% 404-free by default.
 */
export async function loadOptionalCustomModels(
  urls: Partial<Record<CustomModelKey, string>>,
): Promise<void> {
  const entries = Object.entries(urls) as Array<[CustomModelKey, string]>;
  await Promise.all(
    entries.map(
      ([key, url]) =>
        new Promise<void>((resolve) => {
          gltfLoader.load(
            url,
            (gltf) => {
              gltf.scene.traverse((child) => {
                if ((child as THREE.Mesh).isMesh) {
                  child.castShadow = true;
                  child.receiveShadow = true;
                }
              });
              customModelCache.set(key, gltf.scene);
              resolve();
            },
            undefined,
            () => resolve(),
          );
        }),
    ),
  );
}

function tryCloneCustomModel(key: CustomModelKey): THREE.Group | null {
  const tpl = customModelCache.get(key);
  return tpl ? tpl.clone(true) : null;
}

// ============================================================================
// Exported Handles
// ============================================================================

export interface BoatAnimItem {
  group: THREE.Group;
  sailPivot: THREE.Group;
  baseY: number;
  phase: number;
  baseRotY: number;
}

export interface PortHandle {
  port: Port;
  group: THREE.Group;
  pierMaterials: THREE.MeshStandardMaterial[];
  ring1: THREE.Mesh;
  ring2: THREE.Mesh;
  bollard1: THREE.Mesh;
  bollard2: THREE.Mesh;
  hitMesh: THREE.Mesh;
}

export interface RobberHandle {
  root: THREE.Group;
  pawnBody: THREE.Group;
  shadow: THREE.Mesh;
  aura: THREE.Mesh;
  currentHexId: string;
  currentPos: THREE.Vector3;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  isOnNumberedHex: boolean;
  hopProgress: number;
  hopDuration: number;
  hopPeak: number;
}

export interface TokensPortsRobberHandle {
  root: THREE.Group;
  boats: BoatAnimItem[];
  portHandles: PortHandle[];
  portHitMeshes: THREE.Mesh[];
  tokenGroups: Map<string, { group: THREE.Group; baseY: number }>;
  robber: RobberHandle;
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

export interface FlutterFlagItem {
  mesh: THREE.Mesh;
  baseRotY: number;
  phase: number;
}

export interface GameplayLayerHandle {
  root: THREE.Group;
  legalVertexHitMeshes: THREE.Mesh[];
  legalEdgeHitMeshes: THREE.Mesh[];
  pulseMaterials: Array<{ mat: THREE.MeshStandardMaterial; baseOpacity: number }>;
  longestRoadMats: THREE.MeshStandardMaterial[];
  dropIns: DropInAnimItem[];
  flutterFlags: FlutterFlagItem[];
  coachMarkerLabelPos: { rank: 1 | 2 | 3; world: THREE.Vector3 } | null;
  dispose: () => void;
}

// ============================================================================
// 2.4× Mediterranean Merchant Harbor Caravel (with non-mirrored 512×512 sail)
// ============================================================================

function createCaravelGroup(
  port: Port,
  textures: TextureBundle,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
): { boat: THREE.Group; sailPivot: THREE.Group } {
  const custom = tryCloneCustomModel('ship');
  if (custom) {
    const sailPivot = new THREE.Group();
    custom.add(sailPivot);
    return { boat: custom, sailPivot };
  }

  const boat = new THREE.Group();

  // Medium-bold 2.4× sculpted planked caravel hull
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, 0.94); // sharp prow
  hullShape.quadraticCurveTo(0.46, 0.36, 0.40, -0.58);
  hullShape.lineTo(0.24, -0.82); // broad stern transom
  hullShape.lineTo(-0.24, -0.82);
  hullShape.lineTo(-0.40, -0.58);
  hullShape.quadraticCurveTo(-0.46, 0.36, 0, 0.94);

  const hullGeo = new THREE.ExtrudeGeometry(hullShape, {
    depth: 0.32,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.045,
    bevelSegments: 2,
  });
  hullGeo.rotateX(Math.PI / 2);
  hullGeo.translate(0, 0.25, 0);
  geos.push(hullGeo);

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x6b3f22,
    map: textures.darkWood.map,
    bumpMap: textures.darkWood.bumpMap,
    bumpScale: 0.045,
    roughness: 0.64,
    metalness: 0.05,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x452815,
    roughness: 0.72,
    metalness: 0.06,
  });
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0xd0a46c,
    map: textures.pierWood.map,
    roughness: 0.78,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xd4a644,
    roughness: 0.32,
    metalness: 0.78,
  });
  const mastMat = new THREE.MeshStandardMaterial({
    color: 0x4d311c,
    roughness: 0.8,
  });
  const ropeMat = new THREE.MeshStandardMaterial({
    color: 0xbda782,
    roughness: 0.9,
  });
  mats.push(hullMat, trimMat, deckMat, brassMat, mastMat, ropeMat);

  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.castShadow = true;
  hull.receiveShadow = true;
  boat.add(hull);

  // Inner planked deck & raised stern castle
  const deckGeo = new THREE.BoxGeometry(0.56, 0.05, 1.18);
  const castleGeo = new THREE.BoxGeometry(0.58, 0.26, 0.44);
  const castleRoofGeo = new THREE.BoxGeometry(0.64, 0.05, 0.50);
  const railGeo = new THREE.BoxGeometry(0.04, 0.12, 0.76);
  const railBackGeo = new THREE.BoxGeometry(0.60, 0.12, 0.04);
  const mastGeo = new THREE.CylinderGeometry(0.042, 0.058, 1.72, 10);
  const crowGeo = new THREE.CylinderGeometry(0.11, 0.08, 0.09, 10);
  const sparTopGeo = new THREE.CylinderGeometry(0.028, 0.032, 1.24, 8);
  const sparBotGeo = new THREE.CylinderGeometry(0.022, 0.026, 1.14, 8);
  const bowspritGeo = new THREE.CylinderGeometry(0.022, 0.036, 0.62, 7);
  const lanternGeo = new THREE.SphereGeometry(0.048, 8, 6);
  geos.push(
    deckGeo,
    castleGeo,
    castleRoofGeo,
    railGeo,
    railBackGeo,
    mastGeo,
    crowGeo,
    sparTopGeo,
    sparBotGeo,
    bowspritGeo,
    lanternGeo,
  );

  const deck = new THREE.Mesh(deckGeo, deckMat);
  deck.position.set(0, 0.28, 0.02);
  deck.receiveShadow = true;
  boat.add(deck);

  const castle = new THREE.Mesh(castleGeo, hullMat);
  castle.position.set(0, 0.39, -0.54);
  castle.castShadow = true;
  castle.receiveShadow = true;
  boat.add(castle);

  const castleDeck = new THREE.Mesh(castleRoofGeo, trimMat);
  castleDeck.position.set(0, 0.535, -0.54);
  castleDeck.castShadow = true;
  boat.add(castleDeck);

  // Brass stern lantern
  const lantern = new THREE.Mesh(lanternGeo, brassMat);
  lantern.position.set(0, 0.63, -0.78);
  boat.add(lantern);

  // Gunwale railings
  const railL = new THREE.Mesh(railGeo, trimMat);
  railL.position.set(-0.30, 0.35, 0.08);
  railL.castShadow = true;
  const railR = new THREE.Mesh(railGeo, trimMat);
  railR.position.set(0.30, 0.35, 0.08);
  railR.castShadow = true;
  const railStern = new THREE.Mesh(railBackGeo, trimMat);
  railStern.position.set(0, 0.61, -0.76);
  boat.add(railL, railR, railStern);

  // Tall main mast, crow's nest & projecting bowsprit
  const mast = new THREE.Mesh(mastGeo, mastMat);
  mast.position.set(0, 1.08, 0.02);
  mast.castShadow = true;
  boat.add(mast);

  const crow = new THREE.Mesh(crowGeo, trimMat);
  crow.position.set(0, 1.68, 0.02);
  crow.castShadow = true;
  boat.add(crow);

  const bowsprit = new THREE.Mesh(bowspritGeo, mastMat);
  bowsprit.rotation.x = Math.PI * 0.40;
  bowsprit.position.set(0, 0.42, 0.96);
  bowsprit.castShadow = true;
  boat.add(bowsprit);

  // Standing rigging stays
  const makeRope = (from: THREE.Vector3, to: THREE.Vector3) => {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    const rGeo = new THREE.CylinderGeometry(0.008, 0.008, len, 5);
    geos.push(rGeo);
    const rMesh = new THREE.Mesh(rGeo, ropeMat);
    rMesh.position.copy(from).addScaledVector(dir, 0.5);
    rMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    boat.add(rMesh);
  };
  makeRope(new THREE.Vector3(0, 1.72, 0.02), new THREE.Vector3(0, 0.54, 1.18));
  makeRope(new THREE.Vector3(0, 1.68, 0.02), new THREE.Vector3(-0.31, 0.36, -0.30));
  makeRope(new THREE.Vector3(0, 1.68, 0.02), new THREE.Vector3(0.31, 0.36, -0.30));
  makeRope(new THREE.Vector3(0, 1.68, 0.02), new THREE.Vector3(0, 0.56, -0.74));

  // Sail pivot rotated cleanly toward default isometric camera so ratios read immediately
  const sailPivot = new THREE.Group();
  sailPivot.position.set(0, 1.06, 0.08);
  boat.add(sailPivot);

  const sparTop = new THREE.Mesh(sparTopGeo, mastMat);
  sparTop.rotation.z = Math.PI / 2;
  sparTop.position.set(0, 0.51, 0);
  sparTop.castShadow = true;
  const sparBot = new THREE.Mesh(sparBotGeo, mastMat);
  sparBot.rotation.z = Math.PI / 2;
  sparBot.position.set(0, -0.49, 0.05);
  sailPivot.add(sparTop, sparBot);

  // Safeguard 1: Non-Mirrored Back-to-Back Curved Billowing Sails (512×512 linen)
  // Both faces use FrontSide culling so 2:1 / 3:1 reads forward from EVERY orbit angle!
  const buildBillowedSailGeo = (bulgeSign: number) => {
    const sg = new THREE.PlaneGeometry(1.18, 1.00, 14, 10);
    const pos = sg.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const taper = 0.88 + 0.12 * ((y + 0.50) / 1.00);
      pos.setX(i, x * taper);
      const puff =
        Math.cos((x / 0.68) * Math.PI * 0.5) * Math.cos((y / 0.60) * Math.PI * 0.5);
      pos.setZ(i, Math.max(0, puff) * 0.24 * bulgeSign);
    }
    sg.computeVertexNormals();
    geos.push(sg);
    return sg;
  };

  const sailTex = textures.createSailTexture(port.type);
  const sailMat = new THREE.MeshStandardMaterial({
    map: sailTex,
    roughness: 0.78,
    metalness: 0.02,
    side: THREE.FrontSide,
  });
  mats.push(sailMat);

  // Front face curves forward (+Z); back face is rotated PI around Y and curves opposite (-Z local -> +Z world)
  // so both sides hug the exact same sailcloth silhouette with crisp forward-reading UVs!
  const frontSailGeo = buildBillowedSailGeo(1);
  const frontSail = new THREE.Mesh(frontSailGeo, sailMat);
  frontSail.position.set(0, 0.01, 0.02);
  frontSail.castShadow = true;
  frontSail.receiveShadow = true;

  const backSailGeo = buildBillowedSailGeo(-1);
  const backSail = new THREE.Mesh(backSailGeo, sailMat);
  backSail.rotation.y = Math.PI;
  backSail.position.set(0, 0.01, -0.01);
  backSail.castShadow = true;
  backSail.receiveShadow = true;

  sailPivot.add(frontSail, backSail);

  // Heraldic masthead pennant matching traded resource color
  const flagGeo = new THREE.BoxGeometry(0.42, 0.13, 0.018);
  flagGeo.translate(0.21, 0, 0);
  geos.push(flagGeo);
  const flagColor =
    port.type === 'wood'
      ? 0x1f6436
      : port.type === 'brick'
        ? 0xa83c24
        : port.type === 'sheep'
          ? 0x4ca32b
          : port.type === 'wheat'
            ? 0xd69e2e
            : port.type === 'ore'
              ? 0x475569
              : 0x1e3a5f;
  const flagMat = new THREE.MeshStandardMaterial({ color: flagColor, roughness: 0.65 });
  mats.push(flagMat);
  const flag = new THREE.Mesh(flagGeo, flagMat);
  flag.position.set(0, 1.92, 0.02);
  boat.add(flag);

  return { boat, sailPivot };
}

export function buildTokensPortsAndRobber(
  board: BoardState,
  textures: TextureBundle,
): TokensPortsRobberHandle {
  const root = new THREE.Group();
  root.name = 'hexhaven_tokens_ports_caravels';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const boats: BoatAnimItem[] = [];
  const portHandles: PortHandle[] = [];
  const portHitMeshes: THREE.Mesh[] = [];
  const tokenGroups = new Map<string, { group: THREE.Group; baseY: number }>();

  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));

  // 1. High-contrast ivory parchment NUMBER TOKENS with thin walnut rims
  const tokenDiscGeo = new THREE.CylinderGeometry(0.55, 0.59, 0.11, 32);
  const tokenRimGeo = new THREE.TorusGeometry(0.56, 0.036, 10, 32);
  tokenRimGeo.rotateX(Math.PI / 2);
  const tokenShadowGeo = new THREE.PlaneGeometry(1.38, 1.38);
  tokenShadowGeo.rotateX(-Math.PI / 2);
  geos.push(tokenDiscGeo, tokenRimGeo, tokenShadowGeo);

  const rimMat = new THREE.MeshStandardMaterial({
    color: 0x5c3c22,
    map: textures.darkWood.map,
    roughness: 0.56,
    metalness: 0.1,
  });
  const tokenShadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadow,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  mats.push(rimMat, tokenShadowMat);

  for (const hex of board.hexes) {
    if (hex.numberToken === null) continue;
    const xz = boardToWorldXZ(hex.center.x, hex.center.y);
    const tokTex = textures.createTokenTexture(hex.numberToken, hex.pips);
    const faceMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tokTex,
      bumpMap: textures.parchmentBump,
      bumpScale: 0.012,
      roughness: 0.76,
      metalness: 0.0,
      emissive: 0xfff8e6,
      emissiveIntensity: 0.14,
    });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0xe6d4ae, roughness: 0.8 });
    mats.push(faceMat, edgeMat);

    const g = new THREE.Group();
    g.position.set(xz.x, HEX_TOP_Y + 0.056, xz.z);

    const disc = new THREE.Mesh(tokenDiscGeo, [edgeMat, faceMat, edgeMat]);
    disc.castShadow = true;
    disc.receiveShadow = true;
    const rim = new THREE.Mesh(tokenRimGeo, rimMat);
    rim.position.y = 0.01;
    const sh = new THREE.Mesh(tokenShadowGeo, tokenShadowMat);
    sh.position.y = -0.042;
    g.add(disc, rim, sh);
    root.add(g);

    tokenGroups.set(hex.id, { group: g, baseY: HEX_TOP_Y + 0.056 });
  }

  // 2. Proud 2.4× HARBOR CARAVELS, sturdy jetties with pilings & dockside brass bollards
  const bollardGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.14, 14);
  const bollardCapGeo = new THREE.SphereGeometry(0.085, 12, 8);
  const portRingGeo = new THREE.TorusGeometry(0.32, 0.055, 10, 26);
  portRingGeo.rotateX(-Math.PI / 2);
  // Safeguard 4: Large invisible proxy wraps the entire 2.4× ship & sail cleanly
  const portHitGeo = new THREE.BoxGeometry(1.9, 2.2, 1.9);
  const pilingGeo = new THREE.CylinderGeometry(0.055, 0.065, 0.56, 8);
  geos.push(bollardGeo, bollardCapGeo, portRingGeo, portHitGeo, pilingGeo);

  const brassBollardMat = new THREE.MeshStandardMaterial({
    color: 0xd4a442,
    roughness: 0.28,
    metalness: 0.82,
  });
  const portRingMat = new THREE.MeshStandardMaterial({
    color: 0x22d3ee,
    emissive: 0x0891b2,
    emissiveIntensity: 0.78,
    roughness: 0.28,
    metalness: 0.25,
  });
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const pilingMat = new THREE.MeshStandardMaterial({
    color: 0x4f3520,
    roughness: 0.9,
  });
  mats.push(brassBollardMat, portRingMat, hitMat, pilingMat);

  // Default camera lies toward (+0.14, +1.48, +1.16) — angle ship sails gracefully toward it!
  const defaultCamXZ = new THREE.Vector2(0.14, 1.16).normalize();

  for (let i = 0; i < board.ports.length; i++) {
    const port = board.ports[i];
    const v1 = vertexById.get(port.vertexIds[0]);
    const v2 = vertexById.get(port.vertexIds[1]);
    if (!v1 || !v2) continue;

    const p1 = boardToWorldXZ(v1.position.x, v1.position.y);
    const p2 = boardToWorldXZ(v2.position.x, v2.position.y);
    const midX = (p1.x + p2.x) / 2;
    const midZ = (p1.z + p2.z) / 2;

    // Outward coastal normal (pointing cleanly away from island center)
    let outLen = Math.hypot(midX, midZ);
    let nx = outLen > 0.001 ? midX / outLen : 1;
    let nz = outLen > 0.001 ? midZ / outLen : 0;

    // Safeguard 1: Push 2.4× caravel cleanly offshore so bowsprits never clip cliffs or neighbors
    const dockX = midX + nx * 1.12;
    const dockZ = midZ + nz * 1.12;
    const shipX = midX + nx * 2.02;
    const shipZ = midZ + nz * 2.02;

    const portGroup = new THREE.Group();
    const pierMaterials: THREE.MeshStandardMaterial[] = [];
    const pierMat = new THREE.MeshStandardMaterial({
      color: 0xa67c52,
      map: textures.pierWood.map,
      bumpMap: textures.pierWood.bumpMap,
      bumpScale: 0.032,
      roughness: 0.84,
    });
    mats.push(pierMat);
    pierMaterials.push(pierMat);

    // Sturdy weathered timber jetties with vertical wooden pilings
    const addPier = (fromX: number, fromZ: number, toX: number, toZ: number) => {
      const dx = toX - fromX;
      const dz = toZ - fromZ;
      const len = Math.hypot(dx, dz);
      const bGeo = new THREE.BoxGeometry(len, 0.095, 0.24);
      geos.push(bGeo);
      const beam = new THREE.Mesh(bGeo, pierMat);
      beam.position.set((fromX + toX) / 2, 0.24, (fromZ + toZ) / 2);
      beam.rotation.y = -Math.atan2(dz, dx);
      beam.castShadow = true;
      beam.receiveShadow = true;
      portGroup.add(beam);

      // Driven vertical pilings seated into the shallow seabed
      const count = Math.max(2, Math.round(len / 0.52));
      for (let k = 0; k <= count; k++) {
        const f = k / count;
        const px = fromX + dx * f;
        const pz = fromZ + dz * f;
        const perpX = (-dz / Math.max(0.001, len)) * 0.11;
        const perpZ = (dx / Math.max(0.001, len)) * 0.11;
        for (const side of [-1, 1]) {
          const post = new THREE.Mesh(pilingGeo, pilingMat);
          post.position.set(px + perpX * side, 0.0, pz + perpZ * side);
          post.castShadow = true;
          portGroup.add(post);
        }
      }
    };
    addPier(p1.x, p1.z, dockX, dockZ);
    addPier(p2.x, p2.z, dockX, dockZ);

    // Compact dockside brass mooring bollards at the jetty head (replaces oversized floating circles)
    const bollard1 = new THREE.Mesh(bollardGeo, brassBollardMat);
    bollard1.position.set(dockX, 0.30, dockZ);
    bollard1.castShadow = true;
    const cap1 = new THREE.Mesh(bollardCapGeo, brassBollardMat);
    cap1.position.set(dockX, 0.39, dockZ);
    const bollard2 = new THREE.Mesh(bollardGeo, brassBollardMat);
    bollard2.scale.setScalar(0.7);
    bollard2.position.set(p1.x + nx * 0.28, HEX_TOP_Y + 0.03, p1.z + nz * 0.28);
    portGroup.add(bollard1, cap1, bollard2);

    // Crisp Show Ports highlight rings around the TWO coastal port vertices (Safeguard 4)
    const r1 = new THREE.Mesh(portRingGeo, portRingMat);
    r1.position.set(p1.x, HEX_TOP_Y + 0.095, p1.z);
    r1.visible = false;
    const r2 = new THREE.Mesh(portRingGeo, portRingMat);
    r2.position.set(p2.x, HEX_TOP_Y + 0.095, p2.z);
    r2.visible = false;
    portGroup.add(r1, r2);

    // 2.4× proud Mediterranean harbor caravel angled gracefully toward default camera view
    const { boat, sailPivot } = createCaravelGroup(port, textures, geos, mats);
    boat.position.set(shipX, 0.08, shipZ);
    const tangentYaw = Math.atan2(nx, nz) + Math.PI / 2;
    boat.rotation.y = tangentYaw;

    // Twist sail pivot slightly toward the default isometric viewer so trade ratio reads at a glance
    const toCamAngle = Math.atan2(defaultCamXZ.x, defaultCamXZ.y);
    const sailLocalAngle = toCamAngle - tangentYaw;
    sailPivot.rotation.y = sailLocalAngle * 0.85;
    portGroup.add(boat);

    boats.push({
      group: boat,
      sailPivot,
      baseY: 0.08,
      phase: i * 1.17,
      baseRotY: tangentYaw,
    });

    // Safeguard 4: Large invisible port hitbox wrapping the entire 2.4× ship & sail
    const pHit = new THREE.Mesh(portHitGeo, hitMat);
    pHit.position.set(shipX, 1.05, shipZ);
    pHit.userData = { portId: port.id };
    portGroup.add(pHit);
    portHitMeshes.push(pHit);

    root.add(portGroup);
    portHandles.push({
      port,
      group: portGroup,
      pierMaterials,
      ring1: r1,
      ring2: r2,
      bollard1,
      bollard2,
      hitMesh: pHit,
    });
  }

  // 3. Sculpted Gunmetal-Iron & Obsidian ROBBER PAWN neatly offset beside center token
  const startHex =
    board.hexes.find((h) => h.id === board.robberHexId) ?? board.hexes[0];
  const startXZ = boardToWorldXZ(startHex.center.x, startHex.center.y);
  const startNumbered = startHex.numberToken !== null;
  const startPos = new THREE.Vector3(
    startXZ.x,
    HEX_TOP_Y + 0.02,
    startNumbered ? startXZ.z + ROBBER_LEDGE_OFFSET_Z : startXZ.z,
  );

  const robberRoot = new THREE.Group();
  robberRoot.position.copy(startPos);
  const pawnBody = new THREE.Group();

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x262930,
    roughness: 0.42,
    metalness: 0.62,
  });
  const robeMat = new THREE.MeshStandardMaterial({
    color: 0x15171b,
    roughness: 0.72,
    metalness: 0.14,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xc9963b,
    roughness: 0.34,
    metalness: 0.78,
  });
  mats.push(ironMat, robeMat, brassMat);

  const pedGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.10, 20);
  const trimGeo = new THREE.TorusGeometry(0.22, 0.026, 10, 22);
  trimGeo.rotateX(Math.PI / 2);
  const torsoGeo = new THREE.CylinderGeometry(0.11, 0.22, 0.56, 18);
  const shoulderGeo = new THREE.SphereGeometry(0.17, 14, 10);
  const headGeo = new THREE.SphereGeometry(0.125, 16, 12);
  const hoodGeo = new THREE.ConeGeometry(0.15, 0.24, 12);
  geos.push(pedGeo, trimGeo, torsoGeo, shoulderGeo, headGeo, hoodGeo);

  const ped = new THREE.Mesh(pedGeo, ironMat);
  ped.position.y = 0.05;
  ped.castShadow = true;
  const trim = new THREE.Mesh(trimGeo, brassMat);
  trim.position.y = 0.1;
  const torso = new THREE.Mesh(torsoGeo, robeMat);
  torso.position.y = 0.38;
  torso.castShadow = true;
  const shoulders = new THREE.Mesh(shoulderGeo, ironMat);
  shoulders.scale.set(1.1, 0.6, 0.85);
  shoulders.position.y = 0.62;
  shoulders.castShadow = true;
  const head = new THREE.Mesh(headGeo, robeMat);
  head.position.y = 0.78;
  const hood = new THREE.Mesh(hoodGeo, ironMat);
  hood.position.set(0, 0.88, -0.02);
  hood.rotation.x = -0.18;
  hood.castShadow = true;

  pawnBody.add(ped, trim, torso, shoulders, head, hood);
  robberRoot.add(pawnBody);

  const robShadowGeo = new THREE.PlaneGeometry(0.84, 0.84);
  robShadowGeo.rotateX(-Math.PI / 2);
  const robShadow = new THREE.Mesh(robShadowGeo, tokenShadowMat);
  robShadow.position.y = 0.012;
  robberRoot.add(robShadow);
  geos.push(robShadowGeo);

  const auraGeo = new THREE.RingGeometry(0.28, 0.42, 24);
  auraGeo.rotateX(-Math.PI / 2);
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xdc2626,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  geos.push(auraGeo);
  mats.push(auraMat);
  const aura = new THREE.Mesh(auraGeo, auraMat);
  aura.position.y = 0.02;
  robberRoot.add(aura);

  root.add(robberRoot);

  return {
    root,
    boats,
    portHandles,
    portHitMeshes,
    tokenGroups,
    robber: {
      root: robberRoot,
      pawnBody,
      shadow: robShadow,
      aura,
      currentHexId: startHex.id,
      currentPos: startPos.clone(),
      startPos: startPos.clone(),
      targetPos: startPos.clone(),
      isOnNumberedHex: startNumbered,
      hopProgress: 1,
      hopDuration: 0.45,
      hopPeak: 1.5,
    },
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

// ============================================================================
// Longest Road DFS Solver
// ============================================================================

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

// ============================================================================
// Upgraded Multi-Part Medieval Miniatures (Roads, Homesteads, Citadels)
// ============================================================================

function createRoadMesh(
  p1: { x: number; z: number },
  p2: { x: number; z: number },
  colorHex: string,
  darkHex: string,
  isLongestChain: boolean,
  textures: TextureBundle,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  longestRoadMats: THREE.MeshStandardMaterial[],
): THREE.Group {
  const dx = p2.x - p1.x;
  const dz = p2.z - p1.z;
  const fullLen = Math.hypot(dx, dz);
  const roadLen = Math.max(0.56, fullLen * 0.72);
  const angle = Math.atan2(dz, dx);

  const custom = tryCloneCustomModel('road');
  if (custom) {
    custom.position.set((p1.x + p2.x) / 2, HEX_TOP_Y + 0.02, (p1.z + p2.z) / 2);
    custom.rotation.y = -angle;
    return custom;
  }

  const group = new THREE.Group();
  group.position.set((p1.x + p2.x) / 2, HEX_TOP_Y + 0.024, (p1.z + p2.z) / 2);
  group.rotation.y = -angle;

  // Raised stone-and-timber medieval trade causeway with interlocking cobble bevels
  const stoneBedGeo = new THREE.BoxGeometry(roadLen + 0.10, 0.068, 0.27);
  const curbGeo = new THREE.BoxGeometry(roadLen + 0.06, 0.098, 0.048);
  const inlayGeo = new THREE.BoxGeometry(roadLen - 0.02, 0.082, 0.145);
  const postGeo = new THREE.CylinderGeometry(0.036, 0.044, 0.155, 8);
  const cobbleGeo = new THREE.BoxGeometry(0.09, 0.016, 0.125);
  geos.push(stoneBedGeo, curbGeo, inlayGeo, postGeo, cobbleGeo);

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xc2b298,
    bumpMap: textures.stoneBump,
    bumpScale: 0.04,
    roughness: 0.86,
  });
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0x91826d,
    bumpMap: textures.stoneBump,
    bumpScale: 0.036,
    roughness: 0.88,
  });
  const inlayMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    bumpMap: textures.paintedGrain,
    bumpScale: 0.02,
    roughness: 0.34,
    metalness: 0.08,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(darkHex).lerp(new THREE.Color('#fff5df'), 0.2),
    roughness: 0.32,
    metalness: 0.12,
  });
  mats.push(stoneMat, curbMat, inlayMat, capMat);

  const bed = new THREE.Mesh(stoneBedGeo, stoneMat);
  bed.position.y = 0.032;
  bed.castShadow = true;
  bed.receiveShadow = true;

  const curbN = new THREE.Mesh(curbGeo, curbMat);
  curbN.position.set(0, 0.048, 0.114);
  curbN.castShadow = true;
  curbN.receiveShadow = true;
  const curbS = new THREE.Mesh(curbGeo, curbMat);
  curbS.position.set(0, 0.048, -0.114);
  curbS.castShadow = true;
  curbS.receiveShadow = true;

  const inlay = new THREE.Mesh(inlayGeo, inlayMat);
  inlay.position.y = 0.062;
  inlay.castShadow = true;
  inlay.receiveShadow = true;

  group.add(bed, curbN, curbS, inlay);

  // Subtle interlocking cobble step bevels along the heraldic center strip
  const cobCount = 4;
  for (let i = 0; i < cobCount; i++) {
    const cx = -roadLen * 0.32 + (i / (cobCount - 1)) * roadLen * 0.64;
    const cob = new THREE.Mesh(cobbleGeo, capMat);
    cob.position.set(cx, 0.104, 0);
    cob.receiveShadow = true;
    group.add(cob);
  }

  // Corner milestone bollards
  for (const sx of [-roadLen * 0.45, roadLen * 0.45]) {
    const p = new THREE.Mesh(postGeo, capMat);
    p.position.set(sx, 0.078, 0);
    p.castShadow = true;
    group.add(p);
  }

  // Subtle golden shimmer rails along the Longest Road holder's continuous chain
  if (isLongestChain) {
    const railGeo = new THREE.BoxGeometry(roadLen + 0.04, 0.034, 0.03);
    geos.push(railGeo);
    const goldRailMat = new THREE.MeshStandardMaterial({
      color: 0xfde047,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.65,
      roughness: 0.24,
      metalness: 0.82,
    });
    mats.push(goldRailMat);
    longestRoadMats.push(goldRailMat);

    const railN = new THREE.Mesh(railGeo, goldRailMat);
    railN.position.set(0, 0.108, 0.095);
    const railS = new THREE.Mesh(railGeo, goldRailMat);
    railS.position.set(0, 0.108, -0.095);
    group.add(railN, railS);
  }

  return group;
}

function createSettlementMesh(
  pos: { x: number; z: number },
  colorHex: string,
  darkHex: string,
  textures: TextureBundle,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  flutterFlags: FlutterFlagItem[],
  idxSeed: number,
): THREE.Group {
  const custom = tryCloneCustomModel('settlement');
  if (custom) {
    custom.position.set(pos.x, HEX_TOP_Y + 0.02, pos.z);
    return custom;
  }

  const group = new THREE.Group();
  group.position.set(pos.x, HEX_TOP_Y + 0.02, pos.z);
  group.rotation.y = Math.PI * 0.16;

  // Multi-part medieval village homestead on a curved stone plinth
  const padGeo = new THREE.CylinderGeometry(0.35, 0.39, 0.082, 20);
  const padRimGeo = new THREE.TorusGeometry(0.355, 0.022, 8, 24);
  padRimGeo.rotateX(Math.PI / 2);
  const bodyGeo = new THREE.BoxGeometry(0.36, 0.27, 0.31);
  const beamHGeo = new THREE.BoxGeometry(0.388, 0.03, 0.338);
  const beamVGeo = new THREE.BoxGeometry(0.034, 0.28, 0.034);
  const roofGeo = new THREE.ConeGeometry(0.34, 0.28, 4);
  roofGeo.rotateY(Math.PI / 4);
  const gableGeo = new THREE.BoxGeometry(0.41, 0.028, 0.06);
  const dormerGeo = new THREE.BoxGeometry(0.11, 0.11, 0.14);
  const chimneyGeo = new THREE.BoxGeometry(0.075, 0.24, 0.075);
  const doorGeo = new THREE.BoxGeometry(0.085, 0.135, 0.02);
  const winGeo = new THREE.BoxGeometry(0.065, 0.065, 0.02);
  const porchGeo = new THREE.BoxGeometry(0.28, 0.03, 0.13);
  const fencePostGeo = new THREE.CylinderGeometry(0.014, 0.016, 0.095, 6);
  const fenceRailGeo = new THREE.BoxGeometry(0.24, 0.016, 0.016);
  const poleGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.34, 6);
  const flagGeo = new THREE.BoxGeometry(0.16, 0.09, 0.012);
  flagGeo.translate(0.08, 0, 0);
  geos.push(
    padGeo,
    padRimGeo,
    bodyGeo,
    beamHGeo,
    beamVGeo,
    roofGeo,
    gableGeo,
    dormerGeo,
    chimneyGeo,
    doorGeo,
    winGeo,
    porchGeo,
    fencePostGeo,
    fenceRailGeo,
    poleGeo,
    flagGeo,
  );

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xa69c8e,
    bumpMap: textures.stoneBump,
    bumpScale: 0.04,
    roughness: 0.88,
  });
  const plasterMat = new THREE.MeshStandardMaterial({
    color: 0xf4ead4,
    bumpMap: textures.paintedGrain,
    bumpScale: 0.02,
    roughness: 0.86,
  });
  const timberMat = new THREE.MeshStandardMaterial({
    color: 0x4b311d,
    roughness: 0.84,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    bumpMap: textures.stoneBump,
    bumpScale: 0.024,
    roughness: 0.34,
    metalness: 0.08,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: darkHex,
    roughness: 0.42,
    metalness: 0.12,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xffc864,
    emissive: 0xe68a1e,
    emissiveIntensity: 0.65,
    roughness: 0.4,
  });
  mats.push(stoneMat, plasterMat, timberMat, roofMat, trimMat, glowMat);

  const pad = new THREE.Mesh(padGeo, stoneMat);
  pad.position.y = 0.041;
  pad.castShadow = true;
  pad.receiveShadow = true;
  const padRim = new THREE.Mesh(padRimGeo, stoneMat);
  padRim.position.y = 0.075;

  const body = new THREE.Mesh(bodyGeo, plasterMat);
  body.position.set(0, 0.215, -0.02);
  body.castShadow = true;
  body.receiveShadow = true;

  const beamH = new THREE.Mesh(beamHGeo, timberMat);
  beamH.position.set(0, 0.23, -0.02);
  group.add(pad, padRim, body, beamH);

  // Cross-braced oak corner posts
  for (const cx of [-0.18, 0.18]) {
    for (const cz of [-0.175, 0.135]) {
      const bv = new THREE.Mesh(beamVGeo, timberMat);
      bv.position.set(cx, 0.215, cz);
      bv.castShadow = true;
      group.add(bv);
    }
  }

  // Overhanging player-colored tiled pitched roof + gable ridge + dormer
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.scale.set(1.22, 1.0, 1.08);
  roof.position.set(0, 0.465, -0.02);
  roof.castShadow = true;
  roof.receiveShadow = true;

  const gable = new THREE.Mesh(gableGeo, trimMat);
  gable.position.set(0, 0.59, -0.02);
  gable.castShadow = true;

  const dormer = new THREE.Mesh(dormerGeo, roofMat);
  dormer.position.set(0.02, 0.44, 0.09);
  dormer.castShadow = true;

  const chim = new THREE.Mesh(chimneyGeo, stoneMat);
  chim.position.set(0.11, 0.49, -0.10);
  chim.castShadow = true;

  const door = new THREE.Mesh(doorGeo, glowMat);
  door.position.set(0, 0.15, 0.14);
  const winL = new THREE.Mesh(winGeo, glowMat);
  winL.position.set(-0.105, 0.25, 0.14);
  const winR = new THREE.Mesh(winGeo, glowMat);
  winR.position.set(0.105, 0.25, 0.14);

  // Adjacent timber porch + tiny village yard fence
  const porch = new THREE.Mesh(porchGeo, timberMat);
  porch.position.set(0, 0.092, 0.19);
  porch.receiveShadow = true;

  const fencePositions: Array<[number, number]> = [
    [-0.22, 0.22],
    [0.02, 0.26],
    [0.22, 0.20],
  ];
  for (const [fx, fz] of fencePositions) {
    const fp = new THREE.Mesh(fencePostGeo, timberMat);
    fp.position.set(fx, 0.12, fz);
    fp.castShadow = true;
    group.add(fp);
  }
  const rail = new THREE.Mesh(fenceRailGeo, timberMat);
  rail.position.set(0.12, 0.14, 0.23);
  rail.rotation.y = 0.28;
  group.add(rail);

  // Tiny corner heraldic pennant
  const pole = new THREE.Mesh(poleGeo, timberMat);
  pole.position.set(-0.22, 0.25, 0.02);
  const flag = new THREE.Mesh(flagGeo, roofMat);
  flag.position.set(-0.22, 0.37, 0.02);
  flag.castShadow = true;
  flutterFlags.push({ mesh: flag, baseRotY: 0.3, phase: idxSeed * 1.13 });

  group.add(roof, gable, dormer, chim, door, winL, winR, porch, pole, flag);
  return group;
}

function createCityMesh(
  pos: { x: number; z: number },
  colorHex: string,
  darkHex: string,
  textures: TextureBundle,
  geos: THREE.BufferGeometry[],
  mats: THREE.Material[],
  flutterFlags: FlutterFlagItem[],
  idxSeed: number,
): THREE.Group {
  const custom = tryCloneCustomModel('city');
  if (custom) {
    custom.position.set(pos.x, HEX_TOP_Y + 0.02, pos.z);
    return custom;
  }

  const group = new THREE.Group();
  group.position.set(pos.x, HEX_TOP_Y + 0.02, pos.z);
  group.rotation.y = -Math.PI * 0.14;

  // Grand fortified medieval citadel (~1.7× taller and fuller than settlements)
  const plinthGeo = new THREE.CylinderGeometry(0.46, 0.51, 0.10, 22);
  const wallGeo = new THREE.BoxGeometry(0.64, 0.34, 0.50);
  const merlonGeo = new THREE.BoxGeometry(0.085, 0.085, 0.085);
  const gateGeo = new THREE.BoxGeometry(0.16, 0.20, 0.06);
  const gateArchGeo = new THREE.BoxGeometry(0.22, 0.25, 0.04);
  const hallGeo = new THREE.BoxGeometry(0.44, 0.30, 0.34);
  const hallRoofGeo = new THREE.ConeGeometry(0.37, 0.28, 4);
  hallRoofGeo.rotateY(Math.PI / 4);
  const keepGeo = new THREE.CylinderGeometry(0.165, 0.19, 0.88, 8);
  const keepCollarGeo = new THREE.CylinderGeometry(0.195, 0.185, 0.08, 8);
  const spireGeo = new THREE.ConeGeometry(0.23, 0.38, 8);
  const winGeo = new THREE.BoxGeometry(0.06, 0.095, 0.025);
  const shieldGeo = new THREE.BoxGeometry(0.105, 0.125, 0.02);
  const poleGeo = new THREE.CylinderGeometry(0.015, 0.018, 0.42, 6);
  const bannerGeo = new THREE.BoxGeometry(0.28, 0.13, 0.014);
  bannerGeo.translate(0.14, 0, 0);
  geos.push(
    plinthGeo,
    wallGeo,
    merlonGeo,
    gateGeo,
    gateArchGeo,
    hallGeo,
    hallRoofGeo,
    keepGeo,
    keepCollarGeo,
    spireGeo,
    winGeo,
    shieldGeo,
    poleGeo,
    bannerGeo,
  );

  const ashlarMat = new THREE.MeshStandardMaterial({
    color: 0xd0c6b5,
    bumpMap: textures.stoneBump,
    bumpScale: 0.05,
    roughness: 0.85,
  });
  const darkStoneMat = new THREE.MeshStandardMaterial({
    color: 0x8d8374,
    bumpMap: textures.stoneBump,
    bumpScale: 0.04,
    roughness: 0.9,
  });
  const factionMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    bumpMap: textures.paintedGrain,
    bumpScale: 0.02,
    roughness: 0.32,
    metalness: 0.1,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: darkHex,
    roughness: 0.4,
    metalness: 0.15,
  });
  const portcullisMat = new THREE.MeshStandardMaterial({
    color: 0x3b2618,
    roughness: 0.78,
  });
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xffcc6b,
    emissive: 0xe68a1e,
    emissiveIntensity: 0.65,
    roughness: 0.38,
  });
  mats.push(ashlarMat, darkStoneMat, factionMat, trimMat, portcullisMat, glowMat);

  const plinth = new THREE.Mesh(plinthGeo, darkStoneMat);
  plinth.position.y = 0.05;
  plinth.castShadow = true;
  plinth.receiveShadow = true;

  const walls = new THREE.Mesh(wallGeo, ashlarMat);
  walls.position.set(0, 0.27, 0);
  walls.castShadow = true;
  walls.receiveShadow = true;
  group.add(plinth, walls);

  // Crenellated battlement merlons ringing the curtain walls
  for (let mx = -0.25; mx <= 0.26; mx += 0.165) {
    const mFront = new THREE.Mesh(merlonGeo, ashlarMat);
    mFront.position.set(mx, 0.48, 0.22);
    mFront.castShadow = true;
    const mBack = new THREE.Mesh(merlonGeo, ashlarMat);
    mBack.position.set(mx, 0.48, -0.22);
    mBack.castShadow = true;
    group.add(mFront, mBack);
  }
  for (const mz of [-0.14, 0.14]) {
    const mL = new THREE.Mesh(merlonGeo, ashlarMat);
    mL.position.set(-0.29, 0.48, mz);
    const mR = new THREE.Mesh(merlonGeo, ashlarMat);
    mR.position.set(0.29, 0.48, mz);
    group.add(mL, mR);
  }

  // Recessed arched timber portcullis gatehouse
  const gateArch = new THREE.Mesh(gateArchGeo, darkStoneMat);
  gateArch.position.set(-0.08, 0.225, 0.255);
  const gate = new THREE.Mesh(gateGeo, portcullisMat);
  gate.position.set(-0.08, 0.20, 0.268);

  // Mounted heraldic faction shields on the stone curtain wall
  const sL = new THREE.Mesh(shieldGeo, factionMat);
  sL.position.set(-0.25, 0.30, 0.262);
  const sR = new THREE.Mesh(shieldGeo, factionMat);
  sR.position.set(0.11, 0.30, 0.262);

  // Central vaulted guildhall with prominent player-colored roof
  const hall = new THREE.Mesh(hallGeo, ashlarMat);
  hall.position.set(-0.09, 0.56, -0.02);
  hall.castShadow = true;
  hall.receiveShadow = true;

  const hallRoof = new THREE.Mesh(hallRoofGeo, factionMat);
  hallRoof.scale.set(1.22, 1.0, 0.96);
  hallRoof.position.set(-0.09, 0.83, -0.02);
  hallRoof.castShadow = true;
  hallRoof.receiveShadow = true;

  // Asymmetric tall octagonal stone keep tower with conical player-colored spire
  const keep = new THREE.Mesh(keepGeo, ashlarMat);
  keep.position.set(0.21, 0.54, -0.06);
  keep.castShadow = true;
  keep.receiveShadow = true;

  const collar = new THREE.Mesh(keepCollarGeo, darkStoneMat);
  collar.position.set(0.21, 0.97, -0.06);
  collar.castShadow = true;

  const spire = new THREE.Mesh(spireGeo, factionMat);
  spire.position.set(0.21, 1.19, -0.06);
  spire.castShadow = true;
  spire.receiveShadow = true;

  const keepWin = new THREE.Mesh(winGeo, glowMat);
  keepWin.position.set(0.21, 0.72, 0.125);
  const hallWin = new THREE.Mesh(winGeo, glowMat);
  hallWin.position.set(-0.18, 0.56, 0.16);

  // Fluttering cloth faction banner atop the keep spire
  const pole = new THREE.Mesh(poleGeo, trimMat);
  pole.position.set(0.21, 1.48, -0.06);
  const banner = new THREE.Mesh(bannerGeo, factionMat);
  banner.position.set(0.21, 1.62, -0.06);
  banner.castShadow = true;
  flutterFlags.push({ mesh: banner, baseRotY: 0.25, phase: idxSeed * 1.71 });

  group.add(gateArch, gate, sL, sR, hall, hallRoof, keep, collar, spire, keepWin, hallWin, pole, banner);
  return group;
}

export function buildGameplayLayer(
  board: BoardState,
  players: Player[],
  highlights: GameplayHighlightSpec | null,
  textures: TextureBundle,
  options?: {
    longestRoadHolderId?: string | null;
    newlyBuiltKeys?: Set<string>;
  },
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
  const flutterFlags: FlutterFlagItem[] = [];
  let coachMarkerLabelPos: { rank: 1 | 2 | 3; world: THREE.Vector3 } | null = null;

  const playerById = new Map(players.map((p) => [p.id, p]));
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));

  const longestRoadEdgeIds = options?.longestRoadHolderId
    ? computeLongestRoadEdges(board, options.longestRoadHolderId)
    : new Set<string>();
  const newlyBuilt = options?.newlyBuiltKeys ?? new Set<string>();

  const attachDropIn = (group: THREE.Group, key: string) => {
    if (!newlyBuilt.has(key)) return;
    const baseY = group.position.y;
    group.position.y = baseY + 1.25;
    dropIns.push({ group, baseY, timer: 0, duration: 0.36 });
  };

  // Placed raised cobblestone-and-timber medieval trade roads
  for (const edge of board.edges) {
    if (!edge.hasRoad || !edge.ownerId) continue;
    const owner = playerById.get(edge.ownerId);
    const v1 = vertexById.get(edge.v1);
    const v2 = vertexById.get(edge.v2);
    if (!owner || !v1 || !v2) continue;
    const meta = PLAYER_COLOR_META[owner.color];
    const roadMesh = createRoadMesh(
      boardToWorldXZ(v1.position.x, v1.position.y),
      boardToWorldXZ(v2.position.x, v2.position.y),
      meta.hex,
      meta.darkHex,
      longestRoadEdgeIds.has(edge.id),
      textures,
      geos,
      mats,
      longestRoadMats,
    );
    root.add(roadMesh);
    attachDropIn(roadMesh, `road:${edge.id}`);
  }

  // Placed medieval homestead settlements & fortified stone citadels
  let pieceIdx = 0;
  for (const v of board.vertices) {
    if (v.building === 'none' || !v.ownerId) continue;
    const owner = playerById.get(v.ownerId);
    if (!owner) continue;
    const meta = PLAYER_COLOR_META[owner.color];
    const xz = boardToWorldXZ(v.position.x, v.position.y);
    pieceIdx += 1;
    if (v.building === 'settlement') {
      const mesh = createSettlementMesh(
        xz,
        meta.hex,
        meta.darkHex,
        textures,
        geos,
        mats,
        flutterFlags,
        pieceIdx,
      );
      root.add(mesh);
      attachDropIn(mesh, `settle:${v.id}`);
    } else if (v.building === 'city') {
      const mesh = createCityMesh(
        xz,
        meta.hex,
        meta.darkHex,
        textures,
        geos,
        mats,
        flutterFlags,
        pieceIdx,
      );
      root.add(mesh);
      attachDropIn(mesh, `city:${v.id}`);
    }
  }

  // Warm golden translucent legal build targets
  if (highlights) {
    const hitMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    mats.push(hitMat);

    const legalRingGeo = new THREE.TorusGeometry(0.32, 0.055, 10, 26);
    legalRingGeo.rotateX(-Math.PI / 2);
    const cityRingGeo = new THREE.TorusGeometry(0.46, 0.06, 10, 26);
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
      ring.position.set(xz.x, HEX_TOP_Y + 0.09, xz.z);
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

        const barGeo = new THREE.BoxGeometry(len, 0.08, 0.22);
        const hitGeo = new THREE.BoxGeometry(len + 0.12, 0.34, 0.38);
        geos.push(barGeo, hitGeo);

        const bar = new THREE.Mesh(barGeo, edgeMat);
        bar.position.set((p1.x + p2.x) / 2, HEX_TOP_Y + 0.085, (p1.z + p2.z) / 2);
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
    flutterFlags,
    coachMarkerLabelPos,
    dispose: () => {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
