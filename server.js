// server.ts
import "dotenv/config";
import express from "express";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

// server/engine/boardGraph.ts
var ENGINE_VERSION = "1.0.0-m1";
var HEX_SIZE = 62;
var SQRT3 = Math.sqrt(3);
var STANDARD_4P_RESOURCES = {
  wood: 4,
  sheep: 4,
  wheat: 4,
  brick: 3,
  ore: 3,
  desert: 1
};
var EXTENSION_6P_RESOURCES = {
  wood: 6,
  sheep: 6,
  wheat: 6,
  brick: 5,
  ore: 5,
  desert: 2
};
var STANDARD_4P_TOKENS = [
  2,
  3,
  3,
  4,
  4,
  5,
  5,
  6,
  6,
  8,
  8,
  9,
  9,
  10,
  10,
  11,
  11,
  12
];
var EXTENSION_6P_TOKENS = [
  2,
  2,
  3,
  3,
  3,
  4,
  4,
  4,
  5,
  5,
  5,
  6,
  6,
  6,
  8,
  8,
  8,
  9,
  9,
  9,
  10,
  10,
  10,
  11,
  11,
  11,
  12,
  12
];
var STANDARD_4P_PORTS = [
  "generic",
  "generic",
  "generic",
  "generic",
  "wood",
  "brick",
  "sheep",
  "wheat",
  "ore"
];
var EXTENSION_6P_PORTS = [
  "generic",
  "generic",
  "generic",
  "generic",
  "generic",
  "sheep",
  "sheep",
  "wood",
  "brick",
  "wheat",
  "ore"
];
var PORT_CYCLE_INDICES_4P = [
  0,
  3,
  7,
  10,
  13,
  17,
  20,
  23,
  27
];
var PORT_CYCLE_INDICES_6P = [
  0,
  3,
  7,
  10,
  14,
  17,
  21,
  24,
  28,
  31,
  35
];
var CORNER_OFFSETS = [
  { lx: 0, ly: -2 },
  // N
  { lx: 1, ly: -1 },
  // NE
  { lx: 1, ly: 1 },
  // SE
  { lx: 0, ly: 2 },
  // S
  { lx: -1, ly: 1 },
  // SW
  { lx: -1, ly: -1 }
  // NW
];
var NEIGHBOR_DELTAS = [
  { q: 1, r: -1 },
  // NE (edge 0: N->NE)
  { q: 1, r: 0 },
  // E  (edge 1: NE->SE)
  { q: 0, r: 1 },
  // SE (edge 2: SE->S)
  { q: -1, r: 1 },
  // SW (edge 3: S->SW)
  { q: -1, r: 0 },
  // W  (edge 4: SW->NW)
  { q: 0, r: -1 }
  // NW (edge 5: NW->N)
];
var MODE_SPEC = {
  "4p": {
    hexCount: 19,
    vertexCount: 54,
    edgeCount: 72,
    coastalEdgeCount: 30,
    portCount: 9,
    distinctPortVertexCount: 18,
    resources: STANDARD_4P_RESOURCES,
    tokens: STANDARD_4P_TOKENS,
    ports: STANDARD_4P_PORTS,
    portCycleIndices: PORT_CYCLE_INDICES_4P
  },
  "6p": {
    hexCount: 30,
    vertexCount: 80,
    edgeCount: 109,
    coastalEdgeCount: 38,
    portCount: 11,
    distinctPortVertexCount: 22,
    resources: EXTENSION_6P_RESOURCES,
    tokens: EXTENSION_6P_TOKENS,
    ports: EXTENSION_6P_PORTS,
    portCycleIndices: PORT_CYCLE_INDICES_6P
  }
};
function getTokenPips(token) {
  if (token === null) return 0;
  return 6 - Math.abs(7 - token);
}
function formatPortLabel(type) {
  if (type === "generic") return "3:1 Any Port";
  const name = type.charAt(0).toUpperCase() + type.slice(1);
  return `2:1 ${name} Port`;
}
function generateAxialCoords(mode) {
  const coords = [];
  if (mode === "4p") {
    for (let r = -2; r <= 2; r++) {
      const qMin = Math.max(-2, -r - 2);
      const qMax = Math.min(2, -r + 2);
      for (let q = qMin; q <= qMax; q++) {
        coords.push({ q, r });
      }
    }
  } else {
    for (let r = -3; r <= 3; r++) {
      const qMin = Math.max(-3, -r - 3);
      const qMax = Math.min(2, -r + 2);
      for (let q = qMin; q <= qMax; q++) {
        coords.push({ q, r });
      }
    }
  }
  return coords;
}
function latticeToRawPoint(lx, ly) {
  return {
    x: lx * (HEX_SIZE * SQRT3 / 2),
    y: ly * (HEX_SIZE / 2)
  };
}
function round2(n) {
  return Math.round(n * 100) / 100;
}
function orderCoastalCycle(coastalEdges, vertexPositions) {
  if (coastalEdges.length === 0) return [];
  const edgeById = /* @__PURE__ */ new Map();
  const adjacency = /* @__PURE__ */ new Map();
  for (const e of coastalEdges) {
    edgeById.set(e.id, e);
    if (!adjacency.has(e.v1)) adjacency.set(e.v1, []);
    if (!adjacency.has(e.v2)) adjacency.set(e.v2, []);
    adjacency.get(e.v1).push(e);
    adjacency.get(e.v2).push(e);
  }
  const startEdge = [...coastalEdges].sort((a, b) => {
    const a1 = vertexPositions.get(a.v1);
    const a2 = vertexPositions.get(a.v2);
    const b1 = vertexPositions.get(b.v1);
    const b2 = vertexPositions.get(b.v2);
    const ay = (a1.y + a2.y) / 2;
    const by = (b1.y + b2.y) / 2;
    if (Math.abs(ay - by) > 1e-6) return ay - by;
    return (a1.x + a2.x) / 2 - (b1.x + b2.x) / 2;
  })[0];
  const p1 = vertexPositions.get(startEdge.v1);
  const p2 = vertexPositions.get(startEdge.v2);
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  let currentVertexId = mx * dy - my * dx > 0 ? startEdge.v2 : startEdge.v1;
  const ordered = [startEdge];
  const visited = /* @__PURE__ */ new Set([startEdge.id]);
  while (ordered.length < coastalEdges.length) {
    const incident = adjacency.get(currentVertexId) ?? [];
    const next = incident.find((e) => !visited.has(e.id));
    if (!next) break;
    visited.add(next.id);
    ordered.push(next);
    currentVertexId = next.v1 === currentVertexId ? next.v2 : next.v1;
  }
  return ordered;
}
var topologyCache = /* @__PURE__ */ new Map();
function buildBoardTopology(mode) {
  const cached = topologyCache.get(mode);
  if (cached) return cached;
  const coords = generateAxialCoords(mode);
  const coordKey = (q, r) => `${q},${r}`;
  const coordSet = new Set(coords.map((c) => coordKey(c.q, c.r)));
  const sortedCoords = [...coords].sort(
    (a, b) => a.r !== b.r ? a.r - b.r : a.q - b.q
  );
  const hexIdByCoord = /* @__PURE__ */ new Map();
  sortedCoords.forEach((c, idx) => {
    hexIdByCoord.set(coordKey(c.q, c.r), `h${String(idx).padStart(2, "0")}`);
  });
  const allRawPoints = [];
  for (const c of sortedCoords) {
    const cx = 2 * c.q + c.r;
    const cy = 3 * c.r;
    for (const off of CORNER_OFFSETS) {
      allRawPoints.push(latticeToRawPoint(cx + off.lx, cy + off.ly));
    }
  }
  const rawMinX = Math.min(...allRawPoints.map((p) => p.x));
  const rawMaxX = Math.max(...allRawPoints.map((p) => p.x));
  const rawMinY = Math.min(...allRawPoints.map((p) => p.y));
  const rawMaxY = Math.max(...allRawPoints.map((p) => p.y));
  const centerOffsetX = (rawMinX + rawMaxX) / 2;
  const centerOffsetY = (rawMinY + rawMaxY) / 2;
  const toCenteredPoint = (lx, ly) => {
    const raw = latticeToRawPoint(lx, ly);
    return {
      x: round2(raw.x - centerOffsetX),
      y: round2(raw.y - centerOffsetY)
    };
  };
  const latticeKey = (lx, ly) => `${lx},${ly}`;
  const uniqueLatticeMap = /* @__PURE__ */ new Map();
  for (const c of sortedCoords) {
    const cx = 2 * c.q + c.r;
    const cy = 3 * c.r;
    for (const off of CORNER_OFFSETS) {
      const lx = cx + off.lx;
      const ly = cy + off.ly;
      const key = latticeKey(lx, ly);
      if (!uniqueLatticeMap.has(key)) {
        uniqueLatticeMap.set(key, { lx, ly });
      }
    }
  }
  const sortedLattices = [...uniqueLatticeMap.entries()].sort(
    (a, b) => a[1].ly !== b[1].ly ? a[1].ly - b[1].ly : a[1].lx - b[1].lx
  );
  const vertexIdByLattice = /* @__PURE__ */ new Map();
  const vertexPositions = /* @__PURE__ */ new Map();
  const vertexLatticeById = /* @__PURE__ */ new Map();
  sortedLattices.forEach(([key, lat], idx) => {
    const vid = `v${String(idx).padStart(2, "0")}`;
    vertexIdByLattice.set(key, vid);
    vertexPositions.set(vid, toCenteredPoint(lat.lx, lat.ly));
    vertexLatticeById.set(vid, lat);
  });
  const vertexAdjHexes = /* @__PURE__ */ new Map();
  const vertexAdjVertices = /* @__PURE__ */ new Map();
  const vertexAdjEdges = /* @__PURE__ */ new Map();
  const edgeMap = /* @__PURE__ */ new Map();
  for (const vid of vertexPositions.keys()) {
    vertexAdjHexes.set(vid, /* @__PURE__ */ new Set());
    vertexAdjVertices.set(vid, /* @__PURE__ */ new Set());
    vertexAdjEdges.set(vid, /* @__PURE__ */ new Set());
  }
  const hexes = sortedCoords.map((c) => {
    const id = hexIdByCoord.get(coordKey(c.q, c.r));
    const cx = 2 * c.q + c.r;
    const cy = 3 * c.r;
    const center = toCenteredPoint(cx, cy);
    const vIds = CORNER_OFFSETS.map(
      (off) => vertexIdByLattice.get(latticeKey(cx + off.lx, cy + off.ly))
    );
    const eIds = [];
    for (let i = 0; i < 6; i++) {
      const a = vIds[i];
      const b = vIds[(i + 1) % 6];
      const [v1, v2] = a < b ? [a, b] : [b, a];
      const eid = `e_${v1}_${v2}`;
      eIds.push(eid);
      vertexAdjHexes.get(a).add(id);
      vertexAdjVertices.get(a).add(b);
      vertexAdjVertices.get(b).add(a);
      vertexAdjEdges.get(a).add(eid);
      vertexAdjEdges.get(b).add(eid);
      if (!edgeMap.has(eid)) {
        edgeMap.set(eid, { id: eid, v1, v2, adjacentHexIds: [id] });
      } else {
        const existing = edgeMap.get(eid);
        if (!existing.adjacentHexIds.includes(id)) {
          existing.adjacentHexIds.push(id);
        }
      }
    }
    const neighborHexIds = [];
    for (const d of NEIGHBOR_DELTAS) {
      const nk = coordKey(c.q + d.q, c.r + d.r);
      if (coordSet.has(nk)) {
        neighborHexIds.push(hexIdByCoord.get(nk));
      }
    }
    neighborHexIds.sort();
    return {
      id,
      q: c.q,
      r: c.r,
      center,
      vertexIds: vIds,
      edgeIds: eIds,
      neighborHexIds
    };
  });
  const hexById = new Map(
    hexes.map((h) => [h.id, h])
  );
  const edges = [...edgeMap.values()].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).map((e) => ({
    id: e.id,
    v1: e.v1,
    v2: e.v2,
    adjacentHexIds: [...e.adjacentHexIds].sort(),
    isCoastal: e.adjacentHexIds.length === 1,
    portId: null,
    ownerId: null,
    hasRoad: false
  }));
  const coastalEdges = orderCoastalCycle(
    edges.filter((e) => e.isCoastal),
    vertexPositions
  );
  const coastalEdgeIds = coastalEdges.map((e) => e.id);
  const spec = MODE_SPEC[mode];
  const portDockDistance = HEX_SIZE * 0.92;
  const portSlots = spec.portCycleIndices.map((cycleIdx, pIdx) => {
    const edge = coastalEdges[cycleIdx];
    const coastalHexId = edge.adjacentHexIds[0];
    const hexCenter = hexById.get(coastalHexId).center;
    const p1 = vertexPositions.get(edge.v1);
    const p2 = vertexPositions.get(edge.v2);
    const midpoint = {
      x: round2((p1.x + p2.x) / 2),
      y: round2((p1.y + p2.y) / 2)
    };
    const rawDx = midpoint.x - hexCenter.x;
    const rawDy = midpoint.y - hexCenter.y;
    const len = Math.hypot(rawDx, rawDy) || 1;
    const outwardNormal = {
      x: round2(rawDx / len),
      y: round2(rawDy / len)
    };
    const dockPosition = {
      x: round2(midpoint.x + outwardNormal.x * portDockDistance),
      y: round2(midpoint.y + outwardNormal.y * portDockDistance)
    };
    return {
      id: `p${String(pIdx).padStart(2, "0")}`,
      edgeId: edge.id,
      vertexIds: [edge.v1, edge.v2],
      coastalHexId,
      outwardNormal,
      midpoint,
      dockPosition
    };
  });
  const portByEdgeId = /* @__PURE__ */ new Map();
  const portByVertexId = /* @__PURE__ */ new Map();
  for (const slot of portSlots) {
    portByEdgeId.set(slot.edgeId, slot.id);
    portByVertexId.set(slot.vertexIds[0], slot.id);
    portByVertexId.set(slot.vertexIds[1], slot.id);
  }
  const annotatedEdges = edges.map((e) => ({
    ...e,
    portId: portByEdgeId.get(e.id) ?? null
  }));
  const coastalVertexSet = /* @__PURE__ */ new Set();
  for (const e of coastalEdges) {
    coastalVertexSet.add(e.v1);
    coastalVertexSet.add(e.v2);
  }
  const vertices = [...vertexPositions.entries()].sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(([vid, position]) => ({
    id: vid,
    lattice: vertexLatticeById.get(vid),
    position,
    adjacentHexIds: [...vertexAdjHexes.get(vid)].sort(),
    adjacentVertexIds: [...vertexAdjVertices.get(vid)].sort(),
    edgeIds: [...vertexAdjEdges.get(vid)].sort(),
    isCoastal: coastalVertexSet.has(vid),
    portId: portByVertexId.get(vid) ?? null,
    totalPips: 0,
    ownerId: null,
    building: "none"
  }));
  const vertexById = new Map(vertices.map((v) => [v.id, v]));
  const edgeById = new Map(annotatedEdges.map((e) => [e.id, e]));
  const padX = HEX_SIZE * 1.95;
  const padY = HEX_SIZE * 1.85;
  const minX = Math.floor(Math.min(...vertices.map((v) => v.position.x)) - padX);
  const maxX = Math.ceil(Math.max(...vertices.map((v) => v.position.x)) + padX);
  const minY = Math.floor(Math.min(...vertices.map((v) => v.position.y)) - padY);
  const maxY = Math.ceil(Math.max(...vertices.map((v) => v.position.y)) + padY);
  const topology = {
    mode,
    hexes,
    vertices,
    edges: annotatedEdges,
    portSlots,
    coastalEdgeIds,
    bounds: {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      height: maxY - minY
    },
    hexById,
    vertexById,
    edgeById
  };
  topologyCache.set(mode, topology);
  return topology;
}

// server/engine/mapGen.ts
function hashSeedString(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function createRng(seed) {
  let a = hashSeedString(seed);
  return () => {
    a |= 0;
    a = a + 1831565813 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function createRandomSeed(mode) {
  const prefixes = mode === "4p" ? ["AEGEAN", "SANTOR", "DELOS", "CRETE", "RHODES", "NAXOS", "MILOS", "PAROS"] : ["OLYMPIA", "IONIAN", "PELOPS", "MYCENAE", "CORINTH", "THESSAL", "CYCLAD"];
  const prefix = prefixes[Math.floor(Math.random() * prefixes.length)];
  const num = Math.floor(1e3 + Math.random() * 9e3);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let tail = "";
  for (let i = 0; i < 4; i++) {
    tail += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${num}-${tail}`;
}
function shuffle(arr, rng) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}
function expandResourcePool(counts) {
  const pool = [];
  Object.keys(counts).forEach((res) => {
    for (let i = 0; i < counts[res]; i++) {
      pool.push(res);
    }
  });
  return pool;
}
function countResourceClumpViolations(topology, assignment) {
  let violations = 0;
  const visited = /* @__PURE__ */ new Set();
  for (const hex of topology.hexes) {
    const res = assignment.get(hex.id);
    if (!res) continue;
    if (res === "desert") {
      for (const nId of hex.neighborHexIds) {
        if (nId > hex.id && assignment.get(nId) === "desert") {
          violations += 3;
        }
      }
      continue;
    }
    if (visited.has(hex.id)) continue;
    const queue = [hex.id];
    visited.add(hex.id);
    const component = [hex.id];
    while (queue.length > 0) {
      const cur = queue.shift();
      const curHex = topology.hexById.get(cur);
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
function placeResources(topology, rng) {
  const spec = MODE_SPEC[topology.mode];
  const basePool = expandResourcePool(spec.resources);
  const hexIds = topology.hexes.map((h) => h.id);
  for (let restart = 0; restart < 40; restart++) {
    const shuffled2 = shuffle(basePool, rng);
    const assignment = /* @__PURE__ */ new Map();
    hexIds.forEach((hid, idx) => assignment.set(hid, shuffled2[idx]));
    let currentViolations = countResourceClumpViolations(topology, assignment);
    if (currentViolations === 0) return assignment;
    for (let step = 0; step < 300; step++) {
      const badHexIds = [];
      for (const hex of topology.hexes) {
        const res = assignment.get(hex.id);
        const sameNeighbors = hex.neighborHexIds.filter(
          (nId) => assignment.get(nId) === res
        );
        if (res === "desert" && sameNeighbors.length >= 1) {
          badHexIds.push(hex.id);
        } else if (res !== "desert" && sameNeighbors.length >= 2) {
          badHexIds.push(hex.id);
        } else if (res !== "desert" && sameNeighbors.length === 1) {
          const other = topology.hexById.get(sameNeighbors[0]);
          const otherSame = other.neighborHexIds.filter(
            (nId) => assignment.get(nId) === res
          );
          if (otherSame.length >= 2) {
            badHexIds.push(hex.id);
          }
        }
      }
      if (badHexIds.length === 0) return assignment;
      const pickA = badHexIds[Math.floor(rng() * badHexIds.length)];
      const resA = assignment.get(pickA);
      let bestSwap = null;
      let bestScore = currentViolations;
      const candidates = shuffle(hexIds, rng);
      for (const cand of candidates) {
        if (cand === pickA) continue;
        const resB = assignment.get(cand);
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
        const resB = assignment.get(bestSwap);
        assignment.set(pickA, resB);
        assignment.set(bestSwap, resA);
        currentViolations = bestScore;
      } else {
        const randB = hexIds[Math.floor(rng() * hexIds.length)];
        const resB = assignment.get(randB);
        assignment.set(pickA, resB);
        assignment.set(randB, resA);
        currentViolations = countResourceClumpViolations(topology, assignment);
      }
    }
  }
  const fallback = /* @__PURE__ */ new Map();
  const shuffled = shuffle(basePool, rng);
  hexIds.forEach((hid, idx) => fallback.set(hid, shuffled[idx]));
  return fallback;
}
function getPortTouchedHexIds(topology, vertexIds) {
  const touched = /* @__PURE__ */ new Set();
  for (const vid of vertexIds) {
    const v = topology.vertexById.get(vid);
    if (!v) continue;
    for (const hid of v.adjacentHexIds) {
      touched.add(hid);
    }
  }
  return touched;
}
function buildForbiddenRedMap(topology, portAssignments) {
  const map = /* @__PURE__ */ new Map();
  for (const hex of topology.hexes) {
    map.set(hex.id, /* @__PURE__ */ new Set());
  }
  topology.portSlots.forEach((slot, idx) => {
    const portType = portAssignments[idx];
    if (portType === "generic") return;
    const touched = getPortTouchedHexIds(topology, slot.vertexIds);
    for (const hid of touched) {
      map.get(hid).add(portType);
    }
  });
  return map;
}
function isRed(token) {
  return token === 6 || token === 8;
}
function maxVertexPipsForTokens(topology, tokenByHex) {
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
function countTokenViolations(topology, resources, tokenByHex, forbiddenRed) {
  let violations = 0;
  for (const hex of topology.hexes) {
    const t = tokenByHex.get(hex.id) ?? null;
    if (t === null) continue;
    const res = resources.get(hex.id);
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
function placeTokens(topology, resources, portAssignments, rng) {
  const spec = MODE_SPEC[topology.mode];
  const forbiddenRed = buildForbiddenRedMap(topology, portAssignments);
  const landHexIds = topology.hexes.filter((h) => resources.get(h.id) !== "desert").map((h) => h.id);
  const desertHexIds = topology.hexes.filter((h) => resources.get(h.id) === "desert").map((h) => h.id);
  const redTokens = shuffle(
    spec.tokens.filter((t) => t === 6 || t === 8),
    rng
  );
  const extremeTokens = shuffle(
    spec.tokens.filter((t) => t === 2 || t === 12),
    rng
  );
  const midTokens = shuffle(
    spec.tokens.filter((t) => t !== 6 && t !== 8 && t !== 2 && t !== 12),
    rng
  );
  const redCandidates = shuffle(
    landHexIds.filter((hid) => !forbiddenRed.get(hid).has(resources.get(hid))),
    rng
  );
  if (redCandidates.length < redTokens.length) return null;
  const redAdj = /* @__PURE__ */ new Map();
  const redCandSet = new Set(redCandidates);
  for (const hid of redCandidates) {
    const hex = topology.hexById.get(hid);
    redAdj.set(
      hid,
      new Set(hex.neighborHexIds.filter((nId) => redCandSet.has(nId)))
    );
  }
  let chosenRed = null;
  for (let g = 0; g < 18; g++) {
    const pool = [...redCandidates];
    const picked = [];
    const blocked = /* @__PURE__ */ new Set();
    while (picked.length < redTokens.length) {
      const avail = pool.filter((hid) => !blocked.has(hid));
      if (avail.length < redTokens.length - picked.length) break;
      avail.sort((a, b) => {
        const da = [...redAdj.get(a)].filter((n) => !blocked.has(n)).length;
        const db = [...redAdj.get(b)].filter((n) => !blocked.has(n)).length;
        return da - db;
      });
      const sliceLen = Math.min(avail.length, 4);
      const next = avail[Math.floor(rng() * sliceLen)];
      picked.push(next);
      blocked.add(next);
      for (const n of redAdj.get(next)) blocked.add(n);
    }
    if (picked.length === redTokens.length) {
      chosenRed = picked;
      break;
    }
  }
  if (!chosenRed) {
    let backtrackRed = function(need) {
      if (need === 0) return true;
      if (++steps > 25e3) return false;
      const avail = redCandidates.filter((hid) => (blockedCount.get(hid) ?? 0) === 0);
      if (avail.length < need) return false;
      avail.sort((a, b) => {
        const da = [...redAdj.get(a)].filter(
          (n) => (blockedCount.get(n) ?? 0) === 0
        ).length;
        const db = [...redAdj.get(b)].filter(
          (n) => (blockedCount.get(n) ?? 0) === 0
        ).length;
        return da - db;
      });
      for (let i = 0; i < avail.length; i++) {
        const hid = avail[i];
        picked.push(hid);
        blockedCount.set(hid, (blockedCount.get(hid) ?? 0) + 1);
        for (const n of redAdj.get(hid)) {
          blockedCount.set(n, (blockedCount.get(n) ?? 0) + 1);
        }
        if (backtrackRed(need - 1)) return true;
        picked.pop();
        blockedCount.set(hid, (blockedCount.get(hid) ?? 1) - 1);
        for (const n of redAdj.get(hid)) {
          blockedCount.set(n, (blockedCount.get(n) ?? 1) - 1);
        }
        blockedCount.set(hid, (blockedCount.get(hid) ?? 0) + 1);
      }
      for (const hid of avail) {
        blockedCount.set(hid, (blockedCount.get(hid) ?? 1) - 1);
      }
      return false;
    };
    const picked = [];
    const blockedCount = /* @__PURE__ */ new Map();
    let steps = 0;
    if (!backtrackRed(redTokens.length)) return null;
    chosenRed = picked;
  }
  const chosenRedSet = new Set(chosenRed);
  const tokenByHex = /* @__PURE__ */ new Map();
  for (const did of desertHexIds) tokenByHex.set(did, null);
  chosenRed.forEach((hid, idx) => tokenByHex.set(hid, redTokens[idx]));
  const remaining = shuffle(
    landHexIds.filter((hid) => !chosenRedSet.has(hid)),
    rng
  );
  const usedExt = /* @__PURE__ */ new Set();
  let extSteps = 0;
  function placeExtremes(idx) {
    if (idx === extremeTokens.length) return true;
    if (++extSteps > 4e3) return false;
    const ext = extremeTokens[idx];
    const opposite = ext === 2 ? 12 : 2;
    for (const hid of remaining) {
      if (usedExt.has(hid)) continue;
      const hex = topology.hexById.get(hid);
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
  const repairable = [...midHexIds];
  for (let i = 0; i < 60; i++) {
    const a = repairable[Math.floor(rng() * repairable.length)];
    const b = repairable[Math.floor(rng() * repairable.length)];
    if (a === b) continue;
    const ta = tokenByHex.get(a);
    const tb = tokenByHex.get(b);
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
function generateBalancedBoard(mode, rawSeed) {
  const startTime = performance.now();
  const seed = rawSeed && rawSeed.trim().length > 0 ? rawSeed.trim().slice(0, 64) : createRandomSeed(mode);
  const topology = buildBoardTopology(mode);
  const spec = MODE_SPEC[mode];
  const rng = createRng(`${mode}::${seed}`);
  let attemptsUsed = 0;
  let finalResources = null;
  let finalTokens = null;
  let finalPortTypes = null;
  outer: for (let resAttempt = 1; resAttempt <= 60; resAttempt++) {
    const resources = placeResources(topology, rng);
    if (countResourceClumpViolations(topology, resources) > 0) continue;
    for (let portAttempt = 0; portAttempt < 8; portAttempt++) {
      attemptsUsed += 1;
      const portTypes = shuffle(spec.ports, rng);
      const tokens = placeTokens(topology, resources, portTypes, rng);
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
  if (!finalResources || !finalTokens || !finalPortTypes) {
    throw new Error(
      `Failed to generate balanced ${mode} board for seed "${seed}" within attempt budget.`
    );
  }
  const resourceCounts = {
    wood: 0,
    sheep: 0,
    wheat: 0,
    brick: 0,
    ore: 0,
    desert: 0
  };
  const tokenCounts = {};
  const hexes = topology.hexes.map((entry, idx) => {
    const resource = finalResources.get(entry.id);
    const numberToken = finalTokens.get(entry.id) ?? null;
    const pips = getTokenPips(numberToken);
    resourceCounts[resource] += 1;
    if (numberToken !== null) {
      const k = String(numberToken);
      tokenCounts[k] = (tokenCounts[k] ?? 0) + 1;
    }
    const animDelaySec = Math.round(idx * 1.37 % 6 * 100) / 100;
    return {
      ...entry,
      resource,
      numberToken,
      pips,
      animDelaySec
    };
  });
  const portCounts = {
    generic: 0,
    wood: 0,
    sheep: 0,
    wheat: 0,
    brick: 0,
    ore: 0
  };
  const ports = topology.portSlots.map((slot, idx) => {
    const type = finalPortTypes[idx];
    portCounts[type] += 1;
    return {
      ...slot,
      type,
      ratio: type === "generic" ? 3 : 2,
      label: formatPortLabel(type),
      animDelaySec: Math.round(idx * 0.71 % 4.2 * 100) / 100
    };
  });
  const hexPipsById = new Map(hexes.map((h) => [h.id, h.pips]));
  let maxVertexPips = 0;
  const vertices = topology.vertices.map((v) => {
    const totalPips = v.adjacentHexIds.reduce(
      (sum, hid) => sum + (hexPipsById.get(hid) ?? 0),
      0
    );
    if (totalPips > maxVertexPips) maxVertexPips = totalPips;
    return {
      ...v,
      totalPips
    };
  });
  const topPipVertexIds = vertices.filter((v) => v.totalPips === maxVertexPips).map((v) => v.id);
  const desertHexIds = hexes.filter((h) => h.resource === "desert").map((h) => h.id).sort();
  const robberHexId = desertHexIds[Math.floor(rng() * desertHexIds.length)] ?? hexes[0].id;
  const portVertexSet = /* @__PURE__ */ new Set();
  for (const p of ports) {
    portVertexSet.add(p.vertexIds[0]);
    portVertexSet.add(p.vertexIds[1]);
  }
  const generationTimeMs = Math.round((performance.now() - startTime) * 100) / 100;
  const stats = {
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
    generationTimeMs
  };
  return {
    mode,
    seed,
    engineVersion: ENGINE_VERSION,
    robberHexId,
    hexes,
    vertices,
    edges: topology.edges,
    ports,
    bounds: topology.bounds,
    stats
  };
}

// server/engine/types.ts
var TRADE_RESOURCES = [
  "wood",
  "brick",
  "sheep",
  "wheat",
  "ore"
];
var PLAYER_COLORS = [
  "crimson",
  "azure",
  "amber",
  "emerald",
  "violet",
  "slate"
];

// server/engine/validator.ts
var EMPTY_RESOURCE_BAG = {
  wood: 0,
  sheep: 0,
  wheat: 0,
  brick: 0,
  ore: 0
};
var BUILD_COSTS = {
  road: { wood: 1, brick: 1, sheep: 0, wheat: 0, ore: 0 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 0 },
  city: { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 },
  devCard: { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1 }
};
var MAX_PIECES = {
  settlements: 5,
  cities: 4,
  roads: 15
};
var WINNING_VP = 10;
function totalResources(bag) {
  return bag.wood + bag.brick + bag.sheep + bag.wheat + bag.ore;
}
function hasResources(bag, cost) {
  return TRADE_RESOURCES.every((r) => bag[r] >= cost[r] && cost[r] >= 0);
}
function isValidNonNegativeBag(bag) {
  if (!bag || typeof bag !== "object") return false;
  const obj = bag;
  return TRADE_RESOURCES.every((r) => {
    const val = obj[r];
    return typeof val === "number" && Number.isInteger(val) && val >= 0;
  });
}
function addResources(a, b) {
  return {
    wood: a.wood + b.wood,
    brick: a.brick + b.brick,
    sheep: a.sheep + b.sheep,
    wheat: a.wheat + b.wheat,
    ore: a.ore + b.ore
  };
}
function subtractResources(a, b) {
  return {
    wood: a.wood - b.wood,
    brick: a.brick - b.brick,
    sheep: a.sheep - b.sheep,
    wheat: a.wheat - b.wheat,
    ore: a.ore - b.ore
  };
}
function formatResourceBag(bag) {
  const parts = [];
  for (const r of TRADE_RESOURCES) {
    if (bag[r] > 0) parts.push(`${bag[r]} ${r}`);
  }
  return parts.length > 0 ? parts.join(", ") : "nothing";
}
function validateDomesticTradeBags(give, receive) {
  if (!isValidNonNegativeBag(give) || !isValidNonNegativeBag(receive)) {
    return { valid: false, reason: "Trade resources must be non-negative whole numbers." };
  }
  if (totalResources(give) === 0 || totalResources(receive) === 0) {
    return {
      valid: false,
      reason: "Both sides of a trade must include at least 1 resource card."
    };
  }
  for (const r of TRADE_RESOURCES) {
    if (give[r] > 0 && receive[r] > 0) {
      return {
        valid: false,
        reason: `Cannot trade ${r} on both sides of the same offer.`
      };
    }
  }
  return { valid: true };
}
function getPlayerPortTypes(board, playerId) {
  const types = /* @__PURE__ */ new Set();
  const portById = new Map(board.ports.map((p) => [p.id, p]));
  for (const v of board.vertices) {
    if (v.ownerId === playerId && v.building !== "none" && v.portId) {
      const port = portById.get(v.portId);
      if (port) types.add(port.type);
    }
  }
  return [...types];
}
function getPlayerPortRates(board, playerId) {
  const owned = new Set(getPlayerPortTypes(board, playerId));
  const hasGeneric = owned.has("generic");
  const rates = {};
  for (const r of TRADE_RESOURCES) {
    if (owned.has(r)) rates[r] = 2;
    else if (hasGeneric) rates[r] = 3;
    else rates[r] = 4;
  }
  return rates;
}
function satisfiesDistanceRule(vertexById, vertexId) {
  const v = vertexById.get(vertexId);
  if (!v || v.building !== "none" || v.ownerId !== null) return false;
  for (const adjId of v.adjacentVertexIds) {
    const adj = vertexById.get(adjId);
    if (adj && adj.building !== "none") return false;
  }
  return true;
}
function getLegalSettlementVertexIds(board, playerId, isSetup) {
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const edgeById = new Map(board.edges.map((e) => [e.id, e]));
  const legal = [];
  for (const v of board.vertices) {
    if (!satisfiesDistanceRule(vertexById, v.id)) continue;
    if (isSetup) {
      legal.push(v.id);
    } else {
      const touchesOwnRoad = v.edgeIds.some((eid) => {
        const edge = edgeById.get(eid);
        return edge?.hasRoad && edge.ownerId === playerId;
      });
      if (touchesOwnRoad) legal.push(v.id);
    }
  }
  return legal;
}
function getLegalCityVertexIds(board, playerId) {
  return board.vertices.filter((v) => v.ownerId === playerId && v.building === "settlement").map((v) => v.id);
}
function getLegalRoadEdgeIds(board, playerId, anchorVertexId = null) {
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const edgeById = new Map(board.edges.map((e) => [e.id, e]));
  const legal = [];
  for (const e of board.edges) {
    if (e.hasRoad || e.ownerId !== null) continue;
    if (anchorVertexId !== null) {
      if (e.v1 === anchorVertexId || e.v2 === anchorVertexId) {
        legal.push(e.id);
      }
      continue;
    }
    const endpoints = [e.v1, e.v2];
    let connected = false;
    for (const vid of endpoints) {
      const v = vertexById.get(vid);
      if (!v) continue;
      if (v.ownerId === playerId && v.building !== "none") {
        connected = true;
        break;
      }
      const blockedByOpponent = v.ownerId !== null && v.ownerId !== playerId && v.building !== "none";
      if (blockedByOpponent) continue;
      const touchesOwnRoad = v.edgeIds.some((eid) => {
        if (eid === e.id) return false;
        const other = edgeById.get(eid);
        return other?.hasRoad && other.ownerId === playerId;
      });
      if (touchesOwnRoad) {
        connected = true;
        break;
      }
    }
    if (connected) legal.push(e.id);
  }
  return legal;
}
function calculateLongestRoadLength(board, playerId) {
  const playerEdges = board.edges.filter(
    (e) => e.hasRoad && e.ownerId === playerId
  );
  if (playerEdges.length === 0) return 0;
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const adj = /* @__PURE__ */ new Map();
  for (const e of playerEdges) {
    if (!adj.has(e.v1)) adj.set(e.v1, []);
    if (!adj.has(e.v2)) adj.set(e.v2, []);
    adj.get(e.v1).push(e);
    adj.get(e.v2).push(e);
  }
  let best = 0;
  const visitedEdges = /* @__PURE__ */ new Set();
  const dfs = (vertexId, currentLen) => {
    if (currentLen > best) best = currentLen;
    const edges = adj.get(vertexId);
    if (!edges) return;
    for (const edge of edges) {
      if (visitedEdges.has(edge.id)) continue;
      const nextVertexId = edge.v1 === vertexId ? edge.v2 : edge.v1;
      visitedEdges.add(edge.id);
      const nextV = vertexById.get(nextVertexId);
      const blocked = nextV !== void 0 && nextV.ownerId !== null && nextV.ownerId !== playerId && nextV.building !== "none";
      if (blocked) {
        if (currentLen + 1 > best) best = currentLen + 1;
      } else {
        dfs(nextVertexId, currentLen + 1);
      }
      visitedEdges.delete(edge.id);
    }
  };
  for (const startVertex of adj.keys()) {
    dfs(startVertex, 0);
  }
  return best;
}
function resolveLongestRoad(board, players, currentHolder) {
  const lengthsByPlayer = {};
  let maxLen = 0;
  for (const p of players) {
    const len = calculateLongestRoadLength(board, p.id);
    lengthsByPlayer[p.id] = len;
    if (len > maxLen) maxLen = len;
  }
  if (maxLen < 5) {
    return { holder: null, length: 0, lengthsByPlayer };
  }
  const leaders = players.filter((p) => lengthsByPlayer[p.id] === maxLen);
  if (currentHolder && lengthsByPlayer[currentHolder] === maxLen) {
    return { holder: currentHolder, length: maxLen, lengthsByPlayer };
  }
  if (leaders.length === 1) {
    return { holder: leaders[0].id, length: maxLen, lengthsByPlayer };
  }
  return { holder: null, length: 0, lengthsByPlayer };
}
function resolveLargestArmy(players, currentHolder) {
  const currentHolderPlayer = currentHolder ? players.find((p) => p.id === currentHolder) : void 0;
  let holder = currentHolderPlayer && currentHolderPlayer.playedKnights >= 3 ? currentHolderPlayer.id : null;
  let size = holder ? currentHolderPlayer.playedKnights : 0;
  for (const p of players) {
    if (p.playedKnights >= 3 && p.playedKnights > size) {
      holder = p.id;
      size = p.playedKnights;
    }
  }
  return { holder, size };
}
function computePlayerVictoryPoints(board, player, longestRoadHolder, largestArmyHolder) {
  let publicVP = 0;
  for (const v of board.vertices) {
    if (v.ownerId === player.id) {
      if (v.building === "settlement") publicVP += 1;
      else if (v.building === "city") publicVP += 2;
    }
  }
  if (longestRoadHolder === player.id) publicVP += 2;
  if (largestArmyHolder === player.id) publicVP += 2;
  const vpCards = player.devCards.filter((c) => c.type === "victory-point").length;
  return { publicVP, totalVP: publicVP + vpCards };
}
function getStealCandidateIds(board, players, activePlayerId, targetHexId) {
  const hex = board.hexes.find((h) => h.id === targetHexId);
  if (!hex) return [];
  const playerById = new Map(players.map((p) => [p.id, p]));
  const seen = /* @__PURE__ */ new Set();
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  for (const vid of hex.vertexIds) {
    const v = vertexById.get(vid);
    if (!v || !v.ownerId || v.ownerId === activePlayerId || v.building === "none") {
      continue;
    }
    const p = playerById.get(v.ownerId);
    if (p && totalResources(p.resources) > 0) {
      seen.add(p.id);
    }
  }
  return [...seen];
}
function getLegalActions(state, playerId) {
  const player = state.players.find((p) => p.id === playerId);
  const empty = {
    playerId,
    mustAct: false,
    canRollDice: false,
    canDiscard: false,
    discardCountRequired: 0,
    canMoveRobber: false,
    legalRobberHexIds: [],
    canSteal: false,
    stealCandidateIds: [],
    canPlaceSettlement: false,
    legalSettlementVertexIds: [],
    canPlaceRoad: false,
    legalRoadEdgeIds: [],
    canUpgradeCity: false,
    legalCityVertexIds: [],
    canBuyDevCard: false,
    playableDevCardIds: [],
    canMaritimeTrade: false,
    portRates: { wood: 4, brick: 4, sheep: 4, wheat: 4, ore: 4 },
    canProposeTrade: false,
    canRespondTrade: false,
    canFinalizeTrade: false,
    canCancelTrade: false,
    canEndTurn: false,
    canPassSpecialBuild: false
  };
  if (!player || state.turnPhase === "GAME_OVER" || state.turnPhase === "MAP_PREVIEW") {
    return empty;
  }
  const portRates = getPlayerPortRates(state.board, playerId);
  const isActive = state.activePlayerId === playerId;
  const openOffer = state.activeTradeOffer && state.activeTradeOffer.status === "open" ? state.activeTradeOffer : null;
  const canRespondTrade = state.turnPhase === "MAIN_PHASE" && openOffer !== null && openOffer.targetPlayerIds.includes(playerId) && openOffer.responses[playerId] === "pending";
  const canFinalizeTrade = state.turnPhase === "MAIN_PHASE" && isActive && openOffer !== null && Object.values(openOffer.responses).includes("accepted");
  const canCancelTrade = state.turnPhase === "MAIN_PHASE" && isActive && openOffer !== null;
  const playableDevCardIds = isActive && !player.devCardPlayedThisTurn && (state.turnPhase === "PRE_ROLL" || state.turnPhase === "MAIN_PHASE") ? player.devCards.filter((c) => {
    if (c.type === "victory-point") return false;
    if (c.boughtTurnNumber === state.turnNumber) return false;
    if (state.turnPhase === "PRE_ROLL" && c.type !== "knight") return false;
    if (c.type === "road-building") {
      return player.remainingPieces.roads > 0 && getLegalRoadEdgeIds(state.board, playerId).length > 0;
    }
    if (c.type === "year-of-plenty") {
      return totalResources(state.bankResources) > 0;
    }
    return true;
  }).map((c) => c.id) : [];
  switch (state.turnPhase) {
    case "SETUP_R1_SETTLEMENT":
    case "SETUP_R2_SETTLEMENT": {
      const canAct = state.currentActorPlayerId === playerId;
      const legalSettlements = canAct ? getLegalSettlementVertexIds(state.board, playerId, true) : [];
      return {
        ...empty,
        portRates,
        mustAct: canAct,
        canPlaceSettlement: canAct && legalSettlements.length > 0,
        legalSettlementVertexIds: legalSettlements
      };
    }
    case "SETUP_R1_ROAD":
    case "SETUP_R2_ROAD": {
      const canAct = state.currentActorPlayerId === playerId;
      const anchor = canAct && state.lastPlacedSetupVertexId ? state.lastPlacedSetupVertexId : null;
      const legalRoads = canAct ? getLegalRoadEdgeIds(state.board, playerId, anchor) : [];
      return {
        ...empty,
        portRates,
        mustAct: canAct,
        canPlaceRoad: canAct && legalRoads.length > 0,
        legalRoadEdgeIds: legalRoads
      };
    }
    case "PRE_ROLL": {
      return {
        ...empty,
        portRates,
        mustAct: isActive,
        canRollDice: isActive,
        playableDevCardIds
      };
    }
    case "ROLL_7_DISCARD": {
      const isDiscarding = state.discardQueue.length > 0 && state.discardQueue[0] === playerId;
      return {
        ...empty,
        portRates,
        mustAct: isDiscarding,
        canDiscard: isDiscarding,
        discardCountRequired: isDiscarding ? player.pendingDiscardCount : 0
      };
    }
    case "MOVE_ROBBER": {
      const legalHexes = isActive ? state.board.hexes.filter((h) => h.id !== state.board.robberHexId).map((h) => h.id) : [];
      return {
        ...empty,
        portRates,
        mustAct: isActive,
        canMoveRobber: isActive,
        legalRobberHexIds: legalHexes
      };
    }
    case "STEAL": {
      return {
        ...empty,
        portRates,
        mustAct: isActive,
        canSteal: isActive && state.stealCandidateIds.length > 0,
        stealCandidateIds: isActive ? state.stealCandidateIds : []
      };
    }
    case "ROAD_BUILDING_FREE": {
      const legalRoads = isActive && player.remainingPieces.roads > 0 ? getLegalRoadEdgeIds(state.board, playerId) : [];
      return {
        ...empty,
        portRates,
        mustAct: isActive,
        canPlaceRoad: isActive && legalRoads.length > 0 && state.roadBuildingRemaining > 0,
        legalRoadEdgeIds: legalRoads
      };
    }
    case "MAIN_PHASE": {
      const legalSettlements = isActive && player.remainingPieces.settlements > 0 && hasResources(player.resources, BUILD_COSTS.settlement) ? getLegalSettlementVertexIds(state.board, playerId, false) : [];
      const legalRoads = isActive && player.remainingPieces.roads > 0 && hasResources(player.resources, BUILD_COSTS.road) ? getLegalRoadEdgeIds(state.board, playerId) : [];
      const legalCities = isActive && player.remainingPieces.cities > 0 && hasResources(player.resources, BUILD_COSTS.city) ? getLegalCityVertexIds(state.board, playerId) : [];
      const canBuyDevCard = isActive && state.devCardDeck.length > 0 && hasResources(player.resources, BUILD_COSTS.devCard);
      const canMaritimeTrade = isActive && TRADE_RESOURCES.some(
        (r) => player.resources[r] >= portRates[r]
      ) && TRADE_RESOURCES.some((r) => state.bankResources[r] > 0);
      const canProposeTrade = isActive && openOffer === null && totalResources(player.resources) > 0;
      return {
        ...empty,
        portRates,
        mustAct: isActive || canRespondTrade,
        canPlaceSettlement: legalSettlements.length > 0,
        legalSettlementVertexIds: legalSettlements,
        canPlaceRoad: legalRoads.length > 0,
        legalRoadEdgeIds: legalRoads,
        canUpgradeCity: legalCities.length > 0,
        legalCityVertexIds: legalCities,
        canBuyDevCard,
        playableDevCardIds,
        canMaritimeTrade,
        canProposeTrade,
        canRespondTrade,
        canFinalizeTrade,
        canCancelTrade,
        canEndTurn: isActive
      };
    }
    case "SPECIAL_BUILDING_PHASE": {
      const isSbpActor = state.specialBuildQueue.length > 0 && state.specialBuildQueue[0] === playerId;
      const legalSettlements = isSbpActor && player.remainingPieces.settlements > 0 && hasResources(player.resources, BUILD_COSTS.settlement) ? getLegalSettlementVertexIds(state.board, playerId, false) : [];
      const legalRoads = isSbpActor && player.remainingPieces.roads > 0 && hasResources(player.resources, BUILD_COSTS.road) ? getLegalRoadEdgeIds(state.board, playerId) : [];
      const legalCities = isSbpActor && player.remainingPieces.cities > 0 && hasResources(player.resources, BUILD_COSTS.city) ? getLegalCityVertexIds(state.board, playerId) : [];
      const canBuyDevCard = isSbpActor && state.devCardDeck.length > 0 && hasResources(player.resources, BUILD_COSTS.devCard);
      return {
        ...empty,
        portRates,
        mustAct: isSbpActor,
        canPlaceSettlement: legalSettlements.length > 0,
        legalSettlementVertexIds: legalSettlements,
        canPlaceRoad: legalRoads.length > 0,
        legalRoadEdgeIds: legalRoads,
        canUpgradeCity: legalCities.length > 0,
        legalCityVertexIds: legalCities,
        canBuyDevCard,
        canPassSpecialBuild: isSbpActor
      };
    }
    default:
      return empty;
  }
}
function getNextActingPlayerId(state) {
  if (state.turnPhase === "GAME_OVER" || state.turnPhase === "MAP_PREVIEW") {
    return null;
  }
  switch (state.turnPhase) {
    case "SETUP_R1_SETTLEMENT":
    case "SETUP_R1_ROAD":
    case "SETUP_R2_SETTLEMENT":
    case "SETUP_R2_ROAD":
      return state.setupOrder[state.setupIndex] ?? state.currentActorPlayerId;
    case "ROLL_7_DISCARD":
      return state.discardQueue[0] ?? state.activePlayerId;
    case "SPECIAL_BUILDING_PHASE":
      return state.specialBuildQueue[0] ?? state.activePlayerId;
    case "MAIN_PHASE": {
      const offer = state.activeTradeOffer;
      if (offer && offer.status === "open") {
        for (const tid of offer.targetPlayerIds) {
          if (offer.responses[tid] === "pending") return tid;
        }
      }
      return state.activePlayerId;
    }
    case "PRE_ROLL":
    case "MOVE_ROBBER":
    case "STEAL":
    case "ROAD_BUILDING_FREE":
    default:
      return state.activePlayerId;
  }
}
function sanitizeGameStateForPlayer(state, viewerId) {
  const isGameOver = state.turnPhase === "GAME_OVER";
  return {
    ...state,
    devCardDeck: [],
    // Never expose deck order to clients
    players: state.players.map((p) => {
      const count = totalResources(p.resources);
      if (isGameOver || viewerId === null || p.id === viewerId) {
        return {
          ...p,
          cardCount: count,
          devCardCount: p.devCards.length,
          isHandHidden: false
        };
      }
      return {
        ...p,
        resources: { ...EMPTY_RESOURCE_BAG },
        devCards: p.devCards.map((c, idx) => ({
          id: `hidden_${idx}`,
          type: "knight",
          boughtTurnNumber: c.boughtTurnNumber
        })),
        cardCount: count,
        devCardCount: p.devCards.length,
        isHandHidden: true,
        totalVictoryPoints: p.publicVictoryPoints
      };
    })
  };
}

// server/engine/rules.ts
function hashString(input) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function nextRngInt(rngSeed, cursor, maxExclusive) {
  let t = hashString(`${rngSeed}::${cursor}`);
  t = t + 1831565813 | 0;
  let u = Math.imul(t ^ t >>> 15, 1 | t);
  u = u + Math.imul(u ^ u >>> 7, 61 | u) ^ u;
  const norm = ((u ^ u >>> 14) >>> 0) / 4294967296;
  return {
    value: Math.floor(norm * maxExclusive),
    nextCursor: cursor + 1
  };
}
function seededShuffle(items, rngSeed) {
  const arr = [...items];
  let cursor = 0;
  for (let i = arr.length - 1; i > 0; i--) {
    const r = nextRngInt(rngSeed, cursor, i + 1);
    cursor = r.nextCursor;
    const tmp = arr[i];
    arr[i] = arr[r.value];
    arr[r.value] = tmp;
  }
  return arr;
}
function createInitialBank(mode) {
  const perResource = mode === "4p" ? 19 : 24;
  return {
    wood: perResource,
    sheep: perResource,
    wheat: perResource,
    brick: perResource,
    ore: perResource
  };
}
function createInitialDevDeck(mode) {
  const knights = mode === "4p" ? 14 : 20;
  const progress = mode === "4p" ? 2 : 3;
  const vp = 5;
  const deck = [];
  for (let i = 0; i < knights; i++) deck.push("knight");
  for (let i = 0; i < progress; i++) {
    deck.push("road-building", "year-of-plenty", "monopoly");
  }
  for (let i = 0; i < vp; i++) deck.push("victory-point");
  return deck;
}
function createShuffledDevDeck(mode, seed) {
  const types = seededShuffle(createInitialDevDeck(mode), `devdeck::${seed}`);
  return types.map((type, idx) => ({
    id: `dc_${idx + 1}`,
    type,
    boughtTurnNumber: -1
  }));
}
function canMoveRobber(state, targetHexId) {
  if (!targetHexId || typeof targetHexId !== "string") {
    return { valid: false, reason: "Target hex ID is required." };
  }
  const targetExists = state.hexes.some((h) => h.id === targetHexId);
  if (!targetExists) {
    return {
      valid: false,
      reason: `Hex "${targetHexId}" does not exist on this board.`
    };
  }
  if (state.robberHexId === targetHexId) {
    return {
      valid: false,
      reason: "The Robber must move to a different hex."
    };
  }
  return { valid: true };
}
function applyMoveRobber(state, targetHexId) {
  const validation = canMoveRobber(state, targetHexId);
  if (!validation.valid) {
    return { board: state, validation };
  }
  return {
    validation,
    board: {
      ...state,
      robberHexId: targetHexId
    }
  };
}
function tradeSignature(fromPlayerId, give, receive) {
  const g = TRADE_RESOURCES.map((r) => `${r}:${give[r]}`).join(",");
  const rec = TRADE_RESOURCES.map((r) => `${r}:${receive[r]}`).join(",");
  return `${fromPlayerId}|${g}|${rec}`;
}
function makeEvent(state, seqOffset, type, actorPlayerId, message) {
  return {
    id: `ev_${state.eventLog.length + seqOffset + 1}`,
    type,
    turnNumber: state.turnNumber,
    actorPlayerId,
    message,
    timestampIso: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function fail(state, error) {
  return { ok: false, state, events: [], error };
}
function getPlayerById(state, playerId) {
  return state.players.find((p) => p.id === playerId);
}
function updatePlayer(players, playerId, updater) {
  return players.map((p) => p.id === playerId ? updater(p) : p);
}
function syncAwardsAndScores(state, events, checkWinForPlayerId) {
  const lr = resolveLongestRoad(
    state.board,
    state.players,
    state.longestRoadHolder
  );
  let players = state.players.map((p) => ({
    ...p,
    longestRoadLength: lr.lengthsByPlayer[p.id] ?? 0,
    hasPortTypes: getPlayerPortTypes(state.board, p.id)
  }));
  if (lr.holder !== state.longestRoadHolder) {
    const newHolder = lr.holder ? players.find((p) => p.id === lr.holder) : null;
    events.push(
      makeEvent(
        state,
        events.length,
        "LONGEST_ROAD_CHANGED",
        lr.holder,
        newHolder ? `${newHolder.name} claimed Longest Road (${lr.length} segments, +2 VP).` : "Longest Road is now unclaimed."
      )
    );
  }
  const la = resolveLargestArmy(players, state.largestArmyHolder);
  if (la.holder !== state.largestArmyHolder) {
    const newHolder = la.holder ? players.find((p) => p.id === la.holder) : null;
    events.push(
      makeEvent(
        state,
        events.length,
        "LARGEST_ARMY_CHANGED",
        la.holder,
        newHolder ? `${newHolder.name} claimed Largest Army (${la.size} Knights, +2 VP).` : "Largest Army is now unclaimed."
      )
    );
  }
  players = players.map((p) => {
    const vp = computePlayerVictoryPoints(state.board, p, lr.holder, la.holder);
    return {
      ...p,
      publicVictoryPoints: vp.publicVP,
      totalVictoryPoints: vp.totalVP
    };
  });
  let next = {
    ...state,
    players,
    longestRoadHolder: lr.holder,
    longestRoadLength: lr.length,
    largestArmyHolder: la.holder,
    largestArmySize: la.size
  };
  if (checkWinForPlayerId) {
    const candidate = next.players.find((p) => p.id === checkWinForPlayerId);
    if (candidate && candidate.totalVictoryPoints >= WINNING_VP) {
      events.push(
        makeEvent(
          next,
          events.length,
          "GAME_OVER",
          candidate.id,
          `${candidate.name} won Hexhaven with ${candidate.totalVictoryPoints} Victory Points!`
        )
      );
      next = {
        ...next,
        turnPhase: "GAME_OVER",
        winnerId: candidate.id,
        currentActorPlayerId: null,
        activeTradeOffer: null
      };
    }
  }
  return {
    ...next,
    eventLog: [...state.eventLog, ...events]
  };
}
function advanceToNextRegularTurn(state, events) {
  const curIdx = state.players.findIndex((p) => p.id === state.activePlayerId);
  const nextIdx = (curIdx + 1) % state.players.length;
  const nextPlayer = state.players[nextIdx];
  const resetPlayers = state.players.map((p) => ({
    ...p,
    devCardPlayedThisTurn: false
  }));
  let next = {
    ...state,
    players: resetPlayers,
    activePlayerId: nextPlayer.id,
    currentActorPlayerId: nextPlayer.id,
    turnNumber: state.turnNumber + 1,
    turnPhase: "PRE_ROLL",
    robberReturnPhase: "MAIN_PHASE",
    hasRolledThisTurn: false,
    specialBuildQueue: [],
    discardQueue: [],
    stealCandidateIds: [],
    roadBuildingRemaining: 0,
    activeTradeOffer: null,
    botTradeProposalsThisTurn: 0,
    botActionsThisTurn: 0,
    rejectedTradeSignatures: []
  };
  if (nextPlayer.totalVictoryPoints >= WINNING_VP) {
    const winEv = makeEvent(
      next,
      events.length,
      "GAME_OVER",
      nextPlayer.id,
      `${nextPlayer.name} reached ${nextPlayer.totalVictoryPoints} Victory Points and wins at the start of their turn!`
    );
    events.push(winEv);
    next = {
      ...next,
      turnPhase: "GAME_OVER",
      winnerId: nextPlayer.id,
      currentActorPlayerId: null
    };
  }
  return next;
}
function nextPendingTradeActor(offer, activePlayerId) {
  for (const tid of offer.targetPlayerIds) {
    if (offer.responses[tid] === "pending") return tid;
  }
  return activePlayerId;
}
function createGameSession(options) {
  const count = Math.floor(options.seats?.length || options.playerCount);
  if (!Number.isFinite(count) || count < 3 || count > 6) {
    throw new Error("Player count must be between 3 and 6.");
  }
  const mode = options.mode ?? (count >= 5 ? "6p" : "4p");
  if (mode === "4p" && count > 4) {
    throw new Error("Standard 4P map supports 3 to 4 players. Switch to Extension (5\u20136P) map.");
  }
  if (mode === "6p" && count < 5) {
    throw new Error("Extension 5\u20136P map requires 5 or 6 players.");
  }
  const board = generateBalancedBoard(mode, options.seed);
  const gameId = options.gameId ?? `match_${mode}_${Date.now().toString(36)}_${board.seed.slice(-4)}`;
  const defaultNames = ["Capt. Elena", "Nikos", "Thalia", "Damon", "Lyra", "Orpheus"];
  const botTierNames = {
    1: "Novice",
    2: "Settler",
    3: "Merchant",
    4: "Tactician",
    5: "Grandmaster"
  };
  const players = Array.from({ length: count }, (_, idx) => {
    const seat = options.seats?.[idx];
    const isBot = seat?.type === "bot";
    const botLevel = isBot ? seat?.botLevel ?? 2 : void 0;
    const rawName = (seat?.name ?? options.playerNames?.[idx])?.trim();
    const fallbackName = isBot && botLevel ? `${botTierNames[botLevel]} Bot` : defaultNames[idx];
    const name = rawName && rawName.length > 0 ? rawName.slice(0, 24) : fallbackName;
    return {
      id: `p${idx + 1}`,
      name,
      color: PLAYER_COLORS[idx],
      seatIndex: idx,
      isBot,
      botLevel,
      resources: { ...EMPTY_RESOURCE_BAG },
      devCards: [],
      playedKnights: 0,
      devCardPlayedThisTurn: false,
      remainingPieces: { ...MAX_PIECES },
      longestRoadLength: 0,
      publicVictoryPoints: 0,
      totalVictoryPoints: 0,
      hasPortTypes: [],
      pendingDiscardCount: 0
    };
  });
  const forward = players.map((p) => p.id);
  const setupOrder = [...forward, ...[...forward].reverse()];
  const rngSeed = `${board.seed}::${gameId}`;
  const baseState = {
    gameId,
    board,
    players,
    activePlayerId: players[0].id,
    currentActorPlayerId: players[0].id,
    turnNumber: 0,
    turnPhase: "SETUP_R1_SETTLEMENT",
    robberReturnPhase: "MAIN_PHASE",
    hasRolledThisTurn: false,
    setupOrder,
    setupIndex: 0,
    lastPlacedSetupVertexId: null,
    discardQueue: [],
    stealCandidateIds: [],
    specialBuildQueue: [],
    roadBuildingRemaining: 0,
    activeTradeOffer: null,
    bankResources: createInitialBank(mode),
    devCardDeck: createShuffledDevDeck(mode, rngSeed),
    longestRoadHolder: null,
    longestRoadLength: 0,
    largestArmyHolder: null,
    largestArmySize: 0,
    sixPlayerRuleVariant: options.sixPlayerRuleVariant ?? "special-build-phase",
    lastDiceRoll: null,
    rngSeed,
    rngCursor: 0,
    winnerId: null,
    botTradeProposalsThisTurn: 0,
    botActionsThisTurn: 0,
    rejectedTradeSignatures: [],
    lastBotSummary: null,
    eventLog: [],
    createdAtIso: (/* @__PURE__ */ new Date()).toISOString()
  };
  const startEv = makeEvent(
    baseState,
    0,
    "GAME_STARTED",
    players[0].id,
    `Match started (${count} players on ${mode === "4p" ? "Classic 3\u20134P" : "Extension 5\u20136P"} map, seed ${board.seed}). ${players[0].name} places Settlement 1.`
  );
  return {
    ...baseState,
    eventLog: [startEv]
  };
}
function applyAction(state, action) {
  if (state.turnPhase === "GAME_OVER") {
    return fail(state, "This game is already over.");
  }
  if (state.turnPhase === "MAP_PREVIEW") {
    return fail(state, "Start a match before issuing gameplay actions.");
  }
  const actor = getPlayerById(state, action.playerId);
  if (!actor) {
    return fail(state, `Unknown player "${action.playerId}".`);
  }
  switch (action.type) {
    case "PLACE_SETTLEMENT": {
      const isSetup = state.turnPhase === "SETUP_R1_SETTLEMENT" || state.turnPhase === "SETUP_R2_SETTLEMENT";
      const isMain = state.turnPhase === "MAIN_PHASE";
      const isSbp = state.turnPhase === "SPECIAL_BUILDING_PHASE";
      if (!isSetup && !isMain && !isSbp) {
        return fail(state, `Cannot place a settlement during ${state.turnPhase}.`);
      }
      if (isSetup && state.currentActorPlayerId !== actor.id) {
        return fail(state, "It is not your turn to place a setup settlement.");
      }
      if (isMain && state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can build settlements.");
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, "It is not your turn in the Special Building Phase.");
      }
      if (actor.remainingPieces.settlements <= 0) {
        return fail(state, "You have no Settlement pieces remaining (max 5).");
      }
      if (!isSetup && !hasResources(actor.resources, BUILD_COSTS.settlement)) {
        return fail(state, "Need 1 Wood, 1 Brick, 1 Sheep, and 1 Wheat to build a Settlement.");
      }
      const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
      const targetVertex = vertexById.get(action.vertexId);
      if (!targetVertex) {
        return fail(state, `Vertex "${action.vertexId}" does not exist.`);
      }
      if (!satisfiesDistanceRule(vertexById, action.vertexId)) {
        return fail(
          state,
          "Illegal placement: violates the Distance Rule (must be empty with no adjacent settlements or cities)."
        );
      }
      if (!isSetup) {
        const edgeById = new Map(state.board.edges.map((e) => [e.id, e]));
        const connected = targetVertex.edgeIds.some((eid) => {
          const e = edgeById.get(eid);
          return e?.hasRoad && e.ownerId === actor.id;
        });
        if (!connected) {
          return fail(state, "Settlement must connect to one of your roads.");
        }
      }
      const newVertices = state.board.vertices.map(
        (v) => v.id === action.vertexId ? { ...v, ownerId: actor.id, building: "settlement" } : v
      );
      let newBank = state.bankResources;
      let newResources = actor.resources;
      const events = [];
      if (!isSetup) {
        newResources = subtractResources(newResources, BUILD_COSTS.settlement);
        newBank = addResources(newBank, BUILD_COSTS.settlement);
        events.push(
          makeEvent(
            state,
            events.length,
            "SETTLEMENT_BUILT",
            actor.id,
            `${actor.name} built a Settlement at ${action.vertexId}.`
          )
        );
      } else {
        const roundLabel = state.turnPhase === "SETUP_R1_SETTLEMENT" ? "1" : "2";
        events.push(
          makeEvent(
            state,
            events.length,
            "SETUP_SETTLEMENT_PLACED",
            actor.id,
            `${actor.name} placed Setup Settlement ${roundLabel} at ${action.vertexId}.`
          )
        );
      }
      if (state.turnPhase === "SETUP_R2_SETTLEMENT") {
        const granted = {
          wood: 0,
          brick: 0,
          sheep: 0,
          wheat: 0,
          ore: 0
        };
        const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));
        for (const hid of targetVertex.adjacentHexIds) {
          const hex = hexById.get(hid);
          if (!hex || hex.resource === "desert") continue;
          if (newBank[hex.resource] > 0) {
            granted[hex.resource] += 1;
            newBank = { ...newBank, [hex.resource]: newBank[hex.resource] - 1 };
          }
        }
        newResources = addResources(newResources, granted);
        events.push(
          makeEvent(
            state,
            events.length,
            "STARTING_RESOURCES",
            actor.id,
            `${actor.name} received starting resources: ${formatResourceBag(granted)}.`
          )
        );
      }
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        remainingPieces: {
          ...p.remainingPieces,
          settlements: p.remainingPieces.settlements - 1
        }
      }));
      const nextPhase = state.turnPhase === "SETUP_R1_SETTLEMENT" ? "SETUP_R1_ROAD" : state.turnPhase === "SETUP_R2_SETTLEMENT" ? "SETUP_R2_ROAD" : state.turnPhase;
      const updated = {
        ...state,
        board: { ...state.board, vertices: newVertices },
        players: newPlayers,
        bankResources: newBank,
        turnPhase: nextPhase,
        lastPlacedSetupVertexId: isSetup ? action.vertexId : state.lastPlacedSetupVertexId
      };
      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain ? actor.id : null
      );
      return { ok: true, state: finalState, events };
    }
    case "PLACE_ROAD": {
      const isSetup = state.turnPhase === "SETUP_R1_ROAD" || state.turnPhase === "SETUP_R2_ROAD";
      const isFree = state.turnPhase === "ROAD_BUILDING_FREE";
      const isMain = state.turnPhase === "MAIN_PHASE";
      const isSbp = state.turnPhase === "SPECIAL_BUILDING_PHASE";
      if (!isSetup && !isFree && !isMain && !isSbp) {
        return fail(state, `Cannot place a road during ${state.turnPhase}.`);
      }
      if (isSetup && state.currentActorPlayerId !== actor.id) {
        return fail(state, "It is not your turn to place a setup road.");
      }
      if ((isMain || isFree) && state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can build roads.");
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, "It is not your turn in the Special Building Phase.");
      }
      if (actor.remainingPieces.roads <= 0) {
        return fail(state, "You have no Road pieces remaining (max 15).");
      }
      if (isFree && state.roadBuildingRemaining <= 0) {
        return fail(state, "No free Road Building roads remain.");
      }
      if ((isMain || isSbp) && !hasResources(actor.resources, BUILD_COSTS.road)) {
        return fail(state, "Need 1 Wood and 1 Brick to build a Road.");
      }
      const anchor = isSetup ? state.lastPlacedSetupVertexId : null;
      const legalEdges = getLegalRoadEdgeIds(state.board, actor.id, anchor);
      if (!legalEdges.includes(action.edgeId)) {
        if (isSetup) {
          return fail(
            state,
            `Setup road must connect directly to your just-placed settlement (${anchor}).`
          );
        }
        return fail(state, "Road must be placed on an empty edge connected to your network.");
      }
      const newEdges = state.board.edges.map(
        (e) => e.id === action.edgeId ? { ...e, ownerId: actor.id, hasRoad: true } : e
      );
      let newBank = state.bankResources;
      let newResources = actor.resources;
      if (isMain || isSbp) {
        newResources = subtractResources(newResources, BUILD_COSTS.road);
        newBank = addResources(newBank, BUILD_COSTS.road);
      }
      const events = [];
      events.push(
        makeEvent(
          state,
          events.length,
          isSetup ? "SETUP_ROAD_PLACED" : "ROAD_BUILT",
          actor.id,
          isFree ? `${actor.name} placed a free Road Building road on ${action.edgeId}.` : `${actor.name} placed a Road on ${action.edgeId}.`
        )
      );
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        remainingPieces: {
          ...p.remainingPieces,
          roads: p.remainingPieces.roads - 1
        }
      }));
      const nextBoard = { ...state.board, edges: newEdges };
      let updated = {
        ...state,
        board: nextBoard,
        players: newPlayers,
        bankResources: newBank
      };
      if (isSetup) {
        const nextIdx = state.setupIndex + 1;
        if (nextIdx >= state.setupOrder.length) {
          const firstPlayer = state.players[0];
          updated = {
            ...updated,
            setupIndex: nextIdx,
            lastPlacedSetupVertexId: null,
            activePlayerId: firstPlayer.id,
            currentActorPlayerId: firstPlayer.id,
            turnNumber: 1,
            turnPhase: "PRE_ROLL",
            robberReturnPhase: "MAIN_PHASE",
            hasRolledThisTurn: false
          };
          events.push(
            makeEvent(
              updated,
              events.length,
              "TURN_ENDED",
              firstPlayer.id,
              `Setup complete! Turn 1 begins \u2014 ${firstPlayer.name} may roll 2d6 or play a Knight.`
            )
          );
        } else {
          const nextPlayerId = state.setupOrder[nextIdx];
          const nextPhase = nextIdx < state.players.length ? "SETUP_R1_SETTLEMENT" : "SETUP_R2_SETTLEMENT";
          updated = {
            ...updated,
            setupIndex: nextIdx,
            lastPlacedSetupVertexId: null,
            activePlayerId: nextPlayerId,
            currentActorPlayerId: nextPlayerId,
            turnPhase: nextPhase
          };
        }
      } else if (isFree) {
        const remainingFree = state.roadBuildingRemaining - 1;
        const updatedActor = newPlayers.find((p) => p.id === actor.id);
        const furtherLegalEdges = getLegalRoadEdgeIds(nextBoard, actor.id);
        if (remainingFree <= 0 || updatedActor.remainingPieces.roads <= 0 || furtherLegalEdges.length === 0) {
          updated = {
            ...updated,
            roadBuildingRemaining: 0,
            turnPhase: "MAIN_PHASE"
          };
        } else {
          updated = {
            ...updated,
            roadBuildingRemaining: remainingFree,
            turnPhase: "ROAD_BUILDING_FREE"
          };
        }
      }
      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain || isFree ? actor.id : null
      );
      return { ok: true, state: finalState, events };
    }
    case "UPGRADE_CITY": {
      const isMain = state.turnPhase === "MAIN_PHASE";
      const isSbp = state.turnPhase === "SPECIAL_BUILDING_PHASE";
      if (!isMain && !isSbp) {
        return fail(state, `Cannot upgrade a city during ${state.turnPhase}.`);
      }
      if (isMain && state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can upgrade cities.");
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, "It is not your turn in the Special Building Phase.");
      }
      if (actor.remainingPieces.cities <= 0) {
        return fail(state, "You have no City pieces remaining (max 4).");
      }
      if (!hasResources(actor.resources, BUILD_COSTS.city)) {
        return fail(state, "Need 2 Wheat and 3 Ore to upgrade to a City.");
      }
      const vertex = state.board.vertices.find((v) => v.id === action.vertexId);
      if (!vertex || vertex.ownerId !== actor.id || vertex.building !== "settlement") {
        return fail(state, "You must select one of your existing Settlements to upgrade.");
      }
      const newVertices = state.board.vertices.map(
        (v) => v.id === action.vertexId ? { ...v, building: "city" } : v
      );
      const newResources = subtractResources(actor.resources, BUILD_COSTS.city);
      const newBank = addResources(state.bankResources, BUILD_COSTS.city);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        remainingPieces: {
          ...p.remainingPieces,
          cities: p.remainingPieces.cities - 1,
          settlements: Math.min(MAX_PIECES.settlements, p.remainingPieces.settlements + 1)
        }
      }));
      const events = [
        makeEvent(
          state,
          0,
          "CITY_UPGRADED",
          actor.id,
          `${actor.name} upgraded Settlement ${action.vertexId} to a City (1 Settlement returned to supply).`
        )
      ];
      const updated = {
        ...state,
        board: { ...state.board, vertices: newVertices },
        players: newPlayers,
        bankResources: newBank
      };
      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain ? actor.id : null
      );
      return { ok: true, state: finalState, events };
    }
    case "ROLL_DICE": {
      if (state.turnPhase !== "PRE_ROLL") {
        return fail(state, `Cannot roll dice during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can roll the dice.");
      }
      const r1 = nextRngInt(state.rngSeed, state.rngCursor, 6);
      const r2 = nextRngInt(state.rngSeed, r1.nextCursor, 6);
      const d1 = r1.value + 1;
      const d2 = r2.value + 1;
      const sum = d1 + d2;
      const events = [
        makeEvent(
          state,
          0,
          "DICE_ROLLED",
          actor.id,
          `${actor.name} rolled ${d1} + ${d2} = ${sum}.`
        )
      ];
      if (sum === 7) {
        const startIdx = state.players.findIndex((p) => p.id === actor.id);
        const discardQueue = [];
        const newPlayers2 = state.players.map((p) => ({ ...p, pendingDiscardCount: 0 }));
        for (let offset = 0; offset < state.players.length; offset++) {
          const idx = (startIdx + offset) % state.players.length;
          const p = newPlayers2[idx];
          const count = totalResources(p.resources);
          if (count > 7) {
            const toDiscard = Math.floor(count / 2);
            newPlayers2[idx] = { ...p, pendingDiscardCount: toDiscard };
            discardQueue.push(p.id);
            events.push(
              makeEvent(
                state,
                events.length,
                "DISCARD_REQUIRED",
                p.id,
                `${p.name} holds ${count} cards and must discard ${toDiscard}.`
              )
            );
          }
        }
        const nextPhase = discardQueue.length > 0 ? "ROLL_7_DISCARD" : "MOVE_ROBBER";
        const nextActor = discardQueue.length > 0 ? discardQueue[0] : actor.id;
        const nextState2 = {
          ...state,
          players: newPlayers2,
          lastDiceRoll: [d1, d2],
          rngCursor: r2.nextCursor,
          hasRolledThisTurn: true,
          robberReturnPhase: "MAIN_PHASE",
          discardQueue,
          turnPhase: nextPhase,
          currentActorPlayerId: nextActor,
          eventLog: [...state.eventLog, ...events]
        };
        return { ok: true, state: nextState2, events };
      }
      const demandByRes = {
        wood: {},
        brick: {},
        sheep: {},
        wheat: {},
        ore: {}
      };
      const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
      for (const hex of state.board.hexes) {
        if (hex.numberToken !== sum || hex.resource === "desert") continue;
        if (hex.id === state.board.robberHexId) continue;
        for (const vid of hex.vertexIds) {
          const v = vertexById.get(vid);
          if (!v || !v.ownerId || v.building === "none") continue;
          const amount = v.building === "city" ? 2 : 1;
          demandByRes[hex.resource][v.ownerId] = (demandByRes[hex.resource][v.ownerId] ?? 0) + amount;
        }
      }
      let newBank = { ...state.bankResources };
      const gainedByPlayer = /* @__PURE__ */ new Map();
      for (const p of state.players) {
        gainedByPlayer.set(p.id, { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });
      }
      for (const res of TRADE_RESOURCES) {
        const claims = Object.entries(demandByRes[res]).filter(([, amt]) => amt > 0);
        if (claims.length === 0) continue;
        const totalDemand = claims.reduce((acc, [, amt]) => acc + amt, 0);
        const available = newBank[res];
        if (totalDemand <= available) {
          for (const [pid, amt] of claims) {
            gainedByPlayer.get(pid)[res] += amt;
          }
          newBank[res] = available - totalDemand;
        } else if (claims.length === 1) {
          const [pid] = claims[0];
          if (available > 0) {
            gainedByPlayer.get(pid)[res] += available;
            newBank[res] = 0;
          }
          events.push(
            makeEvent(
              state,
              events.length,
              "BANK_SHORTAGE",
              pid,
              `Bank shortage on ${res}: single claimant received the remaining ${available}.`
            )
          );
        } else {
          events.push(
            makeEvent(
              state,
              events.length,
              "BANK_SHORTAGE",
              null,
              `Bank shortage on ${res} (${totalDemand} demanded, ${available} left): nobody received ${res}.`
            )
          );
        }
      }
      const newPlayers = state.players.map((p) => {
        const g = gainedByPlayer.get(p.id);
        if (totalResources(g) > 0) {
          events.push(
            makeEvent(
              state,
              events.length,
              "RESOURCES_PRODUCED",
              p.id,
              `${p.name} collected ${formatResourceBag(g)}.`
            )
          );
          return { ...p, resources: addResources(p.resources, g) };
        }
        return p;
      });
      const nextState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        lastDiceRoll: [d1, d2],
        rngCursor: r2.nextCursor,
        hasRolledThisTurn: true,
        robberReturnPhase: "MAIN_PHASE",
        turnPhase: "MAIN_PHASE",
        currentActorPlayerId: actor.id,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "DISCARD_RESOURCES": {
      if (state.turnPhase !== "ROLL_7_DISCARD") {
        return fail(state, `Cannot discard cards during ${state.turnPhase}.`);
      }
      if (state.discardQueue[0] !== actor.id) {
        return fail(state, "It is not your turn to discard.");
      }
      if (!isValidNonNegativeBag(action.resources)) {
        return fail(state, "Discard amounts must be non-negative integers.");
      }
      const discardTotal = totalResources(action.resources);
      if (discardTotal !== actor.pendingDiscardCount) {
        return fail(
          state,
          `Must discard strictly ${actor.pendingDiscardCount} cards (got ${discardTotal}).`
        );
      }
      if (!hasResources(actor.resources, action.resources)) {
        return fail(state, "You cannot discard cards you do not hold.");
      }
      const remainingQueue = state.discardQueue.slice(1);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: subtractResources(p.resources, action.resources),
        pendingDiscardCount: 0
      }));
      const newBank = addResources(state.bankResources, action.resources);
      const events = [
        makeEvent(
          state,
          0,
          "RESOURCES_DISCARDED",
          actor.id,
          `${actor.name} discarded ${discardTotal} cards (${formatResourceBag(action.resources)}).`
        )
      ];
      const nextPhase = remainingQueue.length > 0 ? "ROLL_7_DISCARD" : "MOVE_ROBBER";
      const nextActor = remainingQueue.length > 0 ? remainingQueue[0] : state.activePlayerId;
      const nextState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        discardQueue: remainingQueue,
        turnPhase: nextPhase,
        currentActorPlayerId: nextActor,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "MOVE_ROBBER": {
      if (state.turnPhase !== "MOVE_ROBBER") {
        return fail(state, `Cannot move the Robber during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can move the Robber.");
      }
      const check = canMoveRobber(state.board, action.targetHexId);
      if (!check.valid) {
        return fail(state, check.reason ?? "Invalid Robber target hex.");
      }
      const nextBoard = { ...state.board, robberHexId: action.targetHexId };
      const candidates = getStealCandidateIds(
        nextBoard,
        state.players,
        actor.id,
        action.targetHexId
      );
      const events = [
        makeEvent(
          state,
          0,
          "ROBBER_MOVED",
          actor.id,
          `${actor.name} moved the Robber to ${action.targetHexId}.`
        )
      ];
      if (candidates.length === 0) {
        events.push(
          makeEvent(
            state,
            events.length,
            "STEAL_SKIPPED",
            actor.id,
            `No adjacent opponent holds resources on ${action.targetHexId}; skipping steal.`
          )
        );
        const nextState2 = {
          ...state,
          board: nextBoard,
          stealCandidateIds: [],
          turnPhase: state.robberReturnPhase,
          currentActorPlayerId: actor.id,
          eventLog: [...state.eventLog, ...events]
        };
        return { ok: true, state: nextState2, events };
      }
      const nextState = {
        ...state,
        board: nextBoard,
        stealCandidateIds: candidates,
        turnPhase: "STEAL",
        currentActorPlayerId: actor.id,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "STEAL_RESOURCE": {
      if (state.turnPhase !== "STEAL") {
        return fail(state, `Cannot steal a resource during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can steal a resource.");
      }
      if (!state.stealCandidateIds.includes(action.victimPlayerId)) {
        return fail(state, "Selected player is not an eligible steal target on the Robber hex.");
      }
      const victim = getPlayerById(state, action.victimPlayerId);
      if (!victim || totalResources(victim.resources) === 0) {
        return fail(state, "Victim has no resource cards to steal.");
      }
      const pool = [];
      for (const r of TRADE_RESOURCES) {
        for (let i = 0; i < victim.resources[r]; i++) pool.push(r);
      }
      const pick = nextRngInt(state.rngSeed, state.rngCursor, pool.length);
      const stolen = pool[pick.value];
      const delta = { ...EMPTY_RESOURCE_BAG, [stolen]: 1 };
      let newPlayers = updatePlayer(state.players, victim.id, (p) => ({
        ...p,
        resources: subtractResources(p.resources, delta)
      }));
      newPlayers = updatePlayer(newPlayers, actor.id, (p) => ({
        ...p,
        resources: addResources(p.resources, delta)
      }));
      const events = [
        makeEvent(
          state,
          0,
          "RESOURCE_STOLEN",
          actor.id,
          `${actor.name} stole 1 random resource from ${victim.name}.`
        )
      ];
      const nextState = {
        ...state,
        players: newPlayers,
        rngCursor: pick.nextCursor,
        stealCandidateIds: [],
        turnPhase: state.robberReturnPhase,
        currentActorPlayerId: actor.id,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "BUY_DEV_CARD": {
      const isMain = state.turnPhase === "MAIN_PHASE";
      const isSbp = state.turnPhase === "SPECIAL_BUILDING_PHASE";
      if (!isMain && !isSbp) {
        return fail(state, `Cannot buy a Development Card during ${state.turnPhase}.`);
      }
      if (isMain && state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can buy Development Cards.");
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, "It is not your turn in the Special Building Phase.");
      }
      if (state.devCardDeck.length === 0) {
        return fail(state, "The Development Card deck is empty.");
      }
      if (!hasResources(actor.resources, BUILD_COSTS.devCard)) {
        return fail(state, "Need 1 Sheep, 1 Wheat, and 1 Ore to buy a Development Card.");
      }
      const [drawn, ...restDeck] = state.devCardDeck;
      const stampedCard = {
        ...drawn,
        boughtTurnNumber: state.turnNumber
      };
      const newResources = subtractResources(actor.resources, BUILD_COSTS.devCard);
      const newBank = addResources(state.bankResources, BUILD_COSTS.devCard);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        devCards: [...p.devCards, stampedCard]
      }));
      const events = [
        makeEvent(
          state,
          0,
          "DEV_CARD_BOUGHT",
          actor.id,
          `${actor.name} bought a Development Card (${restDeck.length} left in deck).`
        )
      ];
      const updated = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        devCardDeck: restDeck
      };
      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain ? actor.id : null
      );
      return { ok: true, state: finalState, events };
    }
    case "PLAY_KNIGHT": {
      const isPre = state.turnPhase === "PRE_ROLL";
      const isMain = state.turnPhase === "MAIN_PHASE";
      if (!isPre && !isMain) {
        return fail(state, `Cannot play a Knight during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can play a Knight.");
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, "You may only play 1 non-VP Development Card per turn.");
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== "knight") {
        return fail(state, "Knight card not found in your hand.");
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, "Cannot play a Development Card bought on the same turn.");
      }
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        devCards: p.devCards.filter((c) => c.id !== card.id),
        playedKnights: p.playedKnights + 1,
        devCardPlayedThisTurn: true
      }));
      const events = [
        makeEvent(
          state,
          0,
          "DEV_CARD_PLAYED",
          actor.id,
          `${actor.name} played a Knight!`
        )
      ];
      const returnPhase = isPre ? "PRE_ROLL" : "MAIN_PHASE";
      const updated = {
        ...state,
        players: newPlayers,
        turnPhase: "MOVE_ROBBER",
        robberReturnPhase: returnPhase,
        currentActorPlayerId: actor.id,
        activeTradeOffer: null
      };
      const finalState = syncAwardsAndScores(updated, events, actor.id);
      return { ok: true, state: finalState, events };
    }
    case "PLAY_ROAD_BUILDING": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, `Cannot play Road Building during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can play Road Building.");
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, "You may only play 1 non-VP Development Card per turn.");
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== "road-building") {
        return fail(state, "Road Building card not found in your hand.");
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, "Cannot play a Development Card bought on the same turn.");
      }
      const legalEdges = getLegalRoadEdgeIds(state.board, actor.id);
      if (actor.remainingPieces.roads <= 0 || legalEdges.length === 0) {
        return fail(state, "No legal road placements or remaining road pieces available.");
      }
      const grantCount = Math.min(2, actor.remainingPieces.roads);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        devCards: p.devCards.filter((c) => c.id !== card.id),
        devCardPlayedThisTurn: true
      }));
      const events = [
        makeEvent(
          state,
          0,
          "DEV_CARD_PLAYED",
          actor.id,
          `${actor.name} played Road Building (place up to ${grantCount} free road${grantCount === 1 ? "" : "s"}).`
        )
      ];
      const nextState = {
        ...state,
        players: newPlayers,
        turnPhase: "ROAD_BUILDING_FREE",
        roadBuildingRemaining: grantCount,
        currentActorPlayerId: actor.id,
        activeTradeOffer: null,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "PLAY_YEAR_OF_PLENTY": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, `Cannot play Year of Plenty during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can play Year of Plenty.");
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, "You may only play 1 non-VP Development Card per turn.");
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== "year-of-plenty") {
        return fail(state, "Year of Plenty card not found in your hand.");
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, "Cannot play a Development Card bought on the same turn.");
      }
      if (!TRADE_RESOURCES.includes(action.resource1) || !TRADE_RESOURCES.includes(action.resource2)) {
        return fail(state, "Invalid resources chosen for Year of Plenty.");
      }
      if (action.resource1 === action.resource2) {
        if (state.bankResources[action.resource1] < 2) {
          return fail(
            state,
            `Bank only has ${state.bankResources[action.resource1]} ${action.resource1} remaining.`
          );
        }
      } else {
        if (state.bankResources[action.resource1] < 1) {
          return fail(state, `Bank has no ${action.resource1} remaining.`);
        }
        if (state.bankResources[action.resource2] < 1) {
          return fail(state, `Bank has no ${action.resource2} remaining.`);
        }
      }
      const gain = {
        ...EMPTY_RESOURCE_BAG,
        [action.resource1]: action.resource1 === action.resource2 ? 2 : 1,
        [action.resource2]: action.resource1 === action.resource2 ? 2 : 1
      };
      const newBank = subtractResources(state.bankResources, gain);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: addResources(p.resources, gain),
        devCards: p.devCards.filter((c) => c.id !== card.id),
        devCardPlayedThisTurn: true
      }));
      const events = [
        makeEvent(
          state,
          0,
          "DEV_CARD_PLAYED",
          actor.id,
          `${actor.name} played Year of Plenty and took ${formatResourceBag(gain)}.`
        )
      ];
      const nextState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "PLAY_MONOPOLY": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, `Cannot play Monopoly during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can play Monopoly.");
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, "You may only play 1 non-VP Development Card per turn.");
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== "monopoly") {
        return fail(state, "Monopoly card not found in your hand.");
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, "Cannot play a Development Card bought on the same turn.");
      }
      if (!TRADE_RESOURCES.includes(action.resource)) {
        return fail(state, "Invalid resource chosen for Monopoly.");
      }
      let totalClaimed = 0;
      const newPlayers = state.players.map((p) => {
        if (p.id === actor.id) return p;
        const amt = p.resources[action.resource];
        if (amt <= 0) return p;
        totalClaimed += amt;
        return {
          ...p,
          resources: { ...p.resources, [action.resource]: 0 }
        };
      });
      const finalPlayers = updatePlayer(newPlayers, actor.id, (p) => ({
        ...p,
        resources: {
          ...p.resources,
          [action.resource]: p.resources[action.resource] + totalClaimed
        },
        devCards: p.devCards.filter((c) => c.id !== card.id),
        devCardPlayedThisTurn: true
      }));
      const events = [
        makeEvent(
          state,
          0,
          "DEV_CARD_PLAYED",
          actor.id,
          `${actor.name} played Monopoly on ${action.resource} and collected ${totalClaimed} card${totalClaimed === 1 ? "" : "s"}.`
        )
      ];
      const nextState = {
        ...state,
        players: finalPlayers,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "MARITIME_TRADE": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, "Maritime trading is only allowed during Main Phase.");
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can trade with the bank or ports.");
      }
      if (!TRADE_RESOURCES.includes(action.giveResource) || !TRADE_RESOURCES.includes(action.receiveResource)) {
        return fail(state, "Invalid resource type for maritime trade.");
      }
      if (action.giveResource === action.receiveResource) {
        return fail(state, "Cannot trade a resource for itself.");
      }
      const rates = getPlayerPortRates(state.board, actor.id);
      const requiredRate = rates[action.giveResource];
      if (action.giveAmount !== requiredRate) {
        return fail(
          state,
          `Your best rate for ${action.giveResource} is ${requiredRate}:1.`
        );
      }
      if (actor.resources[action.giveResource] < requiredRate) {
        return fail(
          state,
          `Need ${requiredRate} ${action.giveResource} to execute this trade.`
        );
      }
      if (state.bankResources[action.receiveResource] < 1) {
        return fail(state, `Bank has no ${action.receiveResource} left.`);
      }
      const giveBag = { ...EMPTY_RESOURCE_BAG, [action.giveResource]: requiredRate };
      const receiveBag = { ...EMPTY_RESOURCE_BAG, [action.receiveResource]: 1 };
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: addResources(subtractResources(p.resources, giveBag), receiveBag)
      }));
      const newBank = subtractResources(addResources(state.bankResources, giveBag), receiveBag);
      const events = [
        makeEvent(
          state,
          0,
          "MARITIME_TRADE",
          actor.id,
          `${actor.name} traded ${requiredRate} ${action.giveResource} for 1 ${action.receiveResource} (${requiredRate}:1).`
        )
      ];
      const nextState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "PROPOSE_TRADE": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, "Player trades are only allowed during Main Phase.");
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can propose a domestic trade.");
      }
      if (state.activeTradeOffer && state.activeTradeOffer.status === "open") {
        return fail(state, "Resolve or cancel the current open trade offer first.");
      }
      const bagCheck = validateDomesticTradeBags(action.give, action.receive);
      if (!bagCheck.valid) {
        return fail(state, bagCheck.reason ?? "Invalid trade offer.");
      }
      if (!hasResources(actor.resources, action.give)) {
        return fail(state, "You do not hold all the resources you offered to give.");
      }
      const otherIds = state.players.filter((p) => p.id !== actor.id).map((p) => p.id);
      const targets = action.targetPlayerIds && action.targetPlayerIds.length > 0 ? action.targetPlayerIds.filter((id) => otherIds.includes(id)) : otherIds;
      if (targets.length === 0) {
        return fail(state, "Select at least one opponent to trade with.");
      }
      const responses = {};
      for (const tid of targets) responses[tid] = "pending";
      const offer = {
        id: `tr_${state.turnNumber}_${state.eventLog.length + 1}`,
        fromPlayerId: actor.id,
        targetPlayerIds: targets,
        give: { ...action.give },
        receive: { ...action.receive },
        responses,
        status: "open",
        isCounter: false,
        parentOfferId: null
      };
      const events = [
        makeEvent(
          state,
          0,
          "TRADE_PROPOSED",
          actor.id,
          `${actor.name} offers ${formatResourceBag(offer.give)} for ${formatResourceBag(offer.receive)}.`
        )
      ];
      const nextState = {
        ...state,
        activeTradeOffer: offer,
        botTradeProposalsThisTurn: actor.isBot ? state.botTradeProposalsThisTurn + 1 : state.botTradeProposalsThisTurn,
        currentActorPlayerId: nextPendingTradeActor(offer, state.activePlayerId),
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "RESPOND_TRADE": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, "No trade responses allowed outside Main Phase.");
      }
      const offer = state.activeTradeOffer;
      if (!offer || offer.status !== "open" || offer.id !== action.offerId) {
        return fail(state, "That trade offer is no longer open.");
      }
      if (!offer.targetPlayerIds.includes(actor.id)) {
        return fail(state, "You are not a recipient of this trade offer.");
      }
      if (offer.responses[actor.id] !== "pending") {
        return fail(state, "You already responded to this trade offer.");
      }
      const events = [];
      if (action.response === "counter") {
        if (!action.counterGive || !action.counterReceive) {
          return fail(state, "Counter-offer requires both give and receive bags.");
        }
        const bagCheck = validateDomesticTradeBags(
          action.counterGive,
          action.counterReceive
        );
        if (!bagCheck.valid) {
          return fail(state, bagCheck.reason ?? "Invalid counter-offer.");
        }
        if (!hasResources(actor.resources, action.counterGive)) {
          return fail(state, "You do not hold all cards in your counter-offer.");
        }
        const counterOffer = {
          id: `tr_${state.turnNumber}_${state.eventLog.length + 1}`,
          fromPlayerId: actor.id,
          targetPlayerIds: [offer.fromPlayerId],
          give: { ...action.counterGive },
          receive: { ...action.counterReceive },
          responses: { [offer.fromPlayerId]: "pending" },
          status: "open",
          isCounter: true,
          parentOfferId: offer.id
        };
        events.push(
          makeEvent(
            state,
            0,
            "TRADE_RESPONDED",
            actor.id,
            `${actor.name} countered: gives ${formatResourceBag(counterOffer.give)} for ${formatResourceBag(counterOffer.receive)}.`
          )
        );
        const nextState2 = {
          ...state,
          activeTradeOffer: counterOffer,
          currentActorPlayerId: offer.fromPlayerId,
          eventLog: [...state.eventLog, ...events]
        };
        return { ok: true, state: nextState2, events };
      }
      if (action.response === "accept" && !hasResources(actor.resources, offer.receive)) {
        return fail(state, "You do not hold the requested resources to accept this trade.");
      }
      const updatedResponses = {
        ...offer.responses,
        [actor.id]: action.response === "accept" ? "accepted" : "rejected"
      };
      const allRejected = Object.values(updatedResponses).every((s) => s === "rejected");
      events.push(
        makeEvent(
          state,
          0,
          "TRADE_RESPONDED",
          actor.id,
          `${actor.name} ${action.response === "accept" ? "accepted" : "declined"} the trade offer.`
        )
      );
      if (offer.isCounter && action.response === "accept") {
        const sender = getPlayerById(state, offer.fromPlayerId);
        if (!sender || !hasResources(sender.resources, offer.give)) {
          return fail(state, "Counter-offer sender no longer holds those resources.");
        }
        let newPlayers = updatePlayer(state.players, sender.id, (p) => ({
          ...p,
          resources: addResources(subtractResources(p.resources, offer.give), offer.receive)
        }));
        newPlayers = updatePlayer(newPlayers, actor.id, (p) => ({
          ...p,
          resources: addResources(subtractResources(p.resources, offer.receive), offer.give)
        }));
        events.push(
          makeEvent(
            state,
            events.length,
            "TRADE_FINALIZED",
            actor.id,
            `Trade completed between ${sender.name} and ${actor.name}!`
          )
        );
        const nextState2 = {
          ...state,
          players: newPlayers,
          activeTradeOffer: null,
          currentActorPlayerId: state.activePlayerId,
          eventLog: [...state.eventLog, ...events]
        };
        return { ok: true, state: nextState2, events };
      }
      const updatedOffer = {
        ...offer,
        responses: updatedResponses,
        status: allRejected ? "rejected" : "open"
      };
      const nextRejected = action.response === "reject" ? [
        ...state.rejectedTradeSignatures,
        tradeSignature(offer.fromPlayerId, offer.give, offer.receive)
      ] : state.rejectedTradeSignatures;
      const nextState = {
        ...state,
        activeTradeOffer: allRejected ? null : updatedOffer,
        rejectedTradeSignatures: nextRejected,
        currentActorPlayerId: allRejected ? state.activePlayerId : nextPendingTradeActor(updatedOffer, state.activePlayerId),
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "FINALIZE_TRADE": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, "Trades can only be finalized during Main Phase.");
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can finalize a trade.");
      }
      const offer = state.activeTradeOffer;
      if (!offer || offer.status !== "open" || offer.id !== action.offerId) {
        return fail(state, "Trade offer is no longer open.");
      }
      if (offer.fromPlayerId !== actor.id) {
        return fail(state, "Respond to this counter-offer directly instead of finalizing.");
      }
      if (offer.responses[action.partnerPlayerId] !== "accepted") {
        return fail(state, "Selected player has not accepted this trade offer.");
      }
      const partner = getPlayerById(state, action.partnerPlayerId);
      if (!partner) {
        return fail(state, "Trade partner not found.");
      }
      if (!hasResources(actor.resources, offer.give) || !hasResources(partner.resources, offer.receive)) {
        return fail(state, "One or both players no longer hold the required cards.");
      }
      let newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: addResources(subtractResources(p.resources, offer.give), offer.receive)
      }));
      newPlayers = updatePlayer(newPlayers, partner.id, (p) => ({
        ...p,
        resources: addResources(subtractResources(p.resources, offer.receive), offer.give)
      }));
      const events = [
        makeEvent(
          state,
          0,
          "TRADE_FINALIZED",
          actor.id,
          `${actor.name} traded ${formatResourceBag(offer.give)} to ${partner.name} for ${formatResourceBag(offer.receive)}.`
        )
      ];
      const nextState = {
        ...state,
        players: newPlayers,
        activeTradeOffer: null,
        currentActorPlayerId: state.activePlayerId,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "CANCEL_TRADE": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, "No trade to cancel outside Main Phase.");
      }
      const offer = state.activeTradeOffer;
      if (!offer) {
        return fail(state, "There is no active trade offer to cancel.");
      }
      if (state.activePlayerId !== actor.id && offer.fromPlayerId !== actor.id) {
        return fail(state, "Only the trade sender or active player can cancel.");
      }
      const events = [
        makeEvent(
          state,
          0,
          "TRADE_CANCELLED",
          actor.id,
          `${actor.name} cancelled the trade offer.`
        )
      ];
      const nextState = {
        ...state,
        activeTradeOffer: null,
        currentActorPlayerId: state.activePlayerId,
        eventLog: [...state.eventLog, ...events]
      };
      return { ok: true, state: nextState, events };
    }
    case "END_TURN": {
      if (state.turnPhase !== "MAIN_PHASE") {
        return fail(state, `Cannot end turn during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, "Only the active player can end the turn.");
      }
      const events = [];
      if (state.activeTradeOffer) {
        events.push(
          makeEvent(
            state,
            events.length,
            "TRADE_CANCELLED",
            actor.id,
            `Pending trade offer auto-cleared as ${actor.name} ended their turn.`
          )
        );
      }
      events.push(
        makeEvent(
          state,
          events.length,
          "TURN_ENDED",
          actor.id,
          `${actor.name} ended their turn.`
        )
      );
      if (state.board.mode === "6p" && state.sixPlayerRuleVariant === "special-build-phase") {
        const curIdx = state.players.findIndex((p) => p.id === actor.id);
        const sbpQueue = [];
        for (let offset = 1; offset < state.players.length; offset++) {
          sbpQueue.push(state.players[(curIdx + offset) % state.players.length].id);
        }
        const firstSbp = getPlayerById(state, sbpQueue[0]);
        events.push(
          makeEvent(
            state,
            events.length,
            "SPECIAL_BUILD_START",
            firstSbp.id,
            `Special Building Phase begins \u2014 ${firstSbp.name} may build/buy or pass.`
          )
        );
        const nextState = {
          ...state,
          activeTradeOffer: null,
          botTradeProposalsThisTurn: 0,
          botActionsThisTurn: 0,
          rejectedTradeSignatures: [],
          specialBuildQueue: sbpQueue,
          turnPhase: "SPECIAL_BUILDING_PHASE",
          currentActorPlayerId: sbpQueue[0],
          eventLog: [...state.eventLog, ...events]
        };
        return { ok: true, state: nextState, events };
      }
      const advanced = advanceToNextRegularTurn(
        {
          ...state,
          activeTradeOffer: null,
          botTradeProposalsThisTurn: 0,
          botActionsThisTurn: 0,
          rejectedTradeSignatures: []
        },
        events
      );
      return {
        ok: true,
        state: {
          ...advanced,
          currentActorPlayerId: getNextActingPlayerId(advanced),
          eventLog: [...state.eventLog, ...events]
        },
        events
      };
    }
    case "PASS_SPECIAL_BUILD": {
      if (state.turnPhase !== "SPECIAL_BUILDING_PHASE") {
        return fail(state, "Not currently in the Special Building Phase.");
      }
      if (state.specialBuildQueue[0] !== actor.id) {
        return fail(state, "It is not your turn in the Special Building Phase.");
      }
      const events = [
        makeEvent(
          state,
          0,
          "SPECIAL_BUILD_PASSED",
          actor.id,
          `${actor.name} finished their Special Building turn.`
        )
      ];
      const remaining = state.specialBuildQueue.slice(1);
      if (remaining.length > 0) {
        const nextState = {
          ...state,
          specialBuildQueue: remaining,
          currentActorPlayerId: remaining[0],
          eventLog: [...state.eventLog, ...events]
        };
        return { ok: true, state: nextState, events };
      }
      const advanced = advanceToNextRegularTurn(state, events);
      return {
        ok: true,
        state: { ...advanced, eventLog: [...state.eventLog, ...events] },
        events
      };
    }
    default: {
      return fail(state, "Unsupported action type.");
    }
  }
}

// server/engine/diagnostics.ts
var SEEDS_PER_MODE = 25;
function makeSeeds(mode, count) {
  const prefix = mode === "4p" ? "DIAG-4P" : "DIAG-6P";
  return Array.from(
    { length: count },
    (_, i) => `${prefix}-${String(i + 1).padStart(2, "0")}-X${(i * 37 + 11) % 97}`
  );
}
function boardsStructurallyEqual(a, b) {
  if (a.robberHexId !== b.robberHexId) return false;
  if (a.hexes.length !== b.hexes.length) return false;
  for (let i = 0; i < a.hexes.length; i++) {
    if (a.hexes[i].id !== b.hexes[i].id || a.hexes[i].resource !== b.hexes[i].resource || a.hexes[i].numberToken !== b.hexes[i].numberToken) {
      return false;
    }
  }
  for (let i = 0; i < a.ports.length; i++) {
    if (a.ports[i].id !== b.ports[i].id || a.ports[i].type !== b.ports[i].type || a.ports[i].edgeId !== b.ports[i].edgeId) {
      return false;
    }
  }
  return true;
}
function checkTokenMultiset(board, expected) {
  const actual = board.hexes.map((h) => h.numberToken).filter((t) => t !== null).sort((a, b) => a - b);
  const exp = [...expected].sort((a, b) => a - b);
  if (actual.length !== exp.length) return false;
  return actual.every((v, i) => v === exp[i]);
}
function checkPortMultiset(board, expected) {
  const actual = board.ports.map((p) => p.type).sort();
  const exp = [...expected].sort();
  if (actual.length !== exp.length) return false;
  return actual.every((v, i) => v === exp[i]);
}
function checkResourceCounts(board, expected) {
  return Object.keys(expected).every(
    (k) => board.stats.resourceCounts[k] === expected[k]
  );
}
function verifyGraphSymmetry(mode) {
  const topo = buildBoardTopology(mode);
  const spec = MODE_SPEC[mode];
  if (topo.hexes.length !== spec.hexCount || topo.vertices.length !== spec.vertexCount || topo.edges.length !== spec.edgeCount || topo.coastalEdgeIds.length !== spec.coastalEdgeCount) {
    return {
      ok: false,
      detail: `${mode.toUpperCase()} counts mismatch: H=${topo.hexes.length}, V=${topo.vertices.length}, E=${topo.edges.length}, C=${topo.coastalEdgeIds.length}`
    };
  }
  for (const h of topo.hexes) {
    for (const nId of h.neighborHexIds) {
      const n = topo.hexById.get(nId);
      if (!n || !n.neighborHexIds.includes(h.id)) {
        return { ok: false, detail: `Asymmetric hex edge ${h.id} <-> ${nId}` };
      }
    }
  }
  for (const v of topo.vertices) {
    for (const nVid of v.adjacentVertexIds) {
      const nv = topo.vertexById.get(nVid);
      if (!nv || !nv.adjacentVertexIds.includes(v.id)) {
        return {
          ok: false,
          detail: `Asymmetric vertex edge ${v.id} <-> ${nVid}`
        };
      }
    }
    if (v.adjacentHexIds.length < 1 || v.adjacentHexIds.length > 3) {
      return {
        ok: false,
        detail: `Invalid vertex degree for ${v.id}: ${v.adjacentHexIds.length} hexes`
      };
    }
  }
  for (const e of topo.edges) {
    const v1 = topo.vertexById.get(e.v1);
    const v2 = topo.vertexById.get(e.v2);
    if (!v1 || !v2 || !v1.edgeIds.includes(e.id) || !v2.edgeIds.includes(e.id)) {
      return { ok: false, detail: `Broken edge incidence on ${e.id}` };
    }
  }
  return {
    ok: true,
    detail: `${mode.toUpperCase()}: ${topo.hexes.length}H / ${topo.vertices.length}V / ${topo.edges.length}E / ${topo.coastalEdgeIds.length} coastal`
  };
}
function completeSetup(initial) {
  let s = initial;
  for (let i = 0; i < s.setupOrder.length; i++) {
    const pid = s.currentActorPlayerId;
    const vIds = getLegalSettlementVertexIds(s.board, pid, true);
    if (vIds.length === 0) throw new Error("No legal setup settlement vertex found.");
    const r1 = applyAction(s, { type: "PLACE_SETTLEMENT", playerId: pid, vertexId: vIds[0] });
    if (!r1.ok) throw new Error(`Setup settlement failed: ${r1.error}`);
    s = r1.state;
    const eIds = getLegalRoadEdgeIds(s.board, pid, s.lastPlacedSetupVertexId);
    if (eIds.length === 0) throw new Error("No legal setup road edge found.");
    const r2 = applyAction(s, { type: "PLACE_ROAD", playerId: pid, edgeId: eIds[0] });
    if (!r2.ok) throw new Error(`Setup road failed: ${r2.error}`);
    s = r2.state;
  }
  return s;
}
function findSimpleEdgeChain(board, len) {
  const adj = /* @__PURE__ */ new Map();
  for (const e of board.edges) {
    if (!adj.has(e.v1)) adj.set(e.v1, []);
    if (!adj.has(e.v2)) adj.set(e.v2, []);
    adj.get(e.v1).push({ edgeId: e.id, to: e.v2 });
    adj.get(e.v2).push({ edgeId: e.id, to: e.v1 });
  }
  const usedEdges = /* @__PURE__ */ new Set();
  const usedVerts = /* @__PURE__ */ new Set();
  const path2 = [];
  const dfs = (v) => {
    if (path2.length === len) return true;
    for (const next of adj.get(v) ?? []) {
      if (usedEdges.has(next.edgeId) || usedVerts.has(next.to)) continue;
      usedEdges.add(next.edgeId);
      usedVerts.add(next.to);
      path2.push(next.edgeId);
      if (dfs(next.to)) return true;
      path2.pop();
      usedVerts.delete(next.to);
      usedEdges.delete(next.edgeId);
    }
    return false;
  };
  for (const v of adj.keys()) {
    usedVerts.add(v);
    if (dfs(v)) return [...path2];
    usedVerts.delete(v);
  }
  return null;
}
function runRulesEngineUnitTests() {
  const tests = [];
  try {
    let s = createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-SETUP-1" });
    const expectedOrder = ["p1", "p2", "p3", "p4", "p4", "p3", "p2", "p1"];
    const actualOrder = [];
    let r2MismatchRejected = false;
    let p1FirstVertex = "";
    let p1PaidResources = 0;
    for (let i = 0; i < expectedOrder.length; i++) {
      const pid = s.currentActorPlayerId;
      actualOrder.push(pid);
      const legalVerts = getLegalSettlementVertexIds(s.board, pid, true);
      const vId = legalVerts[0];
      if (i === 0) p1FirstVertex = vId;
      const sRes = applyAction(s, { type: "PLACE_SETTLEMENT", playerId: pid, vertexId: vId });
      if (!sRes.ok) throw new Error(sRes.error);
      s = sRes.state;
      if (i === 7) {
        const r1Edges = s.board.vertices.find((v) => v.id === p1FirstVertex).edgeIds.filter((eid) => !s.board.edges.find((e) => e.id === eid)?.hasRoad);
        if (r1Edges.length > 0) {
          const badRoad = applyAction(s, {
            type: "PLACE_ROAD",
            playerId: "p1",
            edgeId: r1Edges[0]
          });
          r2MismatchRejected = !badRoad.ok;
        }
        p1PaidResources = totalResources(s.players[0].resources);
      }
      const rEdges = getLegalRoadEdgeIds(s.board, pid, s.lastPlacedSetupVertexId);
      const rRes = applyAction(s, { type: "PLACE_ROAD", playerId: pid, edgeId: rEdges[0] });
      if (!rRes.ok) throw new Error(rRes.error);
      s = rRes.state;
    }
    const orderOk = expectedOrder.every((p, i) => actualOrder[i] === p);
    const passed = orderOk && r2MismatchRejected && p1PaidResources >= 1 && s.turnPhase === "PRE_ROLL" && s.turnNumber === 1;
    tests.push({
      id: "unit-setup-snake",
      category: "rules",
      label: "Snake Draft, R2 Road Anchor & Starting Payout",
      description: "Verifies reverse snake-draft order, R2 road strictly attached to 2nd settlement, and initial resources granted.",
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed ? `Order exact, wrong R2 road rejected, P1 granted ${p1PaidResources} starting card(s)` : `orderOk=${orderOk}, r2Rejected=${r2MismatchRejected}, p1Paid=${p1PaidResources}, phase=${s.turnPhase}`
    });
  } catch (err) {
    tests.push({
      id: "unit-setup-snake",
      category: "rules",
      label: "Snake Draft, R2 Road Anchor & Starting Payout",
      description: "Snake draft setup verification.",
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  try {
    let s = createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-DIST-2" });
    const v0 = s.board.vertices[0];
    const adjVId = v0.adjacentVertexIds[0];
    const r1 = applyAction(s, { type: "PLACE_SETTLEMENT", playerId: "p1", vertexId: v0.id });
    if (!r1.ok) throw new Error(r1.error);
    s = r1.state;
    const roadEdge = getLegalRoadEdgeIds(s.board, "p1", v0.id)[0];
    s = applyAction(s, { type: "PLACE_ROAD", playerId: "p1", edgeId: roadEdge }).state;
    const badDist = applyAction(s, {
      type: "PLACE_SETTLEMENT",
      playerId: "p2",
      vertexId: adjVId
    });
    let m = completeSetup(createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-CITY-2" }));
    const p1Vert = m.board.vertices.find((v) => v.ownerId === "p1" && v.building === "settlement");
    m = {
      ...m,
      turnPhase: "MAIN_PHASE",
      players: m.players.map(
        (p) => p.id === "p1" ? { ...p, resources: { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 } } : p
      )
    };
    const beforeSettlements = m.players[0].remainingPieces.settlements;
    const beforeCities = m.players[0].remainingPieces.cities;
    const upg = applyAction(m, {
      type: "UPGRADE_CITY",
      playerId: "p1",
      vertexId: p1Vert.id
    });
    const afterSettlements = upg.state.players[0].remainingPieces.settlements;
    const afterCities = upg.state.players[0].remainingPieces.cities;
    const passed = !badDist.ok && upg.ok && afterCities === beforeCities - 1 && afterSettlements === beforeSettlements + 1;
    tests.push({
      id: "unit-distance-city",
      category: "rules",
      label: "Distance Rule & City Settlement Return",
      description: "Rejects adjacent settlements and confirms City upgrade returns 1 Settlement to supply.",
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed ? `Adjacent settlement rejected \xB7 City upgrade: S ${beforeSettlements}\u2192${afterSettlements}, C ${beforeCities}\u2192${afterCities}` : `badDistOk=${badDist.ok}, upgOk=${upg.ok}, S ${beforeSettlements}\u2192${afterSettlements}, C ${beforeCities}\u2192${afterCities}`
    });
  } catch (err) {
    tests.push({
      id: "unit-distance-city",
      category: "rules",
      label: "Distance Rule & City Settlement Return",
      description: "Distance Rule & City supply return.",
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  try {
    const board = generateBalancedBoard("4p", "UNIT-LR-3");
    const chain = findSimpleEdgeChain(board, 6);
    if (!chain) throw new Error("Could not find 6-edge simple chain.");
    const edgeSet = new Set(chain);
    const e2 = board.edges.find((e) => e.id === chain[2]);
    const e3 = board.edges.find((e) => e.id === chain[3]);
    const midVId = e2.v1 === e3.v1 || e2.v1 === e3.v2 ? e2.v1 : e2.v2;
    const intactBoard = {
      ...board,
      edges: board.edges.map(
        (e) => edgeSet.has(e.id) ? { ...e, ownerId: "p1", hasRoad: true } : e
      )
    };
    const intactLen = calculateLongestRoadLength(intactBoard, "p1");
    const splitBoard = {
      ...intactBoard,
      vertices: intactBoard.vertices.map(
        (v) => v.id === midVId ? { ...v, ownerId: "p2", building: "settlement" } : v
      )
    };
    const splitLen = calculateLongestRoadLength(splitBoard, "p1");
    const s = completeSetup(createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-LR-3" }));
    const sIntact = {
      ...s,
      board: intactBoard,
      longestRoadHolder: "p1",
      longestRoadLength: 6
    };
    const p2Chain = findSimpleEdgeChain(splitBoard, 5);
    let passed = intactLen === 6 && splitLen === 3 && Boolean(p2Chain);
    const dropCheck = applyAction(
      {
        ...sIntact,
        turnPhase: "MAIN_PHASE",
        activePlayerId: "p2",
        board: {
          ...intactBoard,
          vertices: intactBoard.vertices.map(
            (v) => v.id === midVId ? { ...v, ownerId: null, building: "none" } : v
          )
        },
        players: sIntact.players.map(
          (p) => p.id === "p2" ? { ...p, resources: { wood: 2, brick: 2, sheep: 2, wheat: 2, ore: 0 } } : p
        )
      },
      { type: "PLACE_ROAD", playerId: "p2", edgeId: "e_fake" }
    );
    const afterSplit = resolveLongestRoad(splitBoard, s.players, "p1");
    passed = passed && !dropCheck.ok && afterSplit.holder === null && afterSplit.lengthsByPlayer.p1 === 3;
    tests.push({
      id: "unit-longest-road",
      category: "rules",
      label: "Longest Road DFS & Opponent Splitting",
      description: "Measures exact simple-path road length (6), verifies opponent settlement splits it (3) and drops claim.",
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed ? `Intact=${intactLen} \u2192 Split=${splitLen}; holder reset to unclaimed` : `intact=${intactLen}, split=${splitLen}, holderAfterSplit=${afterSplit.holder}`
    });
  } catch (err) {
    tests.push({
      id: "unit-longest-road",
      category: "rules",
      label: "Longest Road DFS & Opponent Splitting",
      description: "Longest Road DFS splitting test.",
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  try {
    let s = completeSetup(createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-ARMY-4" }));
    const freeVerts = s.board.vertices.filter((v) => v.ownerId === null).slice(0, 4);
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: "PRE_ROLL",
      activePlayerId: "p1",
      currentActorPlayerId: "p1",
      board: {
        ...s.board,
        vertices: s.board.vertices.map(
          (v) => freeVerts.some((fv) => fv.id === v.id) ? { ...v, ownerId: "p1", building: "city" } : v
        )
      },
      players: s.players.map((p) => {
        if (p.id === "p1") {
          return {
            ...p,
            playedKnights: 2,
            devCardPlayedThisTurn: false,
            devCards: [{ id: "k_win", type: "knight", boughtTurnNumber: 1 }]
          };
        }
        if (p.id === "p2") {
          return { ...p, playedKnights: 2 };
        }
        return p;
      })
    };
    const res = applyAction(s, { type: "PLAY_KNIGHT", playerId: "p1", cardId: "k_win" });
    const passed = res.ok && res.state.largestArmyHolder === "p1" && res.state.largestArmySize === 3 && res.state.turnPhase === "GAME_OVER" && res.state.winnerId === "p1";
    tests.push({
      id: "unit-largest-army",
      category: "rules",
      label: "Largest Army & PRE_ROLL 10 VP Win",
      description: "Verifies 3-Knight Largest Army claim and immediate GAME_OVER when reaching 10+ VP during PRE_ROLL.",
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed ? `P1 claimed Largest Army (3) in PRE_ROLL and immediately won (${res.state.players[0].totalVictoryPoints} VP)` : `ok=${res.ok}, holder=${res.state.largestArmyHolder}, phase=${res.state.turnPhase}, winner=${res.state.winnerId}`
    });
  } catch (err) {
    tests.push({
      id: "unit-largest-army",
      category: "rules",
      label: "Largest Army & PRE_ROLL 10 VP Win",
      description: "Largest Army & PRE_ROLL win test.",
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  try {
    let s = completeSetup(createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-ROBBER-5" }));
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: "PRE_ROLL",
      activePlayerId: "p1",
      currentActorPlayerId: "p1",
      players: s.players.map(
        (p) => p.id === "p1" ? {
          ...p,
          resources: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
          devCards: [{ id: "k_pre", type: "knight", boughtTurnNumber: 1 }]
        } : { ...p, resources: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 } }
      )
    };
    const kRes = applyAction(s, { type: "PLAY_KNIGHT", playerId: "p1", cardId: "k_pre" });
    if (!kRes.ok) throw new Error(kRes.error);
    const destHex = kRes.state.board.hexes.find((h) => h.id !== kRes.state.board.robberHexId);
    const mRes = applyAction(kRes.state, {
      type: "MOVE_ROBBER",
      playerId: "p1",
      targetHexId: destHex.id
    });
    const skippedAndReturnedPreRoll = mRes.ok && mRes.state.turnPhase === "PRE_ROLL" && mRes.state.stealCandidateIds.length === 0;
    let dState = {
      ...mRes.state,
      turnPhase: "ROLL_7_DISCARD",
      discardQueue: ["p2"],
      currentActorPlayerId: "p2",
      robberReturnPhase: "MAIN_PHASE",
      players: mRes.state.players.map(
        (p) => p.id === "p2" ? {
          ...p,
          resources: { wood: 3, brick: 3, sheep: 3, wheat: 0, ore: 0 },
          // 9 cards
          pendingDiscardCount: 4
          // floor(9 / 2)
        } : p
      )
    };
    const badDisc = applyAction(dState, {
      type: "DISCARD_RESOURCES",
      playerId: "p2",
      resources: { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 0 }
    });
    const goodDisc = applyAction(dState, {
      type: "DISCARD_RESOURCES",
      playerId: "p2",
      resources: { wood: 2, brick: 2, sheep: 0, wheat: 0, ore: 0 }
    });
    const discOk = !badDisc.ok && goodDisc.ok && goodDisc.state.turnPhase === "MOVE_ROBBER" && totalResources(goodDisc.state.players[1].resources) === 5;
    const passed = skippedAndReturnedPreRoll && discOk;
    tests.push({
      id: "unit-robber-discard",
      category: "rules",
      label: "Pre-Roll Knight Return, Zero-Victim Skip & Discard",
      description: "Confirms zero-victim Robber skips STEAL back to PRE_ROLL and 9-card hand discards strictly 4.",
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed ? "Zero-victim STEAL skipped back to PRE_ROLL \xB7 9-card discard enforced at 4" : `skipPre=${skippedAndReturnedPreRoll}, discOk=${discOk}, phase=${mRes.state.turnPhase}`
    });
  } catch (err) {
    tests.push({
      id: "unit-robber-discard",
      category: "rules",
      label: "Pre-Roll Knight Return, Zero-Victim Skip & Discard",
      description: "Robber return & discard test.",
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  try {
    let s = completeSetup(createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-DEV-6" }));
    s = {
      ...s,
      turnNumber: 3,
      turnPhase: "MAIN_PHASE",
      activePlayerId: "p1",
      currentActorPlayerId: "p1",
      bankResources: { wood: 0, brick: 5, sheep: 5, wheat: 5, ore: 5 },
      players: s.players.map((p) => {
        if (p.id === "p1") {
          return {
            ...p,
            devCardPlayedThisTurn: false,
            remainingPieces: { ...p.remainingPieces, roads: 1 },
            // Only 1 road left!
            devCards: [
              { id: "c_new", type: "monopoly", boughtTurnNumber: 3 },
              { id: "c_yop", type: "year-of-plenty", boughtTurnNumber: 1 },
              { id: "c_rb", type: "road-building", boughtTurnNumber: 1 }
            ]
          };
        }
        return { ...p, resources: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 2 } };
      })
    };
    const sameTurnLock = applyAction(s, {
      type: "PLAY_MONOPOLY",
      playerId: "p1",
      cardId: "c_new",
      resource: "ore"
    });
    const yopEmptyBank = applyAction(s, {
      type: "PLAY_YEAR_OF_PLENTY",
      playerId: "p1",
      cardId: "c_yop",
      resource1: "wood",
      resource2: "brick"
    });
    const rbStart = applyAction(s, {
      type: "PLAY_ROAD_BUILDING",
      playerId: "p1",
      cardId: "c_rb"
    });
    const legalRbEdge = getLegalRoadEdgeIds(rbStart.state.board, "p1")[0];
    const rbFinish = applyAction(rbStart.state, {
      type: "PLACE_ROAD",
      playerId: "p1",
      edgeId: legalRbEdge
    });
    const passed = !sameTurnLock.ok && !yopEmptyBank.ok && rbStart.ok && rbStart.state.roadBuildingRemaining === 1 && rbFinish.ok && rbFinish.state.turnPhase === "MAIN_PHASE";
    tests.push({
      id: "unit-dev-cards",
      category: "rules",
      label: "Dev Card Lock, YoP Bank Guard & Road Building Exit",
      description: "Blocks same-turn card play, blocks empty-bank YoP draw, and exits Road Building cleanly at 0 road pieces.",
      passed,
      totalTested: 3,
      failureCount: passed ? 0 : 1,
      detail: passed ? "Same-turn lock enforced \xB7 Empty-bank YoP rejected \xB7 Road Building exited at 0 pieces" : `lock=${!sameTurnLock.ok}, yop=${!yopEmptyBank.ok}, rbStart=${rbStart.ok}, rbEnd=${rbFinish.state.turnPhase}`
    });
  } catch (err) {
    tests.push({
      id: "unit-dev-cards",
      category: "rules",
      label: "Dev Card Lock, YoP Bank Guard & Road Building Exit",
      description: "Dev card safeguards test.",
      passed: false,
      totalTested: 3,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  try {
    let s = completeSetup(createGameSession({ mode: "4p", playerCount: 4, seed: "UNIT-PORT-7" }));
    const orePort = s.board.ports.find((p) => p.type === "ore");
    const portVertId = orePort.vertexIds[0];
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: "MAIN_PHASE",
      activePlayerId: "p1",
      currentActorPlayerId: "p1",
      board: {
        ...s.board,
        vertices: s.board.vertices.map(
          (v) => v.id === portVertId ? { ...v, ownerId: "p1", building: "settlement" } : v
        )
      },
      players: s.players.map(
        (p) => p.id === "p1" ? { ...p, resources: { wood: 4, brick: 2, sheep: 0, wheat: 0, ore: 2 } } : p
      )
    };
    const ore2to1 = applyAction(s, {
      type: "MARITIME_TRADE",
      playerId: "p1",
      giveResource: "ore",
      giveAmount: 2,
      receiveResource: "wheat"
    });
    const unownedBrick2to1 = applyAction(s, {
      type: "MARITIME_TRADE",
      playerId: "p1",
      giveResource: "brick",
      giveAmount: 2,
      receiveResource: "wheat"
    });
    const freeGiftTrade = applyAction(s, {
      type: "PROPOSE_TRADE",
      playerId: "p1",
      give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      receive: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 }
    });
    const overlapTrade = applyAction(s, {
      type: "PROPOSE_TRADE",
      playerId: "p1",
      give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      receive: { wood: 1, brick: 1, sheep: 0, wheat: 0, ore: 0 }
    });
    const validTrade = applyAction(s, {
      type: "PROPOSE_TRADE",
      playerId: "p1",
      give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      receive: { wood: 0, brick: 0, sheep: 1, wheat: 0, ore: 0 }
    });
    const endClears = applyAction(validTrade.state, {
      type: "END_TURN",
      playerId: "p1"
    });
    const passed = ore2to1.ok && !unownedBrick2to1.ok && !freeGiftTrade.ok && !overlapTrade.ok && validTrade.ok && endClears.ok && endClears.state.activeTradeOffer === null;
    tests.push({
      id: "unit-trade-ports",
      category: "rules",
      label: "Port Discounts & Domestic Trade Guards",
      description: "Accepts owned 2:1 port, rejects unowned 2:1, blocks free-gift/disjoint trades, and auto-clears open offers on end turn.",
      passed,
      totalTested: 5,
      failureCount: passed ? 0 : 1,
      detail: passed ? "Owned 2:1 Ore accepted \xB7 Unowned 2:1 & invalid offers rejected \xB7 Auto-cleared on END_TURN" : `ore2=${ore2to1.ok}, badBrick=${!unownedBrick2to1.ok}, gift=${!freeGiftTrade.ok}, overlap=${!overlapTrade.ok}, cleared=${endClears.state.activeTradeOffer === null}`
    });
  } catch (err) {
    tests.push({
      id: "unit-trade-ports",
      category: "rules",
      label: "Port Discounts & Domestic Trade Guards",
      description: "Trade & port validation test.",
      passed: false,
      totalTested: 5,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  try {
    let s = completeSetup(createGameSession({ mode: "6p", playerCount: 6, seed: "UNIT-SBP-8" }));
    const p2Vert = s.board.vertices.find((v) => v.ownerId === "p2" && v.building === "settlement");
    const extraVerts = s.board.vertices.filter((v) => v.ownerId === null).slice(0, 3);
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: "MAIN_PHASE",
      activePlayerId: "p1",
      currentActorPlayerId: "p1",
      board: {
        ...s.board,
        vertices: s.board.vertices.map(
          (v) => extraVerts.some((ev) => ev.id === v.id) ? { ...v, ownerId: "p2", building: "city" } : v
        )
      },
      players: s.players.map(
        (p) => p.id === "p2" ? {
          ...p,
          resources: { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 },
          devCards: [{ id: "vp_sbp", type: "victory-point", boughtTurnNumber: 1 }]
        } : p
      )
    };
    const endP1 = applyAction(s, { type: "END_TURN", playerId: "p1" });
    const inSbp = endP1.ok && endP1.state.turnPhase === "SPECIAL_BUILDING_PHASE" && endP1.state.specialBuildQueue.length === 5 && endP1.state.specialBuildQueue[0] === "p2";
    const p2Upg = applyAction(endP1.state, {
      type: "UPGRADE_CITY",
      playerId: "p2",
      vertexId: p2Vert.id
    });
    const noWinDuringSbp = p2Upg.ok && p2Upg.state.turnPhase === "SPECIAL_BUILDING_PHASE" && p2Upg.state.winnerId === null;
    let cur = p2Upg.state;
    while (cur.turnPhase === "SPECIAL_BUILDING_PHASE") {
      const passRes = applyAction(cur, {
        type: "PASS_SPECIAL_BUILD",
        playerId: cur.currentActorPlayerId
      });
      if (!passRes.ok) throw new Error(passRes.error);
      cur = passRes.state;
    }
    const passed = inSbp && noWinDuringSbp && cur.turnPhase === "GAME_OVER" && cur.winnerId === "p2";
    tests.push({
      id: "unit-sbp-deferred-win",
      category: "rules",
      label: "5\u20136P Special Building Phase & Deferred Win",
      description: "Runs all 5 SBP seats after P1 turn; reaching 10 VP during SBP waits until P2\u2019s regular turn starts.",
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed ? "All 5 SBP seats ran; P2 hit 10 VP during SBP and won when their next regular turn began" : `inSbp=${inSbp}, noWinSbp=${noWinDuringSbp}, endPhase=${cur.turnPhase}, winner=${cur.winnerId}`
    });
  } catch (err) {
    tests.push({
      id: "unit-sbp-deferred-win",
      category: "rules",
      label: "5\u20136P Special Building Phase & Deferred Win",
      description: "5\u20136P Special Building Phase test.",
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : "Unexpected error"
    });
  }
  return tests;
}
function runDiagnosticsSuite() {
  const startTime = performance.now();
  const seeds4p = makeSeeds("4p", SEEDS_PER_MODE);
  const seeds6p = makeSeeds("6p", SEEDS_PER_MODE);
  const allCases = [
    ...seeds4p.map((seed) => ({ mode: "4p", seed })),
    ...seeds6p.map((seed) => ({ mode: "6p", seed }))
  ];
  const totalSeeds = allCases.length;
  let failCounts = 0;
  let failPortOverlap = 0;
  let failDeterminism = 0;
  let failRedAdj = 0;
  let failExtremeAdj = 0;
  let failAntiClump = 0;
  let failDesertAdj = 0;
  let failVertexPips = 0;
  let failPortRed = 0;
  let failRobberInit = 0;
  let failRobberValidator = 0;
  let maxObservedPips = 0;
  let totalAttempts = 0;
  const firstError = {};
  const recordFail = (key, msg) => {
    if (!firstError[key]) firstError[key] = msg;
  };
  const sym4 = verifyGraphSymmetry("4p");
  const sym6 = verifyGraphSymmetry("6p");
  for (let i = 0; i < allCases.length; i++) {
    const { mode, seed } = allCases[i];
    const spec = MODE_SPEC[mode];
    const topology = buildBoardTopology(mode);
    const board = generateBalancedBoard(mode, seed);
    totalAttempts += board.stats.attemptsUsed;
    if (board.stats.maxVertexPips > maxObservedPips) {
      maxObservedPips = board.stats.maxVertexPips;
    }
    if (board.hexes.length !== spec.hexCount || board.vertices.length !== spec.vertexCount || board.edges.length !== spec.edgeCount || board.stats.coastalEdgeCount !== spec.coastalEdgeCount || !checkResourceCounts(board, spec.resources) || !checkTokenMultiset(board, spec.tokens) || !checkPortMultiset(board, spec.ports)) {
      failCounts++;
      recordFail("counts", `${mode}:${seed} mismatched exact counts`);
    }
    const portVerts = /* @__PURE__ */ new Set();
    let overlapFound = false;
    for (const p of board.ports) {
      for (const vid of p.vertexIds) {
        if (portVerts.has(vid)) overlapFound = true;
        portVerts.add(vid);
      }
    }
    if (overlapFound || board.ports.length !== spec.portCount || portVerts.size !== spec.distinctPortVertexCount) {
      failPortOverlap++;
      recordFail(
        "portOverlap",
        `${mode}:${seed} ports=${board.ports.length}, distinctV=${portVerts.size}`
      );
    }
    if (i < 10 || i >= SEEDS_PER_MODE && i < SEEDS_PER_MODE + 10) {
      const replay = generateBalancedBoard(mode, seed);
      if (!boardsStructurallyEqual(board, replay)) {
        failDeterminism++;
        recordFail("determinism", `${mode}:${seed} produced different board on replay`);
      }
    }
    const hexById = new Map(board.hexes.map((h) => [h.id, h]));
    const resMap = new Map(board.hexes.map((h) => [h.id, h.resource]));
    let redViolation = false;
    for (const h of board.hexes) {
      if (h.numberToken !== 6 && h.numberToken !== 8) continue;
      for (const nId of h.neighborHexIds) {
        const nt = hexById.get(nId)?.numberToken;
        if (nt === 6 || nt === 8) redViolation = true;
      }
    }
    if (redViolation) {
      failRedAdj++;
      recordFail("redAdj", `${mode}:${seed} has adjacent 6/8 tokens`);
    }
    let extViolation = false;
    for (const h of board.hexes) {
      if (h.numberToken !== 2) continue;
      for (const nId of h.neighborHexIds) {
        if (hexById.get(nId)?.numberToken === 12) extViolation = true;
      }
    }
    if (extViolation) {
      failExtremeAdj++;
      recordFail("extremeAdj", `${mode}:${seed} has adjacent 2 and 12 tokens`);
    }
    const clumpCheck = countResourceClumpViolations(topology, resMap);
    let desertAdj = false;
    for (const h of board.hexes) {
      if (h.resource !== "desert") continue;
      for (const nId of h.neighborHexIds) {
        if (hexById.get(nId)?.resource === "desert") desertAdj = true;
      }
    }
    if (desertAdj) {
      failDesertAdj++;
      recordFail("desertAdj", `${mode}:${seed} has adjacent desert hexes`);
    }
    if (clumpCheck > 0) {
      failAntiClump++;
      recordFail("antiClump", `${mode}:${seed} clump violations=${clumpCheck}`);
    }
    if (board.stats.maxVertexPips > 13) {
      failVertexPips++;
      recordFail(
        "vertexPips",
        `${mode}:${seed} maxVertexPips=${board.stats.maxVertexPips}`
      );
    }
    let portRedViolation = false;
    for (const p of board.ports) {
      if (p.type === "generic") continue;
      const touched = getPortTouchedHexIds(topology, p.vertexIds);
      for (const hid of touched) {
        const h = hexById.get(hid);
        if (h && h.resource === p.type && (h.numberToken === 6 || h.numberToken === 8)) {
          portRedViolation = true;
        }
      }
    }
    if (portRedViolation) {
      failPortRed++;
      recordFail("portRed", `${mode}:${seed} 2:1 port touches matching 6/8`);
    }
    const robberHex = hexById.get(board.robberHexId);
    if (!robberHex || robberHex.resource !== "desert") {
      failRobberInit++;
      recordFail("robberInit", `${mode}:${seed} robberHex=${board.robberHexId}`);
    }
    const otherHex = board.hexes.find((h) => h.id !== board.robberHexId);
    const sameCheck = canMoveRobber(board, board.robberHexId);
    const fakeCheck = canMoveRobber(board, "h999");
    const validCheck = canMoveRobber(board, otherHex.id);
    if (sameCheck.valid || fakeCheck.valid || !validCheck.valid) {
      failRobberValidator++;
      recordFail("robberValidator", `${mode}:${seed} failed canMoveRobber rule check`);
    }
  }
  const ruleUnitTests = runRulesEngineUnitTests();
  const executionTimeMs = Math.round((performance.now() - startTime) * 100) / 100;
  const avgAttempts = Math.round(totalAttempts / totalSeeds * 100) / 100;
  const mapChecks = [
    {
      id: "graph-symmetry",
      category: "topology",
      label: "Graph Topology & Symmetry",
      description: "4P (19H/54V/72E/30C) and 6P (30H/80V/109E/38C) axial layouts with reciprocal adjacency.",
      passed: sym4.ok && sym6.ok,
      totalTested: 2,
      failureCount: (sym4.ok ? 0 : 1) + (sym6.ok ? 0 : 1),
      detail: `${sym4.detail} \xB7 ${sym6.detail}`
    },
    {
      id: "exact-counts",
      category: "topology",
      label: "Exact Tile, Token & Port Counts",
      description: "Verifies official 4P and 5\u20136P resource pools, number token multisets, and port sets.",
      passed: failCounts === 0,
      totalTested: totalSeeds,
      failureCount: failCounts,
      detail: failCounts === 0 ? `50/50 boards match exact official sets (avg ${avgAttempts} attempts)` : firstError.counts
    },
    {
      id: "port-non-overlap",
      category: "ports",
      label: "Coastal Port Non-Overlap",
      description: "Strictly disjoint coastal vertices: 9 ports / 18 vertices (4P), 11 ports / 22 vertices (6P).",
      passed: failPortOverlap === 0,
      totalTested: totalSeeds,
      failureCount: failPortOverlap,
      detail: failPortOverlap === 0 ? "Zero shared port vertices across all 50 coastal layouts" : firstError.portOverlap
    },
    {
      id: "seed-determinism",
      category: "determinism",
      label: "Seed Determinism Replay",
      description: "Generating the same seed twice yields identical hexes, tokens, ports, and Robber position.",
      passed: failDeterminism === 0,
      totalTested: 20,
      failureCount: failDeterminism,
      detail: failDeterminism === 0 ? "20/20 replay pairs matched byte-for-byte in board state" : firstError.determinism
    },
    {
      id: "no-adjacent-red",
      category: "balance",
      label: "No Adjacent 6 or 8 Tokens",
      description: "Prevents any pair of high-probability red tokens from touching.",
      passed: failRedAdj === 0,
      totalTested: totalSeeds,
      failureCount: failRedAdj,
      detail: failRedAdj === 0 ? "0 adjacent 6/8 pairs across 50 boards" : firstError.redAdj
    },
    {
      id: "no-adjacent-2-12",
      category: "balance",
      label: "No Adjacent 2 and 12 Tokens",
      description: "Prevents rare extreme tokens from clustering on adjoining tiles.",
      passed: failExtremeAdj === 0,
      totalTested: totalSeeds,
      failureCount: failExtremeAdj,
      detail: failExtremeAdj === 0 ? "0 adjacent 2/12 pairs across 50 boards" : firstError.extremeAdj
    },
    {
      id: "hard-anti-clumping",
      category: "balance",
      label: "Hard Anti-Clumping & Deserts",
      description: "Zero same-resource triangles, max cluster size of 2, and non-adjacent deserts in 6P.",
      passed: failAntiClump === 0 && failDesertAdj === 0,
      totalTested: totalSeeds,
      failureCount: failAntiClump + failDesertAdj,
      detail: failAntiClump === 0 && failDesertAdj === 0 ? "0 triangles, max cluster 2, 0 adjacent deserts across 50 boards" : firstError.antiClump || firstError.desertAdj
    },
    {
      id: "vertex-pip-cap",
      category: "balance",
      label: "Balanced Intersection Pips (\u2264 13)",
      description: "Ensures no single vertex exceeds 13 total probability pips.",
      passed: failVertexPips === 0,
      totalTested: totalSeeds,
      failureCount: failVertexPips,
      detail: failVertexPips === 0 ? `Peak vertex pip observed: ${maxObservedPips} / 13 max` : firstError.vertexPips
    },
    {
      id: "port-red-separation",
      category: "ports",
      label: "No 2:1 Port on Matching 6 or 8",
      description: "Blocks any 2:1 specialty port from directly touching a 6 or 8 hex of that same resource.",
      passed: failPortRed === 0,
      totalTested: totalSeeds,
      failureCount: failPortRed,
      detail: failPortRed === 0 ? "0 port-to-red resource conflicts across 50 boards" : firstError.portRed
    },
    {
      id: "robber-invariants",
      category: "robber",
      label: "Robber Desert Init & Move Rules",
      description: "Verifies initial placement on a Desert hex and pure canMoveRobber validation checks.",
      passed: failRobberInit === 0 && failRobberValidator === 0,
      totalTested: totalSeeds,
      failureCount: failRobberInit + failRobberValidator,
      detail: failRobberInit === 0 && failRobberValidator === 0 ? "50/50 desert starts; rejects same-hex and invalid targets" : firstError.robberInit || firstError.robberValidator
    }
  ];
  const checks = [...mapChecks, ...ruleUnitTests];
  const passedChecks = checks.filter((c) => c.passed).length;
  return {
    engineVersion: ENGINE_VERSION,
    seedCount: totalSeeds,
    seedsPerMode: SEEDS_PER_MODE,
    executionTimeMs,
    allPassed: passedChecks === checks.length,
    totalChecks: checks.length,
    passedChecks,
    failedChecks: checks.length - passedChecks,
    checks,
    sampleSeeds4p: seeds4p.slice(0, 3),
    sampleSeeds6p: seeds6p.slice(0, 3),
    ranAtIso: (/* @__PURE__ */ new Date()).toISOString()
  };
}

// server/engine/ai/evaluator.ts
var RES_LABEL = {
  wood: "Wood",
  brick: "Brick",
  sheep: "Sheep",
  wheat: "Wheat",
  ore: "Ore"
};
function computeProductionByResource(state, playerId, includeBlocked) {
  const out = {
    wood: 0,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore: 0
  };
  const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));
  for (const v of state.board.vertices) {
    if (v.ownerId !== playerId || v.building === "none") continue;
    const mult = v.building === "city" ? 2 : 1;
    for (const hid of v.adjacentHexIds) {
      const hex = hexById.get(hid);
      if (!hex || hex.resource === "desert") continue;
      if (!includeBlocked && hex.id === state.board.robberHexId) continue;
      out[hex.resource] += hex.pips * mult;
    }
  }
  return out;
}
function inferArchetype(state, playerId) {
  const pips = computeProductionByResource(state, playerId, true);
  const ows = pips.ore * 1.15 + pips.wheat * 1.1 + pips.sheep * 0.85;
  const wb = pips.wood * 1.15 + pips.brick * 1.15;
  const ports = new Set(getPlayerPortTypes(state.board, playerId));
  const owsPortBonus = (ports.has("ore") ? 3 : 0) + (ports.has("wheat") ? 3 : 0) + (ports.has("sheep") ? 2 : 0);
  const wbPortBonus = (ports.has("wood") ? 3 : 0) + (ports.has("brick") ? 3 : 0);
  if (ows + owsPortBonus > wb + wbPortBonus + 4.5) return "city-dev-rush";
  if (wb + wbPortBonus > ows + owsPortBonus + 3.5) return "road-expansion";
  return "balanced";
}
function getBuildDeficit(hand, cost) {
  let deficit = 0;
  for (const r of TRADE_RESOURCES) {
    if (cost[r] > hand[r]) deficit += cost[r] - hand[r];
  }
  return deficit;
}
function countExpansionSpots(state, playerId) {
  const immediate = getLegalSettlementVertexIds(state.board, playerId, false).length;
  const legalRoads = getLegalRoadEdgeIds(state.board, playerId);
  const reached = /* @__PURE__ */ new Set();
  const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
  for (const eid of legalRoads) {
    const edge = state.board.edges.find((e) => e.id === eid);
    if (!edge) continue;
    for (const vid of [edge.v1, edge.v2]) {
      const v = vertexById.get(vid);
      if (!v || v.building !== "none") continue;
      const obeysDist = v.adjacentVertexIds.every(
        (adjId) => vertexById.get(adjId)?.building === "none"
      );
      if (obeysDist) reached.add(vid);
    }
  }
  return { immediate, oneRoadAway: reached.size };
}
function evaluateState(state, playerId, options) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) {
    return {
      playerId,
      totalScore: 0,
      vpScore: 0,
      productionPipsByResource: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      resourceDiversity: 0,
      portSynergy: 0,
      expansionSpots: 0,
      longestRoadProgress: 0,
      largestArmyProgress: 0,
      robberRiskPenalty: 0,
      devCardValue: 0,
      archetypeFit: 0,
      archetype: "balanced"
    };
  }
  const archetype = options?.archetypeOverride ?? inferArchetype(state, playerId);
  const productionPips = computeProductionByResource(state, playerId, false);
  const allPips = computeProductionByResource(state, playerId, true);
  let vpScore = player.totalVictoryPoints * 28;
  if (player.totalVictoryPoints >= 10) vpScore += 1e3;
  else if (player.totalVictoryPoints === 9) vpScore += 28;
  else if (player.totalVictoryPoints === 8) vpScore += 14;
  let totalPipScore = 0;
  let distinctWithPips = 0;
  for (const r of TRADE_RESOURCES) {
    const val = productionPips[r];
    if (val > 0) distinctWithPips++;
    const weight = r === "wheat" || r === "ore" ? state.turnNumber >= 6 ? 2.25 : 1.9 : 1.8;
    totalPipScore += val * weight;
  }
  const resourceDiversity = distinctWithPips * 6.5 + (allPips.wheat > 0 && allPips.ore > 0 ? 5 : 0) + (allPips.wood > 0 && allPips.brick > 0 ? 4 : 0);
  const ports = getPlayerPortTypes(state.board, playerId);
  let portSynergy = 0;
  for (const pt of ports) {
    if (pt === "generic") portSynergy += 9;
    else portSynergy += 5 + allPips[pt] * 1.45;
  }
  const exp = countExpansionSpots(state, playerId);
  const expansionSpots = Math.min(exp.immediate, 3) * 6.5 + Math.min(exp.oneRoadAway, 6) * 2.2;
  let longestRoadProgress = player.longestRoadLength * 2.2;
  if (state.longestRoadHolder === playerId) longestRoadProgress += 20;
  else if (player.longestRoadLength >= 4) longestRoadProgress += 5;
  const unplayedKnights = player.devCards.filter((c) => c.type === "knight").length;
  let largestArmyProgress = player.playedKnights * 4.2 + unplayedKnights * 4.8;
  if (state.largestArmyHolder === playerId) largestArmyProgress += 22;
  else if (player.playedKnights >= 2) largestArmyProgress += 6;
  const blockedPips = TRADE_RESOURCES.reduce((acc, r) => acc + (allPips[r] - productionPips[r]), 0);
  const handCount = totalResources(player.resources);
  const handRisk = handCount > 7 ? (handCount - 7) * 5.8 : 0;
  const robberRiskPenalty = blockedPips * 2.8 + handRisk;
  let devCardValue = 0;
  for (const c of player.devCards) {
    if (c.type === "road-building") devCardValue += 11;
    else if (c.type === "year-of-plenty") devCardValue += 10.5;
    else if (c.type === "monopoly") devCardValue += 11.5;
    else if (c.type === "knight") devCardValue += 3.5;
  }
  let archetypeFit = 0;
  if (archetype === "city-dev-rush") {
    const citiesBuilt = 4 - player.remainingPieces.cities;
    archetypeFit = (allPips.ore + allPips.wheat) * 0.8 + citiesBuilt * 6 + player.playedKnights * 2.5;
  } else if (archetype === "road-expansion") {
    const settlementsBuilt = 5 - player.remainingPieces.settlements;
    archetypeFit = (allPips.wood + allPips.brick) * 0.75 + settlementsBuilt * 5 + player.longestRoadLength * 1.4;
  } else {
    archetypeFit = distinctWithPips * 2;
  }
  const effectiveHandVal = Math.min(handCount, 7) * 2.4;
  const totalScore = Math.round(
    (vpScore + totalPipScore + resourceDiversity + portSynergy + expansionSpots + longestRoadProgress + largestArmyProgress + devCardValue + archetypeFit + effectiveHandVal - robberRiskPenalty) * 100
  ) / 100;
  return {
    playerId,
    totalScore,
    vpScore,
    productionPipsByResource: productionPips,
    resourceDiversity: Math.round(resourceDiversity * 10) / 10,
    portSynergy: Math.round(portSynergy * 10) / 10,
    expansionSpots: Math.round(expansionSpots * 10) / 10,
    longestRoadProgress: Math.round(longestRoadProgress * 10) / 10,
    largestArmyProgress: Math.round(largestArmyProgress * 10) / 10,
    robberRiskPenalty: Math.round(robberRiskPenalty * 10) / 10,
    devCardValue: Math.round(devCardValue * 10) / 10,
    archetypeFit: Math.round(archetypeFit * 10) / 10,
    archetype
  };
}
function scoreRobberHex(state, playerId, targetHexId) {
  const hex = state.board.hexes.find((h) => h.id === targetHexId);
  if (!hex || hex.resource === "desert") {
    return { score: -5, rivalPips: 0, selfPips: 0, topVictimName: null };
  }
  const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
  const playerById = new Map(state.players.map((p) => [p.id, p]));
  let rivalPips = 0;
  let selfPips = 0;
  let score = 0;
  let topVictimName = null;
  let topVictimWeight = 0;
  for (const vid of hex.vertexIds) {
    const v = vertexById.get(vid);
    if (!v || !v.ownerId || v.building === "none") continue;
    const mult = v.building === "city" ? 2 : 1;
    const pipHit = hex.pips * mult;
    if (v.ownerId === playerId) {
      selfPips += pipHit;
      score -= pipHit * 18;
    } else {
      const opp = playerById.get(v.ownerId);
      const vpThreat = opp ? 1 + opp.publicVictoryPoints * 0.22 : 1;
      const stealBonus = opp && totalResources(opp.resources) > 0 ? 4.5 : 0;
      const impact = pipHit * 6.5 * vpThreat + stealBonus;
      rivalPips += pipHit;
      score += impact;
      if (impact > topVictimWeight && opp) {
        topVictimWeight = impact;
        topVictimName = opp.name;
      }
    }
  }
  return {
    score: Math.round(score * 100) / 100,
    rivalPips,
    selfPips,
    topVictimName
  };
}
function getDirectedMaritimeTrades(state, playerId, portRates, maxCandidates = 10) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];
  const hand = player.resources;
  const handCount = totalResources(hand);
  const targets = [];
  if (player.remainingPieces.cities > 0) {
    targets.push({ name: "City", cost: BUILD_COSTS.city, priority: 36 });
  }
  if (player.remainingPieces.settlements > 0) {
    targets.push({ name: "Settlement", cost: BUILD_COSTS.settlement, priority: 30 });
  }
  if (state.devCardDeck.length > 0) {
    targets.push({ name: "Dev Card", cost: BUILD_COSTS.devCard, priority: 18 });
  }
  if (player.remainingPieces.roads > 0) {
    targets.push({ name: "Road", cost: BUILD_COSTS.road, priority: 12 });
  }
  const candidates = [];
  const seenKey = /* @__PURE__ */ new Set();
  for (const giveRes of TRADE_RESOURCES) {
    const rate = portRates[giveRes];
    if (hand[giveRes] < rate) continue;
    for (const recvRes of TRADE_RESOURCES) {
      if (recvRes === giveRes || state.bankResources[recvRes] < 1) continue;
      const key = `${giveRes}->${recvRes}`;
      if (seenKey.has(key)) continue;
      const afterHand = {
        ...hand,
        [giveRes]: hand[giveRes] - rate,
        [recvRes]: hand[recvRes] + 1
      };
      let bestBonus = -Infinity;
      let bestReason = "";
      for (const t of targets) {
        const beforeDef = getBuildDeficit(hand, t.cost);
        const afterDef = getBuildDeficit(afterHand, t.cost);
        if (beforeDef > 0 && afterDef < beforeDef) {
          const stillHasGiveNeeded = afterHand[giveRes] >= t.cost[giveRes];
          if (!stillHasGiveNeeded) continue;
          const completes = afterDef === 0;
          const bonus = (completes ? t.priority + 16 : t.priority * 0.45) - (rate - 2) * 3.5;
          if (bonus > bestBonus) {
            bestBonus = bonus;
            bestReason = completes ? `Trade ${rate} ${RES_LABEL[giveRes]}\u21921 ${RES_LABEL[recvRes]} (${rate}:1) to afford ${t.name} now` : `Trade ${rate} ${RES_LABEL[giveRes]}\u21921 ${RES_LABEL[recvRes]} (${rate}:1) toward ${t.name}`;
          }
        }
      }
      if (handCount > 7 && afterHand[recvRes] <= 2 && bestBonus < 10) {
        const trimBonus = 11 + (handCount - 7) * 2.5 - (rate - 2) * 1.5;
        if (trimBonus > bestBonus) {
          bestBonus = trimBonus;
          bestReason = `Trade ${rate} ${RES_LABEL[giveRes]}\u21921 ${RES_LABEL[recvRes]} (${rate}:1) to drop under 8 cards`;
        }
      }
      if (bestBonus > 0) {
        seenKey.add(key);
        candidates.push({
          action: {
            type: "MARITIME_TRADE",
            playerId,
            giveResource: giveRes,
            giveAmount: rate,
            receiveResource: recvRes
          },
          score: Math.round(bestBonus * 100) / 100,
          reason: bestReason,
          category: "trade"
        });
      }
    }
  }
  return candidates.sort((a, b) => b.score - a.score).slice(0, maxCandidates);
}
function chooseBestDiscardBag(state, playerId, required, archetype) {
  const player = state.players.find((p) => p.id === playerId);
  const keepPriority = archetype === "city-dev-rush" ? { ore: 5, wheat: 5, sheep: 3, wood: 1.5, brick: 1.5 } : archetype === "road-expansion" ? { wood: 4.5, brick: 4.5, wheat: 3.5, sheep: 2.5, ore: 2 } : { wheat: 4, ore: 3.8, wood: 3.4, brick: 3.2, sheep: 2.6 };
  const remaining = { ...player.resources };
  const discard = { ...EMPTY_RESOURCE_BAG };
  for (let i = 0; i < required; i++) {
    let pick = "wood";
    let worstVal = Infinity;
    for (const r of TRADE_RESOURCES) {
      if (remaining[r] <= 0) continue;
      const val = keepPriority[r] - remaining[r] * 1.15;
      if (val < worstVal) {
        worstVal = val;
        pick = r;
      }
    }
    remaining[pick] -= 1;
    discard[pick] += 1;
  }
  return discard;
}
function rankLegalActions(state, playerId, options) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];
  const legal = getLegalActions(state, playerId);
  const archetype = options?.archetypeOverride ?? inferArchetype(state, playerId);
  const baseEval = evaluateState(state, playerId, { archetypeOverride: archetype });
  const ranked = [];
  if ((state.turnPhase === "SETUP_R1_SETTLEMENT" || state.turnPhase === "SETUP_R2_SETTLEMENT") && legal.canPlaceSettlement) {
    const portById = new Map(state.board.ports.map((p) => [p.id, p]));
    const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));
    for (const vid of legal.legalSettlementVertexIds) {
      const v = state.board.vertices.find((item) => item.id === vid);
      const sim = applyAction(state, {
        type: "PLACE_SETTLEMENT",
        playerId,
        vertexId: vid
      });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      let bonus = 0;
      const resSet = /* @__PURE__ */ new Set();
      for (const hid of v.adjacentHexIds) {
        const hex = hexById.get(hid);
        if (!hex || hex.resource === "desert") continue;
        resSet.add(hex.resource);
        if (hex.resource === "wheat" || hex.resource === "ore") {
          bonus += hex.pips * 0.65;
        }
      }
      if (state.turnPhase === "SETUP_R2_SETTLEMENT") {
        bonus += resSet.size * 2.5;
      }
      const port = v.portId ? portById.get(v.portId) : null;
      const score = Math.round((ev.totalScore - baseEval.totalScore + bonus) * 100) / 100;
      const portNote = port ? `, accesses ${port.label}` : "";
      ranked.push({
        action: { type: "PLACE_SETTLEMENT", playerId, vertexId: vid },
        score,
        reason: `${v.totalPips} pips across ${resSet.size} resource(s)${portNote}`,
        category: "setup"
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }
  if ((state.turnPhase === "SETUP_R1_ROAD" || state.turnPhase === "SETUP_R2_ROAD" || state.turnPhase === "ROAD_BUILDING_FREE") && legal.canPlaceRoad) {
    const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
    for (const eid of legal.legalRoadEdgeIds) {
      const edge = state.board.edges.find((e) => e.id === eid);
      const sim = applyAction(state, {
        type: "PLACE_ROAD",
        playerId,
        edgeId: eid
      });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const endpointPips = Math.max(
        vertexById.get(edge.v1)?.totalPips ?? 0,
        vertexById.get(edge.v2)?.totalPips ?? 0
      );
      const portBonus = vertexById.get(edge.v1)?.portId || vertexById.get(edge.v2)?.portId ? 3.5 : 0;
      const score = Math.round((ev.totalScore - baseEval.totalScore + endpointPips * 0.6 + portBonus) * 100) / 100;
      ranked.push({
        action: { type: "PLACE_ROAD", playerId, edgeId: eid },
        score,
        reason: state.turnPhase === "ROAD_BUILDING_FREE" ? `Free road ${eid} toward ${endpointPips}-pip intersection` : `Expands toward ${endpointPips}-pip intersection${portBonus > 0 ? " and Port" : ""}`,
        category: state.turnPhase === "ROAD_BUILDING_FREE" ? "dev" : "setup"
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }
  if (state.turnPhase === "PRE_ROLL") {
    for (const cid of legal.playableDevCardIds) {
      const card = player.devCards.find((c) => c.id === cid);
      if (card?.type !== "knight") continue;
      const blockedSelf = baseEval.robberRiskPenalty >= 8;
      const winsArmy = player.playedKnights === 2 && state.largestArmyHolder !== playerId;
      const kScore = (blockedSelf ? 24 : 4) + (winsArmy ? 22 : 0);
      ranked.push({
        action: { type: "PLAY_KNIGHT", playerId, cardId: cid },
        score: kScore,
        reason: winsArmy ? "Plays Knight pre-roll to claim Largest Army (+2 VP)" : blockedSelf ? "Clears Robber from own high-pip hex before rolling" : "Moves Robber proactively before rolling 2d6",
        category: "dev"
      });
    }
    if (legal.canRollDice) {
      ranked.push({
        action: { type: "ROLL_DICE", playerId },
        score: 14,
        reason: "Roll 2d6 to collect resources and begin Main Phase",
        category: "roll"
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }
  if (state.turnPhase === "ROLL_7_DISCARD" && legal.canDiscard) {
    const bag = chooseBestDiscardBag(
      state,
      playerId,
      legal.discardCountRequired,
      archetype
    );
    return [
      {
        action: { type: "DISCARD_RESOURCES", playerId, resources: bag },
        score: 10,
        reason: `Discards ${legal.discardCountRequired} surplus card(s) keeping ${archetype} core`,
        category: "discard"
      }
    ];
  }
  if (state.turnPhase === "MOVE_ROBBER" && legal.canMoveRobber) {
    for (const hid of legal.legalRobberHexIds) {
      const hit = scoreRobberHex(state, playerId, hid);
      const reason = hit.rivalPips > 0 ? `Blocks ${hit.rivalPips} rival pips${hit.topVictimName ? ` (${hit.topVictimName})` : ""}${hit.selfPips > 0 ? `, ${hit.selfPips} self pips` : ", zero self-harm"}` : hit.selfPips > 0 ? `Blocks own ${hit.selfPips} pips (avoid)` : "Neutral tile (no players harmed)";
      ranked.push({
        action: { type: "MOVE_ROBBER", playerId, targetHexId: hid },
        score: hit.score,
        reason,
        category: "robber"
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }
  if (state.turnPhase === "STEAL" && legal.canSteal) {
    const cands = legal.stealCandidateIds.length ? legal.stealCandidateIds : getStealCandidateIds(state.board, state.players, playerId, state.board.robberHexId);
    for (const vid of cands) {
      const opp = state.players.find((p) => p.id === vid);
      const cards = totalResources(opp.resources);
      const score = opp.publicVictoryPoints * 12 + Math.min(cards, 8) * 1.5;
      ranked.push({
        action: { type: "STEAL_RESOURCE", playerId, victimPlayerId: vid },
        score: Math.round(score * 10) / 10,
        reason: `Steals from ${opp.name} (${opp.publicVictoryPoints} VP, ${cards} card(s))`,
        category: "robber"
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }
  if (legal.canRespondTrade && state.activeTradeOffer) {
    const offer = state.activeTradeOffer;
    const sender = state.players.find((p) => p.id === offer.fromPlayerId);
    const canAccept = hasResources(player.resources, offer.receive);
    if (canAccept && sender) {
      const giveTotal = totalResources(offer.give);
      const recvTotal = totalResources(offer.receive);
      const nearWinPenalty = sender.publicVictoryPoints >= 8 ? -38 : sender.publicVictoryPoints >= 7 ? -18 : 0;
      const sim = applyAction(state, {
        type: "RESPOND_TRADE",
        playerId,
        offerId: offer.id,
        response: "accept"
      });
      const cardRatioScore = (giveTotal - recvTotal) * 14 + nearWinPenalty;
      const level = options?.botLevel ?? 3;
      const threshold = level >= 5 ? 6 : level >= 4 ? 2 : -4;
      const acceptScore = sim.ok ? cardRatioScore + (recvTotal <= giveTotal ? 8 : 0) : -50;
      if (acceptScore > threshold) {
        ranked.push({
          action: {
            type: "RESPOND_TRADE",
            playerId,
            offerId: offer.id,
            response: "accept"
          },
          score: Math.round(acceptScore * 10) / 10,
          reason: `Accepts trade from ${sender.name} (net resource gain, rival at ${sender.publicVictoryPoints} VP)`,
          category: "trade"
        });
      }
    }
    ranked.push({
      action: {
        type: "RESPOND_TRADE",
        playerId,
        offerId: offer.id,
        response: "reject"
      },
      score: 1,
      reason: sender && sender.publicVictoryPoints >= 8 ? `Rejects trade \u2014 refuses to help ${sender.name} near victory` : "Declines trade offer to protect hand balance",
      category: "trade"
    });
    return ranked.sort((a, b) => b.score - a.score);
  }
  const isSbp = state.turnPhase === "SPECIAL_BUILDING_PHASE";
  if (legal.canUpgradeCity) {
    for (const vid of legal.legalCityVertexIds) {
      const sim = applyAction(state, { type: "UPGRADE_CITY", playerId, vertexId: vid });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const delta = Math.round((ev.totalScore - baseEval.totalScore + 20) * 100) / 100;
      ranked.push({
        action: { type: "UPGRADE_CITY", playerId, vertexId: vid },
        score: delta,
        reason: `Upgrades ${vid} to City (+1 VP, doubles hex income, returns 1 Settlement)`,
        category: "build"
      });
    }
  }
  if (legal.canPlaceSettlement) {
    for (const vid of legal.legalSettlementVertexIds) {
      const sim = applyAction(state, { type: "PLACE_SETTLEMENT", playerId, vertexId: vid });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const v = state.board.vertices.find((item) => item.id === vid);
      const delta = Math.round((ev.totalScore - baseEval.totalScore + 18) * 100) / 100;
      ranked.push({
        action: { type: "PLACE_SETTLEMENT", playerId, vertexId: vid },
        score: delta,
        reason: `Builds Settlement on ${vid} (+1 VP, +${v.totalPips} pips)`,
        category: "build"
      });
    }
  }
  if (legal.canBuyDevCard) {
    const devScore = (archetype === "city-dev-rush" ? 28 : 20) + (totalResources(player.resources) >= 7 ? 10 : 0);
    ranked.push({
      action: { type: "BUY_DEV_CARD", playerId },
      score: devScore,
      reason: "Buys Development Card for Knights, Progress, or hidden VP",
      category: "dev"
    });
  }
  if (legal.canPlaceRoad) {
    for (const eid of legal.legalRoadEdgeIds) {
      const sim = applyAction(state, { type: "PLACE_ROAD", playerId, edgeId: eid });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const takesLR = sim.state.longestRoadHolder === playerId && state.longestRoadHolder !== playerId;
      const bonus = takesLR ? 26 : 0;
      const delta = Math.round((ev.totalScore - baseEval.totalScore + bonus) * 100) / 100;
      ranked.push({
        action: { type: "PLACE_ROAD", playerId, edgeId: eid },
        score: delta,
        reason: takesLR ? `Places Road ${eid} to claim Longest Road (+2 VP)` : `Extends road network along ${eid}`,
        category: "build"
      });
    }
  }
  if (!isSbp && state.turnPhase === "MAIN_PHASE") {
    for (const cid of legal.playableDevCardIds) {
      const card = player.devCards.find((c) => c.id === cid);
      if (!card) continue;
      if (card.type === "knight") {
        const winsArmy = player.playedKnights === 2 && state.largestArmyHolder !== playerId;
        ranked.push({
          action: { type: "PLAY_KNIGHT", playerId, cardId: cid },
          score: winsArmy ? 46 : baseEval.robberRiskPenalty >= 6 ? 24 : 9,
          reason: winsArmy ? "Plays Knight to claim Largest Army (+2 VP)" : "Plays Knight to relocate Robber onto rival leader",
          category: "dev"
        });
      } else if (card.type === "road-building") {
        ranked.push({
          action: { type: "PLAY_ROAD_BUILDING", playerId, cardId: cid },
          score: player.remainingPieces.roads >= 2 ? 29 : 16,
          reason: "Plays Road Building for up to 2 free roads",
          category: "dev"
        });
      } else if (card.type === "year-of-plenty") {
        const pickOrder = archetype === "city-dev-rush" ? ["ore", "wheat", "sheep", "wood", "brick"] : ["wood", "brick", "wheat", "sheep", "ore"];
        const chosen = [];
        const tempBank = { ...state.bankResources };
        for (let slot = 0; slot < 2; slot++) {
          const need = pickOrder.find((r2) => tempBank[r2] > 0 && player.resources[r2] === 0);
          const fallback = pickOrder.find((r2) => tempBank[r2] > 0);
          const r = need ?? fallback;
          if (r) {
            chosen.push(r);
            tempBank[r] -= 1;
          }
        }
        if (chosen.length === 2) {
          ranked.push({
            action: {
              type: "PLAY_YEAR_OF_PLENTY",
              playerId,
              cardId: cid,
              resource1: chosen[0],
              resource2: chosen[1]
            },
            score: 26,
            reason: `Plays Year of Plenty for ${RES_LABEL[chosen[0]]} + ${RES_LABEL[chosen[1]]}`,
            category: "dev"
          });
        }
      } else if (card.type === "monopoly") {
        let bestRes = "ore";
        let bestTotal = 0;
        for (const r of TRADE_RESOURCES) {
          const amt = state.players.filter((p) => p.id !== playerId).reduce((acc, p) => acc + p.resources[r], 0);
          if (amt > bestTotal) {
            bestTotal = amt;
            bestRes = r;
          }
        }
        if (bestTotal >= 2) {
          ranked.push({
            action: {
              type: "PLAY_MONOPOLY",
              playerId,
              cardId: cid,
              resource: bestRes
            },
            score: 18 + bestTotal * 6,
            reason: `Plays Monopoly on ${RES_LABEL[bestRes]} (claims ${bestTotal} cards from rivals)`,
            category: "dev"
          });
        }
      }
    }
    if (legal.canMaritimeTrade) {
      const mTrades = getDirectedMaritimeTrades(
        state,
        playerId,
        legal.portRates,
        options?.maxMaritimeCandidates ?? 6
      );
      ranked.push(...mTrades);
    }
    if (legal.canFinalizeTrade && state.activeTradeOffer) {
      const offer = state.activeTradeOffer;
      const partnerId = offer.targetPlayerIds.find(
        (id) => offer.responses[id] === "accepted"
      );
      if (partnerId) {
        const partner = state.players.find((p) => p.id === partnerId);
        ranked.push({
          action: {
            type: "FINALIZE_TRADE",
            playerId,
            offerId: offer.id,
            partnerPlayerId: partnerId
          },
          score: 32,
          reason: `Finalizes accepted trade with ${partner?.name ?? partnerId}`,
          category: "trade"
        });
      }
    }
    if (legal.canCancelTrade && !legal.canFinalizeTrade) {
      ranked.push({
        action: { type: "CANCEL_TRADE", playerId, offerId: state.activeTradeOffer?.id },
        score: 2,
        reason: "Cancels pending trade offer",
        category: "trade"
      });
    }
  }
  if (legal.canEndTurn) {
    ranked.push({
      action: { type: "END_TURN", playerId },
      score: 0.5,
      reason: "Ends turn and passes dice to next seat",
      category: "pass"
    });
  }
  if (legal.canPassSpecialBuild) {
    ranked.push({
      action: { type: "PASS_SPECIAL_BUILD", playerId },
      score: 0.5,
      reason: "Finishes Special Building Phase turn",
      category: "pass"
    });
  }
  return ranked.sort((a, b) => b.score - a.score);
}

// server/engine/ai/bots.ts
var BOT_LEVEL_LABELS = {
  1: "Novice",
  2: "Settler",
  3: "Merchant",
  4: "Tactician",
  5: "Grandmaster"
};
var MAX_BOT_MAIN_PHASE_ACTIONS_PER_TURN = 20;
var MAX_BOT_TRADE_PROPOSALS_PER_TURN = 2;
var RES_LABEL2 = {
  wood: "Wood",
  brick: "Brick",
  sheep: "Sheep",
  wheat: "Wheat",
  ore: "Ore"
};
function hashString2(input) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function makeRng(seedStr) {
  let s = hashString2(seedStr) || 2654435769;
  return () => {
    s |= 0;
    s = s + 1831565813 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
function formatActionLabel(action, state) {
  switch (action.type) {
    case "PLACE_SETTLEMENT":
      return `Settlement @ ${action.vertexId}`;
    case "PLACE_ROAD":
      return `Road @ ${action.edgeId}`;
    case "UPGRADE_CITY":
      return `City @ ${action.vertexId}`;
    case "ROLL_DICE":
      return "Roll 2d6";
    case "DISCARD_RESOURCES":
      return `Discard (${formatResourceBag(action.resources)})`;
    case "MOVE_ROBBER": {
      const hex = state.board.hexes.find((h) => h.id === action.targetHexId);
      const token = hex?.numberToken ? ` #${hex.numberToken}` : "";
      const res = hex ? ` ${hex.resource}` : "";
      return `Robber \u2192 ${action.targetHexId}${res}${token}`;
    }
    case "STEAL_RESOURCE": {
      const opp = state.players.find((p) => p.id === action.victimPlayerId);
      return `Steal from ${opp?.name ?? action.victimPlayerId}`;
    }
    case "BUY_DEV_CARD":
      return "Buy Dev Card";
    case "PLAY_KNIGHT":
      return "Play Knight";
    case "PLAY_ROAD_BUILDING":
      return "Play Road Building";
    case "PLAY_YEAR_OF_PLENTY":
      return `Year of Plenty (${RES_LABEL2[action.resource1]} + ${RES_LABEL2[action.resource2]})`;
    case "PLAY_MONOPOLY":
      return `Monopoly (${RES_LABEL2[action.resource]})`;
    case "MARITIME_TRADE":
      return `Port ${action.giveAmount} ${RES_LABEL2[action.giveResource]} \u2192 1 ${RES_LABEL2[action.receiveResource]}`;
    case "PROPOSE_TRADE":
      return `Offer ${formatResourceBag(action.give)} for ${formatResourceBag(action.receive)}`;
    case "RESPOND_TRADE":
      return action.response === "accept" ? "Accept Trade" : action.response === "reject" ? "Decline Trade" : "Counter Trade";
    case "FINALIZE_TRADE": {
      const partner = state.players.find((p) => p.id === action.partnerPlayerId);
      return `Finalize Trade w/ ${partner?.name ?? action.partnerPlayerId}`;
    }
    case "CANCEL_TRADE":
      return "Cancel Trade Offer";
    case "END_TURN":
      return "End Turn";
    case "PASS_SPECIAL_BUILD":
      return "Pass Special Build";
    default:
      return action.type;
  }
}
function buildDomesticTradeCandidate(state, playerId, archetype) {
  if (state.turnPhase !== "MAIN_PHASE") return null;
  if (state.activeTradeOffer !== null) return null;
  if (state.botTradeProposalsThisTurn >= MAX_BOT_TRADE_PROPOSALS_PER_TURN) return null;
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return null;
  const hand = player.resources;
  if (totalResources(hand) < 2) return null;
  const targets = archetype === "city-dev-rush" ? [
    { name: "City", cost: BUILD_COSTS.city, priority: 34 },
    { name: "Dev Card", cost: BUILD_COSTS.devCard, priority: 24 },
    { name: "Settlement", cost: BUILD_COSTS.settlement, priority: 22 }
  ] : [
    { name: "Settlement", cost: BUILD_COSTS.settlement, priority: 32 },
    { name: "City", cost: BUILD_COSTS.city, priority: 30 },
    { name: "Road", cost: BUILD_COSTS.road, priority: 18 }
  ];
  const rejected = new Set(state.rejectedTradeSignatures);
  for (const target of targets) {
    const missing = [];
    let deficit = 0;
    for (const r of TRADE_RESOURCES) {
      const diff = target.cost[r] - hand[r];
      if (diff > 0) {
        deficit += diff;
        missing.push(r);
      }
    }
    if (deficit !== 1 || missing.length !== 1) continue;
    const needRes = missing[0];
    let spareRes = null;
    let maxSurplus = 0;
    for (const r of TRADE_RESOURCES) {
      if (r === needRes) continue;
      const surplus = hand[r] - target.cost[r];
      if (surplus > maxSurplus) {
        maxSurplus = surplus;
        spareRes = r;
      }
    }
    if (!spareRes || maxSurplus < 1) continue;
    const targetsEligible = state.players.filter((p) => {
      if (p.id === playerId) return false;
      if (p.publicVictoryPoints >= 8) return false;
      return totalResources(p.resources) > 0;
    }).map((p) => p.id);
    if (targetsEligible.length === 0) continue;
    const give = { ...EMPTY_RESOURCE_BAG, [spareRes]: 1 };
    const receive = { ...EMPTY_RESOURCE_BAG, [needRes]: 1 };
    const sig = tradeSignature(playerId, give, receive);
    if (rejected.has(sig)) continue;
    return {
      action: {
        type: "PROPOSE_TRADE",
        playerId,
        targetPlayerIds: targetsEligible,
        give,
        receive
      },
      score: Math.round((target.priority - 12) * 100) / 100,
      reason: `Offers 1 ${RES_LABEL2[spareRes]} for 1 ${RES_LABEL2[needRes]} to complete ${target.name}`,
      category: "trade"
    };
  }
  return null;
}
function buildGuaranteedFallbackAction(state, playerId) {
  const legal = getLegalActions(state, playerId);
  if (legal.canDiscard && legal.discardCountRequired > 0) {
    return {
      type: "DISCARD_RESOURCES",
      playerId,
      resources: chooseBestDiscardBag(state, playerId, legal.discardCountRequired, "balanced")
    };
  }
  if (legal.canMoveRobber && legal.legalRobberHexIds.length > 0) {
    return {
      type: "MOVE_ROBBER",
      playerId,
      targetHexId: legal.legalRobberHexIds[0]
    };
  }
  if (legal.canSteal && legal.stealCandidateIds.length > 0) {
    return {
      type: "STEAL_RESOURCE",
      playerId,
      victimPlayerId: legal.stealCandidateIds[0]
    };
  }
  if (legal.canPlaceSettlement && legal.legalSettlementVertexIds.length > 0) {
    return {
      type: "PLACE_SETTLEMENT",
      playerId,
      vertexId: legal.legalSettlementVertexIds[0]
    };
  }
  if (legal.canPlaceRoad && legal.legalRoadEdgeIds.length > 0) {
    return {
      type: "PLACE_ROAD",
      playerId,
      edgeId: legal.legalRoadEdgeIds[0]
    };
  }
  if (legal.canRollDice) {
    return { type: "ROLL_DICE", playerId };
  }
  if (legal.canRespondTrade && state.activeTradeOffer) {
    return {
      type: "RESPOND_TRADE",
      playerId,
      offerId: state.activeTradeOffer.id,
      response: "reject"
    };
  }
  if (legal.canFinalizeTrade && state.activeTradeOffer) {
    const partnerId = state.activeTradeOffer.targetPlayerIds.find(
      (id) => state.activeTradeOffer?.responses[id] === "accepted"
    );
    if (partnerId) {
      return {
        type: "FINALIZE_TRADE",
        playerId,
        offerId: state.activeTradeOffer.id,
        partnerPlayerId: partnerId
      };
    }
  }
  if (legal.canCancelTrade && state.activeTradeOffer) {
    return { type: "CANCEL_TRADE", playerId, offerId: state.activeTradeOffer.id };
  }
  if (legal.canPassSpecialBuild) {
    return { type: "PASS_SPECIAL_BUILD", playerId };
  }
  return { type: "END_TURN", playerId };
}
function beamSearchMainPhase(state, playerId, ranked, archetype, botLevel, beamWidth, deadlineMs) {
  const baseEval = evaluateState(state, playerId, { archetypeOverride: archetype });
  const candidates = ranked.filter((r) => r.action.type !== "END_TURN" && r.action.type !== "PASS_SPECIAL_BUILD").slice(0, beamWidth);
  const rescored = [];
  for (const cand of candidates) {
    if (performance.now() >= deadlineMs) {
      rescored.push(cand);
      continue;
    }
    const step1 = applyAction(state, cand.action);
    if (!step1.ok) {
      rescored.push({ ...cand, score: -999 });
      continue;
    }
    const eval1 = evaluateState(step1.state, playerId, { archetypeOverride: archetype });
    let bestLineScore = eval1.totalScore - baseEval.totalScore;
    let followupNote = "";
    if (step1.state.winnerId === playerId) {
      rescored.push({
        ...cand,
        score: 9999,
        reason: `${cand.reason} (wins the game!)`
      });
      continue;
    }
    const stillOwnAction = step1.state.turnPhase === "MAIN_PHASE" && step1.state.activePlayerId === playerId || step1.state.turnPhase === "SPECIAL_BUILDING_PHASE" && step1.state.specialBuildQueue[0] === playerId;
    if (stillOwnAction && performance.now() < deadlineMs) {
      const nextRanked = rankLegalActions(step1.state, playerId, {
        archetypeOverride: archetype,
        botLevel,
        maxMaritimeCandidates: 2
      }).filter((r) => r.category === "build" || r.category === "dev").slice(0, 2);
      for (const next of nextRanked) {
        if (performance.now() >= deadlineMs) break;
        const step2 = applyAction(step1.state, next.action);
        if (!step2.ok) continue;
        const eval2 = evaluateState(step2.state, playerId, { archetypeOverride: archetype });
        const lineScore = eval2.totalScore - baseEval.totalScore;
        if (step2.state.winnerId === playerId) {
          bestLineScore = 9e3;
          followupNote = ` \u2192 ${formatActionLabel(next.action, step1.state)} (wins!)`;
          break;
        }
        if (lineScore > bestLineScore) {
          bestLineScore = lineScore;
          followupNote = ` \u2192 ${formatActionLabel(next.action, step1.state)}`;
        }
      }
    }
    const blended = Math.round(Math.max(cand.score, cand.score * 0.5 + Math.max(0, bestLineScore) * 0.7) * 100) / 100;
    rescored.push({
      ...cand,
      score: blended,
      reason: followupNote ? `${cand.reason}${followupNote}` : cand.reason
    });
  }
  const rest = ranked.filter(
    (r) => !candidates.some((c) => c === r)
  );
  return [...rescored, ...rest].sort((a, b) => b.score - a.score);
}
function grandmasterRefineHighImpact(state, playerId, ranked, archetype, deadlineMs, stressMode) {
  const isSetup = state.turnPhase === "SETUP_R1_SETTLEMENT" || state.turnPhase === "SETUP_R2_SETTLEMENT";
  const isRobber = state.turnPhase === "MOVE_ROBBER";
  if (!isSetup && !isRobber) return ranked;
  const topWidth = stressMode ? 4 : 7;
  const topSlice = ranked.slice(0, topWidth);
  const refined = [];
  for (const cand of topSlice) {
    if (performance.now() >= deadlineMs) {
      refined.push(cand);
      continue;
    }
    if (isSetup && cand.action.type === "PLACE_SETTLEMENT") {
      const sim = applyAction(state, cand.action);
      if (!sim.ok) {
        refined.push(cand);
        continue;
      }
      const targetVertexId = cand.action.vertexId;
      const myEval = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const v = state.board.vertices.find((item) => item.id === targetVertexId);
      const resourceSet = /* @__PURE__ */ new Set();
      const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));
      if (v) {
        for (const hid of v.adjacentHexIds) {
          const hex = hexById.get(hid);
          if (hex && hex.resource !== "desert") resourceSet.add(hex.resource);
        }
      }
      const ownPips = myEval.productionPipsByResource;
      const synergyBonus = ownPips.wheat > 0 && ownPips.ore > 0 && ownPips.sheep > 0 ? 7.5 : ownPips.wood > 0 && ownPips.brick > 0 ? 5.5 : 0;
      const diversityBonus = resourceSet.size * 2.4;
      const score = Math.round((cand.score + synergyBonus + diversityBonus) * 100) / 100;
      refined.push({
        ...cand,
        score,
        reason: `${cand.reason} \xB7 ${archetype} fit`
      });
    } else if (isRobber && cand.action.type === "MOVE_ROBBER") {
      const hit = scoreRobberHex(state, playerId, cand.action.targetHexId);
      const strictPenalty = hit.selfPips > 0 ? -hit.selfPips * 28 : 10;
      const score = Math.round((hit.score + strictPenalty) * 100) / 100;
      refined.push({
        ...cand,
        score,
        reason: hit.selfPips === 0 && hit.rivalPips > 0 ? `EV Robber: blocks ${hit.rivalPips} rival pips${hit.topVictimName ? ` (${hit.topVictimName})` : ""}, zero self-harm` : cand.reason
      });
    } else {
      refined.push(cand);
    }
  }
  const tail = ranked.slice(topWidth);
  return [...refined, ...tail].sort((a, b) => b.score - a.score);
}
function adjustRoadAndBuildBlocking(state, playerId, ranked) {
  const rivalMaxVP = Math.max(
    0,
    ...state.players.filter((p) => p.id !== playerId).map((p) => p.publicVictoryPoints)
  );
  const edgeById = new Map(state.board.edges.map((e) => [e.id, e]));
  const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
  return ranked.map((r) => {
    if (r.action.type === "PLACE_ROAD") {
      const edge = edgeById.get(r.action.edgeId);
      if (!edge) return r;
      const v1 = vertexById.get(edge.v1);
      const v2 = vertexById.get(edge.v2);
      const touchesRivalExpansion = [v1, v2].some(
        (v) => v && v.building === "none" && v.edgeIds.some((eid) => {
          const other = edgeById.get(eid);
          return other?.hasRoad && other.ownerId !== null && other.ownerId !== playerId;
        })
      );
      if (touchesRivalExpansion && rivalMaxVP >= 6) {
        return {
          ...r,
          score: Math.round((r.score + 6.5) * 100) / 100,
          reason: `${r.reason} (contests rival road lane)`
        };
      }
    }
    return r;
  }).sort((a, b) => b.score - a.score);
}
function chooseBotAction(state, playerId, options) {
  const startMs = performance.now();
  const stressMode = options?.stressMode ?? false;
  const player = state.players.find((p) => p.id === playerId);
  const level = player?.botLevel ?? 2;
  const playerName = player?.name ?? playerId;
  const archetype = inferArchetype(state, playerId);
  const rng = makeRng(
    `${state.rngSeed}:${state.rngCursor}:${state.turnNumber}:${state.turnPhase}:${state.botActionsThisTurn}:${playerId}:L${level}`
  );
  if (state.turnPhase === "MAIN_PHASE" && state.activePlayerId === playerId && state.botActionsThisTurn >= MAX_BOT_MAIN_PHASE_ACTIONS_PER_TURN && !state.activeTradeOffer) {
    const endAction = { type: "END_TURN", playerId };
    return {
      action: endAction,
      summary: {
        playerId,
        playerName,
        botLevel: level,
        actionType: "END_TURN",
        label: "End Turn",
        reason: "Turn action cap reached (20 actions) \u2014 passing cleanly",
        score: 0,
        archetype,
        decisionMs: Math.round((performance.now() - startMs) * 100) / 100,
        topAlternatives: [],
        turnNumber: state.turnNumber
      }
    };
  }
  if (state.turnPhase === "MAIN_PHASE" && state.activePlayerId === playerId && state.activeTradeOffer && state.activeTradeOffer.status === "open") {
    const offer = state.activeTradeOffer;
    const acceptedPartner = offer.targetPlayerIds.find(
      (id) => offer.responses[id] === "accepted"
    );
    if (acceptedPartner) {
      const action = {
        type: "FINALIZE_TRADE",
        playerId,
        offerId: offer.id,
        partnerPlayerId: acceptedPartner
      };
      const partnerName = state.players.find((p) => p.id === acceptedPartner)?.name ?? acceptedPartner;
      return {
        action,
        summary: {
          playerId,
          playerName,
          botLevel: level,
          actionType: action.type,
          label: formatActionLabel(action, state),
          reason: `Completes accepted domestic trade with ${partnerName}`,
          score: 32,
          archetype,
          decisionMs: Math.round((performance.now() - startMs) * 100) / 100,
          topAlternatives: [],
          turnNumber: state.turnNumber
        }
      };
    }
    const stillPending = offer.targetPlayerIds.some(
      (id) => offer.responses[id] === "pending"
    );
    if (!stillPending) {
      const action = {
        type: "CANCEL_TRADE",
        playerId,
        offerId: offer.id
      };
      return {
        action,
        summary: {
          playerId,
          playerName,
          botLevel: level,
          actionType: action.type,
          label: "Cancel Trade Offer",
          reason: "All opponents declined \u2014 resuming turn",
          score: 2,
          archetype,
          decisionMs: Math.round((performance.now() - startMs) * 100) / 100,
          topAlternatives: [],
          turnNumber: state.turnNumber
        }
      };
    }
  }
  let ranked = rankLegalActions(state, playerId, {
    archetypeOverride: archetype,
    botLevel: level,
    maxMaritimeCandidates: level >= 4 ? 6 : level === 3 ? 4 : 2
  });
  if (level >= 3 && state.turnPhase === "MAIN_PHASE" && state.activePlayerId === playerId) {
    const tradeCand = buildDomesticTradeCandidate(state, playerId, archetype);
    if (tradeCand) {
      const topBuildScore = ranked[0]?.category === "build" ? ranked[0].score : 0;
      if (topBuildScore < 28) {
        ranked.push(tradeCand);
        ranked.sort((a, b) => b.score - a.score);
      }
    }
  }
  if (ranked.length === 0) {
    const fallback = buildGuaranteedFallbackAction(state, playerId);
    return {
      action: fallback,
      summary: {
        playerId,
        playerName,
        botLevel: level,
        actionType: fallback.type,
        label: formatActionLabel(fallback, state),
        reason: "Selected guaranteed legal fallback action",
        score: 0,
        archetype,
        decisionMs: Math.round((performance.now() - startMs) * 100) / 100,
        topAlternatives: [],
        turnNumber: state.turnNumber
      }
    };
  }
  let chosen = ranked[0];
  const decisionBudgetMs = stressMode ? 6 : 110;
  const deadlineMs = startMs + decisionBudgetMs;
  if (level === 1) {
    const pool = ranked.slice(0, Math.min(ranked.length, 10));
    const weights = pool.map((item) => {
      if (item.category === "build" || item.category === "dev") return 2.8;
      if (item.category === "setup") return Math.max(1, item.score * 0.15 + 1.5);
      if (item.category === "pass") return 0.7;
      return 1.3;
    });
    const totalW = weights.reduce((a, b) => a + b, 0);
    let roll = rng() * totalW;
    chosen = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) {
      roll -= weights[i];
      if (roll <= 0) {
        chosen = pool[i];
        break;
      }
    }
    chosen = {
      ...chosen,
      reason: `Novice pick: ${chosen.reason}`
    };
  } else if (level === 2) {
    const filtered = state.turnPhase === "MAIN_PHASE" ? ranked.filter((r) => {
      if (r.action.type === "MARITIME_TRADE") {
        return player ? totalResources(player.resources) >= 7 : false;
      }
      return true;
    }) : ranked;
    const pool = filtered.length > 0 ? filtered : ranked;
    chosen = pool.length > 1 && rng() < 0.12 && pool[1].category !== "pass" ? pool[1] : pool[0];
  } else if (level === 3) {
    const boosted = ranked.map((r) => {
      if (r.category === "trade" && r.action.type === "MARITIME_TRADE") {
        return { ...r, score: Math.round((r.score + 3.5) * 100) / 100 };
      }
      return r;
    }).sort((a, b) => b.score - a.score);
    ranked = boosted;
    chosen = ranked[0];
  } else if (level === 4) {
    if (state.turnPhase === "MAIN_PHASE" || state.turnPhase === "SPECIAL_BUILDING_PHASE") {
      const blocked = adjustRoadAndBuildBlocking(state, playerId, ranked);
      ranked = beamSearchMainPhase(
        state,
        playerId,
        blocked,
        archetype,
        4,
        stressMode ? 2 : 3,
        deadlineMs
      );
    }
    chosen = ranked[0];
  } else {
    if (state.turnPhase === "SETUP_R1_SETTLEMENT" || state.turnPhase === "SETUP_R2_SETTLEMENT" || state.turnPhase === "MOVE_ROBBER") {
      ranked = grandmasterRefineHighImpact(
        state,
        playerId,
        ranked,
        archetype,
        deadlineMs,
        stressMode
      );
    } else if (state.turnPhase === "MAIN_PHASE" || state.turnPhase === "SPECIAL_BUILDING_PHASE") {
      const blocked = adjustRoadAndBuildBlocking(state, playerId, ranked);
      ranked = beamSearchMainPhase(
        state,
        playerId,
        blocked,
        archetype,
        5,
        stressMode ? 3 : 4,
        deadlineMs
      );
    }
    chosen = ranked[0];
  }
  const topAlternatives = ranked.filter((r) => r.action !== chosen.action).slice(0, 2).map((alt) => ({
    label: formatActionLabel(alt.action, state),
    score: Math.round(alt.score * 10) / 10,
    reason: alt.reason
  }));
  const decisionMs = Math.round((performance.now() - startMs) * 100) / 100;
  return {
    action: chosen.action,
    summary: {
      playerId,
      playerName,
      botLevel: level,
      actionType: chosen.action.type,
      label: formatActionLabel(chosen.action, state),
      reason: chosen.reason,
      score: Math.round(chosen.score * 10) / 10,
      archetype,
      decisionMs,
      topAlternatives,
      turnNumber: state.turnNumber
    }
  };
}
function executeBotStep(state, options) {
  const actorId = getNextActingPlayerId(state);
  if (!actorId) {
    throw new Error("No acting player available (game may already be finished).");
  }
  const actor = state.players.find((p) => p.id === actorId);
  if (!actor || !actor.isBot) {
    throw new Error(`Current acting seat "${actor?.name ?? actorId}" is human, not a bot.`);
  }
  const { action, summary } = chooseBotAction(state, actorId, options);
  let usedFallback = false;
  let finalAction = action;
  let result = applyAction(state, finalAction);
  if (!result.ok) {
    usedFallback = true;
    finalAction = buildGuaranteedFallbackAction(state, actorId);
    result = applyAction(state, finalAction);
  }
  if (!result.ok) {
    return {
      ok: false,
      state,
      appliedAction: finalAction,
      events: result.events,
      summary,
      usedFallback,
      error: result.error ?? "Bot failed to find a legal move."
    };
  }
  const shouldIncrementCounter = state.turnPhase === "MAIN_PHASE" && state.activePlayerId === actorId && finalAction.type !== "END_TURN" && finalAction.type !== "RESPOND_TRADE" && finalAction.type !== "CANCEL_TRADE" && result.state.turnPhase !== "GAME_OVER" && result.state.activePlayerId === actorId;
  const updatedState = {
    ...result.state,
    currentActorPlayerId: getNextActingPlayerId(result.state),
    botActionsThisTurn: shouldIncrementCounter ? state.botActionsThisTurn + 1 : result.state.botActionsThisTurn,
    lastBotSummary: {
      ...summary,
      actionType: finalAction.type,
      label: formatActionLabel(finalAction, state)
    }
  };
  return {
    ok: true,
    state: updatedState,
    appliedAction: finalAction,
    events: result.events,
    summary: updatedState.lastBotSummary,
    usedFallback
  };
}

// server/engine/ai/stressTest.ts
var MAX_TURNS_PER_MATCH = 300;
var MAX_STEPS_PER_MATCH = 2400;
var FOUR_PLAYER_ROSTERS = [
  [1, 2, 3, 4],
  [2, 3, 4, 5],
  [5, 4, 2, 1],
  [3, 5, 1, 2],
  [4, 1, 5, 3],
  [1, 3, 5, 4],
  [2, 5, 3, 1],
  [4, 2, 1, 5],
  [3, 1, 4, 2],
  [5, 3, 2, 4],
  [1, 4, 2, 3],
  [2, 4, 5, 1],
  [4, 5, 3, 2],
  [5, 1, 3, 4]
];
var SIX_PLAYER_ROSTERS = [
  [1, 2, 3, 4, 5, 3],
  [5, 4, 3, 2, 1, 4],
  [2, 5, 1, 4, 3, 5],
  [3, 1, 5, 2, 4, 2],
  [4, 3, 2, 5, 1, 1],
  [1, 5, 4, 3, 2, 5]
];
function runAiStressTest() {
  const suiteStart = performance.now();
  const winsByLevel = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const gamesByLevel = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let completedGames = 0;
  let crashes = 0;
  let illegalActions = 0;
  let softLocks = 0;
  let totalTurns = 0;
  const matchLogs = [];
  const schedules = [
    ...FOUR_PLAYER_ROSTERS.map((levels2) => ({ mode: "4p", levels: levels2 })),
    ...SIX_PLAYER_ROSTERS.map((levels2) => ({ mode: "6p", levels: levels2 }))
  ];
  for (let i = 0; i < schedules.length; i++) {
    const sched = schedules[i];
    const seed = `stress-${sched.mode}-${String(i + 1).padStart(2, "0")}`;
    const seats = sched.levels.map((lvl, idx) => ({
      name: `P${idx + 1} ${BOT_LEVEL_LABELS[lvl]}`,
      type: "bot",
      botLevel: lvl
    }));
    for (const lvl of sched.levels) {
      gamesByLevel[lvl] += 1;
    }
    let status = "soft-lock";
    let errorMsg;
    let turns = 0;
    let winnerLevel = null;
    let winnerName = null;
    try {
      let state = createGameSession({
        mode: sched.mode,
        playerCount: seats.length,
        seed,
        seats
      });
      let steps = 0;
      while (state.turnPhase !== "GAME_OVER" && steps < MAX_STEPS_PER_MATCH) {
        if (state.turnNumber > MAX_TURNS_PER_MATCH) {
          status = "soft-lock";
          errorMsg = `Exceeded ${MAX_TURNS_PER_MATCH} turns without winner.`;
          break;
        }
        const actorId = getNextActingPlayerId(state);
        if (!actorId) {
          status = "soft-lock";
          errorMsg = `No acting player in phase ${state.turnPhase}.`;
          break;
        }
        const stepRes = executeBotStep(state, { stressMode: true });
        if (!stepRes.ok) {
          status = "illegal-action";
          illegalActions += 1;
          errorMsg = stepRes.error ?? "Bot returned illegal action even after fallback.";
          break;
        }
        if (stepRes.usedFallback) {
          illegalActions += 1;
        }
        state = stepRes.state;
        steps += 1;
      }
      turns = state.turnNumber;
      if (state.turnPhase === "GAME_OVER" && state.winnerId) {
        const winner = state.players.find((p) => p.id === state.winnerId);
        winnerLevel = winner?.botLevel ?? null;
        winnerName = winner?.name ?? state.winnerId;
        if (winnerLevel) {
          winsByLevel[winnerLevel] += 1;
        }
        completedGames += 1;
        totalTurns += turns;
        status = "completed";
      } else if (status === "soft-lock") {
        softLocks += 1;
        if (!errorMsg) {
          errorMsg = `Hit step cap (${MAX_STEPS_PER_MATCH}) in phase ${state.turnPhase}.`;
        }
      }
    } catch (err) {
      crashes += 1;
      status = "crash";
      errorMsg = err instanceof Error ? err.message : "Unexpected crash during match.";
    }
    matchLogs.push({
      gameIndex: i + 1,
      mode: sched.mode,
      seed,
      turns,
      winnerLevel,
      winnerName,
      status,
      ...errorMsg ? { error: errorMsg } : {}
    });
  }
  const levels = [1, 2, 3, 4, 5];
  const winRateByLevel = levels.map((lvl) => {
    const wins = winsByLevel[lvl];
    const gamesPlayed = gamesByLevel[lvl];
    return {
      level: lvl,
      label: BOT_LEVEL_LABELS[lvl],
      wins,
      gamesPlayed,
      winRate: gamesPlayed > 0 ? Math.round(wins / gamesPlayed * 1e3) / 10 : 0
    };
  });
  const totalRuntimeMs = Math.round(performance.now() - suiteStart);
  const avgTurns = completedGames > 0 ? Math.round(totalTurns / completedGames * 10) / 10 : 0;
  const totalGames = schedules.length;
  return {
    totalGames,
    completedGames,
    crashes,
    illegalActions,
    softLocks,
    avgTurns,
    totalRuntimeMs,
    winRateByLevel,
    sampleMatchLogs: matchLogs,
    allPassed: completedGames === totalGames && crashes === 0 && illegalActions === 0 && softLocks === 0,
    ranAtIso: (/* @__PURE__ */ new Date()).toISOString()
  };
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT) || 3e3;
var isProduction = process.env.NODE_ENV === "production";
var startedAtMs = Date.now();
var MAX_ACTIVE_GAMES = 200;
var gameSessions = /* @__PURE__ */ new Map();
function buildLegalActionsMap(state) {
  const map = {};
  for (const p of state.players) {
    map[p.id] = getLegalActions(state, p.id);
  }
  return map;
}
function storeSession(state) {
  if (!gameSessions.has(state.gameId) && gameSessions.size >= MAX_ACTIVE_GAMES) {
    const oldestKey = gameSessions.keys().next().value;
    if (oldestKey) gameSessions.delete(oldestKey);
  }
  gameSessions.set(state.gameId, state);
}
function presentGameState(state, revealBots, explicitViewerId) {
  if (explicitViewerId) {
    return sanitizeGameStateForPlayer(state, explicitViewerId);
  }
  if (revealBots || state.turnPhase === "GAME_OVER") {
    return sanitizeGameStateForPlayer(state, null);
  }
  const humans = state.players.filter((p) => !p.isBot);
  if (humans.length === 1) {
    return sanitizeGameStateForPlayer(state, humans[0].id);
  }
  return sanitizeGameStateForPlayer(state, null);
}
function validateSeatConfigs(raw) {
  if (!Array.isArray(raw)) return void 0;
  const seats = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      throw new Error("Each seat configuration must be an object.");
    }
    const obj = item;
    const type = obj.type === "bot" ? "bot" : obj.type === "human" ? "human" : null;
    if (!type) {
      throw new Error('Seat type must be "human" or "bot".');
    }
    let botLevel;
    if (type === "bot") {
      const lv = Number(obj.botLevel ?? 2);
      if (!Number.isInteger(lv) || lv < 1 || lv > 5) {
        throw new Error("Bot level must be an integer between 1 and 5.");
      }
      botLevel = lv;
    }
    const name = typeof obj.name === "string" && obj.name.trim().length > 0 ? obj.name.trim().slice(0, 28) : void 0;
    seats.push({ name, type, ...botLevel ? { botLevel } : {} });
  }
  if (seats.length < 3 || seats.length > 6) {
    throw new Error("Seat count must be between 3 and 6.");
  }
  return seats;
}
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", (_req, res) => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY.trim() !== "MY_GEMINI_API_KEY"
    );
    res.json({
      status: "ok",
      engineVersion: ENGINE_VERSION,
      uptimeSec: Math.floor((Date.now() - startedAtMs) / 1e3),
      geminiKeyConfigured: hasKey,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  app.post("/api/map/generate", (req, res) => {
    try {
      const rawMode = req.body?.mode;
      const mode = rawMode === "6p" ? "6p" : "4p";
      const rawSeed = typeof req.body?.seed === "string" ? req.body.seed : void 0;
      const board = generateBalancedBoard(mode, rawSeed);
      res.json({ board });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to generate balanced map.";
      res.status(500).json({ error: message });
    }
  });
  app.post("/api/board/robber", (req, res) => {
    try {
      const board = req.body?.board;
      const targetHexId = req.body?.targetHexId;
      if (!board || !Array.isArray(board.hexes) || typeof targetHexId !== "string") {
        res.status(400).json({
          valid: false,
          error: "Request must include a valid board object and targetHexId string."
        });
        return;
      }
      const { board: updatedBoard, validation } = applyMoveRobber(
        board,
        targetHexId
      );
      if (!validation.valid) {
        res.status(400).json({
          valid: false,
          error: validation.reason ?? "Invalid Robber destination."
        });
        return;
      }
      res.json({
        valid: true,
        previousRobberHexId: board.robberHexId,
        robberHexId: updatedBoard.robberHexId,
        board: updatedBoard
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Robber validation failed.";
      res.status(500).json({ valid: false, error: message });
    }
  });
  app.get("/api/diagnostics", (_req, res) => {
    try {
      const report = runDiagnosticsSuite();
      res.json(report);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Diagnostics suite failed.";
      res.status(500).json({ error: message });
    }
  });
  app.post("/api/diagnostics/stress", (_req, res) => {
    try {
      const report = runAiStressTest();
      res.json(report);
    } catch (err) {
      const message = err instanceof Error ? err.message : "AI stress test failed.";
      res.status(500).json({ error: message });
    }
  });
  app.post("/api/game/create", (req, res) => {
    try {
      const seats = validateSeatConfigs(req.body?.seats);
      const rawCount = seats ? seats.length : Number(req.body?.playerCount ?? 4);
      if (!Number.isInteger(rawCount) || rawCount < 3 || rawCount > 6) {
        res.status(400).json({ error: "playerCount must be an integer between 3 and 6." });
        return;
      }
      const mode = req.body?.mode === "6p" || req.body?.mode === "4p" ? req.body.mode : rawCount >= 5 ? "6p" : "4p";
      const seed = typeof req.body?.seed === "string" && req.body.seed.trim().length > 0 ? req.body.seed.trim() : void 0;
      const playerNames = Array.isArray(req.body?.playerNames) ? req.body.playerNames.filter((n) => typeof n === "string") : void 0;
      const revealBots = req.body?.revealBots === true;
      const state = createGameSession({
        mode,
        playerCount: rawCount,
        seed,
        playerNames,
        seats
      });
      storeSession(state);
      res.status(201).json({
        state: presentGameState(state, revealBots),
        events: state.eventLog,
        legalActionsByPlayer: buildLegalActionsMap(state)
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to create game session.";
      res.status(400).json({ error: message });
    }
  });
  app.get("/api/game/:gameId", (req, res) => {
    const gameId = req.params.gameId;
    const state = gameSessions.get(gameId);
    if (!state) {
      res.status(404).json({ error: `Game session "${gameId}" not found.` });
      return;
    }
    const viewerId = typeof req.query.viewerId === "string" ? req.query.viewerId : null;
    const revealBots = req.query.revealBots === "true";
    res.json({
      state: presentGameState(state, revealBots, viewerId),
      legalActionsByPlayer: buildLegalActionsMap(state)
    });
  });
  app.post("/api/game/:gameId/action", (req, res) => {
    const gameId = req.params.gameId;
    const current = gameSessions.get(gameId);
    if (!current) {
      res.status(404).json({ error: `Game session "${gameId}" not found.` });
      return;
    }
    const action = req.body?.action;
    const revealBots = req.body?.revealBots === true;
    if (!action || typeof action !== "object" || typeof action.type !== "string" || typeof action.playerId !== "string") {
      res.status(400).json({
        ok: false,
        error: "Request must include a valid action object with type and playerId."
      });
      return;
    }
    const result = applyAction(current, action);
    if (!result.ok) {
      res.status(400).json({
        ok: false,
        error: result.error ?? "Illegal action.",
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current)
      });
      return;
    }
    storeSession(result.state);
    res.json({
      ok: true,
      state: presentGameState(result.state, revealBots),
      events: result.events,
      legalActionsByPlayer: buildLegalActionsMap(result.state)
    });
  });
  app.post("/api/game/:gameId/ai-step", (req, res) => {
    const gameId = req.params.gameId;
    const current = gameSessions.get(gameId);
    if (!current) {
      res.status(404).json({ ok: false, error: `Game session "${gameId}" not found.` });
      return;
    }
    const revealBots = req.body?.revealBots === true;
    const actorId = getNextActingPlayerId(current);
    if (!actorId) {
      res.status(400).json({
        ok: false,
        error: "Game is already over or has no acting player.",
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current)
      });
      return;
    }
    const actor = current.players.find((p) => p.id === actorId);
    if (!actor || !actor.isBot) {
      res.status(400).json({
        ok: false,
        error: `It is ${actor?.name ?? actorId}'s turn (human seat), not a bot seat.`,
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current)
      });
      return;
    }
    try {
      const stepRes = executeBotStep(current, { stressMode: false });
      if (!stepRes.ok) {
        res.status(500).json({
          ok: false,
          error: stepRes.error ?? "Bot step failed.",
          state: presentGameState(current, revealBots),
          legalActionsByPlayer: buildLegalActionsMap(current)
        });
        return;
      }
      storeSession(stepRes.state);
      res.json({
        ok: true,
        state: presentGameState(stepRes.state, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(stepRes.state),
        appliedAction: stepRes.appliedAction,
        events: stepRes.events,
        botSummary: stepRes.summary
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unexpected AI step error.";
      res.status(500).json({
        ok: false,
        error: message,
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current)
      });
    }
  });
  app.post("/api/coach/ping", async (_req, res) => {
    const start = performance.now();
    const ai = getGeminiClient();
    if (!ai) {
      res.status(200).json({
        status: "unconfigured",
        configured: false,
        reachable: false,
        model: "gemini-helium",
        latencyMs: Math.round(performance.now() - start),
        message: "GEMINI_API_KEY is not configured yet. Set it in Settings > Secrets to enable the Milestone 4 AI Coach.",
        checkedAtIso: (/* @__PURE__ */ new Date()).toISOString()
      });
      return;
    }
    try {
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: "Reply with strictly: READY",
        generation_config: { thinking_level: "minimal" },
        store: false
      });
      const latencyMs = Math.round(performance.now() - start);
      const reply = (interaction.output_text ?? "").trim();
      res.status(200).json({
        status: "ready",
        configured: true,
        reachable: true,
        model: "gemini-helium",
        latencyMs,
        message: reply ? `Coach endpoint reachable (${reply.slice(0, 24)}).` : "Coach endpoint reachable.",
        checkedAtIso: (/* @__PURE__ */ new Date()).toISOString()
      });
    } catch (err) {
      const latencyMs = Math.round(performance.now() - start);
      const errMsg = err instanceof Error ? err.message : "Unable to reach Gemini API.";
      const isQuota = errMsg.includes("RESOURCE_EXHAUSTED") || errMsg.includes("429");
      const isAuth = errMsg.includes("API_KEY_INVALID") || errMsg.includes("PERMISSION_DENIED") || errMsg.includes("403");
      let friendly = errMsg;
      if (isQuota) {
        friendly = "Rate limit or quota reached on the Gemini API key. Try again shortly or verify billing in Settings > Secrets.";
      } else if (isAuth) {
        friendly = "Gemini API key was rejected. Check the key configured in Settings > Secrets.";
      }
      res.status(200).json({
        status: "error",
        configured: true,
        reachable: false,
        model: "gemini-helium",
        latencyMs,
        message: friendly,
        checkedAtIso: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
  });
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (req, res) => {
        if (req.path.startsWith("/api/")) {
          res.status(404).json({ error: "API route not found." });
          return;
        }
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(
      `[Hexhaven] Engine ${ENGINE_VERSION} listening on http://localhost:${PORT}`
    );
  });
}
startServer().catch((err) => {
  console.error("[Hexhaven] Fatal startup error:", err);
  process.exit(1);
});
