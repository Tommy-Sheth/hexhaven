/**
 * Seeded, tournament-balanced map generator for Hexhaven.
 * Strictly enforces:
 *  1. No adjacent 6 or 8 red tokens
 *  2. No adjacent 2 and 12 tokens
 *  3. Hard anti-clumping: zero same-resource triangles, max connected
 *     same-resource cluster size of 2, and non-adjacent deserts in 6P
 *  4. Balanced intersection pips (max 13 total pips on any single vertex)
 *  5. No 2:1 resource port directly touching a 6 or 8 hex of that same resource
 * Plus deterministic Robber initialization on a Desert hex.
 */

import {
  buildBoardTopology,
  ENGINE_VERSION,
  formatPortLabel,
  getTokenPips,
  HEX_SIZE,
  MODE_SPEC,
  type BoardTopology,
} from './boardGraph.ts';
import type {
  BoardMode,
  BoardState,
  BoardStats,
  Hex,
  MapLayoutMode,
  Port,
  PortType,
  ResourceType,
  Vertex,
} from './types.ts';

/** Official Catan 4P lettered token spiral A–R (counter-clockwise outer-to-inner). */
export const OFFICIAL_SPIRAL_TOKENS_4P: readonly number[] = [
  5, 2, 6, 3, 8, 10, 9, 12, 11, 4, 8, 10, 9, 4, 5, 6, 3, 11,
];

/** Official Catan 5–6P extension token spiral A–ZC (28 tokens, exact multiset match). */
export const OFFICIAL_SPIRAL_TOKENS_6P: readonly number[] = [
  2, 5, 4, 6, 3, 9, 8, 11, 11, 10, 6, 3, 8, 4, 8, 10, 11, 12, 10, 5, 4, 9, 5, 9, 12, 3, 2, 6,
];

/**
 * Computes deterministic ring-inward spiral order starting at top coastal hex
 * and walking counter-clockwise around concentric boundary rings.
 */
function buildOfficialSpiralHexOrder(topology: BoardTopology): string[] {
  const remaining = new Map(topology.hexes.map((h) => [h.id, h]));
  const ordered: string[] = [];

  let cx = 0;
  let cy = 0;
  for (const h of topology.hexes) {
    cx += h.center.x;
    cy += h.center.y;
  }
  cx /= Math.max(1, topology.hexes.length);
  cy /= Math.max(1, topology.hexes.length);

  while (remaining.size > 0) {
    // Boundary hexes of the remaining subgraph have fewer than 6 remaining neighbors
    const ring = [...remaining.values()].filter((h) => {
      const remNeighbors = h.neighborHexIds.filter((nid) => remaining.has(nid)).length;
      return remNeighbors < 6;
    });
    const layer = ring.length > 0 ? ring : [...remaining.values()];

    // Sort counter-clockwise starting from top (-PI/2) in screen coords (y down)
    layer.sort((a, b) => {
      const angA = Math.atan2(-(a.center.y - cy), a.center.x - cx);
      const angB = Math.atan2(-(b.center.y - cy), b.center.x - cx);
      const shiftA = (angA - Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
      const shiftB = (angB - Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
      return shiftA - shiftB;
    });

    for (const h of layer) {
      ordered.push(h.id);
      remaining.delete(h.id);
    }
  }

  return ordered;
}

/** FNV-1a 32-bit string hash -> deterministic uint32 seed */
export function hashSeedString(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Mulberry32 deterministic PRNG */
export function createRng(seed: string): () => number {
  let a = hashSeedString(seed);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createRandomSeed(mode: BoardMode): string {
  const prefixes =
    mode === '4p'
      ? ['AEGEAN', 'SANTOR', 'DELOS', 'CRETE', 'RHODES', 'NAXOS', 'MILOS', 'PAROS']
      : ['OLYMPIA', 'IONIAN', 'PELOPS', 'MYCENAE', 'CORINTH', 'THESSAL', 'CYCLAD'];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const num = Math.floor(1000 + Math.random() * 9000);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let tail = '';
  for (let i = 0; i < 4; i++) {
    tail += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${num}-${tail}`;
}

function shuffle<T>(arr: readonly T[], rng: () => number): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

function expandResourcePool(counts: Readonly<Record<ResourceType, number>>): ResourceType[] {
  const pool: ResourceType[] = [];
  (Object.keys(counts) as ResourceType[]).forEach((res) => {
    for (let i = 0; i < counts[res]; i++) {
      pool.push(res);
    }
  });
  return pool;
}

/**
 * Computes hard anti-clumping violation count for a resource assignment.
 * - For desert hexes: any adjacent desert pair is a violation.
 * - For resource hexes: any connected component of size > 2 is a violation
 *   (which simultaneously enforces max cluster size 2 AND zero same-resource triangles).
 */
export function countResourceClumpViolations(
  topology: BoardTopology,
  assignment: ReadonlyMap<string, ResourceType>,
): number {
  let violations = 0;

  // 1. Check same-resource adjacency degree (> 1 guarantees triangle or cluster >= 3)
  const visited = new Set<string>();
  for (const hex of topology.hexes) {
    const res = assignment.get(hex.id);
    if (!res) continue;

    if (res === 'desert') {
      for (const nId of hex.neighborHexIds) {
        if (nId > hex.id && assignment.get(nId) === 'desert') {
          violations += 3;
        }
      }
      continue;
    }

    if (visited.has(hex.id)) continue;
    const queue: string[] = [hex.id];
    visited.add(hex.id);
    const component: string[] = [hex.id];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      const curHex = topology.hexById.get(cur)!;
      for (const nId of curHex.neighborHexIds) {
        if (!visited.has(nId) && assignment.get(nId) === res) {
          visited.add(nId);
          queue.push(nId);
          component.push(nId);
        }
      }
    }

    if (component.length > 2) {
      violations += (component.length - 2) * 2;
    }
  }

  return violations;
}

/**
 * Assigns resources using deterministic min-conflicts repair so zero
 * triangles, max cluster size <= 2, and non-adjacent deserts hold 100% reliably.
 */
function placeResources(
  topology: BoardTopology,
  rng: () => number,
): Map<string, ResourceType> {
  const spec = MODE_SPEC[topology.mode];
  const basePool = expandResourcePool(spec.resources);
  const hexIds = topology.hexes.map((h) => h.id);

  for (let restart = 0; restart < 40; restart++) {
    const shuffled = shuffle(basePool, rng);
    const assignment = new Map<string, ResourceType>();
    hexIds.forEach((hid, idx) => assignment.set(hid, shuffled[idx]));

    let currentViolations = countResourceClumpViolations(topology, assignment);
    if (currentViolations === 0) return assignment;

    for (let step = 0; step < 300; step++) {
      // Find a hex currently participating in a violation
      const badHexIds: string[] = [];
      for (const hex of topology.hexes) {
        const res = assignment.get(hex.id)!;
        const sameNeighbors = hex.neighborHexIds.filter(
          (nId) => assignment.get(nId) === res,
        );
        if (res === 'desert' && sameNeighbors.length >= 1) {
          badHexIds.push(hex.id);
        } else if (res !== 'desert' && sameNeighbors.length >= 2) {
          badHexIds.push(hex.id);
        } else if (res !== 'desert' && sameNeighbors.length === 1) {
          const other = topology.hexById.get(sameNeighbors[0])!;
          const otherSame = other.neighborHexIds.filter(
            (nId) => assignment.get(nId) === res,
          );
          if (otherSame.length >= 2) {
            badHexIds.push(hex.id);
          }
        }
      }

      if (badHexIds.length === 0) return assignment;

      const pickA = badHexIds[Math.floor(rng() * badHexIds.length)];
      const resA = assignment.get(pickA)!;

      let bestSwap: string | null = null;
      let bestScore = currentViolations;
      const candidates = shuffle(hexIds, rng);

      for (const cand of candidates) {
        if (cand === pickA) continue;
        const resB = assignment.get(cand)!;
        if (resA === resB) continue;

        assignment.set(pickA, resB);
        assignment.set(cand, resA);
        const nextScore = countResourceClumpViolations(topology, assignment);
        if (nextScore === 0) {
          return assignment;
        }
        if (nextScore < bestScore) {
          bestScore = nextScore;
          bestSwap = cand;
        }
        assignment.set(pickA, resA);
        assignment.set(cand, resB);
      }

      if (bestSwap !== null) {
        const resB = assignment.get(bestSwap)!;
        assignment.set(pickA, resB);
        assignment.set(bestSwap, resA);
        currentViolations = bestScore;
      } else {
        // Random perturbation swap to escape local optimum
        const randB = hexIds[Math.floor(rng() * hexIds.length)];
        const resB = assignment.get(randB)!;
        assignment.set(pickA, resB);
        assignment.set(randB, resA);
        currentViolations = countResourceClumpViolations(topology, assignment);
      }
    }
  }

  // Fallback should never trigger given the search space, but guarantees determinism
  const fallback = new Map<string, ResourceType>();
  const shuffled = shuffle(basePool, rng);
  hexIds.forEach((hid, idx) => fallback.set(hid, shuffled[idx]));
  return fallback;
}

/**
 * Returns the set of land hex IDs directly touching a port's two coastal vertices.
 */
export function getPortTouchedHexIds(
  topology: BoardTopology,
  vertexIds: readonly [string, string],
): Set<string> {
  const touched = new Set<string>();
  for (const vid of vertexIds) {
    const v = topology.vertexById.get(vid);
    if (!v) continue;
    for (const hid of v.adjacentHexIds) {
      touched.add(hid);
    }
  }
  return touched;
}

/**
 * Computes which resource types are forbidden from having a 6 or 8 on each hex
 * because of a 2:1 resource port touching that hex's coastal vertices.
 */
function buildForbiddenRedMap(
  topology: BoardTopology,
  portAssignments: readonly PortType[],
): Map<string, Set<ResourceType>> {
  const map = new Map<string, Set<ResourceType>>();
  for (const hex of topology.hexes) {
    map.set(hex.id, new Set());
  }
  topology.portSlots.forEach((slot, idx) => {
    const portType = portAssignments[idx];
    if (portType === 'generic') return;
    const touched = getPortTouchedHexIds(topology, slot.vertexIds);
    for (const hid of touched) {
      map.get(hid)!.add(portType);
    }
  });
  return map;
}

function isRed(token: number | null): boolean {
  return token === 6 || token === 8;
}

function maxVertexPipsForTokens(
  topology: BoardTopology,
  tokenByHex: ReadonlyMap<string, number | null>,
): number {
  let maxPips = 0;
  for (const v of topology.vertices) {
    let sum = 0;
    for (const hid of v.adjacentHexIds) {
      sum += getTokenPips(tokenByHex.get(hid) ?? null);
    }
    if (sum > maxPips) maxPips = sum;
  }
  return maxPips;
}

function countTokenViolations(
  topology: BoardTopology,
  resources: ReadonlyMap<string, ResourceType>,
  tokenByHex: ReadonlyMap<string, number | null>,
  forbiddenRed: ReadonlyMap<string, Set<ResourceType>>,
): number {
  let violations = 0;

  for (const hex of topology.hexes) {
    const t = tokenByHex.get(hex.id) ?? null;
    if (t === null) continue;
    const res = resources.get(hex.id)!;

    if (isRed(t)) {
      if (forbiddenRed.get(hex.id)?.has(res)) {
        violations += 10;
      }
      for (const nId of hex.neighborHexIds) {
        if (nId > hex.id && isRed(tokenByHex.get(nId) ?? null)) {
          violations += 10;
        }
      }
    }

    if (t === 2) {
      for (const nId of hex.neighborHexIds) {
        if ((tokenByHex.get(nId) ?? null) === 12) {
          violations += 6;
        }
      }
    }
  }

  for (const v of topology.vertices) {
    let sum = 0;
    for (const hid of v.adjacentHexIds) {
      sum += getTokenPips(tokenByHex.get(hid) ?? null);
    }
    if (sum > 13) {
      violations += (sum - 13) * 8;
    }
  }

  return violations;
}

/**
 * Deterministic constrained token placer:
 *  1) Backtracks red tokens (6, 8) onto non-adjacent, port-safe non-desert hexes.
 *  2) Places 2s and 12s with zero 2-12 adjacency.
 *  3) Places remaining tokens and repairs any vertex > 13 pips.
 */
function placeTokens(
  topology: BoardTopology,
  resources: ReadonlyMap<string, ResourceType>,
  portAssignments: readonly PortType[],
  rng: () => number,
): Map<string, number | null> | null {
  const spec = MODE_SPEC[topology.mode];
  const forbiddenRed = buildForbiddenRedMap(topology, portAssignments);

  const landHexIds = topology.hexes
    .filter((h) => resources.get(h.id) !== 'desert')
    .map((h) => h.id);
  const desertHexIds = topology.hexes
    .filter((h) => resources.get(h.id) === 'desert')
    .map((h) => h.id);

  const redTokens = shuffle(
    spec.tokens.filter((t) => t === 6 || t === 8),
    rng,
  );
  const extremeTokens = shuffle(
    spec.tokens.filter((t) => t === 2 || t === 12),
    rng,
  );
  const midTokens = shuffle(
    spec.tokens.filter((t) => t !== 6 && t !== 8 && t !== 2 && t !== 12),
    rng,
  );

  // Eligible hexes for red tokens (not touching a matching 2:1 port)
  const redCandidates = shuffle(
    landHexIds.filter((hid) => !forbiddenRed.get(hid)!.has(resources.get(hid)!)),
    rng,
  );

  if (redCandidates.length < redTokens.length) return null;

  // Build restricted adjacency among redCandidates for fast independent-set search
  const redAdj = new Map<string, Set<string>>();
  const redCandSet = new Set(redCandidates);
  for (const hid of redCandidates) {
    const hex = topology.hexById.get(hid)!;
    redAdj.set(
      hid,
      new Set(hex.neighborHexIds.filter((nId) => redCandSet.has(nId))),
    );
  }

  // First try fast randomized greedy independent-set attempts (prefers lower degree)
  let chosenRed: string[] | null = null;
  for (let g = 0; g < 18; g++) {
    const pool = [...redCandidates];
    const picked: string[] = [];
    const blocked = new Set<string>();
    while (picked.length < redTokens.length) {
      const avail = pool.filter((hid) => !blocked.has(hid));
      if (avail.length < redTokens.length - picked.length) break;
      // Pick randomly among the lowest-degree available candidates
      avail.sort((a, b) => {
        const da = [...redAdj.get(a)!].filter((n) => !blocked.has(n)).length;
        const db = [...redAdj.get(b)!].filter((n) => !blocked.has(n)).length;
        return da - db;
      });
      const sliceLen = Math.min(avail.length, 4);
      const next = avail[Math.floor(rng() * sliceLen)];
      picked.push(next);
      blocked.add(next);
      for (const n of redAdj.get(next)!) blocked.add(n);
    }
    if (picked.length === redTokens.length) {
      chosenRed = picked;
      break;
    }
  }

  // Fallback to exact MRV backtracking if greedy attempts missed
  if (!chosenRed) {
    const picked: string[] = [];
    const blockedCount = new Map<string, number>();
    let steps = 0;

    function backtrackRed(need: number): boolean {
      if (need === 0) return true;
      if (++steps > 25000) return false;

      const avail = redCandidates.filter((hid) => (blockedCount.get(hid) ?? 0) === 0);
      if (avail.length < need) return false;

      // Sort by fewest free neighbors (MRV) for rapid pruning
      avail.sort((a, b) => {
        const da = [...redAdj.get(a)!].filter(
          (n) => (blockedCount.get(n) ?? 0) === 0,
        ).length;
        const db = [...redAdj.get(b)!].filter(
          (n) => (blockedCount.get(n) ?? 0) === 0,
        ).length;
        return da - db;
      });

      for (let i = 0; i < avail.length; i++) {
        const hid = avail[i];
        picked.push(hid);
        blockedCount.set(hid, (blockedCount.get(hid) ?? 0) + 1);
        for (const n of redAdj.get(hid)!) {
          blockedCount.set(n, (blockedCount.get(n) ?? 0) + 1);
        }
        if (backtrackRed(need - 1)) return true;
        picked.pop();
        blockedCount.set(hid, (blockedCount.get(hid) ?? 1) - 1);
        for (const n of redAdj.get(hid)!) {
          blockedCount.set(n, (blockedCount.get(n) ?? 1) - 1);
        }
        // Permanently exclude hid for sibling branches by bumping block count
        blockedCount.set(hid, (blockedCount.get(hid) ?? 0) + 1);
      }
      for (const hid of avail) {
        blockedCount.set(hid, (blockedCount.get(hid) ?? 1) - 1);
      }
      return false;
    }

    if (!backtrackRed(redTokens.length)) return null;
    chosenRed = picked;
  }

  const chosenRedSet = new Set(chosenRed);
  const tokenByHex = new Map<string, number | null>();
  for (const did of desertHexIds) tokenByHex.set(did, null);
  chosenRed.forEach((hid, idx) => tokenByHex.set(hid, redTokens[idx]));

  // Place 2s and 12s on remaining land hexes with zero 2-12 adjacency (backtracking)
  const remaining = shuffle(
    landHexIds.filter((hid) => !chosenRedSet.has(hid)),
    rng,
  );
  const usedExt = new Set<string>();
  let extSteps = 0;

  function placeExtremes(idx: number): boolean {
    if (idx === extremeTokens.length) return true;
    if (++extSteps > 4000) return false;
    const ext = extremeTokens[idx];
    const opposite = ext === 2 ? 12 : 2;
    for (const hid of remaining) {
      if (usedExt.has(hid)) continue;
      const hex = topology.hexById.get(hid)!;
      if (hex.neighborHexIds.some((nId) => tokenByHex.get(nId) === opposite)) {
        continue;
      }
      tokenByHex.set(hid, ext);
      usedExt.add(hid);
      if (placeExtremes(idx + 1)) return true;
      tokenByHex.delete(hid);
      usedExt.delete(hid);
    }
    return false;
  }

  if (!placeExtremes(0)) return null;

  const midHexIds = remaining.filter((hid) => !usedExt.has(hid));
  midHexIds.forEach((hid, idx) => tokenByHex.set(hid, midTokens[idx]));

  if (countTokenViolations(topology, resources, tokenByHex, forbiddenRed) === 0) {
    return tokenByHex;
  }

  // Repair vertex pips if any vertex ever exceeded 13
  const repairable = [...midHexIds];
  for (let i = 0; i < 60; i++) {
    const a = repairable[Math.floor(rng() * repairable.length)];
    const b = repairable[Math.floor(rng() * repairable.length)];
    if (a === b) continue;
    const ta = tokenByHex.get(a)!;
    const tb = tokenByHex.get(b)!;
    const before = countTokenViolations(topology, resources, tokenByHex, forbiddenRed);
    tokenByHex.set(a, tb);
    tokenByHex.set(b, ta);
    const after = countTokenViolations(topology, resources, tokenByHex, forbiddenRed);
    if (after === 0) return tokenByHex;
    if (after > before) {
      tokenByHex.set(a, ta);
      tokenByHex.set(b, tb);
    }
  }

  return maxVertexPipsForTokens(topology, tokenByHex) <= 13 ? tokenByHex : null;
}

/**
 * Generates a fully validated, tournament-balanced BoardState deterministically
 * from `(mode, seed)`.
 */
export function generateBalancedBoard(
  mode: BoardMode,
  rawSeed?: string,
  layoutMode: MapLayoutMode = 'pro-balanced',
): BoardState {
  const startTime = performance.now();
  const seed =
    rawSeed && rawSeed.trim().length > 0
      ? rawSeed.trim().slice(0, 64)
      : createRandomSeed(mode);
  const topology = buildBoardTopology(mode);
  const spec = MODE_SPEC[mode];
  const rng = createRng(`${mode}::${layoutMode}::${seed}`);

  let attemptsUsed = 0;
  let finalResources: Map<string, ResourceType> | null = null;
  let finalTokens: Map<string, number | null> | null = null;
  let finalPortTypes: PortType[] | null = null;

  if (layoutMode === 'official-spiral') {
    attemptsUsed = 1;
    const pool = shuffle(expandResourcePool(spec.resources), rng);
    const spiralOrder = buildOfficialSpiralHexOrder(topology);
    const resMap = new Map<string, ResourceType>();
    const tokMap = new Map<string, number | null>();
    spiralOrder.forEach((hid, idx) => {
      resMap.set(hid, pool[idx]);
    });
    const seq = mode === '4p' ? OFFICIAL_SPIRAL_TOKENS_4P : OFFICIAL_SPIRAL_TOKENS_6P;
    let tokenIdx = 0;
    for (const hid of spiralOrder) {
      if (resMap.get(hid) === 'desert') {
        tokMap.set(hid, null);
      } else {
        tokMap.set(hid, seq[tokenIdx++] ?? null);
      }
    }
    finalResources = resMap;
    finalTokens = tokMap;
    finalPortTypes = shuffle(spec.ports, rng);
  } else {
    const proRng = createRng(`${mode}::${seed}`);
    outer: for (let resAttempt = 1; resAttempt <= 60; resAttempt++) {
      const resources = placeResources(topology, proRng);
      if (countResourceClumpViolations(topology, resources) > 0) continue;

      for (let portAttempt = 0; portAttempt < 8; portAttempt++) {
        attemptsUsed += 1;
        const portTypes = shuffle(spec.ports, proRng);
        const tokens = placeTokens(topology, resources, portTypes, proRng);
        if (!tokens) continue;

        const forbiddenRed = buildForbiddenRedMap(topology, portTypes);
        if (countTokenViolations(topology, resources, tokens, forbiddenRed) > 0) {
          continue;
        }

        finalResources = resources;
        finalTokens = tokens;
        finalPortTypes = portTypes;
        break outer;
      }
    }
  }

  if (!finalResources || !finalTokens || !finalPortTypes) {
    throw new Error(
      `Failed to generate ${layoutMode} ${mode} board for seed "${seed}" within attempt budget.`,
    );
  }

  // Build Hex array with deterministic staggered animation delay
  const resourceCounts: Record<ResourceType, number> = {
    wood: 0,
    sheep: 0,
    wheat: 0,
    brick: 0,
    ore: 0,
    desert: 0,
  };
  const tokenCounts: Record<string, number> = {};

  const hexes: Hex[] = topology.hexes.map((entry, idx) => {
    const resource = finalResources!.get(entry.id)!;
    const numberToken = finalTokens!.get(entry.id) ?? null;
    const pips = getTokenPips(numberToken);
    resourceCounts[resource] += 1;
    if (numberToken !== null) {
      const k = String(numberToken);
      tokenCounts[k] = (tokenCounts[k] ?? 0) + 1;
    }
    // Deterministic spread 0..5.7s so neighboring hexes never pulse in sync
    const animDelaySec = Math.round(((idx * 1.37) % 6) * 100) / 100;
    return {
      ...entry,
      resource,
      numberToken,
      pips,
      animDelaySec,
    };
  });

  // Build Port array
  const portCounts: Record<PortType, number> = {
    generic: 0,
    wood: 0,
    sheep: 0,
    wheat: 0,
    brick: 0,
    ore: 0,
  };
  const ports: Port[] = topology.portSlots.map((slot, idx) => {
    const type = finalPortTypes![idx];
    portCounts[type] += 1;
    return {
      ...slot,
      type,
      ratio: type === 'generic' ? 3 : 2,
      label: formatPortLabel(type),
      animDelaySec: Math.round(((idx * 0.71) % 4.2) * 100) / 100,
    };
  });

  // Build Vertex array with computed totalPips
  const hexPipsById = new Map(hexes.map((h) => [h.id, h.pips]));
  let maxVertexPips = 0;
  const vertices: Vertex[] = topology.vertices.map((v) => {
    const totalPips = v.adjacentHexIds.reduce(
      (sum, hid) => sum + (hexPipsById.get(hid) ?? 0),
      0,
    );
    if (totalPips > maxVertexPips) maxVertexPips = totalPips;
    return {
      ...v,
      totalPips,
    };
  });

  const topPipVertexIds = vertices
    .filter((v) => v.totalPips === maxVertexPips)
    .map((v) => v.id);

  // Deterministically initialize Robber on a Desert hex
  const desertHexIds = hexes
    .filter((h) => h.resource === 'desert')
    .map((h) => h.id)
    .sort();
  const robberHexId =
    desertHexIds[Math.floor(rng() * desertHexIds.length)] ?? hexes[0].id;

  const portVertexSet = new Set<string>();
  for (const p of ports) {
    portVertexSet.add(p.vertexIds[0]);
    portVertexSet.add(p.vertexIds[1]);
  }

  const generationTimeMs =
    Math.round((performance.now() - startTime) * 100) / 100;

  const stats: BoardStats = {
    hexCount: hexes.length,
    vertexCount: vertices.length,
    edgeCount: topology.edges.length,
    coastalEdgeCount: topology.coastalEdgeIds.length,
    portCount: ports.length,
    distinctPortVertexCount: portVertexSet.size,
    maxVertexPips,
    topPipValue: maxVertexPips,
    topPipVertexIds,
    resourceCounts,
    tokenCounts,
    portCounts,
    hexSize: HEX_SIZE,
    attemptsUsed,
    generationTimeMs,
  };

  return {
    mode,
    seed,
    engineVersion: ENGINE_VERSION,
    layoutMode,
    robberHexId,
    hexes,
    vertices,
    edges: topology.edges,
    ports,
    bounds: topology.bounds,
    stats,
  };
}
