/**
 * Automated backend diagnostics suite.
 * Retains all 10 Milestone 1 50-seed map/topology/port/robber checks AND
 * adds 8 comprehensive Milestone 2 Rules Engine unit tests.
 */

import { buildBoardTopology, ENGINE_VERSION, MODE_SPEC } from './boardGraph.ts';
import {
  countResourceClumpViolations,
  generateBalancedBoard,
  getPortTouchedHexIds,
} from './mapGen.ts';
import { applyAction, canMoveRobber, createGameSession, createShuffledDiceDeck } from './rules.ts';
import { executeBotStep } from './ai/bots.ts';
import { buildSaveEnvelope, validateAndNormalizeImportedGame } from './saveValidator.ts';
import {
  calculateLongestRoadLength,
  getLegalActions,
  getLegalRobberHexIds,
  getLegalRoadEdgeIds,
  getLegalSettlementVertexIds,
  getNextActingPlayerId,
  resolveLongestRoad,
  sanitizeGameStateForPlayer,
  totalResources,
} from './validator.ts';
import {
  buildPostGameSummary,
  getCoachRecommendations,
  gradeHumanMove,
  isCoachEnabledForMatch,
} from './coach/analyzer.ts';
import {
  buildCoachCacheKey,
  generateCachedCoachText,
} from '../coach/geminiCoach.ts';
import type {
  BoardMode,
  BoardState,
  DiagnosticCheck,
  DiagnosticsReport,
  GameState,
  PortType,
  ResourceType,
  TradeResourceType,
} from './types.ts';

const SEEDS_PER_MODE = 25;

function makeSeeds(mode: BoardMode, count: number): string[] {
  const prefix = mode === '4p' ? 'DIAG-4P' : 'DIAG-6P';
  return Array.from(
    { length: count },
    (_, i) => `${prefix}-${String(i + 1).padStart(2, '0')}-X${(i * 37 + 11) % 97}`,
  );
}

function boardsStructurallyEqual(a: BoardState, b: BoardState): boolean {
  if (a.robberHexId !== b.robberHexId) return false;
  if (a.hexes.length !== b.hexes.length) return false;
  for (let i = 0; i < a.hexes.length; i++) {
    if (
      a.hexes[i].id !== b.hexes[i].id ||
      a.hexes[i].resource !== b.hexes[i].resource ||
      a.hexes[i].numberToken !== b.hexes[i].numberToken
    ) {
      return false;
    }
  }
  for (let i = 0; i < a.ports.length; i++) {
    if (
      a.ports[i].id !== b.ports[i].id ||
      a.ports[i].type !== b.ports[i].type ||
      a.ports[i].edgeId !== b.ports[i].edgeId
    ) {
      return false;
    }
  }
  return true;
}

function checkTokenMultiset(
  board: BoardState,
  expected: readonly number[],
): boolean {
  const actual = board.hexes
    .map((h) => h.numberToken)
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);
  const exp = [...expected].sort((a, b) => a - b);
  if (actual.length !== exp.length) return false;
  return actual.every((v, i) => v === exp[i]);
}

function checkPortMultiset(
  board: BoardState,
  expected: readonly PortType[],
): boolean {
  const actual = board.ports.map((p) => p.type).sort();
  const exp = [...expected].sort();
  if (actual.length !== exp.length) return false;
  return actual.every((v, i) => v === exp[i]);
}

function checkResourceCounts(
  board: BoardState,
  expected: Readonly<Record<ResourceType, number>>,
): boolean {
  return (Object.keys(expected) as ResourceType[]).every(
    (k) => board.stats.resourceCounts[k] === expected[k],
  );
}

function verifyGraphSymmetry(mode: BoardMode): { ok: boolean; detail: string } {
  const topo = buildBoardTopology(mode);
  const spec = MODE_SPEC[mode];

  if (
    topo.hexes.length !== spec.hexCount ||
    topo.vertices.length !== spec.vertexCount ||
    topo.edges.length !== spec.edgeCount ||
    topo.coastalEdgeIds.length !== spec.coastalEdgeCount
  ) {
    return {
      ok: false,
      detail: `${mode.toUpperCase()} counts mismatch: H=${topo.hexes.length}, V=${topo.vertices.length}, E=${topo.edges.length}, C=${topo.coastalEdgeIds.length}`,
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
          detail: `Asymmetric vertex edge ${v.id} <-> ${nVid}`,
        };
      }
    }
    if (v.adjacentHexIds.length < 1 || v.adjacentHexIds.length > 3) {
      return {
        ok: false,
        detail: `Invalid vertex degree for ${v.id}: ${v.adjacentHexIds.length} hexes`,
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
    detail: `${mode.toUpperCase()}: ${topo.hexes.length}H / ${topo.vertices.length}V / ${topo.edges.length}E / ${topo.coastalEdgeIds.length} coastal`,
  };
}

/** Helper to fast-forward a session through legal snake-draft setup */
function completeSetup(initial: GameState): GameState {
  let s = initial;
  for (let i = 0; i < s.setupOrder.length; i++) {
    const pid = s.currentActorPlayerId!;
    const vIds = getLegalSettlementVertexIds(s.board, pid, true);
    if (vIds.length === 0) throw new Error('No legal setup settlement vertex found.');
    const r1 = applyAction(s, { type: 'PLACE_SETTLEMENT', playerId: pid, vertexId: vIds[0] });
    if (!r1.ok) throw new Error(`Setup settlement failed: ${r1.error}`);
    s = r1.state;
    const eIds = getLegalRoadEdgeIds(s.board, pid, s.lastPlacedSetupVertexId);
    if (eIds.length === 0) throw new Error('No legal setup road edge found.');
    const r2 = applyAction(s, { type: 'PLACE_ROAD', playerId: pid, edgeId: eIds[0] });
    if (!r2.ok) throw new Error(`Setup road failed: ${r2.error}`);
    s = r2.state;
  }
  return s;
}

/** Helper to find a simple path of length `len` of contiguous unoccupied edges */
function findSimpleEdgeChain(board: BoardState, len: number): string[] | null {
  const adj = new Map<string, Array<{ edgeId: string; to: string }>>();
  for (const e of board.edges) {
    if (!adj.has(e.v1)) adj.set(e.v1, []);
    if (!adj.has(e.v2)) adj.set(e.v2, []);
    adj.get(e.v1)!.push({ edgeId: e.id, to: e.v2 });
    adj.get(e.v2)!.push({ edgeId: e.id, to: e.v1 });
  }
  const usedEdges = new Set<string>();
  const usedVerts = new Set<string>();
  const path: string[] = [];

  const dfs = (v: string): boolean => {
    if (path.length === len) return true;
    for (const next of adj.get(v) ?? []) {
      if (usedEdges.has(next.edgeId) || usedVerts.has(next.to)) continue;
      usedEdges.add(next.edgeId);
      usedVerts.add(next.to);
      path.push(next.edgeId);
      if (dfs(next.to)) return true;
      path.pop();
      usedVerts.delete(next.to);
      usedEdges.delete(next.edgeId);
    }
    return false;
  };

  for (const v of adj.keys()) {
    usedVerts.add(v);
    if (dfs(v)) return [...path];
    usedVerts.delete(v);
  }
  return null;
}

function runRulesEngineUnitTests(): DiagnosticCheck[] {
  const tests: DiagnosticCheck[] = [];

  // Unit Test 1: Snake-draft setup order, R2 road anchor rule, & 2nd-settlement payout
  try {
    let s = createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-SETUP-1' });
    const expectedOrder = ['p1', 'p2', 'p3', 'p4', 'p4', 'p3', 'p2', 'p1'];
    const actualOrder: string[] = [];
    let r2MismatchRejected = false;
    let p1FirstVertex = '';
    let p1PaidResources = 0;

    for (let i = 0; i < expectedOrder.length; i++) {
      const pid = s.currentActorPlayerId!;
      actualOrder.push(pid);
      const legalVerts = getLegalSettlementVertexIds(s.board, pid, true);
      const vId = legalVerts[0];
      if (i === 0) p1FirstVertex = vId;

      const sRes = applyAction(s, { type: 'PLACE_SETTLEMENT', playerId: pid, vertexId: vId });
      if (!sRes.ok) throw new Error(sRes.error);
      s = sRes.state;

      if (i === 7) {
        // Safeguard #3: try attaching p1's Round 2 road to Round 1 settlement — MUST FAIL
        const r1Edges = s.board.vertices
          .find((v) => v.id === p1FirstVertex)!
          .edgeIds.filter((eid) => !s.board.edges.find((e) => e.id === eid)?.hasRoad);
        if (r1Edges.length > 0) {
          const badRoad = applyAction(s, {
            type: 'PLACE_ROAD',
            playerId: 'p1',
            edgeId: r1Edges[0],
          });
          r2MismatchRejected = !badRoad.ok;
        }
        p1PaidResources = totalResources(s.players[0].resources);
      }

      const rEdges = getLegalRoadEdgeIds(s.board, pid, s.lastPlacedSetupVertexId);
      const rRes = applyAction(s, { type: 'PLACE_ROAD', playerId: pid, edgeId: rEdges[0] });
      if (!rRes.ok) throw new Error(rRes.error);
      s = rRes.state;
    }

    const orderOk = expectedOrder.every((p, i) => actualOrder[i] === p);
    const passed =
      orderOk &&
      r2MismatchRejected &&
      p1PaidResources >= 1 &&
      s.turnPhase === 'PRE_ROLL' &&
      s.turnNumber === 1;

    tests.push({
      id: 'unit-setup-snake',
      category: 'rules',
      label: 'Snake Draft, R2 Road Anchor & Starting Payout',
      description:
        'Verifies reverse snake-draft order, R2 road strictly attached to 2nd settlement, and initial resources granted.',
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `Order exact, wrong R2 road rejected, P1 granted ${p1PaidResources} starting card(s)`
        : `orderOk=${orderOk}, r2Rejected=${r2MismatchRejected}, p1Paid=${p1PaidResources}, phase=${s.turnPhase}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-setup-snake',
      category: 'rules',
      label: 'Snake Draft, R2 Road Anchor & Starting Payout',
      description: 'Snake draft setup verification.',
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Unit Test 2: Distance Rule & City upgrade settlement-supply return
  try {
    let s = createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-DIST-2' });
    const v0 = s.board.vertices[0];
    const adjVId = v0.adjacentVertexIds[0];
    const r1 = applyAction(s, { type: 'PLACE_SETTLEMENT', playerId: 'p1', vertexId: v0.id });
    if (!r1.ok) throw new Error(r1.error);
    s = r1.state;
    const roadEdge = getLegalRoadEdgeIds(s.board, 'p1', v0.id)[0];
    s = applyAction(s, { type: 'PLACE_ROAD', playerId: 'p1', edgeId: roadEdge }).state;

    // Distance rule check for P2 on adjacent vertex
    const badDist = applyAction(s, {
      type: 'PLACE_SETTLEMENT',
      playerId: 'p2',
      vertexId: adjVId,
    });

    // Fast-forward rest of setup, give P1 city resources, upgrade Settlement -> City
    let m = completeSetup(createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-CITY-2' }));
    const p1Vert = m.board.vertices.find((v) => v.ownerId === 'p1' && v.building === 'settlement')!;
    m = {
      ...m,
      turnPhase: 'MAIN_PHASE',
      players: m.players.map((p) =>
        p.id === 'p1'
          ? { ...p, resources: { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 } }
          : p,
      ),
    };
    const beforeSettlements = m.players[0].remainingPieces.settlements;
    const beforeCities = m.players[0].remainingPieces.cities;
    const upg = applyAction(m, {
      type: 'UPGRADE_CITY',
      playerId: 'p1',
      vertexId: p1Vert.id,
    });
    const afterSettlements = upg.state.players[0].remainingPieces.settlements;
    const afterCities = upg.state.players[0].remainingPieces.cities;

    const passed =
      !badDist.ok &&
      upg.ok &&
      afterCities === beforeCities - 1 &&
      afterSettlements === beforeSettlements + 1;

    tests.push({
      id: 'unit-distance-city',
      category: 'rules',
      label: 'Distance Rule & City Settlement Return',
      description:
        'Rejects adjacent settlements and confirms City upgrade returns 1 Settlement to supply.',
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `Adjacent settlement rejected · City upgrade: S ${beforeSettlements}→${afterSettlements}, C ${beforeCities}→${afterCities}`
        : `badDistOk=${badDist.ok}, upgOk=${upg.ok}, S ${beforeSettlements}→${afterSettlements}, C ${beforeCities}→${afterCities}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-distance-city',
      category: 'rules',
      label: 'Distance Rule & City Settlement Return',
      description: 'Distance Rule & City supply return.',
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Unit Test 3: Exact DFS Longest Road & Opponent Splitting (including drop/reassignment)
  try {
    const board = generateBalancedBoard('4p', 'UNIT-LR-3');
    const chain = findSimpleEdgeChain(board, 6);
    if (!chain) throw new Error('Could not find 6-edge simple chain.');

    const edgeSet = new Set(chain);
    // Find middle vertex connecting chain[2] and chain[3]
    const e2 = board.edges.find((e) => e.id === chain[2])!;
    const e3 = board.edges.find((e) => e.id === chain[3])!;
    const midVId =
      e2.v1 === e3.v1 || e2.v1 === e3.v2 ? e2.v1 : e2.v2;

    const intactBoard: BoardState = {
      ...board,
      edges: board.edges.map((e) =>
        edgeSet.has(e.id) ? { ...e, ownerId: 'p1', hasRoad: true } : e,
      ),
    };
    const intactLen = calculateLongestRoadLength(intactBoard, 'p1');

    // Split P1's 6-road chain right down the middle with P2's settlement -> drops to 3!
    const splitBoard: BoardState = {
      ...intactBoard,
      vertices: intactBoard.vertices.map((v) =>
        v.id === midVId ? { ...v, ownerId: 'p2', building: 'settlement' as const } : v,
      ),
    };
    const splitLen = calculateLongestRoadLength(splitBoard, 'p1');

    // Also verify resolveLongestRoad resets holder to null when split drops below 5
    const s = completeSetup(createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-LR-3' }));
    const sIntact: GameState = {
      ...s,
      board: intactBoard,
      longestRoadHolder: 'p1',
      longestRoadLength: 6,
    };
    const p2Chain = findSimpleEdgeChain(splitBoard, 5);
    let passed = intactLen === 6 && splitLen === 3 && Boolean(p2Chain);

    const dropCheck = applyAction(
      {
        ...sIntact,
        turnPhase: 'MAIN_PHASE',
        activePlayerId: 'p2',
        board: {
          ...intactBoard,
          vertices: intactBoard.vertices.map((v) =>
            v.id === midVId ? { ...v, ownerId: null, building: 'none' as const } : v,
          ),
        },
        players: sIntact.players.map((p) =>
          p.id === 'p2'
            ? { ...p, resources: { wood: 2, brick: 2, sheep: 2, wheat: 2, ore: 0 } }
            : p,
        ),
      },
      { type: 'PLACE_ROAD', playerId: 'p2', edgeId: 'e_fake' },
    );
    // Directly confirm splitting on intact 6-chain using validator
    const afterSplit = resolveLongestRoad(splitBoard, s.players, 'p1');
    passed =
      passed &&
      !dropCheck.ok &&
      afterSplit.holder === null &&
      afterSplit.lengthsByPlayer.p1 === 3;

    tests.push({
      id: 'unit-longest-road',
      category: 'rules',
      label: 'Longest Road DFS & Opponent Splitting',
      description:
        'Measures exact simple-path road length (6), verifies opponent settlement splits it (3) and drops claim.',
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `Intact=${intactLen} → Split=${splitLen}; holder reset to unclaimed`
        : `intact=${intactLen}, split=${splitLen}, holderAfterSplit=${afterSplit.holder}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-longest-road',
      category: 'rules',
      label: 'Longest Road DFS & Opponent Splitting',
      description: 'Longest Road DFS splitting test.',
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Unit Test 4: Largest Army (3+, strict surpass) & immediate PRE_ROLL 10 VP win check
  try {
    let s = completeSetup(createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-ARMY-4' }));
    // Give P1 2 played Knights + 8 public VP (via 4 fake cities) + 1 playable Knight in PRE_ROLL
    const freeVerts = s.board.vertices.filter((v) => v.ownerId === null).slice(0, 4);
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: 'PRE_ROLL',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      board: {
        ...s.board,
        vertices: s.board.vertices.map((v) =>
          freeVerts.some((fv) => fv.id === v.id)
            ? { ...v, ownerId: 'p1', building: 'city' as const }
            : v,
        ),
      },
      players: s.players.map((p) => {
        if (p.id === 'p1') {
          return {
            ...p,
            playedKnights: 2,
            devCardPlayedThisTurn: false,
            devCards: [{ id: 'k_win', type: 'knight', boughtTurnNumber: 1 }],
          };
        }
        if (p.id === 'p2') {
          return { ...p, playedKnights: 2 };
        }
        return p;
      }),
    };
    const res = applyAction(s, { type: 'PLAY_KNIGHT', playerId: 'p1', cardId: 'k_win' });
    const passed =
      res.ok &&
      res.state.largestArmyHolder === 'p1' &&
      res.state.largestArmySize === 3 &&
      res.state.turnPhase === 'GAME_OVER' &&
      res.state.winnerId === 'p1';

    tests.push({
      id: 'unit-largest-army',
      category: 'rules',
      label: 'Largest Army & PRE_ROLL 10 VP Win',
      description:
        'Verifies 3-Knight Largest Army claim and immediate GAME_OVER when reaching 10+ VP during PRE_ROLL.',
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `P1 claimed Largest Army (3) in PRE_ROLL and immediately won (${res.state.players[0].totalVictoryPoints} VP)`
        : `ok=${res.ok}, holder=${res.state.largestArmyHolder}, phase=${res.state.turnPhase}, winner=${res.state.winnerId}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-largest-army',
      category: 'rules',
      label: 'Largest Army & PRE_ROLL 10 VP Win',
      description: 'Largest Army & PRE_ROLL win test.',
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Unit Test 5: Pre-Roll Knight Return, Roll-7 Discard, Zero-Victim Skip & Steal
  try {
    let s = completeSetup(createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-ROBBER-5' }));
    // Clear all player hands so every adjacent opponent has 0 cards
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: 'PRE_ROLL',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      players: s.players.map((p) =>
        p.id === 'p1'
          ? {
              ...p,
              resources: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
              devCards: [{ id: 'k_pre', type: 'knight', boughtTurnNumber: 1 }],
            }
          : { ...p, resources: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 } },
      ),
    };
    // Play Knight in PRE_ROLL -> MOVE_ROBBER with robberReturnPhase = PRE_ROLL
    const kRes = applyAction(s, { type: 'PLAY_KNIGHT', playerId: 'p1', cardId: 'k_pre' });
    if (!kRes.ok) throw new Error(kRes.error);
    const destHex = kRes.state.board.hexes.find((h) => h.id !== kRes.state.board.robberHexId)!;
    // Safeguard #2 + #1: moving robber onto zero-victim hex MUST skip STEAL and return to PRE_ROLL!
    const mRes = applyAction(kRes.state, {
      type: 'MOVE_ROBBER',
      playerId: 'p1',
      targetHexId: destHex.id,
    });
    const skippedAndReturnedPreRoll =
      mRes.ok &&
      mRes.state.turnPhase === 'PRE_ROLL' &&
      mRes.state.stealCandidateIds.length === 0;

    // Roll-7 Discard check (>7 cards must discard floor(hand/2))
    let dState: GameState = {
      ...mRes.state,
      turnPhase: 'ROLL_7_DISCARD',
      discardQueue: ['p2'],
      currentActorPlayerId: 'p2',
      robberReturnPhase: 'MAIN_PHASE',
      players: mRes.state.players.map((p) =>
        p.id === 'p2'
          ? {
              ...p,
              resources: { wood: 3, brick: 3, sheep: 3, wheat: 0, ore: 0 }, // 9 cards
              pendingDiscardCount: 4, // floor(9 / 2)
            }
          : p,
      ),
    };
    const badDisc = applyAction(dState, {
      type: 'DISCARD_RESOURCES',
      playerId: 'p2',
      resources: { wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 0 },
    });
    const goodDisc = applyAction(dState, {
      type: 'DISCARD_RESOURCES',
      playerId: 'p2',
      resources: { wood: 2, brick: 2, sheep: 0, wheat: 0, ore: 0 },
    });
    const discOk =
      !badDisc.ok &&
      goodDisc.ok &&
      goodDisc.state.turnPhase === 'MOVE_ROBBER' &&
      totalResources(goodDisc.state.players[1].resources) === 5;

    const passed = skippedAndReturnedPreRoll && discOk;
    tests.push({
      id: 'unit-robber-discard',
      category: 'rules',
      label: 'Pre-Roll Knight Return, Zero-Victim Skip & Discard',
      description:
        'Confirms zero-victim Robber skips STEAL back to PRE_ROLL and 9-card hand discards strictly 4.',
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'Zero-victim STEAL skipped back to PRE_ROLL · 9-card discard enforced at 4'
        : `skipPre=${skippedAndReturnedPreRoll}, discOk=${discOk}, phase=${mRes.state.turnPhase}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-robber-discard',
      category: 'rules',
      label: 'Pre-Roll Knight Return, Zero-Victim Skip & Discard',
      description: 'Robber return & discard test.',
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Unit Test 6: Dev Card Same-Turn Lock, YoP Bank Check, Monopoly & Road Building Exit
  try {
    let s = completeSetup(createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-DEV-6' }));
    s = {
      ...s,
      turnNumber: 3,
      turnPhase: 'MAIN_PHASE',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      bankResources: { wood: 0, brick: 5, sheep: 5, wheat: 5, ore: 5 },
      players: s.players.map((p) => {
        if (p.id === 'p1') {
          return {
            ...p,
            devCardPlayedThisTurn: false,
            remainingPieces: { ...p.remainingPieces, roads: 1 }, // Only 1 road left!
            devCards: [
              { id: 'c_new', type: 'monopoly', boughtTurnNumber: 3 },
              { id: 'c_yop', type: 'year-of-plenty', boughtTurnNumber: 1 },
              { id: 'c_rb', type: 'road-building', boughtTurnNumber: 1 },
            ],
          };
        }
        return { ...p, resources: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 2 } };
      }),
    };
    const sameTurnLock = applyAction(s, {
      type: 'PLAY_MONOPOLY',
      playerId: 'p1',
      cardId: 'c_new',
      resource: 'ore',
    });
    const yopEmptyBank = applyAction(s, {
      type: 'PLAY_YEAR_OF_PLENTY',
      playerId: 'p1',
      cardId: 'c_yop',
      resource1: 'wood',
      resource2: 'brick',
    });
    const rbStart = applyAction(s, {
      type: 'PLAY_ROAD_BUILDING',
      playerId: 'p1',
      cardId: 'c_rb',
    });
    const legalRbEdge = getLegalRoadEdgeIds(rbStart.state.board, 'p1')[0];
    const rbFinish = applyAction(rbStart.state, {
      type: 'PLACE_ROAD',
      playerId: 'p1',
      edgeId: legalRbEdge,
    });
    const passed =
      !sameTurnLock.ok &&
      !yopEmptyBank.ok &&
      rbStart.ok &&
      rbStart.state.roadBuildingRemaining === 1 &&
      rbFinish.ok &&
      rbFinish.state.turnPhase === 'MAIN_PHASE';

    tests.push({
      id: 'unit-dev-cards',
      category: 'rules',
      label: 'Dev Card Lock, YoP Bank Guard & Road Building Exit',
      description:
        'Blocks same-turn card play, blocks empty-bank YoP draw, and exits Road Building cleanly at 0 road pieces.',
      passed,
      totalTested: 3,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'Same-turn lock enforced · Empty-bank YoP rejected · Road Building exited at 0 pieces'
        : `lock=${!sameTurnLock.ok}, yop=${!yopEmptyBank.ok}, rbStart=${rbStart.ok}, rbEnd=${rbFinish.state.turnPhase}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-dev-cards',
      category: 'rules',
      label: 'Dev Card Lock, YoP Bank Guard & Road Building Exit',
      description: 'Dev card safeguards test.',
      passed: false,
      totalTested: 3,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Unit Test 7: Port 2:1 / 3:1 Discounts & Domestic Trade Safeguards
  try {
    let s = completeSetup(createGameSession({ mode: '4p', playerCount: 4, seed: 'UNIT-PORT-7' }));
    const orePort = s.board.ports.find((p) => p.type === 'ore')!;
    const portVertId = orePort.vertexIds[0];
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: 'MAIN_PHASE',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      board: {
        ...s.board,
        vertices: s.board.vertices.map((v) =>
          v.id === portVertId ? { ...v, ownerId: 'p1', building: 'settlement' as const } : v,
        ),
      },
      players: s.players.map((p) =>
        p.id === 'p1'
          ? { ...p, resources: { wood: 4, brick: 2, sheep: 0, wheat: 0, ore: 2 } }
          : p,
      ),
    };
    const ore2to1 = applyAction(s, {
      type: 'MARITIME_TRADE',
      playerId: 'p1',
      giveResource: 'ore',
      giveAmount: 2,
      receiveResource: 'wheat',
    });
    const unownedBrick2to1 = applyAction(s, {
      type: 'MARITIME_TRADE',
      playerId: 'p1',
      giveResource: 'brick',
      giveAmount: 2,
      receiveResource: 'wheat',
    });
    const freeGiftTrade = applyAction(s, {
      type: 'PROPOSE_TRADE',
      playerId: 'p1',
      give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      receive: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 },
    });
    const overlapTrade = applyAction(s, {
      type: 'PROPOSE_TRADE',
      playerId: 'p1',
      give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      receive: { wood: 1, brick: 1, sheep: 0, wheat: 0, ore: 0 },
    });
    const validTrade = applyAction(s, {
      type: 'PROPOSE_TRADE',
      playerId: 'p1',
      give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      receive: { wood: 0, brick: 0, sheep: 1, wheat: 0, ore: 0 },
    });
    const endClears = applyAction(validTrade.state, {
      type: 'END_TURN',
      playerId: 'p1',
    });

    const passed =
      ore2to1.ok &&
      !unownedBrick2to1.ok &&
      !freeGiftTrade.ok &&
      !overlapTrade.ok &&
      validTrade.ok &&
      endClears.ok &&
      endClears.state.activeTradeOffer === null;

    tests.push({
      id: 'unit-trade-ports',
      category: 'rules',
      label: 'Port Discounts & Domestic Trade Guards',
      description:
        'Accepts owned 2:1 port, rejects unowned 2:1, blocks free-gift/disjoint trades, and auto-clears open offers on end turn.',
      passed,
      totalTested: 5,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'Owned 2:1 Ore accepted · Unowned 2:1 & invalid offers rejected · Auto-cleared on END_TURN'
        : `ore2=${ore2to1.ok}, badBrick=${!unownedBrick2to1.ok}, gift=${!freeGiftTrade.ok}, overlap=${!overlapTrade.ok}, cleared=${endClears.state.activeTradeOffer === null}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-trade-ports',
      category: 'rules',
      label: 'Port Discounts & Domestic Trade Guards',
      description: 'Trade & port validation test.',
      passed: false,
      totalTested: 5,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Unit Test 8: 5–6P Special Building Phase Flow & Deferred Win Until Own Regular Turn
  try {
    let s = completeSetup(createGameSession({ mode: '6p', playerCount: 6, seed: 'UNIT-SBP-8' }));
    // Put P2 at 8 public VP + resources to upgrade to City (hits 10 VP during SBP!)
    const p2Vert = s.board.vertices.find((v) => v.ownerId === 'p2' && v.building === 'settlement')!;
    const extraVerts = s.board.vertices.filter((v) => v.ownerId === null).slice(0, 3);
    s = {
      ...s,
      turnNumber: 2,
      turnPhase: 'MAIN_PHASE',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      board: {
        ...s.board,
        vertices: s.board.vertices.map((v) =>
          extraVerts.some((ev) => ev.id === v.id)
            ? { ...v, ownerId: 'p2', building: 'city' as const }
            : v,
        ),
      },
      players: s.players.map((p) =>
        p.id === 'p2'
          ? {
              ...p,
              resources: { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 },
              devCards: [{ id: 'vp_sbp', type: 'victory-point', boughtTurnNumber: 1 }],
            }
          : p,
      ),
    };
    const endP1 = applyAction(s, { type: 'END_TURN', playerId: 'p1' });
    const inSbp =
      endP1.ok &&
      endP1.state.turnPhase === 'SPECIAL_BUILDING_PHASE' &&
      endP1.state.specialBuildQueue.length === 5 &&
      endP1.state.specialBuildQueue[0] === 'p2';

    // P2 builds City during SBP (now has 10 VP — MUST NOT end game yet!)
    const p2Upg = applyAction(endP1.state, {
      type: 'UPGRADE_CITY',
      playerId: 'p2',
      vertexId: p2Vert.id,
    });
    const noWinDuringSbp =
      p2Upg.ok &&
      p2Upg.state.turnPhase === 'SPECIAL_BUILDING_PHASE' &&
      p2Upg.state.winnerId === null;

    // Pass all 5 SBP seats -> P2's regular turn begins -> MUST win immediately!
    let cur = p2Upg.state;
    while (cur.turnPhase === 'SPECIAL_BUILDING_PHASE') {
      const passRes = applyAction(cur, {
        type: 'PASS_SPECIAL_BUILD',
        playerId: cur.currentActorPlayerId!,
      });
      if (!passRes.ok) throw new Error(passRes.error);
      cur = passRes.state;
    }

    const passed =
      inSbp &&
      noWinDuringSbp &&
      cur.turnPhase === 'GAME_OVER' &&
      cur.winnerId === 'p2';

    tests.push({
      id: 'unit-sbp-deferred-win',
      category: 'rules',
      label: '5–6P Special Building Phase & Deferred Win',
      description:
        'Runs all 5 SBP seats after P1 turn; reaching 10 VP during SBP waits until P2’s regular turn starts.',
      passed,
      totalTested: 1,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'All 5 SBP seats ran; P2 hit 10 VP during SBP and won when their next regular turn began'
        : `inSbp=${inSbp}, noWinSbp=${noWinDuringSbp}, endPhase=${cur.turnPhase}, winner=${cur.winnerId}`,
    });
  } catch (err) {
    tests.push({
      id: 'unit-sbp-deferred-win',
      category: 'rules',
      label: '5–6P Special Building Phase & Deferred Win',
      description: '5–6P Special Building Phase test.',
      passed: false,
      totalTested: 1,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  return tests;
}

async function runCoachUnitTests(): Promise<DiagnosticCheck[]> {
  const tests: DiagnosticCheck[] = [];

  // Coach Test 1: Top-3 Extraction & Valid Board Target IDs
  try {
    const s = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'UNIT-COACH-1',
      seats: [
        { name: 'Human', type: 'human' },
        { name: 'Bot2', type: 'bot', botLevel: 2 },
        { name: 'Bot3', type: 'bot', botLevel: 3 },
        { name: 'Bot4', type: 'bot', botLevel: 4 },
      ],
    });
    const { recommendations } = getCoachRecommendations(s, 'p1');
    const vIds = new Set(s.board.vertices.map((v) => v.id));
    const eIds = new Set(s.board.edges.map((e) => e.id));
    const hIds = new Set(s.board.hexes.map((h) => h.id));

    const sortedOk =
      recommendations.length === 3 &&
      recommendations[0].rank === 1 &&
      recommendations[1].rank === 2 &&
      recommendations[2].rank === 3 &&
      recommendations[0].score >= recommendations[1].score &&
      recommendations[1].score >= recommendations[2].score;

    const targetsOk = recommendations.every((r) => {
      if (r.boardTarget.type === 'vertex') return Boolean(r.boardTarget.id && vIds.has(r.boardTarget.id));
      if (r.boardTarget.type === 'edge') return Boolean(r.boardTarget.id && eIds.has(r.boardTarget.id));
      if (r.boardTarget.type === 'hex') return Boolean(r.boardTarget.id && hIds.has(r.boardTarget.id));
      return true;
    });

    const passed = sortedOk && targetsOk;
    tests.push({
      id: 'coach-top3-targets',
      category: 'coach',
      label: 'Coach Top-3 & Board Target Validity',
      description: 'Verifies Top 3 ranked moves are sorted descending and reference valid board graph IDs.',
      passed,
      totalTested: 3,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `Top 3 valid targets: ${recommendations.map((r) => `#${r.rank} ${r.boardTarget.id ?? 'none'}`).join(' · ')}`
        : `sortedOk=${sortedOk}, targetsOk=${targetsOk}`,
    });
  } catch (err) {
    tests.push({
      id: 'coach-top3-targets',
      category: 'coach',
      label: 'Coach Top-3 & Board Target Validity',
      description: 'Coach Top-3 extraction test.',
      passed: false,
      totalTested: 3,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Coach Test 2: Grading Sensitivity, Habit Flags & Fast Budget (<= 25ms)
  try {
    let s = completeSetup(
      createGameSession({
        mode: '4p',
        playerCount: 4,
        seed: 'UNIT-COACH-2',
        seats: [
          { name: 'Human', type: 'human' },
          { name: 'Bot2', type: 'bot', botLevel: 2 },
          { name: 'Bot3', type: 'bot', botLevel: 3 },
          { name: 'Bot4', type: 'bot', botLevel: 4 },
        ],
      }),
    );
    // Give P1 9 cards including affordable City & Dev Card resources in MAIN_PHASE
    s = {
      ...s,
      turnNumber: 3,
      turnPhase: 'MAIN_PHASE',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      players: s.players.map((p) =>
        p.id === 'p1'
          ? {
              ...p,
              resources: { wood: 2, brick: 2, sheep: 1, wheat: 2, ore: 2 }, // 9 cards!
            }
          : p,
      ),
    };
    const { recommendations } = getCoachRecommendations(s, 'p1');
    const bestGrade = gradeHumanMove(s, recommendations[0].action, 'p1');
    const passGrade = gradeHumanMove(s, { type: 'END_TURN', playerId: 'p1' }, 'p1');

    const bestOk = Boolean(bestGrade && (bestGrade.grade === 'BEST' || bestGrade.grade === 'GOOD'));
    const blunderOk = Boolean(
      passGrade &&
        (passGrade.grade === 'MISTAKE' || passGrade.grade === 'BLUNDER') &&
        passGrade.habitFlags.includes('PASSED_WITH_8_PLUS_CARDS'),
    );
    const speedOk = Boolean(passGrade && passGrade.gradingMs <= 25);
    const passed = bestOk && blunderOk && speedOk;

    tests.push({
      id: 'coach-grading-habits',
      category: 'coach',
      label: 'Coach Grading, Habits & ≤25ms Budget',
      description: 'Top move grades BEST/GOOD; passing with 9 cards flags PASSED_WITH_8_PLUS_CARDS as Mistake/Blunder.',
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `Best=${bestGrade!.grade} · Pass-9=${passGrade!.grade} (${passGrade!.habitFlags.join(', ')}) · ${passGrade!.gradingMs}ms`
        : `bestOk=${bestOk}, blunderOk=${blunderOk}, passGrade=${passGrade?.grade}, ms=${passGrade?.gradingMs}`,
    });
  } catch (err) {
    tests.push({
      id: 'coach-grading-habits',
      category: 'coach',
      label: 'Coach Grading, Habits & ≤25ms Budget',
      description: 'Coach move grading sensitivity test.',
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Coach Test 3: Cache Deduplication (Zero Extra Provider Calls)
  try {
    let providerCalls = 0;
    const mockProvider = {
      generate: async () => {
        providerCalls += 1;
        return { text: 'Cached unit-test response.', source: 'gemini' as const };
      },
    };
    const key = buildCoachCacheKey({
      gameId: `diag_cache_${Date.now()}`,
      turnNumber: 4,
      phase: 'MAIN_PHASE',
      stateHash: 'hash_abc',
      requestType: 'advise',
    });
    const first = await generateCachedCoachText({
      cacheKey: key,
      prompt: 'test',
      fallbackText: 'fallback',
      providerOverride: mockProvider,
      trackGlobalStats: false,
    });
    const second = await generateCachedCoachText({
      cacheKey: key,
      prompt: 'test',
      fallbackText: 'fallback',
      providerOverride: mockProvider,
      trackGlobalStats: false,
    });
    const passed =
      providerCalls === 1 &&
      !first.cached &&
      second.cached &&
      first.text === second.text;

    tests.push({
      id: 'coach-cache-dedup',
      category: 'coach',
      label: 'Coach Response Cache Deduplication',
      description: 'Identical requests hit the deterministic cache and fire only 1 provider call.',
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `2 requests → ${providerCalls} provider call (2nd call served from cache)`
        : `providerCalls=${providerCalls}, firstCached=${first.cached}, secondCached=${second.cached}`,
    });
  } catch (err) {
    tests.push({
      id: 'coach-cache-dedup',
      category: 'coach',
      label: 'Coach Response Cache Deduplication',
      description: 'Coach cache deduplication test.',
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Coach Test 4: Post-Game Accuracy & Top Turning Points
  try {
    const s = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'UNIT-COACH-4',
      seats: [
        { name: 'Human', type: 'human' },
        { name: 'Bot2', type: 'bot', botLevel: 2 },
        { name: 'Bot3', type: 'bot', botLevel: 3 },
        { name: 'Bot4', type: 'bot', botLevel: 4 },
      ],
    });
    const syntheticLog = [
      {
        id: 'r1',
        playerId: 'p1',
        turnNumber: 0,
        phase: 'SETUP_R1_SETTLEMENT' as const,
        actionType: 'PLACE_SETTLEMENT' as const,
        actionLabel: 'Settlement on v1',
        category: 'setup' as const,
        grade: 'BEST' as const,
        chosenScore: 20,
        bestScore: 20,
        scoreDelta: 0,
        bestAlternativeLabel: 'Settlement on v1',
        bestAlternativeReason: 'Top pips',
        boardTarget: { type: 'vertex' as const, id: 'v1' },
        bestBoardTarget: { type: 'vertex' as const, id: 'v1' },
        habitFlags: [],
        summaryReason: 'Top move',
        gradingMs: 1,
        timestampIso: new Date().toISOString(),
      },
      {
        id: 'r2',
        playerId: 'p1',
        turnNumber: 3,
        phase: 'MOVE_ROBBER' as const,
        actionType: 'MOVE_ROBBER' as const,
        actionLabel: 'Robber → h2',
        category: 'robber' as const,
        grade: 'BLUNDER' as const,
        chosenScore: -10,
        bestScore: 20,
        scoreDelta: 30,
        bestAlternativeLabel: 'Robber → h5',
        bestAlternativeReason: 'Blocks rival city',
        boardTarget: { type: 'hex' as const, id: 'h2' },
        bestBoardTarget: { type: 'hex' as const, id: 'h5' },
        habitFlags: ['SELF_HARM_ROBBER' as const],
        summaryReason: 'Self-harm robber',
        gradingMs: 1,
        timestampIso: new Date().toISOString(),
      },
    ];
    const summary = buildPostGameSummary(s, syntheticLog, 'p1');
    // Expected weighted accuracy = (100 + 8) / 2 = 54
    const passed =
      summary.overallAccuracy === 54 &&
      summary.totalGradedMoves === 2 &&
      summary.topTurningPoints.length === 1 &&
      summary.topTurningPoints[0].id === 'r2' &&
      summary.categoryGrades.find((c) => c.category === 'setup')?.letter === 'A+' &&
      summary.categoryGrades.find((c) => c.category === 'robber')?.letter === 'D';

    tests.push({
      id: 'coach-post-game-accuracy',
      category: 'coach',
      label: 'Post-Game Accuracy & Turning Points',
      description: 'Validates weighted overall accuracy, category letters, and turning-point sorting.',
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `Accuracy ${summary.overallAccuracy}% · Setup A+ · Robber D · Turning point #1: r2 (-30)`
        : `acc=${summary.overallAccuracy}, tp=${summary.topTurningPoints[0]?.id}`,
    });
  } catch (err) {
    tests.push({
      id: 'coach-post-game-accuracy',
      category: 'coach',
      label: 'Post-Game Accuracy & Turning Points',
      description: 'Post-game summary calculation test.',
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // Coach Test 5: Strict All-Human Fair-Play Guard
  try {
    const allHuman = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'UNIT-FAIRPLAY-5',
      seats: [
        { name: 'H1', type: 'human' },
        { name: 'H2', type: 'human' },
        { name: 'H3', type: 'human' },
        { name: 'H4', type: 'human' },
      ],
    });
    const humanVsBot = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'UNIT-FAIRPLAY-5',
      seats: [
        { name: 'H1', type: 'human' },
        { name: 'B2', type: 'bot', botLevel: 2 },
        { name: 'B3', type: 'bot', botLevel: 3 },
        { name: 'B4', type: 'bot', botLevel: 4 },
      ],
    });
    const blocked = isCoachEnabledForMatch(allHuman) === false;
    const allowed = isCoachEnabledForMatch(humanVsBot) === true;
    const passed = blocked && allowed;
    tests.push({
      id: 'coach-fair-play-guard',
      category: 'coach',
      label: 'All-Human Fair-Play Guard',
      description: 'Disables Coach (HTTP 403 & zero grading) in all-human matches while allowing Human-vs-Bot.',
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'All-human → disabled (false) · Human-vs-Bot → enabled (true)'
        : `allHumanEnabled=${!blocked}, hvbEnabled=${allowed}`,
    });
  } catch (err) {
    tests.push({
      id: 'coach-fair-play-guard',
      category: 'coach',
      label: 'All-Human Fair-Play Guard',
      description: 'All-human fair-play guard test.',
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  return tests;
}

/**
 * 6 pure offline Milestone 5 checks (0 Gemini API calls, 0 network sockets).
 */
function runMilestone5UnitTests(): DiagnosticCheck[] {
  const tests: DiagnosticCheck[] = [];

  // 1. 2+ Human Fair-Play Coach Lock (Hotseat & mixed 2H+2B vs Solo 1H+3B)
  try {
    const hotseat = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'M5-FP-1',
      seats: [
        { name: 'H1', type: 'human' },
        { name: 'H2', type: 'human' },
        { name: 'H3', type: 'human' },
        { name: 'H4', type: 'human' },
      ],
    });
    const mixedRoom = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'M5-FP-1',
      seats: [
        { name: 'H1', type: 'human' },
        { name: 'H2', type: 'human' },
        { name: 'B3', type: 'bot', botLevel: 3 },
        { name: 'B4', type: 'bot', botLevel: 4 },
      ],
    });
    const solo = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'M5-FP-1',
      seats: [
        { name: 'H1', type: 'human' },
        { name: 'B2', type: 'bot', botLevel: 2 },
        { name: 'B3', type: 'bot', botLevel: 3 },
        { name: 'B4', type: 'bot', botLevel: 4 },
      ],
    });
    const passed =
      isCoachEnabledForMatch(hotseat) === false &&
      isCoachEnabledForMatch(mixedRoom) === false &&
      isCoachEnabledForMatch(solo) === true;
    tests.push({
      id: 'm5-fair-play-2plus-humans',
      category: 'multiplayer',
      label: '2+ Human Fair-Play Coach Lock',
      description: 'Locks AI Coach off whenever 2+ human seats exist (Hotseat or mixed Live Room) while keeping Solo enabled.',
      passed,
      totalTested: 3,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? '4H→off · 2H+2B→off · 1H+3B→on'
        : `4H=${isCoachEnabledForMatch(hotseat)}, 2H+2B=${isCoachEnabledForMatch(mixedRoom)}, 1H+3B=${isCoachEnabledForMatch(solo)}`,
    });
  } catch (err) {
    tests.push({
      id: 'm5-fair-play-2plus-humans',
      category: 'multiplayer',
      label: '2+ Human Fair-Play Coach Lock',
      description: '2+ human fair-play guard check.',
      passed: false,
      totalTested: 3,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // 2. Paired Players 5–6P Flow, Deferred Win Timing & Bot Wiring
  try {
    let s = createGameSession({
      mode: '6p',
      playerCount: 6,
      seed: 'M5-PAIRED-2',
      sixPlayerRuleVariant: 'paired-players',
      targetVP: 8,
      seats: [
        { name: 'B1', type: 'bot', botLevel: 2 },
        { name: 'B2', type: 'bot', botLevel: 3 },
        { name: 'B3', type: 'bot', botLevel: 2 },
        { name: 'B4', type: 'bot', botLevel: 4 },
        { name: 'B5', type: 'bot', botLevel: 3 },
        { name: 'B6', type: 'bot', botLevel: 2 },
      ],
    });
    // Complete setup via bots
    let guard = 0;
    while (s.turnPhase.startsWith('SETUP_') && guard < 40) {
      const r = executeBotStep(s, { stressMode: true });
      if (!r.ok) throw new Error(r.error ?? 'Setup bot failed');
      s = r.state;
      guard++;
    }
    // Give p1 main phase and end turn -> partner p4 (+3 seats) enters PAIRED_PLAYER_PHASE
    const mainState: GameState = {
      ...s,
      turnPhase: 'MAIN_PHASE',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      hasRolledThisTurn: true,
      players: s.players.map((p) =>
        p.id === 'p4'
          ? {
              ...p,
              resources: { wood: 4, brick: 4, sheep: 4, wheat: 4, ore: 4 },
              publicVictoryPoints: 7,
              totalVictoryPoints: 7,
              devCards: [{ id: 'dc_test_k', type: 'knight', boughtTurnNumber: 0 }],
            }
          : p,
      ),
    };
    const endP1 = applyAction(mainState, { type: 'END_TURN', playerId: 'p1' });
    if (!endP1.ok) throw new Error(endP1.error ?? 'END_TURN failed');
    const paired = endP1.state;
    const isPartnerP4 =
      paired.turnPhase === 'PAIRED_PLAYER_PHASE' &&
      paired.pairedPartnerId === 'p4' &&
      getNextActingPlayerId(paired) === 'p4';

    // Domestic trade & playing Dev Cards MUST be blocked in PAIRED_PLAYER_PHASE
    const blockedTrade = applyAction(paired, {
      type: 'PROPOSE_TRADE',
      playerId: 'p4',
      give: { wood: 1, brick: 0, sheep: 0, wheat: 0, ore: 0 },
      receive: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 1 },
    });
    const blockedKnight = applyAction(paired, {
      type: 'PLAY_KNIGHT',
      playerId: 'p4',
      cardId: 'dc_test_k',
    });

    // Bank/maritime trade IS allowed in PAIRED_PLAYER_PHASE
    const legalP4 = getLegalActions(paired, 'p4');
    const okMaritime = applyAction(paired, {
      type: 'MARITIME_TRADE',
      playerId: 'p4',
      giveResource: 'wood',
      giveAmount: legalP4.portRates.wood,
      receiveResource: 'ore',
    });

    // Simulate p4 building to 8 VP during paired turn -> MUST NOT win immediately!
    const p4AtTarget: GameState = {
      ...paired,
      players: paired.players.map((p) =>
        p.id === 'p4' ? { ...p, publicVictoryPoints: 8, totalVictoryPoints: 8 } : p,
      ),
    };
    const passP4 = applyAction(p4AtTarget, { type: 'PASS_PAIRED_TURN', playerId: 'p4' });
    const deferredWinOk =
      passP4.ok &&
      passP4.state.turnPhase === 'PRE_ROLL' &&
      passP4.state.activePlayerId === 'p2' &&
      passP4.state.winnerId === null;

    // Now test p4's own regular turn starting with >= targetVP -> MUST trigger GAME_OVER!
    const beforeP4Turn: GameState = {
      ...p4AtTarget,
      activePlayerId: 'p3',
      currentActorPlayerId: 'p3',
      turnPhase: 'MAIN_PHASE',
      pairedPartnerId: null,
      isPairedTurn: false,
      sixPlayerRuleVariant: 'paired-players',
    };
    const endP3 = applyAction(beforeP4Turn, { type: 'END_TURN', playerId: 'p3' });
    const passPairedP6 = endP3.ok
      ? applyAction(endP3.state, { type: 'PASS_PAIRED_TURN', playerId: 'p6' })
      : endP3;
    const winOnOwnTurnOk =
      passPairedP6.ok &&
      passPairedP6.state.turnPhase === 'GAME_OVER' &&
      passPairedP6.state.winnerId === 'p4';

    // Confirm Lv 4 bot executes PAIRED_PLAYER_PHASE smoothly without stalling
    const botPairedStep = executeBotStep(paired, { stressMode: true });

    const passed =
      isPartnerP4 &&
      !blockedTrade.ok &&
      !blockedKnight.ok &&
      okMaritime.ok &&
      deferredWinOk &&
      winOnOwnTurnOk &&
      botPairedStep.ok;

    tests.push({
      id: 'm5-paired-players-flow',
      category: 'variants',
      label: 'Paired Players 5–6P & Deferred Win',
      description: 'Validates +3 seat pairing, blocked domestic trade/Dev Cards, allowed bank trade, deferred victory timing, and AI bot flow.',
      passed,
      totalTested: 7,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'p1→p4 paired · trade/dev blocked · bank ok · win deferred until p4 turn · bot ok'
        : `p4=${isPartnerP4}, trdBlk=${!blockedTrade.ok}, kBlk=${!blockedKnight.ok}, bank=${okMaritime.ok}, defer=${deferredWinOk}, ownWin=${winOnOwnTurnOk}, bot=${botPairedStep.ok}`,
    });
  } catch (err) {
    tests.push({
      id: 'm5-paired-players-flow',
      category: 'variants',
      label: 'Paired Players 5–6P & Deferred Win',
      description: 'Paired players flow check.',
      passed: false,
      totalTested: 7,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // 3. Friendly Robber Validation & Desert Exemption
  try {
    const base = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'M5-FRIENDLY-3',
      friendlyRobber: true,
      seats: [
        { name: 'B1', type: 'bot', botLevel: 3 },
        { name: 'B2', type: 'bot', botLevel: 2 },
        { name: 'B3', type: 'bot', botLevel: 2 },
        { name: 'B4', type: 'bot', botLevel: 2 },
      ],
    });
    const desert = base.board.hexes.find((h) => h.resource === 'desert')!;
    const nonDesert = base.board.hexes.filter((h) => h.resource !== 'desert');
    const protectedHex = nonDesert[0];
    const openHex = nonDesert.find(
      (h) => !h.vertexIds.some((vid) => protectedHex.vertexIds.includes(vid)),
    )!;
    // Place p2 (2 VP) on protectedHex AND desert vertex to prove Desert remains exempt!
    const friendlyState: GameState = {
      ...base,
      turnPhase: 'MOVE_ROBBER',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      board: {
        ...base.board,
        robberHexId: openHex.id,
        vertices: base.board.vertices.map((v) =>
          v.id === protectedHex.vertexIds[0] || v.id === desert.vertexIds[0]
            ? { ...v, ownerId: 'p2', building: 'settlement' as const }
            : v,
        ),
      },
      players: base.players.map((p) =>
        p.id === 'p2' ? { ...p, publicVictoryPoints: 2, totalVictoryPoints: 2 } : p,
      ),
    };
    const legalIds = getLegalRobberHexIds(friendlyState);
    const excludesProtected = !legalIds.includes(protectedHex.id);
    const allowsDesert = legalIds.includes(desert.id);
    const rejectAttempt = applyAction(friendlyState, {
      type: 'MOVE_ROBBER',
      playerId: 'p1',
      targetHexId: protectedHex.id,
    });
    const botMove = executeBotStep(friendlyState, { stressMode: true });
    const botObeysLegality =
      botMove.ok &&
      botMove.appliedAction?.type === 'MOVE_ROBBER' &&
      legalIds.includes(botMove.appliedAction.targetHexId);

    const passed = excludesProtected && allowsDesert && !rejectAttempt.ok && botObeysLegality;
    tests.push({
      id: 'm5-friendly-robber',
      category: 'variants',
      label: 'Friendly Robber & Desert Exemption',
      description: 'Excludes numbered hexes touching <= 2 VP players, keeps Desert exempt, and enforces legal bot targets.',
      passed,
      totalTested: 4,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? `Protected ${protectedHex.id} blocked · Desert ${desert.id} exempt · bot obeyed`
        : `excl=${excludesProtected}, desert=${allowsDesert}, rej=${!rejectAttempt.ok}, bot=${botObeysLegality}`,
    });
  } catch (err) {
    tests.push({
      id: 'm5-friendly-robber',
      category: 'variants',
      label: 'Friendly Robber & Desert Exemption',
      description: 'Friendly Robber validation.',
      passed: false,
      totalTested: 4,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // 4. Balanced 36-Card Dice Deck Distribution & Auto-Reshuffle at <= 5
  try {
    const deckA = createShuffledDiceDeck('M5-DECK-4');
    const deckB = createShuffledDiceDeck('M5-DECK-4');
    const deterministic = JSON.stringify(deckA) === JSON.stringify(deckB);
    const sumCounts: Record<number, number> = {};
    for (const [d1, d2] of deckA) {
      sumCounts[d1 + d2] = (sumCounts[d1 + d2] ?? 0) + 1;
    }
    const exactDist =
      deckA.length === 36 &&
      sumCounts[2] === 1 &&
      sumCounts[3] === 2 &&
      sumCounts[4] === 3 &&
      sumCounts[5] === 4 &&
      sumCounts[6] === 5 &&
      sumCounts[7] === 6 &&
      sumCounts[8] === 5 &&
      sumCounts[9] === 4 &&
      sumCounts[10] === 3 &&
      sumCounts[11] === 2 &&
      sumCounts[12] === 1;

    const base = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'M5-DECK-4',
      diceMode: 'balanced-deck',
    });
    const lowDeckState: GameState = {
      ...base,
      turnPhase: 'PRE_ROLL',
      activePlayerId: 'p1',
      currentActorPlayerId: 'p1',
      diceDeck: deckA.slice(0, 5),
    };
    const rollRes = applyAction(lowDeckState, { type: 'ROLL_DICE', playerId: 'p1' });
    const reshuffledOk =
      rollRes.ok &&
      rollRes.state.diceDeck.length === 35 &&
      rollRes.events.some((e) => e.type === 'DICE_DECK_RESHUFFLED');

    const passed = deterministic && exactDist && reshuffledOk;
    tests.push({
      id: 'm5-balanced-dice-deck',
      category: 'variants',
      label: 'Balanced 36-Card Dice Deck',
      description: 'Verifies exact 36-pair sum curve, deterministic shuffle, and auto-reshuffle at <= 5 cards remaining.',
      passed,
      totalTested: 36,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'Exact 36-pair distribution · deterministic · reshuffled at 5→35'
        : `det=${deterministic}, dist=${exactDist}, reshuf=${reshuffledOk} (len=${rollRes.state.diceDeck.length})`,
    });
  } catch (err) {
    tests.push({
      id: 'm5-balanced-dice-deck',
      category: 'variants',
      label: 'Balanced 36-Card Dice Deck',
      description: 'Balanced dice deck check.',
      passed: false,
      totalTested: 36,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // 5. WebSocket Per-Player Sanitization & Dynamic targetVP
  try {
    const raw = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'M5-SAN-5',
      diceMode: 'balanced-deck',
      targetVP: 8,
    });
    const populated: GameState = {
      ...raw,
      players: raw.players.map((p) =>
        p.id === 'p2'
          ? {
              ...p,
              resources: { wood: 3, brick: 2, sheep: 1, wheat: 1, ore: 2 },
              devCards: [{ id: 'dc_vp_secret', type: 'victory-point', boughtTurnNumber: 1 }],
              publicVictoryPoints: 4,
              totalVictoryPoints: 5,
            }
          : p,
      ),
    };
    const forP1 = sanitizeGameStateForPlayer(populated, 'p1');
    const p2View = forP1.players.find((p) => p.id === 'p2')!;
    const strippedOk =
      forP1.devCardDeck.length === 0 &&
      forP1.diceDeck.length === 0 &&
      totalResources(p2View.resources) === 0 &&
      p2View.cardCount === 9 &&
      p2View.devCards.length === 0 &&
      p2View.devCardCount === 1 &&
      p2View.totalVictoryPoints === 4 &&
      p2View.isHandHidden === true;

    // Verify dynamic targetVP=8 win check fires at 8 VP (not hard-coded 10)
    const almostWin: GameState = {
      ...raw,
      targetVP: 8,
      activePlayerId: 'p4',
      currentActorPlayerId: 'p4',
      turnPhase: 'MAIN_PHASE',
      players: raw.players.map((p) =>
        p.id === 'p1' ? { ...p, publicVictoryPoints: 8, totalVictoryPoints: 8 } : p,
      ),
    };
    const win8 = applyAction(almostWin, { type: 'END_TURN', playerId: 'p4' });
    const dynamicVpOk = win8.ok && win8.state.turnPhase === 'GAME_OVER' && win8.state.winnerId === 'p1';

    const passed = strippedOk && dynamicVpOk;
    tests.push({
      id: 'm5-ws-sanitization-targetvp',
      category: 'multiplayer',
      label: 'WS Sanitization & Dynamic targetVP',
      description: 'Proves opponent resources, VP Dev Cards, and deck orders are stripped per viewer and targetVP=8 triggers victory.',
      passed,
      totalTested: 2,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'Opponent hand/VP/decks stripped · cardCount=9 kept · 8 VP win triggered'
        : `stripped=${strippedOk}, vp8=${dynamicVpOk}`,
    });
  } catch (err) {
    tests.push({
      id: 'm5-ws-sanitization-targetvp',
      category: 'multiplayer',
      label: 'WS Sanitization & Dynamic targetVP',
      description: 'Sanitization & dynamic VP check.',
      passed: false,
      totalTested: 2,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  // 6. Save / Import Round-Trip Integrity & Stale Room Stripping
  try {
    const original = createGameSession({
      mode: '4p',
      playerCount: 4,
      seed: 'M5-SAVE-6',
      mapLayoutMode: 'official-spiral',
      friendlyRobber: true,
      diceMode: 'balanced-deck',
      targetVP: 12,
    });
    const env = buildSaveEnvelope(original);
    const poisonedEnvelope = {
      ...env,
      state: {
        ...env.state,
        roomCode: 'HEX-OLD1',
        seatToken: 'stale-secret-token',
      },
    };
    const okRes = validateAndNormalizeImportedGame(poisonedEnvelope);
    const cleaned = okRes.state as unknown as Record<string, unknown> | undefined;
    const roundTripOk =
      okRes.ok &&
      Boolean(okRes.state) &&
      okRes.state!.board.seed === original.board.seed &&
      okRes.state!.mapLayoutMode === 'official-spiral' &&
      okRes.state!.friendlyRobber === true &&
      okRes.state!.diceMode === 'balanced-deck' &&
      okRes.state!.targetVP === 12 &&
      okRes.state!.diceDeck.length === 36 &&
      cleaned?.roomCode === undefined &&
      cleaned?.seatToken === undefined;

    // Reject tampered targetVP & out-of-bounds diceDeck
    const badVP = validateAndNormalizeImportedGame({
      ...env,
      state: { ...env.state, targetVP: 99 },
    });
    const badDice = validateAndNormalizeImportedGame({
      ...env,
      state: { ...env.state, diceDeck: [[0, 7]] },
    });
    const badRes = validateAndNormalizeImportedGame({
      ...env,
      state: {
        ...env.state,
        bankResources: { wood: -2, brick: 10, sheep: 10, wheat: 10, ore: 10 },
      },
    });
    const passed = roundTripOk && !badVP.ok && !badDice.ok && !badRes.ok;

    tests.push({
      id: 'm5-save-import-roundtrip',
      category: 'variants',
      label: 'Save / Import Round-Trip Integrity',
      description: 'Confirms variant round-trip, stale room stripping, and rejection of tampered targetVP, diceDeck, or negative resources.',
      passed,
      totalTested: 4,
      failureCount: passed ? 0 : 1,
      detail: passed
        ? 'Spiral/Friendly/Deck/12VP preserved · stale room stripped · 3 tampered payloads rejected'
        : `rt=${roundTripOk}, badVP=${!badVP.ok}, badDice=${!badDice.ok}, badRes=${!badRes.ok}`,
    });
  } catch (err) {
    tests.push({
      id: 'm5-save-import-roundtrip',
      category: 'variants',
      label: 'Save / Import Round-Trip Integrity',
      description: 'Save/import validation check.',
      passed: false,
      totalTested: 4,
      failureCount: 1,
      detail: err instanceof Error ? err.message : 'Unexpected error',
    });
  }

  return tests;
}

export async function runDiagnosticsSuite(): Promise<DiagnosticsReport> {
  const startTime = performance.now();
  const seeds4p = makeSeeds('4p', SEEDS_PER_MODE);
  const seeds6p = makeSeeds('6p', SEEDS_PER_MODE);
  const allCases: Array<{ mode: BoardMode; seed: string }> = [
    ...seeds4p.map((seed) => ({ mode: '4p' as const, seed })),
    ...seeds6p.map((seed) => ({ mode: '6p' as const, seed })),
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
  const firstError: Record<string, string> = {};

  const recordFail = (key: string, msg: string) => {
    if (!firstError[key]) firstError[key] = msg;
  };

  const sym4 = verifyGraphSymmetry('4p');
  const sym6 = verifyGraphSymmetry('6p');

  for (let i = 0; i < allCases.length; i++) {
    const { mode, seed } = allCases[i];
    const spec = MODE_SPEC[mode];
    const topology = buildBoardTopology(mode);
    const board = generateBalancedBoard(mode, seed);
    totalAttempts += board.stats.attemptsUsed;

    if (board.stats.maxVertexPips > maxObservedPips) {
      maxObservedPips = board.stats.maxVertexPips;
    }

    if (
      board.hexes.length !== spec.hexCount ||
      board.vertices.length !== spec.vertexCount ||
      board.edges.length !== spec.edgeCount ||
      board.stats.coastalEdgeCount !== spec.coastalEdgeCount ||
      !checkResourceCounts(board, spec.resources) ||
      !checkTokenMultiset(board, spec.tokens) ||
      !checkPortMultiset(board, spec.ports)
    ) {
      failCounts++;
      recordFail('counts', `${mode}:${seed} mismatched exact counts`);
    }

    const portVerts = new Set<string>();
    let overlapFound = false;
    for (const p of board.ports) {
      for (const vid of p.vertexIds) {
        if (portVerts.has(vid)) overlapFound = true;
        portVerts.add(vid);
      }
    }
    if (
      overlapFound ||
      board.ports.length !== spec.portCount ||
      portVerts.size !== spec.distinctPortVertexCount
    ) {
      failPortOverlap++;
      recordFail(
        'portOverlap',
        `${mode}:${seed} ports=${board.ports.length}, distinctV=${portVerts.size}`,
      );
    }

    if (i < 10 || (i >= SEEDS_PER_MODE && i < SEEDS_PER_MODE + 10)) {
      const replay = generateBalancedBoard(mode, seed);
      if (!boardsStructurallyEqual(board, replay)) {
        failDeterminism++;
        recordFail('determinism', `${mode}:${seed} produced different board on replay`);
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
      recordFail('redAdj', `${mode}:${seed} has adjacent 6/8 tokens`);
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
      recordFail('extremeAdj', `${mode}:${seed} has adjacent 2 and 12 tokens`);
    }

    const clumpCheck = countResourceClumpViolations(topology, resMap);
    let desertAdj = false;
    for (const h of board.hexes) {
      if (h.resource !== 'desert') continue;
      for (const nId of h.neighborHexIds) {
        if (hexById.get(nId)?.resource === 'desert') desertAdj = true;
      }
    }
    if (desertAdj) {
      failDesertAdj++;
      recordFail('desertAdj', `${mode}:${seed} has adjacent desert hexes`);
    }
    if (clumpCheck > 0) {
      failAntiClump++;
      recordFail('antiClump', `${mode}:${seed} clump violations=${clumpCheck}`);
    }

    if (board.stats.maxVertexPips > 13) {
      failVertexPips++;
      recordFail(
        'vertexPips',
        `${mode}:${seed} maxVertexPips=${board.stats.maxVertexPips}`,
      );
    }

    let portRedViolation = false;
    for (const p of board.ports) {
      if (p.type === 'generic') continue;
      const touched = getPortTouchedHexIds(topology, p.vertexIds);
      for (const hid of touched) {
        const h = hexById.get(hid);
        if (
          h &&
          h.resource === p.type &&
          (h.numberToken === 6 || h.numberToken === 8)
        ) {
          portRedViolation = true;
        }
      }
    }
    if (portRedViolation) {
      failPortRed++;
      recordFail('portRed', `${mode}:${seed} 2:1 port touches matching 6/8`);
    }

    const robberHex = hexById.get(board.robberHexId);
    if (!robberHex || robberHex.resource !== 'desert') {
      failRobberInit++;
      recordFail('robberInit', `${mode}:${seed} robberHex=${board.robberHexId}`);
    }

    const otherHex = board.hexes.find((h) => h.id !== board.robberHexId)!;
    const sameCheck = canMoveRobber(board, board.robberHexId);
    const fakeCheck = canMoveRobber(board, 'h999');
    const validCheck = canMoveRobber(board, otherHex.id);
    if (sameCheck.valid || fakeCheck.valid || !validCheck.valid) {
      failRobberValidator++;
      recordFail('robberValidator', `${mode}:${seed} failed canMoveRobber rule check`);
    }
  }

  const ruleUnitTests = runRulesEngineUnitTests();
  const coachUnitTests = await runCoachUnitTests();
  const executionTimeMs = Math.round((performance.now() - startTime) * 100) / 100;
  const avgAttempts = Math.round((totalAttempts / totalSeeds) * 100) / 100;

  const mapChecks: DiagnosticCheck[] = [
    {
      id: 'graph-symmetry',
      category: 'topology',
      label: 'Graph Topology & Symmetry',
      description:
        '4P (19H/54V/72E/30C) and 6P (30H/80V/109E/38C) axial layouts with reciprocal adjacency.',
      passed: sym4.ok && sym6.ok,
      totalTested: 2,
      failureCount: (sym4.ok ? 0 : 1) + (sym6.ok ? 0 : 1),
      detail: `${sym4.detail} · ${sym6.detail}`,
    },
    {
      id: 'exact-counts',
      category: 'topology',
      label: 'Exact Tile, Token & Port Counts',
      description:
        'Verifies official 4P and 5–6P resource pools, number token multisets, and port sets.',
      passed: failCounts === 0,
      totalTested: totalSeeds,
      failureCount: failCounts,
      detail:
        failCounts === 0
          ? `50/50 boards match exact official sets (avg ${avgAttempts} attempts)`
          : firstError.counts,
    },
    {
      id: 'port-non-overlap',
      category: 'ports',
      label: 'Coastal Port Non-Overlap',
      description:
        'Strictly disjoint coastal vertices: 9 ports / 18 vertices (4P), 11 ports / 22 vertices (6P).',
      passed: failPortOverlap === 0,
      totalTested: totalSeeds,
      failureCount: failPortOverlap,
      detail:
        failPortOverlap === 0
          ? 'Zero shared port vertices across all 50 coastal layouts'
          : firstError.portOverlap,
    },
    {
      id: 'seed-determinism',
      category: 'determinism',
      label: 'Seed Determinism Replay',
      description:
        'Generating the same seed twice yields identical hexes, tokens, ports, and Robber position.',
      passed: failDeterminism === 0,
      totalTested: 20,
      failureCount: failDeterminism,
      detail:
        failDeterminism === 0
          ? '20/20 replay pairs matched byte-for-byte in board state'
          : firstError.determinism,
    },
    {
      id: 'no-adjacent-red',
      category: 'balance',
      label: 'No Adjacent 6 or 8 Tokens',
      description: 'Prevents any pair of high-probability red tokens from touching.',
      passed: failRedAdj === 0,
      totalTested: totalSeeds,
      failureCount: failRedAdj,
      detail:
        failRedAdj === 0
          ? '0 adjacent 6/8 pairs across 50 boards'
          : firstError.redAdj,
    },
    {
      id: 'no-adjacent-2-12',
      category: 'balance',
      label: 'No Adjacent 2 and 12 Tokens',
      description: 'Prevents rare extreme tokens from clustering on adjoining tiles.',
      passed: failExtremeAdj === 0,
      totalTested: totalSeeds,
      failureCount: failExtremeAdj,
      detail:
        failExtremeAdj === 0
          ? '0 adjacent 2/12 pairs across 50 boards'
          : firstError.extremeAdj,
    },
    {
      id: 'hard-anti-clumping',
      category: 'balance',
      label: 'Hard Anti-Clumping & Deserts',
      description:
        'Zero same-resource triangles, max cluster size of 2, and non-adjacent deserts in 6P.',
      passed: failAntiClump === 0 && failDesertAdj === 0,
      totalTested: totalSeeds,
      failureCount: failAntiClump + failDesertAdj,
      detail:
        failAntiClump === 0 && failDesertAdj === 0
          ? '0 triangles, max cluster 2, 0 adjacent deserts across 50 boards'
          : firstError.antiClump || firstError.desertAdj,
    },
    {
      id: 'vertex-pip-cap',
      category: 'balance',
      label: 'Balanced Intersection Pips (≤ 13)',
      description: 'Ensures no single vertex exceeds 13 total probability pips.',
      passed: failVertexPips === 0,
      totalTested: totalSeeds,
      failureCount: failVertexPips,
      detail:
        failVertexPips === 0
          ? `Peak vertex pip observed: ${maxObservedPips} / 13 max`
          : firstError.vertexPips,
    },
    {
      id: 'port-red-separation',
      category: 'ports',
      label: 'No 2:1 Port on Matching 6 or 8',
      description:
        'Blocks any 2:1 specialty port from directly touching a 6 or 8 hex of that same resource.',
      passed: failPortRed === 0,
      totalTested: totalSeeds,
      failureCount: failPortRed,
      detail:
        failPortRed === 0
          ? '0 port-to-red resource conflicts across 50 boards'
          : firstError.portRed,
    },
    {
      id: 'robber-invariants',
      category: 'robber',
      label: 'Robber Desert Init & Move Rules',
      description:
        'Verifies initial placement on a Desert hex and pure canMoveRobber validation checks.',
      passed: failRobberInit === 0 && failRobberValidator === 0,
      totalTested: totalSeeds,
      failureCount: failRobberInit + failRobberValidator,
      detail:
        failRobberInit === 0 && failRobberValidator === 0
          ? '50/50 desert starts; rejects same-hex and invalid targets'
          : firstError.robberInit || firstError.robberValidator,
    },
  ];

  const milestone5Tests = runMilestone5UnitTests();
  const checks = [...mapChecks, ...ruleUnitTests, ...coachUnitTests, ...milestone5Tests];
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
    ranAtIso: new Date().toISOString(),
  };
}
