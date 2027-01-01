/**
 * Pure validation, geometry, Longest Road DFS, Largest Army, Port rates,
 * Victory Points, Legal Actions computation, and multiplayer state sanitization.
 * ZERO DOM / React imports.
 */

import {
  TRADE_RESOURCES,
  type BoardState,
  type Edge,
  type GameState,
  type LegalActions,
  type Player,
  type PortType,
  type ResourceBag,
  type TradeResourceType,
  type Vertex,
} from './types.ts';

export const EMPTY_RESOURCE_BAG: ResourceBag = {
  wood: 0,
  sheep: 0,
  wheat: 0,
  brick: 0,
  ore: 0,
};

export const BUILD_COSTS = {
  road: { wood: 1, brick: 1, sheep: 0, wheat: 0, ore: 0 } as ResourceBag,
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 0 } as ResourceBag,
  city: { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3 } as ResourceBag,
  devCard: { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1 } as ResourceBag,
} as const;

export const MAX_PIECES = {
  settlements: 5,
  cities: 4,
  roads: 15,
} as const;

export const WINNING_VP = 10;

export function getTargetVP(state: Pick<GameState, 'targetVP'>): number {
  const vp = state.targetVP;
  if (vp === 8 || vp === 10 || vp === 12) return vp;
  return WINNING_VP;
}

/**
 * Returns legal Robber destination hex IDs, respecting the Friendly Robber rule
 * with Desert exemption:
 *  - Never includes the Robber's current hex.
 *  - When friendlyRobber is enabled, players with <= 2 public VP are protected
 *    on numbered land hexes.
 *  - Desert hexes remain valid non-blocking targets even if adjacent to a <= 2 VP player.
 *  - Falls back to all non-current hexes ONLY if no Desert or non-protected land hex exists.
 */
export function getLegalRobberHexIds(
  state: Pick<GameState, 'board' | 'players' | 'friendlyRobber'>,
): string[] {
  const nonCurrent = state.board.hexes.filter((h) => h.id !== state.board.robberHexId);
  if (!state.friendlyRobber) {
    return nonCurrent.map((h) => h.id);
  }
  const protectedPlayerIds = new Set(
    state.players.filter((p) => p.publicVictoryPoints <= 2).map((p) => p.id),
  );
  const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
  const allowed: string[] = [];
  for (const hex of nonCurrent) {
    if (hex.resource === 'desert') {
      allowed.push(hex.id);
      continue;
    }
    const touchesProtected = hex.vertexIds.some((vid) => {
      const v = vertexById.get(vid);
      return Boolean(v && v.ownerId && v.building !== 'none' && protectedPlayerIds.has(v.ownerId));
    });
    if (!touchesProtected) {
      allowed.push(hex.id);
    }
  }
  return allowed.length > 0 ? allowed : nonCurrent.map((h) => h.id);
}

export function totalResources(bag: ResourceBag): number {
  return bag.wood + bag.brick + bag.sheep + bag.wheat + bag.ore;
}

export function hasResources(bag: ResourceBag, cost: ResourceBag): boolean {
  return TRADE_RESOURCES.every((r) => bag[r] >= cost[r] && cost[r] >= 0);
}

export function isValidNonNegativeBag(bag: unknown): bag is ResourceBag {
  if (!bag || typeof bag !== 'object') return false;
  const obj = bag as Record<string, unknown>;
  return TRADE_RESOURCES.every((r) => {
    const val = obj[r];
    return typeof val === 'number' && Number.isInteger(val) && val >= 0;
  });
}

export function addResources(a: ResourceBag, b: ResourceBag): ResourceBag {
  return {
    wood: a.wood + b.wood,
    brick: a.brick + b.brick,
    sheep: a.sheep + b.sheep,
    wheat: a.wheat + b.wheat,
    ore: a.ore + b.ore,
  };
}

export function subtractResources(a: ResourceBag, b: ResourceBag): ResourceBag {
  return {
    wood: a.wood - b.wood,
    brick: a.brick - b.brick,
    sheep: a.sheep - b.sheep,
    wheat: a.wheat - b.wheat,
    ore: a.ore - b.ore,
  };
}

export function formatResourceBag(bag: ResourceBag): string {
  const parts: string[] = [];
  for (const r of TRADE_RESOURCES) {
    if (bag[r] > 0) parts.push(`${bag[r]} ${r}`);
  }
  return parts.length > 0 ? parts.join(', ') : 'nothing';
}

export function validateDomesticTradeBags(
  give: ResourceBag,
  receive: ResourceBag,
): { valid: boolean; reason?: string } {
  if (!isValidNonNegativeBag(give) || !isValidNonNegativeBag(receive)) {
    return { valid: false, reason: 'Trade resources must be non-negative whole numbers.' };
  }
  if (totalResources(give) === 0 || totalResources(receive) === 0) {
    return {
      valid: false,
      reason: 'Both sides of a trade must include at least 1 resource card.',
    };
  }
  for (const r of TRADE_RESOURCES) {
    if (give[r] > 0 && receive[r] > 0) {
      return {
        valid: false,
        reason: `Cannot trade ${r} on both sides of the same offer.`,
      };
    }
  }
  return { valid: true };
}

/**
 * Computes owned PortTypes for a player (from any settlement/city on a port vertex).
 */
export function getPlayerPortTypes(board: BoardState, playerId: string): PortType[] {
  const types = new Set<PortType>();
  const portById = new Map(board.ports.map((p) => [p.id, p]));
  for (const v of board.vertices) {
    if (v.ownerId === playerId && v.building !== 'none' && v.portId) {
      const port = portById.get(v.portId);
      if (port) types.add(port.type);
    }
  }
  return [...types];
}

export function getPlayerPortRates(
  board: BoardState,
  playerId: string,
): Record<TradeResourceType, 2 | 3 | 4> {
  const owned = new Set(getPlayerPortTypes(board, playerId));
  const hasGeneric = owned.has('generic');
  const rates = {} as Record<TradeResourceType, 2 | 3 | 4>;
  for (const r of TRADE_RESOURCES) {
    if (owned.has(r)) rates[r] = 2;
    else if (hasGeneric) rates[r] = 3;
    else rates[r] = 4;
  }
  return rates;
}

/**
 * Returns true if placing a settlement at vertexId obeys the official Distance Rule:
 * vertex is empty AND no adjacent vertex has a settlement or city.
 */
export function satisfiesDistanceRule(
  vertexById: Map<string, Vertex>,
  vertexId: string,
): boolean {
  const v = vertexById.get(vertexId);
  if (!v || v.building !== 'none' || v.ownerId !== null) return false;
  for (const adjId of v.adjacentVertexIds) {
    const adj = vertexById.get(adjId);
    if (adj && adj.building !== 'none') return false;
  }
  return true;
}

/**
 * Returns all legal settlement vertex IDs for a player in the current context.
 * During setup, ignores road connectivity. During normal/SBP, requires touching own road.
 */
export function getLegalSettlementVertexIds(
  board: BoardState,
  playerId: string,
  isSetup: boolean,
): string[] {
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const edgeById = new Map(board.edges.map((e) => [e.id, e]));
  const legal: string[] = [];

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

/**
 * Returns all legal city upgrade vertex IDs (owned settlements).
 */
export function getLegalCityVertexIds(board: BoardState, playerId: string): string[] {
  return board.vertices
    .filter((v) => v.ownerId === playerId && v.building === 'settlement')
    .map((v) => v.id);
}

/**
 * Returns all legal road edge IDs for a player.
 * - If anchorVertexId is provided (SETUP_R1_ROAD / SETUP_R2_ROAD), edge must touch that exact vertex.
 * - Otherwise, edge must be unoccupied and touch either:
 *   (a) an owned settlement/city, OR
 *   (b) a vertex touching one of the player's roads NOT blocked by an opponent settlement/city.
 */
export function getLegalRoadEdgeIds(
  board: BoardState,
  playerId: string,
  anchorVertexId: string | null = null,
): string[] {
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const edgeById = new Map(board.edges.map((e) => [e.id, e]));
  const legal: string[] = [];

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
      if (v.ownerId === playerId && v.building !== 'none') {
        connected = true;
        break;
      }
      // Opponent building blocks road continuation through this vertex
      const blockedByOpponent =
        v.ownerId !== null && v.ownerId !== playerId && v.building !== 'none';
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

/**
 * Exact DFS Longest Road length for a player.
 * Edges may never be reused; vertices may be traversed again only if NOT occupied
 * by an opponent's settlement or city.
 */
export function calculateLongestRoadLength(
  board: BoardState,
  playerId: string,
): number {
  const playerEdges = board.edges.filter(
    (e) => e.hasRoad && e.ownerId === playerId,
  );
  if (playerEdges.length === 0) return 0;

  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));
  const adj = new Map<string, Edge[]>();
  for (const e of playerEdges) {
    if (!adj.has(e.v1)) adj.set(e.v1, []);
    if (!adj.has(e.v2)) adj.set(e.v2, []);
    adj.get(e.v1)!.push(e);
    adj.get(e.v2)!.push(e);
  }

  let best = 0;
  const visitedEdges = new Set<string>();

  const dfs = (vertexId: string, currentLen: number) => {
    if (currentLen > best) best = currentLen;
    const edges = adj.get(vertexId);
    if (!edges) return;

    for (const edge of edges) {
      if (visitedEdges.has(edge.id)) continue;
      const nextVertexId = edge.v1 === vertexId ? edge.v2 : edge.v1;
      visitedEdges.add(edge.id);

      const nextV = vertexById.get(nextVertexId);
      const blocked =
        nextV !== undefined &&
        nextV.ownerId !== null &&
        nextV.ownerId !== playerId &&
        nextV.building !== 'none';

      if (blocked) {
        // We can finish on this edge reaching the opponent's settlement, but cannot continue past it
        if (currentLen + 1 > best) best = currentLen + 1;
      } else {
        dfs(nextVertexId, currentLen + 1);
      }

      visitedEdges.delete(edge.id);
    }
  };

  for (const startVertex of adj.keys()) {
    // Allow starting at any vertex (even an opponent-occupied one, extending outward)
    dfs(startVertex, 0);
  }

  return best;
}

/**
 * Recomputes Longest Road lengths for all players and determines the new holder
 * according to official Catan rules (min length 5, strict surpass to steal,
 * and on split/drop below 5 or tie, only a unique leader >= 5 holds it; otherwise null).
 */
export function resolveLongestRoad(
  board: BoardState,
  players: readonly Player[],
  currentHolder: string | null,
): {
  holder: string | null;
  length: number;
  lengthsByPlayer: Record<string, number>;
} {
  const lengthsByPlayer: Record<string, number> = {};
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

  // If the current holder is still tied for (or strictly holds) maxLen >= 5, they retain it!
  if (currentHolder && lengthsByPlayer[currentHolder] === maxLen) {
    return { holder: currentHolder, length: maxLen, lengthsByPlayer };
  }

  // Otherwise, holder lost/dropped below leader -> unique leader >= 5 gets it; tie -> null!
  if (leaders.length === 1) {
    return { holder: leaders[0].id, length: maxLen, lengthsByPlayer };
  }

  return { holder: null, length: 0, lengthsByPlayer };
}

/**
 * Recomputes Largest Army holder (min 3 played Knights, strict surpass to steal).
 */
export function resolveLargestArmy(
  players: readonly Player[],
  currentHolder: string | null,
): { holder: string | null; size: number } {
  const currentHolderPlayer = currentHolder
    ? players.find((p) => p.id === currentHolder)
    : undefined;
  let holder: string | null =
    currentHolderPlayer && currentHolderPlayer.playedKnights >= 3
      ? currentHolderPlayer.id
      : null;
  let size = holder ? currentHolderPlayer!.playedKnights : 0;

  for (const p of players) {
    if (p.playedKnights >= 3 && p.playedKnights > size) {
      holder = p.id;
      size = p.playedKnights;
    }
  }
  return { holder, size };
}

export function computePlayerVictoryPoints(
  board: BoardState,
  player: Player,
  longestRoadHolder: string | null,
  largestArmyHolder: string | null,
): { publicVP: number; totalVP: number } {
  let publicVP = 0;
  for (const v of board.vertices) {
    if (v.ownerId === player.id) {
      if (v.building === 'settlement') publicVP += 1;
      else if (v.building === 'city') publicVP += 2;
    }
  }
  if (longestRoadHolder === player.id) publicVP += 2;
  if (largestArmyHolder === player.id) publicVP += 2;

  const vpCards = player.devCards.filter((c) => c.type === 'victory-point').length;
  return { publicVP, totalVP: publicVP + vpCards };
}

/**
 * Returns opponent IDs with >= 1 resource card sitting on a vertex of targetHexId.
 */
export function getStealCandidateIds(
  board: BoardState,
  players: readonly Player[],
  activePlayerId: string,
  targetHexId: string,
): string[] {
  const hex = board.hexes.find((h) => h.id === targetHexId);
  if (!hex) return [];
  const playerById = new Map(players.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const vertexById = new Map(board.vertices.map((v) => [v.id, v]));

  for (const vid of hex.vertexIds) {
    const v = vertexById.get(vid);
    if (!v || !v.ownerId || v.ownerId === activePlayerId || v.building === 'none') {
      continue;
    }
    const p = playerById.get(v.ownerId);
    if (p && totalResources(p.resources) > 0) {
      seen.add(p.id);
    }
  }
  return [...seen];
}

/** Whose turn it is to take actions: the paired "player 2" during their part, otherwise the active player. */
export function turnActorId(
  state: Pick<GameState, 'activePlayerId' | 'isPairedTurn' | 'pairedPartnerId'>,
): string | null {
  return state.isPairedTurn && state.pairedPartnerId ? state.pairedPartnerId : state.activePlayerId;
}

export function getLegalActions(state: GameState, playerId: string): LegalActions {
  const player = state.players.find((p) => p.id === playerId);
  const empty: LegalActions = {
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
    canPassSpecialBuild: false,
    canPassPairedTurn: false,
  };
  if (!player || state.turnPhase === 'GAME_OVER' || state.turnPhase === 'MAP_PREVIEW') {
    return empty;
  }

  const portRates = getPlayerPortRates(state.board, playerId);
  const isActive = state.activePlayerId === playerId;
  const isTurnActor = turnActorId(state) === playerId;
  const openOffer =
    state.activeTradeOffer && state.activeTradeOffer.status === 'open'
      ? state.activeTradeOffer
      : null;

  // Check if player can respond to an active trade offer during MAIN_PHASE
  const canRespondTrade =
    state.turnPhase === 'MAIN_PHASE' &&
    openOffer !== null &&
    openOffer.targetPlayerIds.includes(playerId) &&
    openOffer.responses[playerId] === 'pending';

  const canFinalizeTrade =
    state.turnPhase === 'MAIN_PHASE' &&
    isActive &&
    openOffer !== null &&
    Object.values(openOffer.responses).includes('accepted');

  const canCancelTrade =
    state.turnPhase === 'MAIN_PHASE' && isActive && openOffer !== null;

  const playableDevCardIds =
    turnActorId(state) === playerId &&
    !player.devCardPlayedThisTurn &&
    (state.turnPhase === 'PRE_ROLL' ||
      state.turnPhase === 'MAIN_PHASE' ||
      state.turnPhase === 'PAIRED_PLAYER_PHASE')
      ? player.devCards
          .filter((c) => {
            if (c.type === 'victory-point') return false;
            if (c.boughtTurnNumber === state.turnNumber) return false;
            if (c.type === 'road-building') {
              return (
                player.remainingPieces.roads > 0 &&
                getLegalRoadEdgeIds(state.board, playerId).length > 0
              );
            }
            if (c.type === 'year-of-plenty') {
              return totalResources(state.bankResources) > 0;
            }
            return true;
          })
          .map((c) => c.id)
      : [];

  switch (state.turnPhase) {
    case 'SETUP_R1_SETTLEMENT':
    case 'SETUP_R2_SETTLEMENT': {
      const canAct = state.currentActorPlayerId === playerId;
      const legalSettlements = canAct
        ? getLegalSettlementVertexIds(state.board, playerId, true)
        : [];
      return {
        ...empty,
        portRates,
        mustAct: canAct,
        canPlaceSettlement: canAct && legalSettlements.length > 0,
        legalSettlementVertexIds: legalSettlements,
      };
    }

    case 'SETUP_R1_ROAD':
    case 'SETUP_R2_ROAD': {
      const canAct = state.currentActorPlayerId === playerId;
      const anchor =
        canAct && state.lastPlacedSetupVertexId ? state.lastPlacedSetupVertexId : null;
      const legalRoads = canAct
        ? getLegalRoadEdgeIds(state.board, playerId, anchor)
        : [];
      return {
        ...empty,
        portRates,
        mustAct: canAct,
        canPlaceRoad: canAct && legalRoads.length > 0,
        legalRoadEdgeIds: legalRoads,
      };
    }

    case 'PRE_ROLL': {
      return {
        ...empty,
        portRates,
        mustAct: isActive,
        canRollDice: isActive,
        playableDevCardIds,
      };
    }

    case 'ROLL_7_DISCARD': {
      const isDiscarding =
        state.discardQueue.length > 0 && state.discardQueue[0] === playerId;
      return {
        ...empty,
        portRates,
        mustAct: isDiscarding,
        canDiscard: isDiscarding,
        discardCountRequired: isDiscarding ? player.pendingDiscardCount : 0,
      };
    }

    case 'MOVE_ROBBER': {
      const legalHexes = isTurnActor ? getLegalRobberHexIds(state) : [];
      return {
        ...empty,
        portRates,
        mustAct: isTurnActor,
        canMoveRobber: isTurnActor && legalHexes.length > 0,
        legalRobberHexIds: legalHexes,
      };
    }

    case 'STEAL': {
      return {
        ...empty,
        portRates,
        mustAct: isTurnActor,
        canSteal: isTurnActor && state.stealCandidateIds.length > 0,
        stealCandidateIds: isTurnActor ? state.stealCandidateIds : [],
      };
    }

    case 'ROAD_BUILDING_FREE': {
      const legalRoads =
        isTurnActor && player.remainingPieces.roads > 0
          ? getLegalRoadEdgeIds(state.board, playerId)
          : [];
      return {
        ...empty,
        portRates,
        mustAct: isTurnActor,
        canPlaceRoad: isTurnActor && legalRoads.length > 0 && state.roadBuildingRemaining > 0,
        legalRoadEdgeIds: legalRoads,
      };
    }

    case 'MAIN_PHASE': {
      const legalSettlements =
        isActive &&
        player.remainingPieces.settlements > 0 &&
        hasResources(player.resources, BUILD_COSTS.settlement)
          ? getLegalSettlementVertexIds(state.board, playerId, false)
          : [];
      const legalRoads =
        isActive &&
        player.remainingPieces.roads > 0 &&
        hasResources(player.resources, BUILD_COSTS.road)
          ? getLegalRoadEdgeIds(state.board, playerId)
          : [];
      const legalCities =
        isActive &&
        player.remainingPieces.cities > 0 &&
        hasResources(player.resources, BUILD_COSTS.city)
          ? getLegalCityVertexIds(state.board, playerId)
          : [];
      const canBuyDevCard =
        isActive &&
        state.devCardDeck.length > 0 &&
        hasResources(player.resources, BUILD_COSTS.devCard);
      const canMaritimeTrade =
        isActive &&
        TRADE_RESOURCES.some(
          (r) => player.resources[r] >= portRates[r],
        ) &&
        TRADE_RESOURCES.some((r) => state.bankResources[r] > 0);
      const canProposeTrade =
        isActive && openOffer === null && totalResources(player.resources) > 0;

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
        canEndTurn: isActive,
      };
    }

    case 'SPECIAL_BUILDING_PHASE': {
      const isSbpActor =
        state.specialBuildQueue.length > 0 && state.specialBuildQueue[0] === playerId;
      const legalSettlements =
        isSbpActor &&
        player.remainingPieces.settlements > 0 &&
        hasResources(player.resources, BUILD_COSTS.settlement)
          ? getLegalSettlementVertexIds(state.board, playerId, false)
          : [];
      const legalRoads =
        isSbpActor &&
        player.remainingPieces.roads > 0 &&
        hasResources(player.resources, BUILD_COSTS.road)
          ? getLegalRoadEdgeIds(state.board, playerId)
          : [];
      const legalCities =
        isSbpActor &&
        player.remainingPieces.cities > 0 &&
        hasResources(player.resources, BUILD_COSTS.city)
          ? getLegalCityVertexIds(state.board, playerId)
          : [];
      const canBuyDevCard =
        isSbpActor &&
        state.devCardDeck.length > 0 &&
        hasResources(player.resources, BUILD_COSTS.devCard);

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
        canPassSpecialBuild: isSbpActor,
      };
    }

    case 'PAIRED_PLAYER_PHASE': {
      // Paired Players part: player 2 may bank/maritime trade, build, buy and play
      // 1 Dev Card. No player-to-player trades and no production roll.
      const isPartner = state.pairedPartnerId === playerId;
      const legalSettlements =
        isPartner &&
        player.remainingPieces.settlements > 0 &&
        hasResources(player.resources, BUILD_COSTS.settlement)
          ? getLegalSettlementVertexIds(state.board, playerId, false)
          : [];
      const legalRoads =
        isPartner &&
        player.remainingPieces.roads > 0 &&
        hasResources(player.resources, BUILD_COSTS.road)
          ? getLegalRoadEdgeIds(state.board, playerId)
          : [];
      const legalCities =
        isPartner &&
        player.remainingPieces.cities > 0 &&
        hasResources(player.resources, BUILD_COSTS.city)
          ? getLegalCityVertexIds(state.board, playerId)
          : [];
      const canBuyDevCard =
        isPartner &&
        state.devCardDeck.length > 0 &&
        hasResources(player.resources, BUILD_COSTS.devCard);
      const canMaritimeTrade =
        isPartner &&
        TRADE_RESOURCES.some((r) => player.resources[r] >= portRates[r]) &&
        TRADE_RESOURCES.some((r) => state.bankResources[r] > 0);

      return {
        ...empty,
        portRates,
        mustAct: isPartner,
        canPlaceSettlement: legalSettlements.length > 0,
        legalSettlementVertexIds: legalSettlements,
        canPlaceRoad: legalRoads.length > 0,
        legalRoadEdgeIds: legalRoads,
        canUpgradeCity: legalCities.length > 0,
        legalCityVertexIds: legalCities,
        canBuyDevCard,
        canMaritimeTrade,
        playableDevCardIds,
        canPassPairedTurn: isPartner,
      };
    }

    default:
      return empty;
  }
}

/**
 * Single authoritative multi-actor helper shared by backend ai-step, rules engine,
 * and frontend bot auto-stepper across every game phase.
 */
export function getNextActingPlayerId(state: GameState): string | null {
  if (state.turnPhase === 'GAME_OVER' || state.turnPhase === 'MAP_PREVIEW') {
    return null;
  }
  switch (state.turnPhase) {
    case 'SETUP_R1_SETTLEMENT':
    case 'SETUP_R1_ROAD':
    case 'SETUP_R2_SETTLEMENT':
    case 'SETUP_R2_ROAD':
      return state.setupOrder[state.setupIndex] ?? state.currentActorPlayerId;
    case 'ROLL_7_DISCARD':
      return state.discardQueue[0] ?? state.activePlayerId;
    case 'SPECIAL_BUILDING_PHASE':
      return state.specialBuildQueue[0] ?? state.activePlayerId;
    case 'PAIRED_PLAYER_PHASE':
      return state.pairedPartnerId ?? state.activePlayerId;
    case 'MAIN_PHASE': {
      const offer = state.activeTradeOffer;
      if (offer && offer.status === 'open') {
        for (const tid of offer.targetPlayerIds) {
          if (offer.responses[tid] === 'pending') return tid;
        }
      }
      return state.activePlayerId;
    }
    case 'MOVE_ROBBER':
    case 'STEAL':
    case 'ROAD_BUILDING_FREE':
      return turnActorId(state);
    case 'PRE_ROLL':
    default:
      return state.activePlayerId;
  }
}

/**
 * Security/multiplayer & Human-vs-Bot privacy boundary.
 * Hides non-viewer players' exact resource hands and unplayed Dev Cards while
 * keeping card counts accurate for clean tabletop HUD rendering.
 */
export function sanitizeGameStateForPlayer(
  state: GameState,
  viewerId: string | null,
): GameState {
  const isGameOver = state.turnPhase === 'GAME_OVER';
  return {
    ...state,
    devCardDeck: [], // Never expose deck order to clients
    diceDeck: [], // Never expose upcoming dice deck order to clients
    players: state.players.map((p) => {
      const count = totalResources(p.resources);
      if (isGameOver || viewerId === null || p.id === viewerId) {
        return {
          ...p,
          cardCount: count,
          devCardCount: p.devCards.length,
          isHandHidden: false,
        };
      }
      return {
        ...p,
        resources: { ...EMPTY_RESOURCE_BAG },
        devCards: [], // Strip all opponent Dev Card identities (incl. VP cards)
        cardCount: count,
        devCardCount: p.devCards.length,
        isHandHidden: true,
        totalVictoryPoints: p.publicVictoryPoints,
      };
    }),
  };
}
