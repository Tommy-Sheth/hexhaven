/**
 * Deterministic axial (q, r) hex board topology generator.
 * Uses exact integer corner lattice coordinates to guarantee zero floating-point
 * drift, perfect symmetry, canonical IDs, and disjoint coastal port placement.
 */

import type {
  AxialCoord,
  BoardBounds,
  BoardMode,
  Edge,
  LatticeCoord,
  Point2D,
  Port,
  PortType,
  ResourceType,
  Vertex,
} from './types.ts';

export const ENGINE_VERSION = '1.0.0-m1';
export const HEX_SIZE = 62;
const SQRT3 = Math.sqrt(3);

export const STANDARD_4P_RESOURCES: Readonly<Record<ResourceType, number>> = {
  wood: 4,
  sheep: 4,
  wheat: 4,
  brick: 3,
  ore: 3,
  desert: 1,
};

export const EXTENSION_6P_RESOURCES: Readonly<Record<ResourceType, number>> = {
  wood: 6,
  sheep: 6,
  wheat: 6,
  brick: 5,
  ore: 5,
  desert: 2,
};

export const STANDARD_4P_TOKENS: readonly number[] = [
  2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12,
];

export const EXTENSION_6P_TOKENS: readonly number[] = [
  2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11,
  11, 11, 12, 12,
];

export const STANDARD_4P_PORTS: readonly PortType[] = [
  'generic',
  'generic',
  'generic',
  'generic',
  'wood',
  'brick',
  'sheep',
  'wheat',
  'ore',
];

export const EXTENSION_6P_PORTS: readonly PortType[] = [
  'generic',
  'generic',
  'generic',
  'generic',
  'generic',
  'sheep',
  'sheep',
  'wood',
  'brick',
  'wheat',
  'ore',
];

/**
 * Exact symmetric coastal edge indices along the clockwise coastal boundary cycle.
 * 4P: 30 coastal edges, gaps = [3,4,3,3,4,3,3,4,3] (sum 30, zero shared vertices)
 * 6P: 38 coastal edges, gaps = [3,4,3,4,3,4,3,4,3,4,3] (sum 38, zero shared vertices)
 */
const PORT_CYCLE_INDICES_4P: readonly number[] = [
  0, 3, 7, 10, 13, 17, 20, 23, 27,
];

const PORT_CYCLE_INDICES_6P: readonly number[] = [
  0, 3, 7, 10, 14, 17, 21, 24, 28, 31, 35,
];

/**
 * Six pointy-top corner lattice offsets in clockwise order starting at North.
 * For center (cx, cy) = (2*q + r, 3*r):
 *   pixel x = lx * (HEX_SIZE * sqrt(3) / 2)
 *   pixel y = ly * (HEX_SIZE / 2)
 */
const CORNER_OFFSETS: readonly LatticeCoord[] = [
  { lx: 0, ly: -2 }, // N
  { lx: 1, ly: -1 }, // NE
  { lx: 1, ly: 1 }, // SE
  { lx: 0, ly: 2 }, // S
  { lx: -1, ly: 1 }, // SW
  { lx: -1, ly: -1 }, // NW
];

/**
 * Six neighbor axial deltas matching edge i (corner i -> corner (i+1)%6).
 */
const NEIGHBOR_DELTAS: readonly AxialCoord[] = [
  { q: 1, r: -1 }, // NE (edge 0: N->NE)
  { q: 1, r: 0 }, // E  (edge 1: NE->SE)
  { q: 0, r: 1 }, // SE (edge 2: SE->S)
  { q: -1, r: 1 }, // SW (edge 3: S->SW)
  { q: -1, r: 0 }, // W  (edge 4: SW->NW)
  { q: 0, r: -1 }, // NW (edge 5: NW->N)
];

export const MODE_SPEC = {
  '4p': {
    hexCount: 19,
    vertexCount: 54,
    edgeCount: 72,
    coastalEdgeCount: 30,
    portCount: 9,
    distinctPortVertexCount: 18,
    resources: STANDARD_4P_RESOURCES,
    tokens: STANDARD_4P_TOKENS,
    ports: STANDARD_4P_PORTS,
    portCycleIndices: PORT_CYCLE_INDICES_4P,
  },
  '6p': {
    hexCount: 30,
    vertexCount: 80,
    edgeCount: 109,
    coastalEdgeCount: 38,
    portCount: 11,
    distinctPortVertexCount: 22,
    resources: EXTENSION_6P_RESOURCES,
    tokens: EXTENSION_6P_TOKENS,
    ports: EXTENSION_6P_PORTS,
    portCycleIndices: PORT_CYCLE_INDICES_6P,
  },
} as const;

export function getTokenPips(token: number | null): number {
  if (token === null) return 0;
  return 6 - Math.abs(7 - token);
}

export function formatPortLabel(type: PortType): string {
  if (type === 'generic') return '3:1 Any Port';
  const name = type.charAt(0).toUpperCase() + type.slice(1);
  return `2:1 ${name} Port`;
}

export function generateAxialCoords(mode: BoardMode): AxialCoord[] {
  const coords: AxialCoord[] = [];
  if (mode === '4p') {
    // Exact 3-4-5-4-3 hexagon (19 hexes)
    for (let r = -2; r <= 2; r++) {
      const qMin = Math.max(-2, -r - 2);
      const qMax = Math.min(2, -r + 2);
      for (let q = qMin; q <= qMax; q++) {
        coords.push({ q, r });
      }
    }
  } else {
    // Exact 3-4-5-6-5-4-3 elongated hexagon (30 hexes)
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

export interface HexTopologyEntry {
  readonly id: string;
  readonly q: number;
  readonly r: number;
  readonly center: Point2D;
  readonly vertexIds: readonly string[];
  readonly edgeIds: readonly string[];
  readonly neighborHexIds: readonly string[];
}

export interface PortSlot {
  readonly id: string;
  readonly edgeId: string;
  readonly vertexIds: readonly [string, string];
  readonly coastalHexId: string;
  readonly outwardNormal: Point2D;
  readonly midpoint: Point2D;
  readonly dockPosition: Point2D;
}

export interface BoardTopology {
  readonly mode: BoardMode;
  readonly hexes: readonly HexTopologyEntry[];
  readonly vertices: readonly Vertex[];
  readonly edges: readonly Edge[];
  readonly portSlots: readonly PortSlot[];
  readonly coastalEdgeIds: readonly string[];
  readonly bounds: BoardBounds;
  readonly hexById: ReadonlyMap<string, HexTopologyEntry>;
  readonly vertexById: ReadonlyMap<string, Vertex>;
  readonly edgeById: ReadonlyMap<string, Edge>;
}

function latticeToRawPoint(lx: number, ly: number): Point2D {
  return {
    x: lx * ((HEX_SIZE * SQRT3) / 2),
    y: ly * (HEX_SIZE / 2),
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function orderCoastalCycle(
  coastalEdges: Edge[],
  vertexPositions: Map<string, Point2D>,
): Edge[] {
  if (coastalEdges.length === 0) return [];

  const edgeById = new Map<string, Edge>();
  const adjacency = new Map<string, Edge[]>();

  for (const e of coastalEdges) {
    edgeById.set(e.id, e);
    if (!adjacency.has(e.v1)) adjacency.set(e.v1, []);
    if (!adjacency.has(e.v2)) adjacency.set(e.v2, []);
    adjacency.get(e.v1)!.push(e);
    adjacency.get(e.v2)!.push(e);
  }

  // Pick deterministic top-most coastal edge to start walking clockwise.
  const startEdge = [...coastalEdges].sort((a, b) => {
    const a1 = vertexPositions.get(a.v1)!;
    const a2 = vertexPositions.get(a.v2)!;
    const b1 = vertexPositions.get(b.v1)!;
    const b2 = vertexPositions.get(b.v2)!;
    const ay = (a1.y + a2.y) / 2;
    const by = (b1.y + b2.y) / 2;
    if (Math.abs(ay - by) > 1e-6) return ay - by;
    return (a1.x + a2.x) / 2 - (b1.x + b2.x) / 2;
  })[0];

  // Orient initial traversal clockwise around origin (cross product of midpoint x dir > 0 in SVG y-down coords).
  const p1 = vertexPositions.get(startEdge.v1)!;
  const p2 = vertexPositions.get(startEdge.v2)!;
  const mx = (p1.x + p2.x) / 2;
  const my = (p1.y + p2.y) / 2;
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  // In SVG (y down), clockwise motion around (0,0) has mx*dy - my*dx > 0.
  let currentVertexId = mx * dy - my * dx > 0 ? startEdge.v2 : startEdge.v1;

  const ordered: Edge[] = [startEdge];
  const visited = new Set<string>([startEdge.id]);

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

const topologyCache = new Map<BoardMode, BoardTopology>();

export function buildBoardTopology(mode: BoardMode): BoardTopology {
  const cached = topologyCache.get(mode);
  if (cached) return cached;

  const coords = generateAxialCoords(mode);
  const coordKey = (q: number, r: number) => `${q},${r}`;
  const coordSet = new Set(coords.map((c) => coordKey(c.q, c.r)));

  // Assign canonical hex IDs sorted by (r, q)
  const sortedCoords = [...coords].sort((a, b) =>
    a.r !== b.r ? a.r - b.r : a.q - b.q,
  );
  const hexIdByCoord = new Map<string, string>();
  sortedCoords.forEach((c, idx) => {
    hexIdByCoord.set(coordKey(c.q, c.r), `h${String(idx).padStart(2, '0')}`);
  });

  // Compute raw lattice center to center SVG coordinates cleanly at (0, 0)
  const allRawPoints: Point2D[] = [];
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

  const toCenteredPoint = (lx: number, ly: number): Point2D => {
    const raw = latticeToRawPoint(lx, ly);
    return {
      x: round2(raw.x - centerOffsetX),
      y: round2(raw.y - centerOffsetY),
    };
  };

  // Deduplicate vertices using exact integer lattice key
  const latticeKey = (lx: number, ly: number) => `${lx},${ly}`;
  const uniqueLatticeMap = new Map<string, LatticeCoord>();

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

  // Assign canonical vertex IDs sorted by (ly, lx)
  const sortedLattices = [...uniqueLatticeMap.entries()].sort((a, b) =>
    a[1].ly !== b[1].ly ? a[1].ly - b[1].ly : a[1].lx - b[1].lx,
  );
  const vertexIdByLattice = new Map<string, string>();
  const vertexPositions = new Map<string, Point2D>();
  const vertexLatticeById = new Map<string, LatticeCoord>();

  sortedLattices.forEach(([key, lat], idx) => {
    const vid = `v${String(idx).padStart(2, '0')}`;
    vertexIdByLattice.set(key, vid);
    vertexPositions.set(vid, toCenteredPoint(lat.lx, lat.ly));
    vertexLatticeById.set(vid, lat);
  });

  // Build hex entries and collect edge -> hex / vertex -> hex relationships
  const vertexAdjHexes = new Map<string, Set<string>>();
  const vertexAdjVertices = new Map<string, Set<string>>();
  const vertexAdjEdges = new Map<string, Set<string>>();
  const edgeMap = new Map<
    string,
    { id: string; v1: string; v2: string; adjacentHexIds: string[] }
  >();

  for (const vid of vertexPositions.keys()) {
    vertexAdjHexes.set(vid, new Set());
    vertexAdjVertices.set(vid, new Set());
    vertexAdjEdges.set(vid, new Set());
  }

  const hexes: HexTopologyEntry[] = sortedCoords.map((c) => {
    const id = hexIdByCoord.get(coordKey(c.q, c.r))!;
    const cx = 2 * c.q + c.r;
    const cy = 3 * c.r;
    const center = toCenteredPoint(cx, cy);

    const vIds = CORNER_OFFSETS.map((off) =>
      vertexIdByLattice.get(latticeKey(cx + off.lx, cy + off.ly))!,
    );

    const eIds: string[] = [];
    for (let i = 0; i < 6; i++) {
      const a = vIds[i];
      const b = vIds[(i + 1) % 6];
      const [v1, v2] = a < b ? [a, b] : [b, a];
      const eid = `e_${v1}_${v2}`;
      eIds.push(eid);

      vertexAdjHexes.get(a)!.add(id);
      vertexAdjVertices.get(a)!.add(b);
      vertexAdjVertices.get(b)!.add(a);
      vertexAdjEdges.get(a)!.add(eid);
      vertexAdjEdges.get(b)!.add(eid);

      if (!edgeMap.has(eid)) {
        edgeMap.set(eid, { id: eid, v1, v2, adjacentHexIds: [id] });
      } else {
        const existing = edgeMap.get(eid)!;
        if (!existing.adjacentHexIds.includes(id)) {
          existing.adjacentHexIds.push(id);
        }
      }
    }

    const neighborHexIds: string[] = [];
    for (const d of NEIGHBOR_DELTAS) {
      const nk = coordKey(c.q + d.q, c.r + d.r);
      if (coordSet.has(nk)) {
        neighborHexIds.push(hexIdByCoord.get(nk)!);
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
      neighborHexIds,
    };
  });

  const hexById = new Map<string, HexTopologyEntry>(
    hexes.map((h) => [h.id, h]),
  );

  // Build ordered edge array
  const edges: Edge[] = [...edgeMap.values()]
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((e) => ({
      id: e.id,
      v1: e.v1,
      v2: e.v2,
      adjacentHexIds: [...e.adjacentHexIds].sort(),
      isCoastal: e.adjacentHexIds.length === 1,
      portId: null,
      ownerId: null,
      hasRoad: false,
    }));

  const coastalEdges = orderCoastalCycle(
    edges.filter((e) => e.isCoastal),
    vertexPositions,
  );
  const coastalEdgeIds = coastalEdges.map((e) => e.id);

  // Compute symmetric, strictly disjoint port slots around the coastline
  const spec = MODE_SPEC[mode];
  const portDockDistance = HEX_SIZE * 0.92;
  const portSlots: PortSlot[] = spec.portCycleIndices.map((cycleIdx, pIdx) => {
    const edge = coastalEdges[cycleIdx];
    const coastalHexId = edge.adjacentHexIds[0];
    const hexCenter = hexById.get(coastalHexId)!.center;
    const p1 = vertexPositions.get(edge.v1)!;
    const p2 = vertexPositions.get(edge.v2)!;
    const midpoint: Point2D = {
      x: round2((p1.x + p2.x) / 2),
      y: round2((p1.y + p2.y) / 2),
    };
    const rawDx = midpoint.x - hexCenter.x;
    const rawDy = midpoint.y - hexCenter.y;
    const len = Math.hypot(rawDx, rawDy) || 1;
    const outwardNormal: Point2D = {
      x: round2(rawDx / len),
      y: round2(rawDy / len),
    };
    const dockPosition: Point2D = {
      x: round2(midpoint.x + outwardNormal.x * portDockDistance),
      y: round2(midpoint.y + outwardNormal.y * portDockDistance),
    };

    return {
      id: `p${String(pIdx).padStart(2, '0')}`,
      edgeId: edge.id,
      vertexIds: [edge.v1, edge.v2] as const,
      coastalHexId,
      outwardNormal,
      midpoint,
      dockPosition,
    };
  });

  // Annotate vertex/edge coastal metadata
  const portByEdgeId = new Map<string, string>();
  const portByVertexId = new Map<string, string>();
  for (const slot of portSlots) {
    portByEdgeId.set(slot.edgeId, slot.id);
    portByVertexId.set(slot.vertexIds[0], slot.id);
    portByVertexId.set(slot.vertexIds[1], slot.id);
  }

  const annotatedEdges: Edge[] = edges.map((e) => ({
    ...e,
    portId: portByEdgeId.get(e.id) ?? null,
  }));

  const coastalVertexSet = new Set<string>();
  for (const e of coastalEdges) {
    coastalVertexSet.add(e.v1);
    coastalVertexSet.add(e.v2);
  }

  const vertices: Vertex[] = [...vertexPositions.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([vid, position]) => ({
      id: vid,
      lattice: vertexLatticeById.get(vid)!,
      position,
      adjacentHexIds: [...vertexAdjHexes.get(vid)!].sort(),
      adjacentVertexIds: [...vertexAdjVertices.get(vid)!].sort(),
      edgeIds: [...vertexAdjEdges.get(vid)!].sort(),
      isCoastal: coastalVertexSet.has(vid),
      portId: portByVertexId.get(vid) ?? null,
      totalPips: 0,
      ownerId: null,
      building: 'none',
    }));

  const vertexById = new Map(vertices.map((v) => [v.id, v]));
  const edgeById = new Map(annotatedEdges.map((e) => [e.id, e]));

  // Compute SVG viewport bounds including sailboat port clearance
  const padX = HEX_SIZE * 1.95;
  const padY = HEX_SIZE * 1.85;
  const minX = Math.floor(Math.min(...vertices.map((v) => v.position.x)) - padX);
  const maxX = Math.ceil(Math.max(...vertices.map((v) => v.position.x)) + padX);
  const minY = Math.floor(Math.min(...vertices.map((v) => v.position.y)) - padY);
  const maxY = Math.ceil(Math.max(...vertices.map((v) => v.position.y)) + padY);

  const topology: BoardTopology = {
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
      height: maxY - minY,
    },
    hexById,
    vertexById,
    edgeById,
  };

  topologyCache.set(mode, topology);
  return topology;
}

export function buildEmptyPortList(topology: BoardTopology): Port[] {
  return topology.portSlots.map((slot) => ({
    ...slot,
    type: 'generic',
    ratio: 3,
    label: formatPortLabel('generic'),
    animDelaySec: 0,
  }));
}
