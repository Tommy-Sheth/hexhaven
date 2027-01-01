/**
 * Reusable Catanatron-inspired Board & Move Evaluator for Hexhaven.
 * Pure TypeScript — ZERO DOM/React imports, ZERO Gemini API calls.
 * Designed so Milestone 3 bots (Lv 1–5) AND Milestone 4's Gemini AI Coach
 * consume the exact same JSON-serializable state & move rankings.
 */

import { applyAction, EMPTY_RESOURCE_BAG } from '../rules.ts';
import {
  TRADE_RESOURCES,
  type BotArchetype,
  type ClientAction,
  type GameState,
  type RankedAction,
  type ResourceBag,
  type StateEvaluation,
  type TradeResourceType,
} from '../types.ts';
import {
  BUILD_COSTS,
  getLegalActions,
  getLegalRoadEdgeIds,
  getLegalSettlementVertexIds,
  getPlayerPortTypes,
  getStealCandidateIds,
  getTargetVP,
  hasResources,
  totalResources,
} from '../validator.ts';

export interface EvaluateOptions {
  readonly archetypeOverride?: BotArchetype;
  readonly botLevel?: 1 | 2 | 3 | 4 | 5;
  readonly includeTradeProposals?: boolean;
  readonly maxMaritimeCandidates?: number;
}

const RES_LABEL: Record<TradeResourceType, string> = {
  wood: 'Wood',
  brick: 'Brick',
  sheep: 'Sheep',
  wheat: 'Wheat',
  ore: 'Ore',
};

function computeProductionByResource(
  state: GameState,
  playerId: string,
  includeBlocked: boolean,
): Record<TradeResourceType, number> {
  const out: Record<TradeResourceType, number> = {
    wood: 0,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore: 0,
  };
  const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));
  for (const v of state.board.vertices) {
    if (v.ownerId !== playerId || v.building === 'none') continue;
    const mult = v.building === 'city' ? 2 : 1;
    for (const hid of v.adjacentHexIds) {
      const hex = hexById.get(hid);
      if (!hex || hex.resource === 'desert') continue;
      if (!includeBlocked && hex.id === state.board.robberHexId) continue;
      out[hex.resource] += hex.pips * mult;
    }
  }
  return out;
}

export function inferArchetype(state: GameState, playerId: string): BotArchetype {
  const pips = computeProductionByResource(state, playerId, true);
  const ows = pips.ore * 1.15 + pips.wheat * 1.1 + pips.sheep * 0.85;
  const wb = pips.wood * 1.15 + pips.brick * 1.15;
  const ports = new Set(getPlayerPortTypes(state.board, playerId));
  const owsPortBonus =
    (ports.has('ore') ? 3 : 0) + (ports.has('wheat') ? 3 : 0) + (ports.has('sheep') ? 2 : 0);
  const wbPortBonus = (ports.has('wood') ? 3 : 0) + (ports.has('brick') ? 3 : 0);

  if (ows + owsPortBonus > wb + wbPortBonus + 4.5) return 'city-dev-rush';
  if (wb + wbPortBonus > ows + owsPortBonus + 3.5) return 'road-expansion';
  return 'balanced';
}

function getBuildDeficit(hand: ResourceBag, cost: ResourceBag): number {
  let deficit = 0;
  for (const r of TRADE_RESOURCES) {
    if (cost[r] > hand[r]) deficit += cost[r] - hand[r];
  }
  return deficit;
}

function countExpansionSpots(state: GameState, playerId: string): {
  immediate: number;
  oneRoadAway: number;
} {
  const immediate = getLegalSettlementVertexIds(state.board, playerId, false).length;
  const legalRoads = getLegalRoadEdgeIds(state.board, playerId);
  const reached = new Set<string>();
  const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));

  for (const eid of legalRoads) {
    const edge = state.board.edges.find((e) => e.id === eid);
    if (!edge) continue;
    for (const vid of [edge.v1, edge.v2]) {
      const v = vertexById.get(vid);
      if (!v || v.building !== 'none') continue;
      const obeysDist = v.adjacentVertexIds.every(
        (adjId) => vertexById.get(adjId)?.building === 'none',
      );
      if (obeysDist) reached.add(vid);
    }
  }
  return { immediate, oneRoadAway: reached.size };
}

/**
 * Computes a deterministic heuristic value breakdown for any player's current state.
 */
export function evaluateState(
  state: GameState,
  playerId: string,
  options?: EvaluateOptions,
): StateEvaluation {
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
      archetype: 'balanced',
    };
  }

  const archetype = options?.archetypeOverride ?? inferArchetype(state, playerId);
  const productionPips = computeProductionByResource(state, playerId, false);
  const allPips = computeProductionByResource(state, playerId, true);

  // 1. VP Score (heavily dominant near targetVP)
  const targetVP = getTargetVP(state);
  let vpScore = player.totalVictoryPoints * 28;
  if (player.totalVictoryPoints >= targetVP) vpScore += 1000;
  else if (player.totalVictoryPoints === targetVP - 1) vpScore += 28;
  else if (player.totalVictoryPoints === targetVP - 2) vpScore += 14;

  // 2. Effective production pips & diversity
  let totalPipScore = 0;
  let distinctWithPips = 0;
  for (const r of TRADE_RESOURCES) {
    const val = productionPips[r];
    if (val > 0) distinctWithPips++;
    // Slight scarcity boost to Wheat & Ore in mid/late game
    const weight =
      r === 'wheat' || r === 'ore'
        ? state.turnNumber >= 6
          ? 2.25
          : 1.9
        : 1.8;
    totalPipScore += val * weight;
  }
  const resourceDiversity =
    distinctWithPips * 6.5 +
    (allPips.wheat > 0 && allPips.ore > 0 ? 5 : 0) +
    (allPips.wood > 0 && allPips.brick > 0 ? 4 : 0);

  // 3. Port Synergy
  const ports = getPlayerPortTypes(state.board, playerId);
  let portSynergy = 0;
  for (const pt of ports) {
    if (pt === 'generic') portSynergy += 9;
    else portSynergy += 5 + allPips[pt] * 1.45;
  }

  // 4. Expansion Spots
  const exp = countExpansionSpots(state, playerId);
  const expansionSpots =
    Math.min(exp.immediate, 3) * 6.5 + Math.min(exp.oneRoadAway, 6) * 2.2;

  // 5. Longest Road Progress
  let longestRoadProgress = player.longestRoadLength * 2.2;
  if (state.longestRoadHolder === playerId) longestRoadProgress += 20;
  else if (player.longestRoadLength >= 4) longestRoadProgress += 5;

  // 6. Largest Army Progress
  const unplayedKnights = player.devCards.filter((c) => c.type === 'knight').length;
  let largestArmyProgress = player.playedKnights * 4.2 + unplayedKnights * 4.8;
  if (state.largestArmyHolder === playerId) largestArmyProgress += 22;
  else if (player.playedKnights >= 2) largestArmyProgress += 6;

  // 7. Robber Risk Penalty (blocked pips + >7 card hand exposure)
  const blockedPips =
    TRADE_RESOURCES.reduce((acc, r) => acc + (allPips[r] - productionPips[r]), 0);
  const handCount = totalResources(player.resources);
  const handRisk = handCount > 7 ? (handCount - 7) * 5.8 : 0;
  const robberRiskPenalty = blockedPips * 2.8 + handRisk;

  // 8. Unplayed Development Card Value (VP cards already inside totalVictoryPoints)
  let devCardValue = 0;
  for (const c of player.devCards) {
    if (c.type === 'road-building') devCardValue += 11;
    else if (c.type === 'year-of-plenty') devCardValue += 10.5;
    else if (c.type === 'monopoly') devCardValue += 11.5;
    else if (c.type === 'knight') devCardValue += 3.5;
  }

  // 9. Archetype Fit
  let archetypeFit = 0;
  if (archetype === 'city-dev-rush') {
    const citiesBuilt = 4 - player.remainingPieces.cities;
    archetypeFit =
      (allPips.ore + allPips.wheat) * 0.8 +
      citiesBuilt * 6 +
      player.playedKnights * 2.5;
  } else if (archetype === 'road-expansion') {
    const settlementsBuilt = 5 - player.remainingPieces.settlements;
    archetypeFit =
      (allPips.wood + allPips.brick) * 0.75 +
      settlementsBuilt * 5 +
      player.longestRoadLength * 1.4;
  } else {
    archetypeFit = distinctWithPips * 2;
  }

  // Small value for liquid hand resources (diminishing past 7 cards)
  const effectiveHandVal = Math.min(handCount, 7) * 2.4;

  const totalScore =
    Math.round(
      (vpScore +
        totalPipScore +
        resourceDiversity +
        portSynergy +
        expansionSpots +
        longestRoadProgress +
        largestArmyProgress +
        devCardValue +
        archetypeFit +
        effectiveHandVal -
        robberRiskPenalty) *
        100,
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
    archetype,
  };
}

/**
 * Computes exact expected-value Robber harm for placing the Robber on targetHexId.
 * Strongly rewards blocking leading rivals' high-pip cities/settlements and penalizes self-harm.
 */
export function scoreRobberHex(
  state: GameState,
  playerId: string,
  targetHexId: string,
): { score: number; rivalPips: number; selfPips: number; topVictimName: string | null } {
  const hex = state.board.hexes.find((h) => h.id === targetHexId);
  if (!hex || hex.resource === 'desert') {
    return { score: -5, rivalPips: 0, selfPips: 0, topVictimName: null };
  }
  const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
  const playerById = new Map(state.players.map((p) => [p.id, p]));
  let rivalPips = 0;
  let selfPips = 0;
  let score = 0;
  let topVictimName: string | null = null;
  let topVictimWeight = 0;

  for (const vid of hex.vertexIds) {
    const v = vertexById.get(vid);
    if (!v || !v.ownerId || v.building === 'none') continue;
    const mult = v.building === 'city' ? 2 : 1;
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
    topVictimName,
  };
}

/**
 * Generates directed maritime trade candidates that ONLY:
 *  (a) strictly reduce the deficit toward an immediate City, Settlement, Road, or Dev Card buy, OR
 *  (b) safely trim a >7-card hand into a stronger resource.
 * Prevents A->B->A maritime trade loops completely!
 */
export function getDirectedMaritimeTrades(
  state: GameState,
  playerId: string,
  portRates: Record<TradeResourceType, 2 | 3 | 4>,
  maxCandidates = 10,
): RankedAction[] {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];
  const hand = player.resources;
  const handCount = totalResources(hand);

  const targets: Array<{ name: string; cost: ResourceBag; priority: number }> = [];
  if (player.remainingPieces.cities > 0) {
    targets.push({ name: 'City', cost: BUILD_COSTS.city, priority: 36 });
  }
  if (player.remainingPieces.settlements > 0) {
    targets.push({ name: 'Settlement', cost: BUILD_COSTS.settlement, priority: 30 });
  }
  if (state.devCardDeck.length > 0) {
    targets.push({ name: 'Dev Card', cost: BUILD_COSTS.devCard, priority: 18 });
  }
  if (player.remainingPieces.roads > 0) {
    targets.push({ name: 'Road', cost: BUILD_COSTS.road, priority: 12 });
  }

  const candidates: RankedAction[] = [];
  const seenKey = new Set<string>();

  for (const giveRes of TRADE_RESOURCES) {
    const rate = portRates[giveRes];
    if (hand[giveRes] < rate) continue;

    for (const recvRes of TRADE_RESOURCES) {
      if (recvRes === giveRes || state.bankResources[recvRes] < 1) continue;
      const key = `${giveRes}->${recvRes}`;
      if (seenKey.has(key)) continue;

      const afterHand: ResourceBag = {
        ...hand,
        [giveRes]: hand[giveRes] - rate,
        [recvRes]: hand[recvRes] + 1,
      };

      // Check if trade completes or strictly lowers deficit for a target without breaking another target we can already afford
      let bestBonus = -Infinity;
      let bestReason = '';

      for (const t of targets) {
        const beforeDef = getBuildDeficit(hand, t.cost);
        const afterDef = getBuildDeficit(afterHand, t.cost);
        if (beforeDef > 0 && afterDef < beforeDef) {
          // Ensure we didn't drain our own needed copy of giveRes for this exact target
          const stillHasGiveNeeded = afterHand[giveRes] >= t.cost[giveRes];
          if (!stillHasGiveNeeded) continue;
          const completes = afterDef === 0;
          const bonus =
            (completes ? t.priority + 16 : t.priority * 0.45) -
            (rate - 2) * 3.5;
          if (bonus > bestBonus) {
            bestBonus = bonus;
            bestReason = completes
              ? `Trade ${rate} ${RES_LABEL[giveRes]}→1 ${RES_LABEL[recvRes]} (${rate}:1) to afford ${t.name} now`
              : `Trade ${rate} ${RES_LABEL[giveRes]}→1 ${RES_LABEL[recvRes]} (${rate}:1) toward ${t.name}`;
          }
        }
      }

      // Allow hand-trimming when holding > 7 cards (drops robber discard exposure!)
      if (handCount > 7 && afterHand[recvRes] <= 2 && bestBonus < 10) {
        const trimBonus = 11 + (handCount - 7) * 2.5 - (rate - 2) * 1.5;
        if (trimBonus > bestBonus) {
          bestBonus = trimBonus;
          bestReason = `Trade ${rate} ${RES_LABEL[giveRes]}→1 ${RES_LABEL[recvRes]} (${rate}:1) to drop under 8 cards`;
        }
      }

      if (bestBonus > 0) {
        seenKey.add(key);
        candidates.push({
          action: {
            type: 'MARITIME_TRADE',
            playerId,
            giveResource: giveRes,
            giveAmount: rate,
            receiveResource: recvRes,
          },
          score: Math.round(bestBonus * 100) / 100,
          reason: bestReason,
          category: 'trade',
        });
      }
    }
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, maxCandidates);
}

/**
 * Generates a balanced Discard bag strictly matching pendingDiscardCount.
 * Keeps cards needed for the highest-priority target build or archetype.
 */
export function chooseBestDiscardBag(
  state: GameState,
  playerId: string,
  required: number,
  archetype: BotArchetype,
): ResourceBag {
  const player = state.players.find((p) => p.id === playerId)!;
  const keepPriority: Record<TradeResourceType, number> =
    archetype === 'city-dev-rush'
      ? { ore: 5, wheat: 5, sheep: 3, wood: 1.5, brick: 1.5 }
      : archetype === 'road-expansion'
        ? { wood: 4.5, brick: 4.5, wheat: 3.5, sheep: 2.5, ore: 2 }
        : { wheat: 4, ore: 3.8, wood: 3.4, brick: 3.2, sheep: 2.6 };

  const remaining: Record<TradeResourceType, number> = { ...player.resources };
  const discard: Record<TradeResourceType, number> = { ...EMPTY_RESOURCE_BAG };

  for (let i = 0; i < required; i++) {
    let pick: TradeResourceType = 'wood';
    let worstVal = Infinity;
    for (const r of TRADE_RESOURCES) {
      if (remaining[r] <= 0) continue;
      // Favor discarding surplus copies of the same resource first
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

/**
 * Scores and ranks all legal actions for `playerId` in JSON-serializable format.
 * Directly powers Milestone 3 bots AND Milestone 4's Gemini AI Coach.
 */
export function rankLegalActions(
  state: GameState,
  playerId: string,
  options?: EvaluateOptions,
): RankedAction[] {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) return [];
  const legal = getLegalActions(state, playerId);
  const archetype = options?.archetypeOverride ?? inferArchetype(state, playerId);
  const baseEval = evaluateState(state, playerId, { archetypeOverride: archetype });
  const ranked: RankedAction[] = [];

  // 1. Setup Settlement
  if (
    (state.turnPhase === 'SETUP_R1_SETTLEMENT' ||
      state.turnPhase === 'SETUP_R2_SETTLEMENT') &&
    legal.canPlaceSettlement
  ) {
    const portById = new Map(state.board.ports.map((p) => [p.id, p]));
    const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));

    for (const vid of legal.legalSettlementVertexIds) {
      const v = state.board.vertices.find((item) => item.id === vid)!;
      const sim = applyAction(state, {
        type: 'PLACE_SETTLEMENT',
        playerId,
        vertexId: vid,
      });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      let bonus = 0;

      // Setup-specific heuristics: wheat/ore rarity + port synergy + neighbor pip diversity
      const resSet = new Set<string>();
      for (const hid of v.adjacentHexIds) {
        const hex = hexById.get(hid);
        if (!hex || hex.resource === 'desert') continue;
        resSet.add(hex.resource);
        if (hex.resource === 'wheat' || hex.resource === 'ore') {
          bonus += hex.pips * 0.65;
        }
      }
      if (state.turnPhase === 'SETUP_R2_SETTLEMENT') {
        bonus += resSet.size * 2.5;
      }
      const port = v.portId ? portById.get(v.portId) : null;
      const score = Math.round((ev.totalScore - baseEval.totalScore + bonus) * 100) / 100;
      const portNote = port ? `, accesses ${port.label}` : '';
      ranked.push({
        action: { type: 'PLACE_SETTLEMENT', playerId, vertexId: vid },
        score,
        reason: `${v.totalPips} pips across ${resSet.size} resource(s)${portNote}`,
        category: 'setup',
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }

  // 2. Setup Road or Free Road Building
  if (
    (state.turnPhase === 'SETUP_R1_ROAD' ||
      state.turnPhase === 'SETUP_R2_ROAD' ||
      state.turnPhase === 'ROAD_BUILDING_FREE') &&
    legal.canPlaceRoad
  ) {
    const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
    for (const eid of legal.legalRoadEdgeIds) {
      const edge = state.board.edges.find((e) => e.id === eid)!;
      const sim = applyAction(state, {
        type: 'PLACE_ROAD',
        playerId,
        edgeId: eid,
      });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      // Aim road toward high-pip empty coastal/interior intersections
      const endpointPips = Math.max(
        vertexById.get(edge.v1)?.totalPips ?? 0,
        vertexById.get(edge.v2)?.totalPips ?? 0,
      );
      const portBonus =
        vertexById.get(edge.v1)?.portId || vertexById.get(edge.v2)?.portId ? 3.5 : 0;
      const score =
        Math.round((ev.totalScore - baseEval.totalScore + endpointPips * 0.6 + portBonus) * 100) /
        100;
      ranked.push({
        action: { type: 'PLACE_ROAD', playerId, edgeId: eid },
        score,
        reason:
          state.turnPhase === 'ROAD_BUILDING_FREE'
            ? `Free road ${eid} toward ${endpointPips}-pip intersection`
            : `Expands toward ${endpointPips}-pip intersection${portBonus > 0 ? ' and Port' : ''}`,
        category: state.turnPhase === 'ROAD_BUILDING_FREE' ? 'dev' : 'setup',
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }

  // 3. Pre-Roll (Roll 2d6 vs proactive Knight)
  if (state.turnPhase === 'PRE_ROLL') {
    for (const cid of legal.playableDevCardIds) {
      const card = player.devCards.find((c) => c.id === cid);
      if (card?.type !== 'knight') continue;
      const blockedSelf = baseEval.robberRiskPenalty >= 8;
      const winsArmy = player.playedKnights === 2 && state.largestArmyHolder !== playerId;
      const kScore = (blockedSelf ? 24 : 4) + (winsArmy ? 22 : 0);
      ranked.push({
        action: { type: 'PLAY_KNIGHT', playerId, cardId: cid },
        score: kScore,
        reason: winsArmy
          ? 'Plays Knight pre-roll to claim Largest Army (+2 VP)'
          : blockedSelf
            ? 'Clears Robber from own high-pip hex before rolling'
            : 'Moves Robber proactively before rolling 2d6',
        category: 'dev',
      });
    }
    if (legal.canRollDice) {
      ranked.push({
        action: { type: 'ROLL_DICE', playerId },
        score: 14,
        reason: 'Roll 2d6 to collect resources and begin Main Phase',
        category: 'roll',
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }

  // 4. Roll 7 Discard
  if (state.turnPhase === 'ROLL_7_DISCARD' && legal.canDiscard) {
    const bag = chooseBestDiscardBag(
      state,
      playerId,
      legal.discardCountRequired,
      archetype,
    );
    return [
      {
        action: { type: 'DISCARD_RESOURCES', playerId, resources: bag },
        score: 10,
        reason: `Discards ${legal.discardCountRequired} surplus card(s) keeping ${archetype} core`,
        category: 'discard',
      },
    ];
  }

  // 5. Move Robber
  if (state.turnPhase === 'MOVE_ROBBER' && legal.canMoveRobber) {
    for (const hid of legal.legalRobberHexIds) {
      const hit = scoreRobberHex(state, playerId, hid);
      const reason =
        hit.rivalPips > 0
          ? `Blocks ${hit.rivalPips} rival pips${hit.topVictimName ? ` (${hit.topVictimName})` : ''}${hit.selfPips > 0 ? `, ${hit.selfPips} self pips` : ', zero self-harm'}`
          : hit.selfPips > 0
            ? `Blocks own ${hit.selfPips} pips (avoid)`
            : 'Neutral tile (no players harmed)';
      ranked.push({
        action: { type: 'MOVE_ROBBER', playerId, targetHexId: hid },
        score: hit.score,
        reason,
        category: 'robber',
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }

  // 6. Steal Resource
  if (state.turnPhase === 'STEAL' && legal.canSteal) {
    const cands = legal.stealCandidateIds.length
      ? legal.stealCandidateIds
      : getStealCandidateIds(state.board, state.players, playerId, state.board.robberHexId);
    for (const vid of cands) {
      const opp = state.players.find((p) => p.id === vid)!;
      const cards = totalResources(opp.resources);
      const score = opp.publicVictoryPoints * 12 + Math.min(cards, 8) * 1.5;
      ranked.push({
        action: { type: 'STEAL_RESOURCE', playerId, victimPlayerId: vid },
        score: Math.round(score * 10) / 10,
        reason: `Steals from ${opp.name} (${opp.publicVictoryPoints} VP, ${cards} card(s))`,
        category: 'robber',
      });
    }
    return ranked.sort((a, b) => b.score - a.score);
  }

  // 7. Trade Response (when a bot must reply to an open domestic offer)
  if (legal.canRespondTrade && state.activeTradeOffer) {
    const offer = state.activeTradeOffer;
    const sender = state.players.find((p) => p.id === offer.fromPlayerId);
    const canAccept = hasResources(player.resources, offer.receive);
    if (canAccept && sender) {
      const giveTotal = totalResources(offer.give);
      const recvTotal = totalResources(offer.receive);
      const targetVP = getTargetVP(state);
      const nearWinPenalty =
        sender.publicVictoryPoints >= targetVP - 2
          ? -38
          : sender.publicVictoryPoints >= targetVP - 3
            ? -18
            : 0;
      const sim = applyAction(state, {
        type: 'RESPOND_TRADE',
        playerId,
        offerId: offer.id,
        response: 'accept',
      });
      // Roughly evaluate net hand improvement even if sender hasn't finalized yet
      const cardRatioScore = (giveTotal - recvTotal) * 14 + nearWinPenalty;
      const level = options?.botLevel ?? 3;
      const threshold = level >= 5 ? 6 : level >= 4 ? 2 : -4;
      const acceptScore = sim.ok ? cardRatioScore + (recvTotal <= giveTotal ? 8 : 0) : -50;
      if (acceptScore > threshold) {
        ranked.push({
          action: {
            type: 'RESPOND_TRADE',
            playerId,
            offerId: offer.id,
            response: 'accept',
          },
          score: Math.round(acceptScore * 10) / 10,
          reason: `Accepts trade from ${sender.name} (net resource gain, rival at ${sender.publicVictoryPoints} VP)`,
          category: 'trade',
        });
      }
    }
    ranked.push({
      action: {
        type: 'RESPOND_TRADE',
        playerId,
        offerId: offer.id,
        response: 'reject',
      },
      score: 1,
      reason:
        sender && sender.publicVictoryPoints >= getTargetVP(state) - 2
          ? `Rejects trade — refuses to help ${sender.name} near victory`
          : 'Declines trade offer to protect hand balance',
      category: 'trade',
    });
    return ranked.sort((a, b) => b.score - a.score);
  }

  // 8. Main Phase / Special Building Phase / Paired Player Phase actions
  const isSbp = state.turnPhase === 'SPECIAL_BUILDING_PHASE';

  if (legal.canUpgradeCity) {
    for (const vid of legal.legalCityVertexIds) {
      const sim = applyAction(state, { type: 'UPGRADE_CITY', playerId, vertexId: vid });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const delta = Math.round((ev.totalScore - baseEval.totalScore + 20) * 100) / 100;
      ranked.push({
        action: { type: 'UPGRADE_CITY', playerId, vertexId: vid },
        score: delta,
        reason: `Upgrades ${vid} to City (+1 VP, doubles hex income, returns 1 Settlement)`,
        category: 'build',
      });
    }
  }

  if (legal.canPlaceSettlement) {
    for (const vid of legal.legalSettlementVertexIds) {
      const sim = applyAction(state, { type: 'PLACE_SETTLEMENT', playerId, vertexId: vid });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const v = state.board.vertices.find((item) => item.id === vid)!;
      const delta = Math.round((ev.totalScore - baseEval.totalScore + 18) * 100) / 100;
      ranked.push({
        action: { type: 'PLACE_SETTLEMENT', playerId, vertexId: vid },
        score: delta,
        reason: `Builds Settlement on ${vid} (+1 VP, +${v.totalPips} pips)`,
        category: 'build',
      });
    }
  }

  if (legal.canBuyDevCard) {
    const devScore =
      (archetype === 'city-dev-rush' ? 28 : 20) +
      (totalResources(player.resources) >= 7 ? 10 : 0);
    ranked.push({
      action: { type: 'BUY_DEV_CARD', playerId },
      score: devScore,
      reason: 'Buys Development Card for Knights, Progress, or hidden VP',
      category: 'dev',
    });
  }

  if (legal.canPlaceRoad) {
    for (const eid of legal.legalRoadEdgeIds) {
      const sim = applyAction(state, { type: 'PLACE_ROAD', playerId, edgeId: eid });
      if (!sim.ok) continue;
      const ev = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const takesLR =
        sim.state.longestRoadHolder === playerId &&
        state.longestRoadHolder !== playerId;
      const bonus = takesLR ? 26 : 0;
      const delta = Math.round((ev.totalScore - baseEval.totalScore + bonus) * 100) / 100;
      ranked.push({
        action: { type: 'PLACE_ROAD', playerId, edgeId: eid },
        score: delta,
        reason: takesLR
          ? `Places Road ${eid} to claim Longest Road (+2 VP)`
          : `Extends road network along ${eid}`,
        category: 'build',
      });
    }
  }

  // Playable Dev Cards (MAIN_PHASE only)
  if (!isSbp && state.turnPhase === 'MAIN_PHASE') {
    for (const cid of legal.playableDevCardIds) {
      const card = player.devCards.find((c) => c.id === cid);
      if (!card) continue;
      if (card.type === 'knight') {
        const winsArmy =
          player.playedKnights === 2 && state.largestArmyHolder !== playerId;
        ranked.push({
          action: { type: 'PLAY_KNIGHT', playerId, cardId: cid },
          score: winsArmy ? 46 : baseEval.robberRiskPenalty >= 6 ? 24 : 9,
          reason: winsArmy
            ? 'Plays Knight to claim Largest Army (+2 VP)'
            : 'Plays Knight to relocate Robber onto rival leader',
          category: 'dev',
        });
      } else if (card.type === 'road-building') {
        ranked.push({
          action: { type: 'PLAY_ROAD_BUILDING', playerId, cardId: cid },
          score: player.remainingPieces.roads >= 2 ? 29 : 16,
          reason: 'Plays Road Building for up to 2 free roads',
          category: 'dev',
        });
      } else if (card.type === 'year-of-plenty') {
        // Pick 2 best resources available in bank favoring missing City/Settlement needs
        const pickOrder: TradeResourceType[] =
          archetype === 'city-dev-rush'
            ? ['ore', 'wheat', 'sheep', 'wood', 'brick']
            : ['wood', 'brick', 'wheat', 'sheep', 'ore'];
        const chosen: TradeResourceType[] = [];
        const tempBank = { ...state.bankResources };
        for (let slot = 0; slot < 2; slot++) {
          const need = pickOrder.find((r) => tempBank[r] > 0 && player.resources[r] === 0);
          const fallback = pickOrder.find((r) => tempBank[r] > 0);
          const r = need ?? fallback;
          if (r) {
            chosen.push(r);
            tempBank[r] -= 1;
          }
        }
        if (chosen.length === 2) {
          ranked.push({
            action: {
              type: 'PLAY_YEAR_OF_PLENTY',
              playerId,
              cardId: cid,
              resource1: chosen[0],
              resource2: chosen[1],
            },
            score: 26,
            reason: `Plays Year of Plenty for ${RES_LABEL[chosen[0]]} + ${RES_LABEL[chosen[1]]}`,
            category: 'dev',
          });
        }
      } else if (card.type === 'monopoly') {
        let bestRes: TradeResourceType = 'ore';
        let bestTotal = 0;
        for (const r of TRADE_RESOURCES) {
          const amt = state.players
            .filter((p) => p.id !== playerId)
            .reduce((acc, p) => acc + p.resources[r], 0);
          if (amt > bestTotal) {
            bestTotal = amt;
            bestRes = r;
          }
        }
        if (bestTotal >= 2) {
          ranked.push({
            action: {
              type: 'PLAY_MONOPOLY',
              playerId,
              cardId: cid,
              resource: bestRes,
            },
            score: 18 + bestTotal * 6,
            reason: `Plays Monopoly on ${RES_LABEL[bestRes]} (claims ${bestTotal} cards from rivals)`,
            category: 'dev',
          });
        }
      }
    }

    // Directed Maritime Trades (anti-loop!)
    if (legal.canMaritimeTrade) {
      const mTrades = getDirectedMaritimeTrades(
        state,
        playerId,
        legal.portRates,
        options?.maxMaritimeCandidates ?? 6,
      );
      ranked.push(...mTrades);
    }

    // Active trade finalization if someone already accepted
    if (legal.canFinalizeTrade && state.activeTradeOffer) {
      const offer = state.activeTradeOffer;
      const partnerId = offer.targetPlayerIds.find(
        (id) => offer.responses[id] === 'accepted',
      );
      if (partnerId) {
        const partner = state.players.find((p) => p.id === partnerId);
        ranked.push({
          action: {
            type: 'FINALIZE_TRADE',
            playerId,
            offerId: offer.id,
            partnerPlayerId: partnerId,
          },
          score: 32,
          reason: `Finalizes accepted trade with ${partner?.name ?? partnerId}`,
          category: 'trade',
        });
      }
    }

    if (legal.canCancelTrade && !legal.canFinalizeTrade) {
      ranked.push({
        action: { type: 'CANCEL_TRADE', playerId, offerId: state.activeTradeOffer?.id },
        score: 2,
        reason: 'Cancels pending trade offer',
        category: 'trade',
      });
    }
  }

  // Always include END_TURN / PASS_SPECIAL_BUILD fallback
  if (legal.canEndTurn) {
    ranked.push({
      action: { type: 'END_TURN', playerId },
      score: 0.5,
      reason: 'Ends turn and passes dice to next seat',
      category: 'pass',
    });
  }
  if (legal.canPassSpecialBuild) {
    ranked.push({
      action: { type: 'PASS_SPECIAL_BUILD', playerId },
      score: 0.5,
      reason: 'Finishes Special Building Phase turn',
      category: 'pass',
    });
  }
  if (legal.canPassPairedTurn) {
    ranked.push({
      action: { type: 'PASS_PAIRED_TURN', playerId },
      score: 0.5,
      reason: 'Finishes Paired Player mini-turn',
      category: 'pass',
    });
  }

  return ranked.sort((a, b) => b.score - a.score);
}
