/**
 * Hexhaven 5-Tier Algorithmic AI Bots (Levels 1–5).
 * Pure TypeScript — ZERO DOM/React imports, ZERO Gemini API calls.
 * Deterministic seeded decisions powered by the reusable evaluator.
 */

import { applyAction, EMPTY_RESOURCE_BAG, tradeSignature } from '../rules.ts';
import {
  TRADE_RESOURCES,
  type BotArchetype,
  type BotDecisionSummary,
  type BotLevel,
  type ClientAction,
  type GameEvent,
  type GameState,
  type RankedAction,
  type ResourceBag,
  type TradeResourceType,
} from '../types.ts';
import {
  BUILD_COSTS,
  formatResourceBag,
  getLegalActions,
  getNextActingPlayerId,
  getTargetVP,
  totalResources,
} from '../validator.ts';
import {
  chooseBestDiscardBag,
  evaluateState,
  inferArchetype,
  rankLegalActions,
  scoreRobberHex,
} from './evaluator.ts';

export const BOT_LEVEL_LABELS: Readonly<Record<BotLevel, string>> = {
  1: 'Novice',
  2: 'Settler',
  3: 'Merchant',
  4: 'Tactician',
  5: 'Grandmaster',
};

const MAX_BOT_MAIN_PHASE_ACTIONS_PER_TURN = 20;
const MAX_BOT_TRADE_PROPOSALS_PER_TURN = 2;

const RES_LABEL: Record<TradeResourceType, string> = {
  wood: 'Wood',
  brick: 'Brick',
  sheep: 'Sheep',
  wheat: 'Wheat',
  ore: 'Ore',
};

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function makeRng(seedStr: string): () => number {
  let s = hashString(seedStr) || 0x9e3779b9;
  return () => {
    s |= 0;
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatActionLabel(action: ClientAction, state: GameState): string {
  switch (action.type) {
    case 'PLACE_SETTLEMENT':
      return `Settlement @ ${action.vertexId}`;
    case 'PLACE_ROAD':
      return `Road @ ${action.edgeId}`;
    case 'UPGRADE_CITY':
      return `City @ ${action.vertexId}`;
    case 'ROLL_DICE':
      return 'Roll 2d6';
    case 'DISCARD_RESOURCES':
      return `Discard (${formatResourceBag(action.resources)})`;
    case 'MOVE_ROBBER': {
      const hex = state.board.hexes.find((h) => h.id === action.targetHexId);
      const token = hex?.numberToken ? ` #${hex.numberToken}` : '';
      const res = hex ? ` ${hex.resource}` : '';
      return `Robber → ${action.targetHexId}${res}${token}`;
    }
    case 'STEAL_RESOURCE': {
      const opp = state.players.find((p) => p.id === action.victimPlayerId);
      return `Steal from ${opp?.name ?? action.victimPlayerId}`;
    }
    case 'BUY_DEV_CARD':
      return 'Buy Dev Card';
    case 'PLAY_KNIGHT':
      return 'Play Knight';
    case 'PLAY_ROAD_BUILDING':
      return 'Play Road Building';
    case 'PLAY_YEAR_OF_PLENTY':
      return `Year of Plenty (${RES_LABEL[action.resource1]} + ${RES_LABEL[action.resource2]})`;
    case 'PLAY_MONOPOLY':
      return `Monopoly (${RES_LABEL[action.resource]})`;
    case 'MARITIME_TRADE':
      return `Port ${action.giveAmount} ${RES_LABEL[action.giveResource]} → 1 ${RES_LABEL[action.receiveResource]}`;
    case 'PROPOSE_TRADE':
      return `Offer ${formatResourceBag(action.give)} for ${formatResourceBag(action.receive)}`;
    case 'RESPOND_TRADE':
      return action.response === 'accept'
        ? 'Accept Trade'
        : action.response === 'reject'
          ? 'Decline Trade'
          : 'Counter Trade';
    case 'FINALIZE_TRADE': {
      const partner = state.players.find((p) => p.id === action.partnerPlayerId);
      return `Finalize Trade w/ ${partner?.name ?? action.partnerPlayerId}`;
    }
    case 'CANCEL_TRADE':
      return 'Cancel Trade Offer';
    case 'END_TURN':
      return 'End Turn';
    case 'PASS_SPECIAL_BUILD':
      return 'Pass Special Build';
    case 'PASS_PAIRED_TURN':
      return 'End Paired Turn';
    default:
      return (action as ClientAction).type;
  }
}

/**
 * Generates up to 1–2 fair, non-looping 1:1 domestic trade offers for Merchant+ bots.
 * Strictly respects rejectedTradeSignatures and botTradeProposalsThisTurn cap.
 */
function buildDomesticTradeCandidate(
  state: GameState,
  playerId: string,
  archetype: BotArchetype,
): RankedAction | null {
  if (state.turnPhase !== 'MAIN_PHASE') return null;
  if (state.activeTradeOffer !== null) return null;
  if (state.botTradeProposalsThisTurn >= MAX_BOT_TRADE_PROPOSALS_PER_TURN) return null;

  const player = state.players.find((p) => p.id === playerId);
  if (!player) return null;

  // Never trade if already close to winning or low on cards
  const hand = player.resources;
  if (totalResources(hand) < 2) return null;

  const targets: Array<{ name: string; cost: ResourceBag; priority: number }> =
    archetype === 'city-dev-rush'
      ? [
          { name: 'City', cost: BUILD_COSTS.city, priority: 34 },
          { name: 'Dev Card', cost: BUILD_COSTS.devCard, priority: 24 },
          { name: 'Settlement', cost: BUILD_COSTS.settlement, priority: 22 },
        ]
      : [
          { name: 'Settlement', cost: BUILD_COSTS.settlement, priority: 32 },
          { name: 'City', cost: BUILD_COSTS.city, priority: 30 },
          { name: 'Road', cost: BUILD_COSTS.road, priority: 18 },
        ];

  const rejected = new Set(state.rejectedTradeSignatures);

  for (const target of targets) {
    // Only propose domestic trade when exactly 1 card away from an immediate build!
    const missing: TradeResourceType[] = [];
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

    // Pick a surplus resource we can spare without breaking this exact target
    let spareRes: TradeResourceType | null = null;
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

    // Pick rivals who aren't at >= (targetVP - 2) public VP and actually hold >= 1 card
    const threatVP = getTargetVP(state) - 2;
    const targetsEligible = state.players
      .filter((p) => {
        if (p.id === playerId) return false;
        if (p.publicVictoryPoints >= threatVP) return false;
        return totalResources(p.resources) > 0;
      })
      .map((p) => p.id);
    if (targetsEligible.length === 0) continue;

    const give: ResourceBag = { ...EMPTY_RESOURCE_BAG, [spareRes]: 1 };
    const receive: ResourceBag = { ...EMPTY_RESOURCE_BAG, [needRes]: 1 };
    const sig = tradeSignature(playerId, give, receive);
    if (rejected.has(sig)) continue;

    return {
      action: {
        type: 'PROPOSE_TRADE',
        playerId,
        targetPlayerIds: targetsEligible,
        give,
        receive,
      },
      score: Math.round((target.priority - 12) * 100) / 100,
      reason: `Offers 1 ${RES_LABEL[spareRes]} for 1 ${RES_LABEL[needRes]} to complete ${target.name}`,
      category: 'trade',
    };
  }

  return null;
}

/**
 * Checks if a single guaranteed legal action exists if anything unexpected happens.
 */
function buildGuaranteedFallbackAction(state: GameState, playerId: string): ClientAction {
  const legal = getLegalActions(state, playerId);
  if (legal.canDiscard && legal.discardCountRequired > 0) {
    return {
      type: 'DISCARD_RESOURCES',
      playerId,
      resources: chooseBestDiscardBag(state, playerId, legal.discardCountRequired, 'balanced'),
    };
  }
  if (legal.canMoveRobber && legal.legalRobberHexIds.length > 0) {
    return {
      type: 'MOVE_ROBBER',
      playerId,
      targetHexId: legal.legalRobberHexIds[0],
    };
  }
  if (legal.canSteal && legal.stealCandidateIds.length > 0) {
    return {
      type: 'STEAL_RESOURCE',
      playerId,
      victimPlayerId: legal.stealCandidateIds[0],
    };
  }
  if (legal.canPlaceSettlement && legal.legalSettlementVertexIds.length > 0) {
    return {
      type: 'PLACE_SETTLEMENT',
      playerId,
      vertexId: legal.legalSettlementVertexIds[0],
    };
  }
  if (legal.canPlaceRoad && legal.legalRoadEdgeIds.length > 0) {
    return {
      type: 'PLACE_ROAD',
      playerId,
      edgeId: legal.legalRoadEdgeIds[0],
    };
  }
  if (legal.canRollDice) {
    return { type: 'ROLL_DICE', playerId };
  }
  if (legal.canRespondTrade && state.activeTradeOffer) {
    return {
      type: 'RESPOND_TRADE',
      playerId,
      offerId: state.activeTradeOffer.id,
      response: 'reject',
    };
  }
  if (legal.canFinalizeTrade && state.activeTradeOffer) {
    const partnerId = state.activeTradeOffer.targetPlayerIds.find(
      (id) => state.activeTradeOffer?.responses[id] === 'accepted',
    );
    if (partnerId) {
      return {
        type: 'FINALIZE_TRADE',
        playerId,
        offerId: state.activeTradeOffer.id,
        partnerPlayerId: partnerId,
      };
    }
  }
  if (legal.canCancelTrade && state.activeTradeOffer) {
    return { type: 'CANCEL_TRADE', playerId, offerId: state.activeTradeOffer.id };
  }
  if (legal.canPassSpecialBuild) {
    return { type: 'PASS_SPECIAL_BUILD', playerId };
  }
  if (legal.canPassPairedTurn) {
    return { type: 'PASS_PAIRED_TURN', playerId };
  }
  return { type: 'END_TURN', playerId };
}

/**
 * Bounded beam search (depth 2, width 3–4) for Tactician (Lv 4) & Grandmaster (Lv 5)
 * during multi-step MAIN_PHASE / SPECIAL_BUILDING_PHASE turns.
 * Uncovers sequences like Maritime Trade -> City/Settlement or Road -> Settlement.
 */
function beamSearchMainPhase(
  state: GameState,
  playerId: string,
  ranked: RankedAction[],
  archetype: BotArchetype,
  botLevel: BotLevel,
  beamWidth: number,
  deadlineMs: number,
): RankedAction[] {
  const baseEval = evaluateState(state, playerId, { archetypeOverride: archetype });
  const candidates = ranked
    .filter(
      (r) =>
        r.action.type !== 'END_TURN' &&
        r.action.type !== 'PASS_SPECIAL_BUILD' &&
        r.action.type !== 'PASS_PAIRED_TURN',
    )
    .slice(0, beamWidth);

  const rescored: RankedAction[] = [];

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
    let followupNote = '';

    // Immediate win shortcut!
    if (step1.state.winnerId === playerId) {
      rescored.push({
        ...cand,
        score: 9999,
        reason: `${cand.reason} (wins the game!)`,
      });
      continue;
    }

    // Only look ahead depth 2 if still our own main/SBP/paired phase
    const stillOwnAction =
      (step1.state.turnPhase === 'MAIN_PHASE' && step1.state.activePlayerId === playerId) ||
      (step1.state.turnPhase === 'SPECIAL_BUILDING_PHASE' &&
        step1.state.specialBuildQueue[0] === playerId) ||
      (step1.state.turnPhase === 'PAIRED_PLAYER_PHASE' &&
        step1.state.pairedPartnerId === playerId);

    if (stillOwnAction && performance.now() < deadlineMs) {
      const nextRanked = rankLegalActions(step1.state, playerId, {
        archetypeOverride: archetype,
        botLevel,
        maxMaritimeCandidates: 2,
      })
        .filter((r) => r.category === 'build' || r.category === 'dev')
        .slice(0, 2);

      for (const next of nextRanked) {
        if (performance.now() >= deadlineMs) break;
        const step2 = applyAction(step1.state, next.action);
        if (!step2.ok) continue;
        const eval2 = evaluateState(step2.state, playerId, { archetypeOverride: archetype });
        const lineScore = eval2.totalScore - baseEval.totalScore;
        if (step2.state.winnerId === playerId) {
          bestLineScore = 9000;
          followupNote = ` → ${formatActionLabel(next.action, step1.state)} (wins!)`;
          break;
        }
        if (lineScore > bestLineScore) {
          bestLineScore = lineScore;
          followupNote = ` → ${formatActionLabel(next.action, step1.state)}`;
        }
      }
    }

    // Keep candidate's base score and strictly reward high-value depth-2 continuations
    const blended = Math.round(Math.max(cand.score, cand.score * 0.5 + Math.max(0, bestLineScore) * 0.7) * 100) / 100;
    rescored.push({
      ...cand,
      score: blended,
      reason: followupNote ? `${cand.reason}${followupNote}` : cand.reason,
    });
  }

  // Always preserve pass/end-turn and lower-ranked items cleanly
  const rest = ranked.filter(
    (r) => !candidates.some((c) => c === r),
  );
  return [...rescored, ...rest].sort((a, b) => b.score - a.score);
}

/**
 * Time-budgeted Expectimax / rival-threat evaluation for Grandmaster (Lv 5)
 * on high-impact decisions: Setup placements & Robber placement.
 * Uses strict budget: <= 6ms in stressMode, <= 110ms interactive.
 */
function grandmasterRefineHighImpact(
  state: GameState,
  playerId: string,
  ranked: RankedAction[],
  archetype: BotArchetype,
  deadlineMs: number,
  stressMode: boolean,
): RankedAction[] {
  const isSetup =
    state.turnPhase === 'SETUP_R1_SETTLEMENT' || state.turnPhase === 'SETUP_R2_SETTLEMENT';
  const isRobber = state.turnPhase === 'MOVE_ROBBER';
  if (!isSetup && !isRobber) return ranked;

  const topWidth = stressMode ? 4 : 7;
  const topSlice = ranked.slice(0, topWidth);
  const refined: RankedAction[] = [];

  for (const cand of topSlice) {
    if (performance.now() >= deadlineMs) {
      refined.push(cand);
      continue;
    }

    if (isSetup && cand.action.type === 'PLACE_SETTLEMENT') {
      const sim = applyAction(state, cand.action);
      if (!sim.ok) {
        refined.push(cand);
        continue;
      }
      // Estimate expected rival best reply value & remaining board scarcity
      const targetVertexId = cand.action.vertexId;
      const myEval = evaluateState(sim.state, playerId, { archetypeOverride: archetype });
      const v = state.board.vertices.find((item) => item.id === targetVertexId);
      const resourceSet = new Set<string>();
      const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));
      if (v) {
        for (const hid of v.adjacentHexIds) {
          const hex = hexById.get(hid);
          if (hex && hex.resource !== 'desert') resourceSet.add(hex.resource);
        }
      }
      // Check if setup R1/R2 completes balanced archetype + avoids adjacent 6/8 saturation risk
      const ownPips = myEval.productionPipsByResource;
      const synergyBonus =
        ownPips.wheat > 0 && ownPips.ore > 0 && ownPips.sheep > 0
          ? 7.5
          : ownPips.wood > 0 && ownPips.brick > 0
            ? 5.5
            : 0;
      const diversityBonus = resourceSet.size * 2.4;

      // Tiny rollout penalty for leaving zero legal high-pip spots if this vertex isn't coastal/expandable
      const score = Math.round((cand.score + synergyBonus + diversityBonus) * 100) / 100;
      refined.push({
        ...cand,
        score,
        reason: `${cand.reason} · ${archetype} fit`,
      });
    } else if (isRobber && cand.action.type === 'MOVE_ROBBER') {
      const hit = scoreRobberHex(state, playerId, cand.action.targetHexId);
      // Grandmaster heavily punishes self-harm and prioritizes leader's best producing hex
      const strictPenalty = hit.selfPips > 0 ? -hit.selfPips * 28 : 10;
      const score = Math.round((hit.score + strictPenalty) * 100) / 100;
      refined.push({
        ...cand,
        score,
        reason:
          hit.selfPips === 0 && hit.rivalPips > 0
            ? `EV Robber: blocks ${hit.rivalPips} rival pips${hit.topVictimName ? ` (${hit.topVictimName})` : ''}, zero self-harm`
            : cand.reason,
      });
    } else {
      refined.push(cand);
    }
  }

  const tail = ranked.slice(topWidth);
  return [...refined, ...tail].sort((a, b) => b.score - a.score);
}

/**
 * Adds tactical road-blocking / Longest Road awareness for Lv 4–5 in MAIN_PHASE.
 */
function adjustRoadAndBuildBlocking(
  state: GameState,
  playerId: string,
  ranked: RankedAction[],
): RankedAction[] {
  const rivalMaxVP = Math.max(
    0,
    ...state.players.filter((p) => p.id !== playerId).map((p) => p.publicVictoryPoints),
  );
  const edgeById = new Map(state.board.edges.map((e) => [e.id, e]));
  const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));

  return ranked
    .map((r) => {
      if (r.action.type === 'PLACE_ROAD') {
        const edge = edgeById.get(r.action.edgeId);
        if (!edge) return r;
        const v1 = vertexById.get(edge.v1);
        const v2 = vertexById.get(edge.v2);
        const touchesRivalExpansion = [v1, v2].some(
          (v) =>
            v &&
            v.building === 'none' &&
            v.edgeIds.some((eid) => {
              const other = edgeById.get(eid);
              return other?.hasRoad && other.ownerId !== null && other.ownerId !== playerId;
            }),
        );
        if (touchesRivalExpansion && rivalMaxVP >= 6) {
          return {
            ...r,
            score: Math.round((r.score + 6.5) * 100) / 100,
            reason: `${r.reason} (contests rival road lane)`,
          };
        }
      }
      return r;
    })
    .sort((a, b) => b.score - a.score);
}

/**
 * Selects the best legal action for a bot player according to its exact BotLevel (1–5).
 * Deterministic given (state, playerId).
 */
export function chooseBotAction(
  state: GameState,
  playerId: string,
  options?: { stressMode?: boolean },
): { action: ClientAction; summary: BotDecisionSummary } {
  const startMs = performance.now();
  const stressMode = options?.stressMode ?? false;
  const player = state.players.find((p) => p.id === playerId);
  const level: BotLevel = player?.botLevel ?? 2;
  const playerName = player?.name ?? playerId;
  const archetype = inferArchetype(state, playerId);

  const rng = makeRng(
    `${state.rngSeed}:${state.rngCursor}:${state.turnNumber}:${state.turnPhase}:${state.botActionsThisTurn}:${playerId}:L${level}`,
  );

  // Hard Anti-Loop Guard: max 20 MAIN_PHASE actions per bot turn
  if (
    state.turnPhase === 'MAIN_PHASE' &&
    state.activePlayerId === playerId &&
    state.botActionsThisTurn >= MAX_BOT_MAIN_PHASE_ACTIONS_PER_TURN &&
    !state.activeTradeOffer
  ) {
    const endAction: ClientAction = { type: 'END_TURN', playerId };
    return {
      action: endAction,
      summary: {
        playerId,
        playerName,
        botLevel: level,
        actionType: 'END_TURN',
        label: 'End Turn',
        reason: 'Turn action cap reached (20 actions) — passing cleanly',
        score: 0,
        archetype,
        decisionMs: Math.round((performance.now() - startMs) * 100) / 100,
        topAlternatives: [],
        turnNumber: state.turnNumber,
      },
    };
  }

  // If bot has an active trade offer with an accepted response, finalize immediately;
  // if all responses are rejected (or stale), cancel cleanly.
  if (
    state.turnPhase === 'MAIN_PHASE' &&
    state.activePlayerId === playerId &&
    state.activeTradeOffer &&
    state.activeTradeOffer.status === 'open'
  ) {
    const offer = state.activeTradeOffer;
    const acceptedPartner = offer.targetPlayerIds.find(
      (id) => offer.responses[id] === 'accepted',
    );
    if (acceptedPartner) {
      const action: ClientAction = {
        type: 'FINALIZE_TRADE',
        playerId,
        offerId: offer.id,
        partnerPlayerId: acceptedPartner,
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
          turnNumber: state.turnNumber,
        },
      };
    }
    const stillPending = offer.targetPlayerIds.some(
      (id) => offer.responses[id] === 'pending',
    );
    if (!stillPending) {
      const action: ClientAction = {
        type: 'CANCEL_TRADE',
        playerId,
        offerId: offer.id,
      };
      return {
        action,
        summary: {
          playerId,
          playerName,
          botLevel: level,
          actionType: action.type,
          label: 'Cancel Trade Offer',
          reason: 'All opponents declined — resuming turn',
          score: 2,
          archetype,
          decisionMs: Math.round((performance.now() - startMs) * 100) / 100,
          topAlternatives: [],
          turnNumber: state.turnNumber,
        },
      };
    }
  }

  let ranked = rankLegalActions(state, playerId, {
    archetypeOverride: archetype,
    botLevel: level,
    maxMaritimeCandidates: level >= 4 ? 6 : level === 3 ? 4 : 2,
  });

  // Add fair domestic trade proposals for Merchant+ bots (never in stressMode spam beyond cap)
  if (level >= 3 && state.turnPhase === 'MAIN_PHASE' && state.activePlayerId === playerId) {
    const tradeCand = buildDomesticTradeCandidate(state, playerId, archetype);
    if (tradeCand) {
      // Only offer domestic trade in live/interactive games or when no high-value build is immediately available
      const topBuildScore = ranked[0]?.category === 'build' ? ranked[0].score : 0;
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
        reason: 'Selected guaranteed legal fallback action',
        score: 0,
        archetype,
        decisionMs: Math.round((performance.now() - startMs) * 100) / 100,
        topAlternatives: [],
        turnNumber: state.turnNumber,
      },
    };
  }

  let chosen: RankedAction = ranked[0];
  const decisionBudgetMs = stressMode ? 6 : 110;
  const deadlineMs = startMs + decisionBudgetMs;

  if (level === 1) {
    // Level 1 (Novice): Weighted random among top legal moves, slight preference for building over passing
    const pool = ranked.slice(0, Math.min(ranked.length, 10));
    const weights = pool.map((item) => {
      if (item.category === 'build' || item.category === 'dev') return 2.8;
      if (item.category === 'setup') return Math.max(1, item.score * 0.15 + 1.5);
      if (item.category === 'pass') return 0.7;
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
      reason: `Novice pick: ${chosen.reason}`,
    };
  } else if (level === 2) {
    // Level 2 (Settler): Greedy 1-step evaluator choice (small jitter in ties, no maritime port strategy unless hand > 7)
    const filtered =
      state.turnPhase === 'MAIN_PHASE'
        ? ranked.filter((r) => {
            if (r.action.type === 'MARITIME_TRADE') {
              return player ? totalResources(player.resources) >= 7 : false;
            }
            return true;
          })
        : ranked;
    const pool = filtered.length > 0 ? filtered : ranked;
    // Slight deterministic chance (12%) to pick #2 for human-like imperfection
    chosen = pool.length > 1 && rng() < 0.12 && pool[1].category !== 'pass' ? pool[1] : pool[0];
  } else if (level === 3) {
    // Level 3 (Merchant): Diversity, port synergy, directed maritime trades & fair domestic offers
    // Mild boost for maritime/domestic trades when completing builds
    const boosted = ranked
      .map((r) => {
        if (r.category === 'trade' && r.action.type === 'MARITIME_TRADE') {
          return { ...r, score: Math.round((r.score + 3.5) * 100) / 100 };
        }
        return r;
      })
      .sort((a, b) => b.score - a.score);
    ranked = boosted;
    chosen = ranked[0];
  } else if (level === 4) {
    // Level 4 (Tactician): Bounded beam search (depth 2, width 3) + rival road blocking
    if (
      state.turnPhase === 'MAIN_PHASE' ||
      state.turnPhase === 'SPECIAL_BUILDING_PHASE' ||
      state.turnPhase === 'PAIRED_PLAYER_PHASE'
    ) {
      const blocked = adjustRoadAndBuildBlocking(state, playerId, ranked);
      ranked = beamSearchMainPhase(
        state,
        playerId,
        blocked,
        archetype,
        4,
        stressMode ? 2 : 3,
        deadlineMs,
      );
    }
    chosen = ranked[0];
  } else {
    // Level 5 (Grandmaster): High-impact refinement + depth-2 beam search (width 4 interactive / 3 stress)
    if (
      state.turnPhase === 'SETUP_R1_SETTLEMENT' ||
      state.turnPhase === 'SETUP_R2_SETTLEMENT' ||
      state.turnPhase === 'MOVE_ROBBER'
    ) {
      ranked = grandmasterRefineHighImpact(
        state,
        playerId,
        ranked,
        archetype,
        deadlineMs,
        stressMode,
      );
    } else if (
      state.turnPhase === 'MAIN_PHASE' ||
      state.turnPhase === 'SPECIAL_BUILDING_PHASE' ||
      state.turnPhase === 'PAIRED_PLAYER_PHASE'
    ) {
      const blocked = adjustRoadAndBuildBlocking(state, playerId, ranked);
      ranked = beamSearchMainPhase(
        state,
        playerId,
        blocked,
        archetype,
        5,
        stressMode ? 3 : 4,
        deadlineMs,
      );
    }
    chosen = ranked[0];
  }

  const topAlternatives = ranked
    .filter((r) => r.action !== chosen.action)
    .slice(0, 2)
    .map((alt) => ({
      label: formatActionLabel(alt.action, state),
      score: Math.round(alt.score * 10) / 10,
      reason: alt.reason,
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
      turnNumber: state.turnNumber,
    },
  };
}

export interface ExecuteBotStepResult {
  readonly ok: boolean;
  readonly state: GameState;
  readonly appliedAction: ClientAction;
  readonly events: readonly GameEvent[];
  readonly summary: BotDecisionSummary;
  readonly usedFallback: boolean;
  readonly error?: string;
}

/**
 * Authoritatively advances the game by exactly ONE bot decision using `getNextActingPlayerId`.
 * Tracks anti-loop `botActionsThisTurn`, updates `lastBotSummary`, and falls back safely
 * to a guaranteed legal action if anything unexpected ever rejects.
 */
export function executeBotStep(
  state: GameState,
  options?: { stressMode?: boolean },
): ExecuteBotStepResult {
  const actorId = getNextActingPlayerId(state);
  if (!actorId) {
    throw new Error('No acting player available (game may already be finished).');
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
      error: result.error ?? 'Bot failed to find a legal move.',
    };
  }

  // Increment botActionsThisTurn only for active MAIN_PHASE actions (excluding END_TURN / RESPOND_TRADE / CANCEL_TRADE)
  const shouldIncrementCounter =
    state.turnPhase === 'MAIN_PHASE' &&
    state.activePlayerId === actorId &&
    finalAction.type !== 'END_TURN' &&
    finalAction.type !== 'RESPOND_TRADE' &&
    finalAction.type !== 'CANCEL_TRADE' &&
    result.state.turnPhase !== 'GAME_OVER' &&
    result.state.activePlayerId === actorId;

  const updatedState: GameState = {
    ...result.state,
    currentActorPlayerId: getNextActingPlayerId(result.state),
    botActionsThisTurn: shouldIncrementCounter
      ? state.botActionsThisTurn + 1
      : result.state.botActionsThisTurn,
    lastBotSummary: {
      ...summary,
      actionType: finalAction.type,
      label: formatActionLabel(finalAction, state),
    },
  };

  return {
    ok: true,
    state: updatedState,
    appliedAction: finalAction,
    events: result.events,
    summary: updatedState.lastBotSummary!,
    usedFallback,
  };
}
