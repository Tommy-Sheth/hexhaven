/**
 * Pure Local AI Coach Analyzer for Hexhaven (Milestone 4).
 * ZERO DOM/React imports, ZERO Gemini API calls, deterministic & fast (<= 25ms grading).
 * Directly consumes Milestone 3's evaluateState / rankLegalActions / scoreRobberHex.
 */

import {
  evaluateState,
  inferArchetype,
  rankLegalActions,
  scoreRobberHex,
} from '../ai/evaluator.ts';
import {
  TRADE_RESOURCES,
  type ClientAction,
  type CoachBoardTarget,
  type CoachCategoryGrade,
  type CoachRecommendation,
  type GameState,
  type HabitFlag,
  type MoveGradeLabel,
  type MoveReviewEntry,
  type PostGameSummary,
  type RankedAction,
  type ResourceBag,
  type TradeResourceType,
} from '../types.ts';
import {
  getLegalActions,
  getPlayerPortTypes,
  getTargetVP,
  totalResources,
} from '../validator.ts';

const RES_LABEL: Record<TradeResourceType, string> = {
  wood: 'Wood',
  brick: 'Brick',
  sheep: 'Sheep',
  wheat: 'Wheat',
  ore: 'Ore',
};

const GRADE_ACCURACY_WEIGHT: Readonly<Record<MoveGradeLabel, number>> = {
  BEST: 100,
  GOOD: 84,
  INACCURACY: 60,
  MISTAKE: 32,
  BLUNDER: 8,
};

/**
 * Authoritative Multi-Human Fair-Play Guard (Milestone 5 upgrade).
 * Returns false whenever 2 or more human players occupy seats (covering both
 * Local Hotseat AND Live Multiplayer Rooms, even when AI bots fill remaining seats).
 * Returns true for Solo Human-vs-Bot (1 human) and Spectator (0 humans).
 */
export function isCoachEnabledForMatch(state: Pick<GameState, 'players'>): boolean {
  if (!state.players || state.players.length === 0) return false;
  const humanCount = state.players.filter((p) => !p.isBot).length;
  return humanCount < 2;
}

/**
 * Computes a compact deterministic state hash used in server-side Coach caching.
 */
export function computeCoachStateHash(state: GameState, playerId: string): string {
  const p = state.players.find((pl) => pl.id === playerId);
  const resSig = p
    ? `${p.resources.wood},${p.resources.brick},${p.resources.sheep},${p.resources.wheat},${p.resources.ore}`
    : 'none';
  const vCount = state.board.vertices.filter((v) => v.building !== 'none').length;
  const eCount = state.board.edges.filter((e) => e.hasRoad).length;
  const devSig = p ? p.devCards.map((d) => d.type[0]).join('') : '';
  const offerId = state.activeTradeOffer?.id ?? '-';
  return `${state.turnNumber}|${state.turnPhase}|${playerId}|${state.board.robberHexId}|${resSig}|v${vCount}e${eCount}|d${devSig}|o${offerId}|lr${state.longestRoadHolder ?? '-'}|la${state.largestArmyHolder ?? '-'}`;
}

export function extractBoardTarget(action: ClientAction): CoachBoardTarget {
  switch (action.type) {
    case 'PLACE_SETTLEMENT':
    case 'UPGRADE_CITY':
      return { type: 'vertex', id: action.vertexId };
    case 'PLACE_ROAD':
      return { type: 'edge', id: action.edgeId };
    case 'MOVE_ROBBER':
      return { type: 'hex', id: action.targetHexId };
    default:
      return { type: 'none' };
  }
}

function summarizeBagShort(bag: ResourceBag): string {
  const parts: string[] = [];
  for (const r of TRADE_RESOURCES) {
    if (bag[r] > 0) parts.push(`${bag[r]} ${RES_LABEL[r]}`);
  }
  return parts.join(', ') || 'nothing';
}

export function formatActionLabel(state: GameState, action: ClientAction): string {
  switch (action.type) {
    case 'PLACE_SETTLEMENT':
      return `Settlement on ${action.vertexId}`;
    case 'UPGRADE_CITY':
      return `City upgrade on ${action.vertexId}`;
    case 'PLACE_ROAD':
      return `Road on ${action.edgeId}`;
    case 'ROLL_DICE':
      return 'Roll 2d6';
    case 'DISCARD_RESOURCES':
      return `Discard ${totalResources(action.resources)} card(s)`;
    case 'MOVE_ROBBER': {
      const hex = state.board.hexes.find((h) => h.id === action.targetHexId);
      if (!hex) return `Move Robber → ${action.targetHexId}`;
      const rName = hex.resource === 'desert' ? 'Desert' : RES_LABEL[hex.resource];
      return `Robber → ${action.targetHexId} (${rName}${hex.numberToken ? ` ${hex.numberToken}` : ''})`;
    }
    case 'STEAL_RESOURCE': {
      const victim = state.players.find((p) => p.id === action.victimPlayerId);
      return `Steal from ${victim?.name ?? action.victimPlayerId}`;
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
      return `Offer ${summarizeBagShort(action.give)} for ${summarizeBagShort(action.receive)}`;
    case 'RESPOND_TRADE':
      return `${action.response === 'accept' ? 'Accept' : action.response === 'counter' ? 'Counter' : 'Reject'} trade`;
    case 'FINALIZE_TRADE': {
      const partner = state.players.find((p) => p.id === action.partnerPlayerId);
      return `Finalize trade w/ ${partner?.name ?? action.partnerPlayerId}`;
    }
    case 'CANCEL_TRADE':
      return 'Cancel trade offer';
    case 'END_TURN':
      return 'End Turn';
    case 'PASS_SPECIAL_BUILD':
      return 'Done Building (SBP)';
    case 'PASS_PAIRED_TURN':
      return 'End Paired Turn';
  }
}

export function buildPositionSnapshot(
  state: GameState,
  playerId: string,
): {
  playerId: string;
  playerName: string;
  turnNumber: number;
  turnPhase: GameState['turnPhase'];
  currentVP: number;
  publicVP: number;
  productionPipsByResource: Readonly<Record<TradeResourceType, number>>;
  missingResources: readonly TradeResourceType[];
  ownedPorts: readonly GameState['board']['ports'][number]['type'][];
  handSize: number;
  robberRisk: boolean;
  longestRoadStatus: string;
  largestArmyStatus: string;
  recommendedArchetype: ReturnType<typeof inferArchetype>;
  threats: readonly { playerId: string; name: string; publicVP: number; note: string }[];
  warnings: readonly string[];
} {
  const player = state.players.find((p) => p.id === playerId) ?? state.players[0];
  const evalData = evaluateState(state, player.id, { botLevel: 5 });
  const ports = getPlayerPortTypes(state.board, player.id);
  const handSize = totalResources(player.resources);
  const missingResources = TRADE_RESOURCES.filter(
    (r) => evalData.productionPipsByResource[r] === 0,
  );
  const robberRisk = handSize > 7;

  const longestRoadStatus =
    state.longestRoadHolder === player.id
      ? `Leading (${player.longestRoadLength} roads, +2 VP held)`
      : state.longestRoadHolder
        ? `Chasing (${player.longestRoadLength} vs ${state.longestRoadLength} held)`
        : `Open (${player.longestRoadLength}/5 roads)`;

  const largestArmyStatus =
    state.largestArmyHolder === player.id
      ? `Leading (${player.playedKnights} Knights, +2 VP held)`
      : state.largestArmyHolder
        ? `Chasing (${player.playedKnights} vs ${state.largestArmySize} held)`
        : `Open (${player.playedKnights}/3 Knights)`;

  const targetVP = getTargetVP(state);
  const threats = state.players
    .filter((p) => p.id !== player.id && p.publicVictoryPoints >= targetVP - 3)
    .sort((a, b) => b.publicVictoryPoints - a.publicVictoryPoints)
    .map((p) => ({
      playerId: p.id,
      name: p.name,
      publicVP: p.publicVictoryPoints,
      note:
        p.publicVictoryPoints >= targetVP - 1
          ? 'At match point — block production & deny trades'
          : p.publicVictoryPoints === targetVP - 2
            ? `Close to winning (${p.publicVictoryPoints}/${targetVP} VP) — prioritize robbing`
            : `Contender (${p.publicVictoryPoints}/${targetVP} VP) — watch expansion & dev cards`,
    }));

  const warnings: string[] = [];
  if (robberRisk) {
    warnings.push(`Hand holds ${handSize} cards — rolling a 7 discards ${Math.floor(handSize / 2)}.`);
  }
  if (missingResources.length >= 2 && state.turnNumber >= 1) {
    warnings.push(
      `Zero unblocked production on ${missingResources.map((r) => RES_LABEL[r]).join(', ')}.`,
    );
  }
  if (evalData.robberRiskPenalty >= 10 && !robberRisk) {
    warnings.push('Robber is currently blocking a high-pip tile of yours.');
  }
  if (threats.length > 0 && threats[0].publicVP >= targetVP - 2) {
    warnings.push(`${threats[0].name} is at ${threats[0].publicVP}/${targetVP} public VP.`);
  }

  return {
    playerId: player.id,
    playerName: player.name,
    turnNumber: state.turnNumber,
    turnPhase: state.turnPhase,
    currentVP: player.totalVictoryPoints,
    publicVP: player.publicVictoryPoints,
    productionPipsByResource: evalData.productionPipsByResource,
    missingResources,
    ownedPorts: ports,
    handSize,
    robberRisk,
    longestRoadStatus,
    largestArmyStatus,
    recommendedArchetype: evalData.archetype,
    threats,
    warnings,
  };
}

/**
 * Returns Top 3 legal moves with valid board targets and structured position snapshot.
 * Uses pure local Milestone 3 heuristic ranking (Lv 5 depth, zero API calls).
 */
export function getCoachRecommendations(
  state: GameState,
  playerId: string,
): {
  recommendations: CoachRecommendation[];
  snapshot: ReturnType<typeof buildPositionSnapshot>;
} {
  const snapshot = buildPositionSnapshot(state, playerId);
  if (state.turnPhase === 'GAME_OVER' || state.turnPhase === 'MAP_PREVIEW') {
    return { recommendations: [], snapshot };
  }
  const ranked = rankLegalActions(state, playerId, {
    botLevel: 5,
    maxMaritimeCandidates: 8,
  });
  const bestScore = ranked.length > 0 ? ranked[0].score : 0;
  const recommendations: CoachRecommendation[] = ranked.slice(0, 3).map((item, idx) => ({
    rank: (idx + 1) as 1 | 2 | 3,
    action: item.action,
    label: formatActionLabel(state, item.action),
    score: Math.round(item.score * 100) / 100,
    scoreDeltaFromBest: Math.round((bestScore - item.score) * 100) / 100,
    boardTarget: extractBoardTarget(item.action),
    reason: item.reason,
  }));

  return { recommendations, snapshot };
}

function actionsMatch(a: ClientAction, b: ClientAction): boolean {
  if (a.type !== b.type || a.playerId !== b.playerId) return false;
  switch (a.type) {
    case 'PLACE_SETTLEMENT':
      return b.type === 'PLACE_SETTLEMENT' && a.vertexId === b.vertexId;
    case 'UPGRADE_CITY':
      return b.type === 'UPGRADE_CITY' && a.vertexId === b.vertexId;
    case 'PLACE_ROAD':
      return b.type === 'PLACE_ROAD' && a.edgeId === b.edgeId;
    case 'MOVE_ROBBER':
      return b.type === 'MOVE_ROBBER' && a.targetHexId === b.targetHexId;
    case 'STEAL_RESOURCE':
      return b.type === 'STEAL_RESOURCE' && a.victimPlayerId === b.victimPlayerId;
    case 'PLAY_KNIGHT':
      return b.type === 'PLAY_KNIGHT' && a.cardId === b.cardId;
    case 'PLAY_ROAD_BUILDING':
      return b.type === 'PLAY_ROAD_BUILDING' && a.cardId === b.cardId;
    case 'PLAY_YEAR_OF_PLENTY':
      return (
        b.type === 'PLAY_YEAR_OF_PLENTY' &&
        a.cardId === b.cardId &&
        a.resource1 === b.resource1 &&
        a.resource2 === b.resource2
      );
    case 'PLAY_MONOPOLY':
      return (
        b.type === 'PLAY_MONOPOLY' &&
        a.cardId === b.cardId &&
        a.resource === b.resource
      );
    case 'MARITIME_TRADE':
      return (
        b.type === 'MARITIME_TRADE' &&
        a.giveResource === b.giveResource &&
        a.receiveResource === b.receiveResource &&
        a.giveAmount === b.giveAmount
      );
    case 'RESPOND_TRADE':
      return (
        b.type === 'RESPOND_TRADE' &&
        a.offerId === b.offerId &&
        a.response === b.response
      );
    case 'FINALIZE_TRADE':
      return (
        b.type === 'FINALIZE_TRADE' &&
        a.offerId === b.offerId &&
        a.partnerPlayerId === b.partnerPlayerId
      );
    case 'ROLL_DICE':
    case 'BUY_DEV_CARD':
    case 'END_TURN':
    case 'PASS_SPECIAL_BUILD':
    case 'PASS_PAIRED_TURN':
    case 'CANCEL_TRADE':
      return true;
    default:
      return false;
  }
}

function mapCategory(
  phase: GameState['turnPhase'],
  action: ClientAction,
): MoveReviewEntry['category'] {
  if (phase.startsWith('SETUP_')) return 'setup';
  if (action.type === 'MOVE_ROBBER' || action.type === 'STEAL_RESOURCE') {
    return 'robber';
  }
  if (
    action.type === 'MARITIME_TRADE' ||
    action.type === 'PROPOSE_TRADE' ||
    action.type === 'RESPOND_TRADE' ||
    action.type === 'FINALIZE_TRADE' ||
    action.type === 'CANCEL_TRADE'
  ) {
    return 'trade';
  }
  if (
    action.type === 'BUY_DEV_CARD' ||
    action.type === 'PLAY_KNIGHT' ||
    action.type === 'PLAY_ROAD_BUILDING' ||
    action.type === 'PLAY_YEAR_OF_PLENTY' ||
    action.type === 'PLAY_MONOPOLY'
  ) {
    return 'dev';
  }
  if (
    action.type === 'END_TURN' ||
    action.type === 'PASS_SPECIAL_BUILD' ||
    action.type === 'PASS_PAIRED_TURN'
  ) {
    return 'pass';
  }
  return 'build';
}

function scoreToGrade(delta: number, habitFlags: readonly HabitFlag[]): MoveGradeLabel {
  if (
    habitFlags.includes('PASSED_WITH_8_PLUS_CARDS') &&
    habitFlags.includes('MISSED_AFFORDABLE_BUILD')
  ) {
    return 'BLUNDER';
  }
  if (habitFlags.includes('SELF_HARM_ROBBER')) {
    return delta >= 18 ? 'BLUNDER' : 'MISTAKE';
  }
  if (habitFlags.includes('FEEDING_LEADER_TRADE')) {
    return delta >= 20 ? 'BLUNDER' : 'MISTAKE';
  }
  if (delta <= 1.25) return 'BEST';
  if (delta <= 5.5) return 'GOOD';
  if (delta <= 12.5) return 'INACCURACY';
  if (delta <= 23.0) return 'MISTAKE';
  return 'BLUNDER';
}

function detectHabitFlags(
  stateBefore: GameState,
  chosenAction: ClientAction,
  playerId: string,
  best: RankedAction | null,
  delta: number,
): HabitFlag[] {
  const flags = new Set<HabitFlag>();
  const player = stateBefore.players.find((p) => p.id === playerId);
  if (!player) return [];
  const handSize = totalResources(player.resources);
  const legal = getLegalActions(stateBefore, playerId);

  // 1. Passing with 8+ cards (robber discard exposure!)
  if (chosenAction.type === 'END_TURN' && handSize >= 8) {
    flags.add('PASSED_WITH_8_PLUS_CARDS');
  }

  // 2. Missed affordable build (City / Settlement / Dev Card / Road) when passing
  if (
    (chosenAction.type === 'END_TURN' ||
      chosenAction.type === 'PASS_SPECIAL_BUILD' ||
      chosenAction.type === 'PASS_PAIRED_TURN') &&
    (legal.canUpgradeCity || legal.canPlaceSettlement || legal.canBuyDevCard || (legal.canPlaceRoad && handSize >= 7))
  ) {
    flags.add('MISSED_AFFORDABLE_BUILD');
  }

  // 3. Weak setup resource diversity
  if (
    (stateBefore.turnPhase === 'SETUP_R1_SETTLEMENT' ||
      stateBefore.turnPhase === 'SETUP_R2_SETTLEMENT') &&
    chosenAction.type === 'PLACE_SETTLEMENT' &&
    delta >= 5
  ) {
    const v = stateBefore.board.vertices.find((item) => item.id === chosenAction.vertexId);
    if (v) {
      const hexById = new Map(stateBefore.board.hexes.map((h) => [h.id, h]));
      const resources = new Set<string>();
      for (const hid of v.adjacentHexIds) {
        const h = hexById.get(hid);
        if (h && h.resource !== 'desert') resources.add(h.resource);
      }
      if (resources.size <= 2 && best && best.score - delta < best.score - 4) {
        flags.add('WEAK_SETUP_DIVERSITY');
      }
    }
  }

  // 4 & 5. Robber placement habits
  if (chosenAction.type === 'MOVE_ROBBER') {
    const hit = scoreRobberHex(stateBefore, playerId, chosenAction.targetHexId);
    if (hit.selfPips > 0) {
      flags.add('SELF_HARM_ROBBER');
    } else if (delta >= 8) {
      flags.add('SUBOPTIMAL_ROBBER_TARGET');
    }
  }

  // 6. Feeding a leading rival (targetVP - 2+ VP) via trade
  const threatVP = getTargetVP(stateBefore) - 2;
  if (chosenAction.type === 'RESPOND_TRADE' && chosenAction.response === 'accept') {
    const offer = stateBefore.activeTradeOffer;
    const sender = offer ? stateBefore.players.find((p) => p.id === offer.fromPlayerId) : null;
    if (sender && sender.publicVictoryPoints >= threatVP) {
      flags.add('FEEDING_LEADER_TRADE');
    }
  }
  if (chosenAction.type === 'FINALIZE_TRADE') {
    const partner = stateBefore.players.find((p) => p.id === chosenAction.partnerPlayerId);
    if (partner && partner.publicVictoryPoints >= threatVP) {
      flags.add('FEEDING_LEADER_TRADE');
    }
  }

  // 7. Ignored port synergy on 4:1 trade or missed matching port opportunity
  if (chosenAction.type === 'MARITIME_TRADE' && chosenAction.giveAmount === 4) {
    const rates = legal.portRates;
    const hasBetterPort = TRADE_RESOURCES.some(
      (r) => r !== chosenAction.giveResource && rates[r] < 4 && player.resources[r] >= rates[r],
    );
    if (hasBetterPort) {
      flags.add('IGNORED_PORT_SYNERGY');
    }
  }
  if (
    chosenAction.type === 'END_TURN' &&
    handSize >= 4 &&
    best?.action.type === 'MARITIME_TRADE' &&
    delta >= 8
  ) {
    flags.add('IGNORED_PORT_SYNERGY');
  }

  return Array.from(flags);
}

/**
 * Fast (<= 25ms) static/heuristic human move grader.
 * Uses ZERO rollouts and ZERO Gemini API calls so 3D board clicks remain snappy.
 * Returns null for zero-choice forced transitions (e.g. forced ROLL_DICE or DISCARD).
 */
export function gradeHumanMove(
  stateBefore: GameState,
  chosenAction: ClientAction,
  playerId: string,
): MoveReviewEntry | null {
  const start = performance.now();
  // Skip non-choice / purely mechanical actions unless a real alternative existed
  if (chosenAction.type === 'DISCARD_RESOURCES' || chosenAction.type === 'CANCEL_TRADE') {
    return null;
  }

  const ranked = rankLegalActions(stateBefore, playerId, {
    botLevel: 5,
    maxMaritimeCandidates: 6,
  });
  if (ranked.length === 0) return null;

  // Skip forced ROLL_DICE when player has no playable pre-roll Knight
  if (chosenAction.type === 'ROLL_DICE' && ranked.length <= 1) {
    return null;
  }

  const best = ranked[0];
  let matched = ranked.find((r) => actionsMatch(r.action, chosenAction));

  // If action wasn't explicitly enumerated (e.g. custom PROPOSE_TRADE or off-beat maritime trade),
  // score it safely relative to baseline so we still give fair feedback.
  let chosenScore = matched?.score ?? best.score;
  let chosenReason = matched?.reason ?? 'Executed custom action';

  if (!matched) {
    if (chosenAction.type === 'PROPOSE_TRADE') {
      const giveTotal = totalResources(chosenAction.give);
      const recvTotal = totalResources(chosenAction.receive);
      const net = recvTotal - giveTotal;
      chosenScore = Math.max(0, Math.min(best.score, 6 + net * 6));
      chosenReason =
        net >= 0
          ? 'Proposed a favorable or even domestic trade'
          : 'Proposed a generous domestic trade (giving more cards than requested)';
    } else if (chosenAction.type === 'MARITIME_TRADE') {
      // Non-directed trade (probably inefficient 4:1 or sideways swap)
      chosenScore = Math.max(-4, best.score - (chosenAction.giveAmount === 4 ? 14 : 9));
      chosenReason = `Traded ${chosenAction.giveAmount} ${RES_LABEL[chosenAction.giveResource]} for 1 ${RES_LABEL[chosenAction.receiveResource]} without completing an immediate build`;
    } else if (
      chosenAction.type === 'END_TURN' ||
      chosenAction.type === 'PASS_SPECIAL_BUILD' ||
      chosenAction.type === 'PASS_PAIRED_TURN'
    ) {
      chosenScore = 0.5;
      chosenReason = 'Passed turn without further builds';
    } else if (chosenAction.type === 'MOVE_ROBBER') {
      chosenScore = scoreRobberHex(stateBefore, playerId, chosenAction.targetHexId).score;
    } else {
      chosenScore = Math.max(0, best.score - 6);
    }
  }

  const delta = Math.max(0, Math.round((best.score - chosenScore) * 100) / 100);
  const habitFlags = detectHabitFlags(stateBefore, chosenAction, playerId, best, delta);
  let grade = scoreToGrade(delta, habitFlags);

  // Respect exact optimal match
  if (actionsMatch(best.action, chosenAction) && habitFlags.length === 0) {
    grade = 'BEST';
  }

  // Upgrade clean even-hand END_TURN with no missed builds to BEST
  if (
    chosenAction.type === 'END_TURN' &&
    best.action.type === 'END_TURN' &&
    habitFlags.length === 0
  ) {
    grade = 'BEST';
  }

  const gradingMs = Math.round((performance.now() - start) * 100) / 100;
  const bestLabel = formatActionLabel(stateBefore, best.action);
  const actionLabel = formatActionLabel(stateBefore, chosenAction);

  let summaryReason = chosenReason;
  if (grade === 'BEST') {
    summaryReason = `Top engine choice — ${best.reason}.`;
  } else if (habitFlags.includes('PASSED_WITH_8_PLUS_CARDS')) {
    summaryReason = `Ended turn with 8+ cards in hand (7-roll discard risk). Better: ${bestLabel}.`;
  } else if (habitFlags.includes('SELF_HARM_ROBBER')) {
    summaryReason = `Blocked your own producing tile. Better: ${bestLabel} (${best.reason}).`;
  } else if (habitFlags.includes('FEEDING_LEADER_TRADE')) {
    summaryReason = `Helped a rival near victory (8+ VP). Better: ${bestLabel}.`;
  } else if (delta > 1.25) {
    summaryReason = `${bestLabel} scored +${delta.toFixed(1)} higher (${best.reason}).`;
  }

  return {
    id: `rev_${stateBefore.moveReviewLog.length + 1}_${stateBefore.turnNumber}`,
    playerId,
    turnNumber: stateBefore.turnNumber,
    phase: stateBefore.turnPhase,
    actionType: chosenAction.type,
    actionLabel,
    category: mapCategory(stateBefore.turnPhase, chosenAction),
    grade,
    chosenScore: Math.round(chosenScore * 100) / 100,
    bestScore: Math.round(best.score * 100) / 100,
    scoreDelta: delta,
    bestAlternativeLabel: bestLabel,
    bestAlternativeReason: best.reason,
    boardTarget: extractBoardTarget(chosenAction),
    bestBoardTarget: extractBoardTarget(best.action),
    habitFlags,
    summaryReason,
    gradingMs,
    timestampIso: new Date().toISOString(),
  };
}

function toLetterGrade(score: number, count: number): CoachCategoryGrade['letter'] {
  if (count === 0) return '—';
  if (score >= 92) return 'A+';
  if (score >= 82) return 'A';
  if (score >= 70) return 'B';
  if (score >= 54) return 'C';
  return 'D';
}

/**
 * Computes deterministic post-game accuracy, category grades, and Top 3 Turning Points.
 */
export function buildPostGameSummary(
  state: Pick<GameState, 'players'>,
  moveReviewLog: readonly MoveReviewEntry[],
  playerId: string,
): PostGameSummary {
  const player = state.players.find((p) => p.id === playerId) ?? state.players[0];
  const entries = moveReviewLog.filter((e) => e.playerId === player.id);

  const countsByGrade: Record<MoveGradeLabel, number> = {
    BEST: 0,
    GOOD: 0,
    INACCURACY: 0,
    MISTAKE: 0,
    BLUNDER: 0,
  };

  let weightedSum = 0;
  const habitCounts = new Map<HabitFlag, number>();

  for (const e of entries) {
    countsByGrade[e.grade] += 1;
    weightedSum += GRADE_ACCURACY_WEIGHT[e.grade];
    for (const f of e.habitFlags) {
      habitCounts.set(f, (habitCounts.get(f) ?? 0) + 1);
    }
  }

  const overallAccuracy =
    entries.length > 0 ? Math.round((weightedSum / entries.length) * 10) / 10 : 100;

  const avgFor = (subset: readonly MoveReviewEntry[]) => {
    if (subset.length === 0) return 0;
    const sum = subset.reduce((acc, e) => acc + GRADE_ACCURACY_WEIGHT[e.grade], 0);
    return Math.round(sum / subset.length);
  };

  const setupMoves = entries.filter((e) => e.category === 'setup');
  const prodMoves = entries.filter(
    (e) => e.category === 'build' || e.category === 'dev' || e.category === 'pass',
  );
  const robberMoves = entries.filter((e) => e.category === 'robber');
  const tradeMoves = entries.filter((e) => e.category === 'trade');

  const categoryGrades: CoachCategoryGrade[] = [
    {
      category: 'setup',
      label: 'Setup',
      score: avgFor(setupMoves),
      letter: toLetterGrade(avgFor(setupMoves), setupMoves.length),
      movesCount: setupMoves.length,
    },
    {
      category: 'production-ports',
      label: 'Production & Ports',
      score: avgFor(prodMoves),
      letter: toLetterGrade(avgFor(prodMoves), prodMoves.length),
      movesCount: prodMoves.length,
    },
    {
      category: 'robber',
      label: 'Robber',
      score: avgFor(robberMoves),
      letter: toLetterGrade(avgFor(robberMoves), robberMoves.length),
      movesCount: robberMoves.length,
    },
    {
      category: 'trade',
      label: 'Trading',
      score: avgFor(tradeMoves),
      letter: toLetterGrade(avgFor(tradeMoves), tradeMoves.length),
      movesCount: tradeMoves.length,
    },
  ];

  const topTurningPoints = [...entries]
    .filter((e) => e.scoreDelta > 0)
    .sort((a, b) => b.scoreDelta - a.scoreDelta)
    .slice(0, 3);

  const commonHabits = Array.from(habitCounts.entries())
    .map(([flag, count]) => ({ flag, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 4);

  return {
    playerId: player.id,
    playerName: player.name,
    overallAccuracy,
    totalGradedMoves: entries.length,
    countsByGrade,
    categoryGrades,
    topTurningPoints,
    commonHabits,
  };
}
