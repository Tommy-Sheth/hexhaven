/**
 * Pure deterministic Catan rules engine (Milestone 1 Robber + Complete Milestone 2 Rules).
 * ZERO DOM / React imports — every state transition is immutable:
 *   applyAction(state, action) -> { ok, state, events, error? }
 */

import { generateBalancedBoard } from './mapGen.ts';
import {
  PLAYER_COLORS,
  TRADE_RESOURCES,
  type ApplyActionResult,
  type BoardMode,
  type BoardState,
  type ClientAction,
  type DevCardInstance,
  type DevCardType,
  type DiceCard,
  type DiceMode,
  type GameEvent,
  type GameEventType,
  type GameState,
  type MapLayoutMode,
  type Player,
  type ResourceBag,
  type RobberValidationResult,
  type SeatConfig,
  type SixPlayerRuleVariant,
  type TargetVP,
  type TradeOffer,
  type TradeResourceType,
  type TradeResponseStatus,
} from './types.ts';
import {
  addResources,
  BUILD_COSTS,
  computePlayerVictoryPoints,
  EMPTY_RESOURCE_BAG,
  formatResourceBag,
  getLegalRoadEdgeIds,
  turnActorId,
  getNextActingPlayerId,
  getPlayerPortRates,
  getPlayerPortTypes,
  getLegalRobberHexIds,
  getStealCandidateIds,
  getTargetVP,
  hasResources,
  isValidNonNegativeBag,
  MAX_PIECES,
  resolveLargestArmy,
  resolveLongestRoad,
  satisfiesDistanceRule,
  subtractResources,
  totalResources,
  validateDomesticTradeBags,
} from './validator.ts';

export { EMPTY_RESOURCE_BAG };

/** Seeded FNV-1a + Mulberry32 deterministic integer RNG in [0, max) */
function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function nextRngInt(
  rngSeed: string,
  cursor: number,
  maxExclusive: number,
): { value: number; nextCursor: number } {
  let t = hashString(`${rngSeed}::${cursor}`);
  t = (t + 0x6d2b79f5) | 0;
  let u = Math.imul(t ^ (t >>> 15), 1 | t);
  u = (u + Math.imul(u ^ (u >>> 7), 61 | u)) ^ u;
  const norm = ((u ^ (u >>> 14)) >>> 0) / 4294967296;
  return {
    value: Math.floor(norm * maxExclusive),
    nextCursor: cursor + 1,
  };
}

function seededShuffle<T>(items: readonly T[], rngSeed: string): T[] {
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

export function createInitialBank(mode: BoardMode): ResourceBag {
  const perResource = mode === '4p' ? 19 : 24;
  return {
    wood: perResource,
    sheep: perResource,
    wheat: perResource,
    brick: perResource,
    ore: perResource,
  };
}

export function createInitialDevDeck(mode: BoardMode): DevCardType[] {
  const knights = mode === '4p' ? 14 : 20;
  const progress = mode === '4p' ? 2 : 3;
  const vp = 5;
  const deck: DevCardType[] = [];
  for (let i = 0; i < knights; i++) deck.push('knight');
  for (let i = 0; i < progress; i++) {
    deck.push('road-building', 'year-of-plenty', 'monopoly');
  }
  for (let i = 0; i < vp; i++) deck.push('victory-point');
  return deck;
}

export function createShuffledDevDeck(
  mode: BoardMode,
  seed: string,
): DevCardInstance[] {
  const types = seededShuffle(createInitialDevDeck(mode), `devdeck::${seed}`);
  return types.map((type, idx) => ({
    id: `dc_${idx + 1}`,
    type,
    boughtTurnNumber: -1,
  }));
}

/**
 * Generates and deterministically shuffles a balanced 36-card dice deck
 * containing every ordered (d1, d2) pair from (1,1) to (6,6).
 */
export function createShuffledDiceDeck(seed: string): DiceCard[] {
  const pairs: DiceCard[] = [];
  for (let d1 = 1; d1 <= 6; d1++) {
    for (let d2 = 1; d2 <= 6; d2++) {
      pairs.push([d1, d2]);
    }
  }
  return seededShuffle(pairs, `dicedeck::${seed}`);
}

/**
 * Pure rule validator for moving the Robber (Milestone 1 contract).
 */
export function canMoveRobber(
  state: Pick<BoardState, 'hexes' | 'robberHexId'>,
  targetHexId: string,
): RobberValidationResult {
  if (!targetHexId || typeof targetHexId !== 'string') {
    return { valid: false, reason: 'Target hex ID is required.' };
  }
  const targetExists = state.hexes.some((h) => h.id === targetHexId);
  if (!targetExists) {
    return {
      valid: false,
      reason: `Hex "${targetHexId}" does not exist on this board.`,
    };
  }
  if (state.robberHexId === targetHexId) {
    return {
      valid: false,
      reason: 'The Robber must move to a different hex.',
    };
  }
  return { valid: true };
}

export function applyMoveRobber(
  state: BoardState,
  targetHexId: string,
): { board: BoardState; validation: RobberValidationResult } {
  const validation = canMoveRobber(state, targetHexId);
  if (!validation.valid) {
    return { board: state, validation };
  }
  return {
    validation,
    board: {
      ...state,
      robberHexId: targetHexId,
    },
  };
}

export function wrapBoardInGameState(
  board: BoardState,
  sixPlayerRuleVariant: SixPlayerRuleVariant = 'special-build-phase',
): GameState {
  return {
    gameId: `game_${board.mode}_${board.seed}`,
    board,
    players: [],
    activePlayerId: null,
    currentActorPlayerId: null,
    turnNumber: 0,
    turnPhase: 'MAP_PREVIEW',
    robberReturnPhase: 'MAIN_PHASE',
    hasRolledThisTurn: false,
    setupOrder: [],
    setupIndex: 0,
    lastPlacedSetupVertexId: null,
    discardQueue: [],
    stealCandidateIds: [],
    specialBuildQueue: [],
    roadBuildingRemaining: 0,
    activeTradeOffer: null,
    bankResources: createInitialBank(board.mode),
    devCardDeck: createShuffledDevDeck(board.mode, board.seed),
    longestRoadHolder: null,
    longestRoadLength: 0,
    largestArmyHolder: null,
    largestArmySize: 0,
    sixPlayerRuleVariant,
    mapLayoutMode: board.layoutMode ?? 'pro-balanced',
    friendlyRobber: false,
    diceMode: 'pure-2d6',
    diceDeck: [],
    targetVP: 10,
    pairedPartnerId: null,
    isPairedTurn: false,
    lastDiceRoll: null,
    rngSeed: board.seed,
    rngCursor: 0,
    winnerId: null,
    botTradeProposalsThisTurn: 0,
    botActionsThisTurn: 0,
    rejectedTradeSignatures: [],
    lastBotSummary: null,
    moveReviewLog: [],
    eventLog: [],
    createdAtIso: new Date().toISOString(),
  };
}

export function tradeSignature(
  fromPlayerId: string,
  give: ResourceBag,
  receive: ResourceBag,
): string {
  const g = TRADE_RESOURCES.map((r) => `${r}:${give[r]}`).join(',');
  const rec = TRADE_RESOURCES.map((r) => `${r}:${receive[r]}`).join(',');
  return `${fromPlayerId}|${g}|${rec}`;
}

function makeEvent(
  state: GameState,
  seqOffset: number,
  type: GameEventType,
  actorPlayerId: string | null,
  message: string,
): GameEvent {
  return {
    id: `ev_${state.eventLog.length + seqOffset + 1}`,
    type,
    turnNumber: state.turnNumber,
    actorPlayerId,
    message,
    timestampIso: new Date().toISOString(),
  };
}

function fail(state: GameState, error: string): ApplyActionResult {
  return { ok: false, state, events: [], error };
}

function getPlayerById(state: GameState, playerId: string): Player | undefined {
  return state.players.find((p) => p.id === playerId);
}

function updatePlayer(
  players: readonly Player[],
  playerId: string,
  updater: (p: Player) => Player,
): Player[] {
  return players.map((p) => (p.id === playerId ? updater(p) : p));
}

function syncAwardsAndScores(
  state: GameState,
  events: GameEvent[],
  checkWinForPlayerId: string | null,
): GameState {
  // 1. Recompute Longest Road (exact DFS w/ opponent splitting)
  const lr = resolveLongestRoad(
    state.board,
    state.players,
    state.longestRoadHolder,
  );
  let players = state.players.map((p) => ({
    ...p,
    longestRoadLength: lr.lengthsByPlayer[p.id] ?? 0,
    hasPortTypes: getPlayerPortTypes(state.board, p.id),
  }));

  if (lr.holder !== state.longestRoadHolder) {
    const newHolder = lr.holder ? players.find((p) => p.id === lr.holder) : null;
    events.push(
      makeEvent(
        state,
        events.length,
        'LONGEST_ROAD_CHANGED',
        lr.holder,
        newHolder
          ? `${newHolder.name} claimed Longest Road (${lr.length} segments, +2 VP).`
          : 'Longest Road is now unclaimed.',
      ),
    );
  }

  // 2. Recompute Largest Army
  const la = resolveLargestArmy(players, state.largestArmyHolder);
  if (la.holder !== state.largestArmyHolder) {
    const newHolder = la.holder ? players.find((p) => p.id === la.holder) : null;
    events.push(
      makeEvent(
        state,
        events.length,
        'LARGEST_ARMY_CHANGED',
        la.holder,
        newHolder
          ? `${newHolder.name} claimed Largest Army (${la.size} Knights, +2 VP).`
          : 'Largest Army is now unclaimed.',
      ),
    );
  }

  // 3. Recompute public & total VPs for every player
  players = players.map((p) => {
    const vp = computePlayerVictoryPoints(state.board, p, lr.holder, la.holder);
    return {
      ...p,
      publicVictoryPoints: vp.publicVP,
      totalVictoryPoints: vp.totalVP,
    };
  });

  let next: GameState = {
    ...state,
    players,
    longestRoadHolder: lr.holder,
    longestRoadLength: lr.length,
    largestArmyHolder: la.holder,
    largestArmySize: la.size,
  };

  // 4. Victory check strictly for the designated player on their regular turn
  const targetVP = getTargetVP(next);
  if (checkWinForPlayerId) {
    const candidate = next.players.find((p) => p.id === checkWinForPlayerId);
    if (candidate && candidate.totalVictoryPoints >= targetVP) {
      events.push(
        makeEvent(
          next,
          events.length,
          'GAME_OVER',
          candidate.id,
          `${candidate.name} won Hexhaven with ${candidate.totalVictoryPoints} Victory Points!`,
        ),
      );
      next = {
        ...next,
        turnPhase: 'GAME_OVER',
        winnerId: candidate.id,
        currentActorPlayerId: null,
        activeTradeOffer: null,
      };
    }
  }

  return {
    ...next,
    eventLog: [...state.eventLog, ...events],
  };
}

function advanceToNextRegularTurn(
  state: GameState,
  events: GameEvent[],
): GameState {
  const curIdx = state.players.findIndex((p) => p.id === state.activePlayerId);
  const nextIdx = (curIdx + 1) % state.players.length;
  const nextPlayer = state.players[nextIdx];

  const resetPlayers = state.players.map((p) => ({
    ...p,
    devCardPlayedThisTurn: false,
  }));

  let next: GameState = {
    ...state,
    players: resetPlayers,
    activePlayerId: nextPlayer.id,
    currentActorPlayerId: nextPlayer.id,
    turnNumber: state.turnNumber + 1,
    turnPhase: 'PRE_ROLL',
    robberReturnPhase: 'MAIN_PHASE',
    hasRolledThisTurn: false,
    specialBuildQueue: [],
    pairedPartnerId: null,
    isPairedTurn: false,
    discardQueue: [],
    stealCandidateIds: [],
    roadBuildingRemaining: 0,
    activeTradeOffer: null,
    botTradeProposalsThisTurn: 0,
    botActionsThisTurn: 0,
    rejectedTradeSignatures: [],
  };

  // Official 5–6P (and general) rule: if a player starts their own regular turn
  // with >= targetVP (e.g., reached during SBP or Paired Turn), they win immediately!
  const targetVP = getTargetVP(next);
  if (nextPlayer.totalVictoryPoints >= targetVP) {
    const winEv = makeEvent(
      next,
      events.length,
      'GAME_OVER',
      nextPlayer.id,
      `${nextPlayer.name} reached ${nextPlayer.totalVictoryPoints} Victory Points and wins at the start of their turn!`,
    );
    events.push(winEv);
    next = {
      ...next,
      turnPhase: 'GAME_OVER',
      winnerId: nextPlayer.id,
      currentActorPlayerId: null,
    };
  }

  return next;
}

function nextPendingTradeActor(
  offer: TradeOffer,
  activePlayerId: string,
): string {
  for (const tid of offer.targetPlayerIds) {
    if (offer.responses[tid] === 'pending') return tid;
  }
  return activePlayerId;
}

export interface CreateGameOptions {
  readonly mode?: BoardMode;
  readonly playerCount: number;
  readonly seed?: string;
  readonly playerNames?: readonly string[];
  readonly seats?: readonly SeatConfig[];
  readonly sixPlayerRuleVariant?: SixPlayerRuleVariant;
  readonly mapLayoutMode?: MapLayoutMode;
  readonly friendlyRobber?: boolean;
  readonly diceMode?: DiceMode;
  readonly targetVP?: TargetVP;
  readonly gameId?: string;
}

export function createGameSession(options: CreateGameOptions): GameState {
  const count = Math.floor(options.seats?.length || options.playerCount);
  if (!Number.isFinite(count) || count < 3 || count > 6) {
    throw new Error('Player count must be between 3 and 6.');
  }
  const mode: BoardMode =
    options.mode ?? (count >= 5 ? '6p' : '4p');
  if (mode === '4p' && count > 4) {
    throw new Error('Standard 4P map supports 3 to 4 players. Switch to Extension (5–6P) map.');
  }
  if (mode === '6p' && count < 5) {
    throw new Error('Extension 5–6P map requires 5 or 6 players.');
  }

  const mapLayoutMode: MapLayoutMode = options.mapLayoutMode ?? 'pro-balanced';
  const board = generateBalancedBoard(mode, options.seed, mapLayoutMode);
  const gameId =
    options.gameId ??
    `match_${mode}_${Date.now().toString(36)}_${board.seed.slice(-4)}`;

  const defaultNames = ['Capt. Elena', 'Nikos', 'Thalia', 'Damon', 'Lyra', 'Orpheus'];
  const botTierNames: Record<number, string> = {
    1: 'Novice',
    2: 'Settler',
    3: 'Merchant',
    4: 'Tactician',
    5: 'Grandmaster',
  };
  const players: Player[] = Array.from({ length: count }, (_, idx) => {
    const seat = options.seats?.[idx];
    const isBot = seat?.type === 'bot';
    const botLevel = isBot ? (seat?.botLevel ?? 2) : undefined;
    const rawName = (seat?.name ?? options.playerNames?.[idx])?.trim();
    const fallbackName = isBot && botLevel
      ? `${botTierNames[botLevel]} Bot`
      : defaultNames[idx];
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
      pendingDiscardCount: 0,
    };
  });

  const forward = players.map((p) => p.id);
  const setupOrder = [...forward, ...[...forward].reverse()];
  const rngSeed = `${board.seed}::${gameId}`;

  const diceMode: DiceMode = options.diceMode ?? 'pure-2d6';
  const targetVP: TargetVP =
    options.targetVP === 8 || options.targetVP === 10 || options.targetVP === 12
      ? options.targetVP
      : 10;

  const baseState: GameState = {
    gameId,
    board,
    players,
    activePlayerId: players[0].id,
    currentActorPlayerId: players[0].id,
    turnNumber: 0,
    turnPhase: 'SETUP_R1_SETTLEMENT',
    robberReturnPhase: 'MAIN_PHASE',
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
    sixPlayerRuleVariant: options.sixPlayerRuleVariant ?? 'special-build-phase',
    mapLayoutMode,
    friendlyRobber: Boolean(options.friendlyRobber),
    diceMode,
    diceDeck: diceMode === 'balanced-deck' ? createShuffledDiceDeck(rngSeed) : [],
    targetVP,
    pairedPartnerId: null,
    isPairedTurn: false,
    lastDiceRoll: null,
    rngSeed,
    rngCursor: 0,
    winnerId: null,
    botTradeProposalsThisTurn: 0,
    botActionsThisTurn: 0,
    rejectedTradeSignatures: [],
    lastBotSummary: null,
    moveReviewLog: [],
    eventLog: [],
    createdAtIso: new Date().toISOString(),
  };

  const startEv = makeEvent(
    baseState,
    0,
    'GAME_STARTED',
    players[0].id,
    `Match started (${count} players on ${mode === '4p' ? 'Classic 3–4P' : 'Extension 5–6P'} map, seed ${board.seed}). ${players[0].name} places Settlement 1.`,
  );

  return {
    ...baseState,
    eventLog: [startEv],
  };
}

/**
 * Pure deterministic state machine transition.
 * Never mutates the input state.
 */
export function applyAction(
  state: GameState,
  action: ClientAction,
): ApplyActionResult {
  if (state.turnPhase === 'GAME_OVER') {
    return fail(state, 'This game is already over.');
  }
  if (state.turnPhase === 'MAP_PREVIEW') {
    return fail(state, 'Start a match before issuing gameplay actions.');
  }

  const actor = getPlayerById(state, action.playerId);
  if (!actor) {
    return fail(state, `Unknown player "${action.playerId}".`);
  }

  switch (action.type) {
    case 'PLACE_SETTLEMENT': {
      const isSetup =
        state.turnPhase === 'SETUP_R1_SETTLEMENT' ||
        state.turnPhase === 'SETUP_R2_SETTLEMENT';
      const isMain = state.turnPhase === 'MAIN_PHASE';
      const isSbp = state.turnPhase === 'SPECIAL_BUILDING_PHASE';
      const isPaired = state.turnPhase === 'PAIRED_PLAYER_PHASE';

      if (!isSetup && !isMain && !isSbp && !isPaired) {
        return fail(state, `Cannot place a settlement during ${state.turnPhase}.`);
      }
      if (isSetup && state.currentActorPlayerId !== actor.id) {
        return fail(state, 'It is not your turn to place a setup settlement.');
      }
      if (isMain && state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can build settlements.');
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, 'It is not your turn in the Special Building Phase.');
      }
      if (isPaired && state.pairedPartnerId !== actor.id) {
        return fail(state, 'It is not your turn as Paired Partner.');
      }
      if (actor.remainingPieces.settlements <= 0) {
        return fail(state, 'You have no Settlement pieces remaining (max 5).');
      }
      if (!isSetup && !hasResources(actor.resources, BUILD_COSTS.settlement)) {
        return fail(state, 'Need 1 Wood, 1 Brick, 1 Sheep, and 1 Wheat to build a Settlement.');
      }

      const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));
      const targetVertex = vertexById.get(action.vertexId);
      if (!targetVertex) {
        return fail(state, `Vertex "${action.vertexId}" does not exist.`);
      }
      if (!satisfiesDistanceRule(vertexById, action.vertexId)) {
        return fail(
          state,
          'Illegal placement: violates the Distance Rule (must be empty with no adjacent settlements or cities).',
        );
      }

      if (!isSetup) {
        const edgeById = new Map(state.board.edges.map((e) => [e.id, e]));
        const connected = targetVertex.edgeIds.some((eid) => {
          const e = edgeById.get(eid);
          return e?.hasRoad && e.ownerId === actor.id;
        });
        if (!connected) {
          return fail(state, 'Settlement must connect to one of your roads.');
        }
      }

      const newVertices = state.board.vertices.map((v) =>
        v.id === action.vertexId
          ? { ...v, ownerId: actor.id, building: 'settlement' as const }
          : v,
      );
      let newBank = state.bankResources;
      let newResources = actor.resources;
      const events: GameEvent[] = [];

      if (!isSetup) {
        newResources = subtractResources(newResources, BUILD_COSTS.settlement);
        newBank = addResources(newBank, BUILD_COSTS.settlement);
        events.push(
          makeEvent(
            state,
            events.length,
            'SETTLEMENT_BUILT',
            actor.id,
            `${actor.name} built a Settlement at ${action.vertexId}.`,
          ),
        );
      } else {
        const roundLabel = state.turnPhase === 'SETUP_R1_SETTLEMENT' ? '1' : '2';
        events.push(
          makeEvent(
            state,
            events.length,
            'SETUP_SETTLEMENT_PLACED',
            actor.id,
            `${actor.name} placed Setup Settlement ${roundLabel} at ${action.vertexId}.`,
          ),
        );
      }

      // Round 2 starting resource payout from adjacent non-desert hexes
      if (state.turnPhase === 'SETUP_R2_SETTLEMENT') {
        const granted: Record<TradeResourceType, number> = {
          wood: 0,
          brick: 0,
          sheep: 0,
          wheat: 0,
          ore: 0,
        };
        const hexById = new Map(state.board.hexes.map((h) => [h.id, h]));
        for (const hid of targetVertex.adjacentHexIds) {
          const hex = hexById.get(hid);
          if (!hex || hex.resource === 'desert') continue;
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
            'STARTING_RESOURCES',
            actor.id,
            `${actor.name} received starting resources: ${formatResourceBag(granted)}.`,
          ),
        );
      }

      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        remainingPieces: {
          ...p.remainingPieces,
          settlements: p.remainingPieces.settlements - 1,
        },
      }));

      const nextPhase =
        state.turnPhase === 'SETUP_R1_SETTLEMENT'
          ? 'SETUP_R1_ROAD'
          : state.turnPhase === 'SETUP_R2_SETTLEMENT'
            ? 'SETUP_R2_ROAD'
            : state.turnPhase;

      const updated: GameState = {
        ...state,
        board: { ...state.board, vertices: newVertices },
        players: newPlayers,
        bankResources: newBank,
        turnPhase: nextPhase,
        lastPlacedSetupVertexId: isSetup ? action.vertexId : state.lastPlacedSetupVertexId,
      };

      // Check 10 VP win ONLY during regular turn MAIN_PHASE (not Setup, not SBP)
      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain || isPaired ? actor.id : null,
      );
      return { ok: true, state: finalState, events };
    }

    case 'PLACE_ROAD': {
      const isSetup =
        state.turnPhase === 'SETUP_R1_ROAD' ||
        state.turnPhase === 'SETUP_R2_ROAD';
      const isFree = state.turnPhase === 'ROAD_BUILDING_FREE';
      const isMain = state.turnPhase === 'MAIN_PHASE';
      const isSbp = state.turnPhase === 'SPECIAL_BUILDING_PHASE';
      const isPaired = state.turnPhase === 'PAIRED_PLAYER_PHASE';

      if (!isSetup && !isFree && !isMain && !isSbp && !isPaired) {
        return fail(state, `Cannot place a road during ${state.turnPhase}.`);
      }
      if (isSetup && state.currentActorPlayerId !== actor.id) {
        return fail(state, 'It is not your turn to place a setup road.');
      }
      if ((isMain && state.activePlayerId !== actor.id) || (isFree && turnActorId(state) !== actor.id)) {
        return fail(state, 'Only the active player can build roads.');
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, 'It is not your turn in the Special Building Phase.');
      }
      if (isPaired && state.pairedPartnerId !== actor.id) {
        return fail(state, 'It is not your turn as Paired Partner.');
      }
      if (actor.remainingPieces.roads <= 0) {
        return fail(state, 'You have no Road pieces remaining (max 15).');
      }
      if (isFree && state.roadBuildingRemaining <= 0) {
        return fail(state, 'No free Road Building roads remain.');
      }
      if ((isMain || isSbp || isPaired) && !hasResources(actor.resources, BUILD_COSTS.road)) {
        return fail(state, 'Need 1 Wood and 1 Brick to build a Road.');
      }

      const anchor = isSetup ? state.lastPlacedSetupVertexId : null;
      const legalEdges = getLegalRoadEdgeIds(state.board, actor.id, anchor);
      if (!legalEdges.includes(action.edgeId)) {
        if (isSetup) {
          return fail(
            state,
            `Setup road must connect directly to your just-placed settlement (${anchor}).`,
          );
        }
        return fail(state, 'Road must be placed on an empty edge connected to your network.');
      }

      const newEdges = state.board.edges.map((e) =>
        e.id === action.edgeId ? { ...e, ownerId: actor.id, hasRoad: true } : e,
      );
      let newBank = state.bankResources;
      let newResources = actor.resources;
      if (isMain || isSbp || isPaired) {
        newResources = subtractResources(newResources, BUILD_COSTS.road);
        newBank = addResources(newBank, BUILD_COSTS.road);
      }

      const events: GameEvent[] = [];
      events.push(
        makeEvent(
          state,
          events.length,
          isSetup ? 'SETUP_ROAD_PLACED' : 'ROAD_BUILT',
          actor.id,
          isFree
            ? `${actor.name} placed a free Road Building road on ${action.edgeId}.`
            : `${actor.name} placed a Road on ${action.edgeId}.`,
        ),
      );

      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        remainingPieces: {
          ...p.remainingPieces,
          roads: p.remainingPieces.roads - 1,
        },
      }));

      const nextBoard = { ...state.board, edges: newEdges };
      let updated: GameState = {
        ...state,
        board: nextBoard,
        players: newPlayers,
        bankResources: newBank,
      };

      if (isSetup) {
        const nextIdx = state.setupIndex + 1;
        if (nextIdx >= state.setupOrder.length) {
          // Setup complete -> begin Turn 1 PRE_ROLL with player 1
          const firstPlayer = state.players[0];
          updated = {
            ...updated,
            setupIndex: nextIdx,
            lastPlacedSetupVertexId: null,
            activePlayerId: firstPlayer.id,
            currentActorPlayerId: firstPlayer.id,
            turnNumber: 1,
            turnPhase: 'PRE_ROLL',
            robberReturnPhase: 'MAIN_PHASE',
            hasRolledThisTurn: false,
          };
          events.push(
            makeEvent(
              updated,
              events.length,
              'TURN_ENDED',
              firstPlayer.id,
              `Setup complete! Turn 1 begins — ${firstPlayer.name} may roll 2d6 or play a Knight.`,
            ),
          );
        } else {
          const nextPlayerId = state.setupOrder[nextIdx];
          const nextPhase =
            nextIdx < state.players.length
              ? 'SETUP_R1_SETTLEMENT'
              : 'SETUP_R2_SETTLEMENT';
          updated = {
            ...updated,
            setupIndex: nextIdx,
            lastPlacedSetupVertexId: null,
            activePlayerId: nextPlayerId,
            currentActorPlayerId: nextPlayerId,
            turnPhase: nextPhase,
          };
        }
      } else if (isFree) {
        const remainingFree = state.roadBuildingRemaining - 1;
        const updatedActor = newPlayers.find((p) => p.id === actor.id)!;
        const furtherLegalEdges = getLegalRoadEdgeIds(nextBoard, actor.id);
        // Zero soft-lock exit: finish free road phase when 0 free remain, 0 pieces left, or 0 legal edges
        if (
          remainingFree <= 0 ||
          updatedActor.remainingPieces.roads <= 0 ||
          furtherLegalEdges.length === 0
        ) {
          updated = {
            ...updated,
            roadBuildingRemaining: 0,
            turnPhase: state.robberReturnPhase,
          };
        } else {
          updated = {
            ...updated,
            roadBuildingRemaining: remainingFree,
            turnPhase: 'ROAD_BUILDING_FREE',
          };
        }
      }

      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain || isFree || isPaired ? actor.id : null,
      );
      return { ok: true, state: finalState, events };
    }

    case 'UPGRADE_CITY': {
      const isMain = state.turnPhase === 'MAIN_PHASE';
      const isSbp = state.turnPhase === 'SPECIAL_BUILDING_PHASE';
      const isPaired = state.turnPhase === 'PAIRED_PLAYER_PHASE';
      if (!isMain && !isSbp && !isPaired) {
        return fail(state, `Cannot upgrade a city during ${state.turnPhase}.`);
      }
      if (isMain && state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can upgrade cities.');
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, 'It is not your turn in the Special Building Phase.');
      }
      if (isPaired && state.pairedPartnerId !== actor.id) {
        return fail(state, 'It is not your turn as Paired Partner.');
      }
      if (actor.remainingPieces.cities <= 0) {
        return fail(state, 'You have no City pieces remaining (max 4).');
      }
      if (!hasResources(actor.resources, BUILD_COSTS.city)) {
        return fail(state, 'Need 2 Wheat and 3 Ore to upgrade to a City.');
      }

      const vertex = state.board.vertices.find((v) => v.id === action.vertexId);
      if (!vertex || vertex.ownerId !== actor.id || vertex.building !== 'settlement') {
        return fail(state, 'You must select one of your existing Settlements to upgrade.');
      }

      const newVertices = state.board.vertices.map((v) =>
        v.id === action.vertexId ? { ...v, building: 'city' as const } : v,
      );
      const newResources = subtractResources(actor.resources, BUILD_COSTS.city);
      const newBank = addResources(state.bankResources, BUILD_COSTS.city);

      // Safeguard #4: decrement cities by 1 AND return 1 settlement to supply (max 5)
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        remainingPieces: {
          ...p.remainingPieces,
          cities: p.remainingPieces.cities - 1,
          settlements: Math.min(MAX_PIECES.settlements, p.remainingPieces.settlements + 1),
        },
      }));

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'CITY_UPGRADED',
          actor.id,
          `${actor.name} upgraded Settlement ${action.vertexId} to a City (1 Settlement returned to supply).`,
        ),
      ];

      const updated: GameState = {
        ...state,
        board: { ...state.board, vertices: newVertices },
        players: newPlayers,
        bankResources: newBank,
      };

      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain || isPaired ? actor.id : null,
      );
      return { ok: true, state: finalState, events };
    }

    case 'ROLL_DICE': {
      if (state.turnPhase !== 'PRE_ROLL') {
        return fail(state, `Cannot roll dice during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can roll the dice.');
      }

      let d1: number;
      let d2: number;
      let nextCursor = state.rngCursor;
      let nextDiceDeck = state.diceDeck;
      const events: GameEvent[] = [];

      if (state.diceMode === 'balanced-deck') {
        if (nextDiceDeck.length <= 5) {
          nextDiceDeck = createShuffledDiceDeck(`${state.rngSeed}::reshuffle::${nextCursor}`);
          nextCursor += 1;
          if (state.diceDeck.length > 0) {
            events.push(
              makeEvent(
                state,
                events.length,
                'DICE_DECK_RESHUFFLED',
                actor.id,
                'Balanced 36-card Dice Deck reshuffled (<= 5 cards remained).',
              ),
            );
          }
        }
        const [drawnCard, ...remainingDeck] = nextDiceDeck;
        d1 = drawnCard[0];
        d2 = drawnCard[1];
        nextDiceDeck = remainingDeck;
        nextCursor += 1;
      } else {
        const r1 = nextRngInt(state.rngSeed, state.rngCursor, 6);
        const r2 = nextRngInt(state.rngSeed, r1.nextCursor, 6);
        d1 = r1.value + 1;
        d2 = r2.value + 1;
        nextCursor = r2.nextCursor;
      }

      const sum = d1 + d2;
      events.push(
        makeEvent(
          state,
          events.length,
          'DICE_ROLLED',
          actor.id,
          `${actor.name} rolled ${d1} + ${d2} = ${sum}${state.diceMode === 'balanced-deck' ? ` (${nextDiceDeck.length} deck left)` : ''}.`,
        ),
      );

      if (sum === 7) {
        // Order discarding players clockwise starting from active player
        const startIdx = state.players.findIndex((p) => p.id === actor.id);
        const discardQueue: string[] = [];
        const newPlayers = state.players.map((p) => ({ ...p, pendingDiscardCount: 0 }));

        for (let offset = 0; offset < state.players.length; offset++) {
          const idx = (startIdx + offset) % state.players.length;
          const p = newPlayers[idx];
          const count = totalResources(p.resources);
          if (count > 7) {
            const toDiscard = Math.floor(count / 2);
            newPlayers[idx] = { ...p, pendingDiscardCount: toDiscard };
            discardQueue.push(p.id);
            events.push(
              makeEvent(
                state,
                events.length,
                'DISCARD_REQUIRED',
                p.id,
                `${p.name} holds ${count} cards and must discard ${toDiscard}.`,
              ),
            );
          }
        }

        const nextPhase = discardQueue.length > 0 ? 'ROLL_7_DISCARD' : 'MOVE_ROBBER';
        const nextActor = discardQueue.length > 0 ? discardQueue[0] : actor.id;

        const nextState: GameState = {
          ...state,
          players: newPlayers,
          lastDiceRoll: [d1, d2],
          diceDeck: nextDiceDeck,
          rngCursor: nextCursor,
          hasRolledThisTurn: true,
          robberReturnPhase: 'MAIN_PHASE',
          discardQueue,
          turnPhase: nextPhase,
          currentActorPlayerId: nextActor,
          eventLog: [...state.eventLog, ...events],
        };
        return { ok: true, state: nextState, events };
      }

      // Produce resources on matching non-robber hexes with official bank-shortage rule
      const demandByRes: Record<TradeResourceType, Record<string, number>> = {
        wood: {},
        brick: {},
        sheep: {},
        wheat: {},
        ore: {},
      };
      const vertexById = new Map(state.board.vertices.map((v) => [v.id, v]));

      for (const hex of state.board.hexes) {
        if (hex.numberToken !== sum || hex.resource === 'desert') continue;
        if (hex.id === state.board.robberHexId) continue;

        for (const vid of hex.vertexIds) {
          const v = vertexById.get(vid);
          if (!v || !v.ownerId || v.building === 'none') continue;
          const amount = v.building === 'city' ? 2 : 1;
          demandByRes[hex.resource][v.ownerId] =
            (demandByRes[hex.resource][v.ownerId] ?? 0) + amount;
        }
      }

      let newBank = { ...state.bankResources };
      const gainedByPlayer = new Map<string, Record<TradeResourceType, number>>();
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
            gainedByPlayer.get(pid)![res] += amt;
          }
          newBank[res] = available - totalDemand;
        } else if (claims.length === 1) {
          // Single claimant receives whatever remains in the bank
          const [pid] = claims[0];
          if (available > 0) {
            gainedByPlayer.get(pid)![res] += available;
            newBank[res] = 0;
          }
          events.push(
            makeEvent(
              state,
              events.length,
              'BANK_SHORTAGE',
              pid,
              `Bank shortage on ${res}: single claimant received the remaining ${available}.`,
            ),
          );
        } else {
          // Multiple claimants exceed remaining bank -> nobody receives this resource
          events.push(
            makeEvent(
              state,
              events.length,
              'BANK_SHORTAGE',
              null,
              `Bank shortage on ${res} (${totalDemand} demanded, ${available} left): nobody received ${res}.`,
            ),
          );
        }
      }

      const newPlayers = state.players.map((p) => {
        const g = gainedByPlayer.get(p.id)!;
        if (totalResources(g) > 0) {
          events.push(
            makeEvent(
              state,
              events.length,
              'RESOURCES_PRODUCED',
              p.id,
              `${p.name} collected ${formatResourceBag(g)}.`,
            ),
          );
          return { ...p, resources: addResources(p.resources, g) };
        }
        return p;
      });

      const nextState: GameState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        lastDiceRoll: [d1, d2],
        diceDeck: nextDiceDeck,
        rngCursor: nextCursor,
        hasRolledThisTurn: true,
        robberReturnPhase: 'MAIN_PHASE',
        turnPhase: 'MAIN_PHASE',
        currentActorPlayerId: actor.id,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'DISCARD_RESOURCES': {
      if (state.turnPhase !== 'ROLL_7_DISCARD') {
        return fail(state, `Cannot discard cards during ${state.turnPhase}.`);
      }
      if (state.discardQueue[0] !== actor.id) {
        return fail(state, 'It is not your turn to discard.');
      }
      if (!isValidNonNegativeBag(action.resources)) {
        return fail(state, 'Discard amounts must be non-negative integers.');
      }
      const discardTotal = totalResources(action.resources);
      if (discardTotal !== actor.pendingDiscardCount) {
        return fail(
          state,
          `Must discard strictly ${actor.pendingDiscardCount} cards (got ${discardTotal}).`,
        );
      }
      if (!hasResources(actor.resources, action.resources)) {
        return fail(state, 'You cannot discard cards you do not hold.');
      }

      const remainingQueue = state.discardQueue.slice(1);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: subtractResources(p.resources, action.resources),
        pendingDiscardCount: 0,
      }));
      const newBank = addResources(state.bankResources, action.resources);

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'RESOURCES_DISCARDED',
          actor.id,
          `${actor.name} discarded ${discardTotal} cards (${formatResourceBag(action.resources)}).`,
        ),
      ];

      const nextPhase = remainingQueue.length > 0 ? 'ROLL_7_DISCARD' : 'MOVE_ROBBER';
      const nextActor =
        remainingQueue.length > 0 ? remainingQueue[0] : state.activePlayerId;

      const nextState: GameState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        discardQueue: remainingQueue,
        turnPhase: nextPhase,
        currentActorPlayerId: nextActor,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'MOVE_ROBBER': {
      if (state.turnPhase !== 'MOVE_ROBBER') {
        return fail(state, `Cannot move the Robber during ${state.turnPhase}.`);
      }
      if (turnActorId(state) !== actor.id) {
        return fail(state, 'Only the player taking their turn can move the Robber.');
      }
      const check = canMoveRobber(state.board, action.targetHexId);
      if (!check.valid) {
        return fail(state, check.reason ?? 'Invalid Robber target hex.');
      }
      if (state.friendlyRobber) {
        const legalIds = getLegalRobberHexIds(state);
        if (!legalIds.includes(action.targetHexId)) {
          return fail(
            state,
            'Friendly Robber is active: cannot block players with 2 or fewer public VP when another hex or Desert is open.',
          );
        }
      }

      const nextBoard = { ...state.board, robberHexId: action.targetHexId };
      const candidates = getStealCandidateIds(
        nextBoard,
        state.players,
        actor.id,
        action.targetHexId,
      );

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'ROBBER_MOVED',
          actor.id,
          `${actor.name} moved the Robber to ${action.targetHexId}.`,
        ),
      ];

      // Safeguard #2: Zero-victim STEAL skip immediately returns to robberReturnPhase
      if (candidates.length === 0) {
        events.push(
          makeEvent(
            state,
            events.length,
            'STEAL_SKIPPED',
            actor.id,
            `No adjacent opponent holds resources on ${action.targetHexId}; skipping steal.`,
          ),
        );
        const nextState: GameState = {
          ...state,
          board: nextBoard,
          stealCandidateIds: [],
          turnPhase: state.robberReturnPhase,
          currentActorPlayerId: actor.id,
          eventLog: [...state.eventLog, ...events],
        };
        return { ok: true, state: nextState, events };
      }

      const nextState: GameState = {
        ...state,
        board: nextBoard,
        stealCandidateIds: candidates,
        turnPhase: 'STEAL',
        currentActorPlayerId: actor.id,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'STEAL_RESOURCE': {
      if (state.turnPhase !== 'STEAL') {
        return fail(state, `Cannot steal a resource during ${state.turnPhase}.`);
      }
      if (turnActorId(state) !== actor.id) {
        return fail(state, 'Only the player taking their turn can steal a resource.');
      }
      if (!state.stealCandidateIds.includes(action.victimPlayerId)) {
        return fail(state, 'Selected player is not an eligible steal target on the Robber hex.');
      }
      const victim = getPlayerById(state, action.victimPlayerId);
      if (!victim || totalResources(victim.resources) === 0) {
        return fail(state, 'Victim has no resource cards to steal.');
      }

      // Build weighted list of victim's cards for fair random steal
      const pool: TradeResourceType[] = [];
      for (const r of TRADE_RESOURCES) {
        for (let i = 0; i < victim.resources[r]; i++) pool.push(r);
      }
      const pick = nextRngInt(state.rngSeed, state.rngCursor, pool.length);
      const stolen = pool[pick.value];

      const delta: ResourceBag = { ...EMPTY_RESOURCE_BAG, [stolen]: 1 };
      let newPlayers = updatePlayer(state.players, victim.id, (p) => ({
        ...p,
        resources: subtractResources(p.resources, delta),
      }));
      newPlayers = updatePlayer(newPlayers, actor.id, (p) => ({
        ...p,
        resources: addResources(p.resources, delta),
      }));

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'RESOURCE_STOLEN',
          actor.id,
          `${actor.name} stole 1 random resource from ${victim.name}.`,
        ),
      ];

      // Safeguard #1: Return cleanly to PRE_ROLL or MAIN_PHASE
      const nextState: GameState = {
        ...state,
        players: newPlayers,
        rngCursor: pick.nextCursor,
        stealCandidateIds: [],
        turnPhase: state.robberReturnPhase,
        currentActorPlayerId: actor.id,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'BUY_DEV_CARD': {
      const isMain = state.turnPhase === 'MAIN_PHASE';
      const isSbp = state.turnPhase === 'SPECIAL_BUILDING_PHASE';
      const isPaired = state.turnPhase === 'PAIRED_PLAYER_PHASE';
      if (!isMain && !isSbp && !isPaired) {
        return fail(state, `Cannot buy a Development Card during ${state.turnPhase}.`);
      }
      if (isMain && state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can buy Development Cards.');
      }
      if (isSbp && state.specialBuildQueue[0] !== actor.id) {
        return fail(state, 'It is not your turn in the Special Building Phase.');
      }
      if (isPaired && state.pairedPartnerId !== actor.id) {
        return fail(state, 'It is not your turn as Paired Partner.');
      }
      if (state.devCardDeck.length === 0) {
        return fail(state, 'The Development Card deck is empty.');
      }
      if (!hasResources(actor.resources, BUILD_COSTS.devCard)) {
        return fail(state, 'Need 1 Sheep, 1 Wheat, and 1 Ore to buy a Development Card.');
      }

      const [drawn, ...restDeck] = state.devCardDeck;
      const stampedCard: DevCardInstance = {
        ...drawn,
        boughtTurnNumber: state.turnNumber,
      };
      const newResources = subtractResources(actor.resources, BUILD_COSTS.devCard);
      const newBank = addResources(state.bankResources, BUILD_COSTS.devCard);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: newResources,
        devCards: [...p.devCards, stampedCard],
      }));

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'DEV_CARD_BOUGHT',
          actor.id,
          `${actor.name} bought a Development Card (${restDeck.length} left in deck).`,
        ),
      ];

      const updated: GameState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        devCardDeck: restDeck,
      };
      const finalState = syncAwardsAndScores(
        updated,
        events,
        isMain || isPaired ? actor.id : null,
      );
      return { ok: true, state: finalState, events };
    }

    case 'PLAY_KNIGHT': {
      const phase = state.turnPhase;
      if (phase !== 'PRE_ROLL' && phase !== 'MAIN_PHASE' && phase !== 'PAIRED_PLAYER_PHASE') {
        return fail(state, `Cannot play a Knight during ${state.turnPhase}.`);
      }
      if (turnActorId(state) !== actor.id) {
        return fail(state, 'Only the player taking their turn can play a Knight.');
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, 'You may only play 1 non-VP Development Card per turn.');
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== 'knight') {
        return fail(state, 'Knight card not found in your hand.');
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, 'Cannot play a Development Card bought on the same turn.');
      }

      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        devCards: p.devCards.filter((c) => c.id !== card.id),
        playedKnights: p.playedKnights + 1,
        devCardPlayedThisTurn: true,
      }));

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'DEV_CARD_PLAYED',
          actor.id,
          `${actor.name} played a Knight!`,
        ),
      ];

      const updated: GameState = {
        ...state,
        players: newPlayers,
        turnPhase: 'MOVE_ROBBER',
        robberReturnPhase: phase,
        currentActorPlayerId: actor.id,
        activeTradeOffer: null,
      };

      // Safeguard #1: check 10 VP win immediately even when Largest Army is claimed during PRE_ROLL
      const finalState = syncAwardsAndScores(updated, events, actor.id);
      return { ok: true, state: finalState, events };
    }

    case 'PLAY_ROAD_BUILDING': {
      if (
        state.turnPhase !== 'PRE_ROLL' &&
        state.turnPhase !== 'MAIN_PHASE' &&
        state.turnPhase !== 'PAIRED_PLAYER_PHASE'
      ) {
        return fail(state, `Cannot play Road Building during ${state.turnPhase}.`);
      }
      if (turnActorId(state) !== actor.id) {
        return fail(state, 'Only the player taking their turn can play Road Building.');
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, 'You may only play 1 non-VP Development Card per turn.');
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== 'road-building') {
        return fail(state, 'Road Building card not found in your hand.');
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, 'Cannot play a Development Card bought on the same turn.');
      }

      const legalEdges = getLegalRoadEdgeIds(state.board, actor.id);
      if (actor.remainingPieces.roads <= 0 || legalEdges.length === 0) {
        return fail(state, 'No legal road placements or remaining road pieces available.');
      }

      const grantCount = Math.min(2, actor.remainingPieces.roads);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        devCards: p.devCards.filter((c) => c.id !== card.id),
        devCardPlayedThisTurn: true,
      }));
      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'DEV_CARD_PLAYED',
          actor.id,
          `${actor.name} played Road Building (place up to ${grantCount} free road${grantCount === 1 ? '' : 's'}).`,
        ),
      ];

      const nextState: GameState = {
        ...state,
        players: newPlayers,
        turnPhase: 'ROAD_BUILDING_FREE',
        robberReturnPhase: state.turnPhase,
        roadBuildingRemaining: grantCount,
        currentActorPlayerId: actor.id,
        activeTradeOffer: null,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'PLAY_YEAR_OF_PLENTY': {
      if (
        state.turnPhase !== 'PRE_ROLL' &&
        state.turnPhase !== 'MAIN_PHASE' &&
        state.turnPhase !== 'PAIRED_PLAYER_PHASE'
      ) {
        return fail(state, `Cannot play Year of Plenty during ${state.turnPhase}.`);
      }
      if (turnActorId(state) !== actor.id) {
        return fail(state, 'Only the player taking their turn can play Year of Plenty.');
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, 'You may only play 1 non-VP Development Card per turn.');
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== 'year-of-plenty') {
        return fail(state, 'Year of Plenty card not found in your hand.');
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, 'Cannot play a Development Card bought on the same turn.');
      }
      if (
        !TRADE_RESOURCES.includes(action.resource1) ||
        !TRADE_RESOURCES.includes(action.resource2)
      ) {
        return fail(state, 'Invalid resources chosen for Year of Plenty.');
      }

      // Safeguard #5: strictly validate against available bank supply
      if (action.resource1 === action.resource2) {
        if (state.bankResources[action.resource1] < 2) {
          return fail(
            state,
            `Bank only has ${state.bankResources[action.resource1]} ${action.resource1} remaining.`,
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
        [action.resource2]: action.resource1 === action.resource2 ? 2 : 1,
      };
      const newBank = subtractResources(state.bankResources, gain);
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: addResources(p.resources, gain),
        devCards: p.devCards.filter((c) => c.id !== card.id),
        devCardPlayedThisTurn: true,
      }));
      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'DEV_CARD_PLAYED',
          actor.id,
          `${actor.name} played Year of Plenty and took ${formatResourceBag(gain)}.`,
        ),
      ];

      const nextState: GameState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'PLAY_MONOPOLY': {
      if (
        state.turnPhase !== 'PRE_ROLL' &&
        state.turnPhase !== 'MAIN_PHASE' &&
        state.turnPhase !== 'PAIRED_PLAYER_PHASE'
      ) {
        return fail(state, `Cannot play Monopoly during ${state.turnPhase}.`);
      }
      if (turnActorId(state) !== actor.id) {
        return fail(state, 'Only the player taking their turn can play Monopoly.');
      }
      if (actor.devCardPlayedThisTurn) {
        return fail(state, 'You may only play 1 non-VP Development Card per turn.');
      }
      const card = actor.devCards.find((c) => c.id === action.cardId);
      if (!card || card.type !== 'monopoly') {
        return fail(state, 'Monopoly card not found in your hand.');
      }
      if (card.boughtTurnNumber === state.turnNumber) {
        return fail(state, 'Cannot play a Development Card bought on the same turn.');
      }
      if (!TRADE_RESOURCES.includes(action.resource)) {
        return fail(state, 'Invalid resource chosen for Monopoly.');
      }

      let totalClaimed = 0;
      const newPlayers = state.players.map((p) => {
        if (p.id === actor.id) return p;
        const amt = p.resources[action.resource];
        if (amt <= 0) return p;
        totalClaimed += amt;
        return {
          ...p,
          resources: { ...p.resources, [action.resource]: 0 },
        };
      });
      const finalPlayers = updatePlayer(newPlayers, actor.id, (p) => ({
        ...p,
        resources: {
          ...p.resources,
          [action.resource]: p.resources[action.resource] + totalClaimed,
        },
        devCards: p.devCards.filter((c) => c.id !== card.id),
        devCardPlayedThisTurn: true,
      }));
      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'DEV_CARD_PLAYED',
          actor.id,
          `${actor.name} played Monopoly on ${action.resource} and collected ${totalClaimed} card${totalClaimed === 1 ? '' : 's'}.`,
        ),
      ];

      const nextState: GameState = {
        ...state,
        players: finalPlayers,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'MARITIME_TRADE': {
      const isMain = state.turnPhase === 'MAIN_PHASE';
      const isPaired = state.turnPhase === 'PAIRED_PLAYER_PHASE';
      if (!isMain && !isPaired) {
        return fail(state, 'Maritime trading is only allowed during Main Phase or Paired Turn.');
      }
      if (isMain && state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can trade with the bank or ports.');
      }
      if (isPaired && state.pairedPartnerId !== actor.id) {
        return fail(state, 'Only the Paired Partner can bank-trade during their mini-turn.');
      }
      if (
        !TRADE_RESOURCES.includes(action.giveResource) ||
        !TRADE_RESOURCES.includes(action.receiveResource)
      ) {
        return fail(state, 'Invalid resource type for maritime trade.');
      }
      if (action.giveResource === action.receiveResource) {
        return fail(state, 'Cannot trade a resource for itself.');
      }

      const rates = getPlayerPortRates(state.board, actor.id);
      const requiredRate = rates[action.giveResource];
      if (action.giveAmount !== requiredRate) {
        return fail(
          state,
          `Your best rate for ${action.giveResource} is ${requiredRate}:1.`,
        );
      }
      if (actor.resources[action.giveResource] < requiredRate) {
        return fail(
          state,
          `Need ${requiredRate} ${action.giveResource} to execute this trade.`,
        );
      }
      if (state.bankResources[action.receiveResource] < 1) {
        return fail(state, `Bank has no ${action.receiveResource} left.`);
      }

      const giveBag = { ...EMPTY_RESOURCE_BAG, [action.giveResource]: requiredRate };
      const receiveBag = { ...EMPTY_RESOURCE_BAG, [action.receiveResource]: 1 };
      const newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: addResources(subtractResources(p.resources, giveBag), receiveBag),
      }));
      const newBank = subtractResources(addResources(state.bankResources, giveBag), receiveBag);

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'MARITIME_TRADE',
          actor.id,
          `${actor.name} traded ${requiredRate} ${action.giveResource} for 1 ${action.receiveResource} (${requiredRate}:1).`,
        ),
      ];

      const nextState: GameState = {
        ...state,
        players: newPlayers,
        bankResources: newBank,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'PROPOSE_TRADE': {
      if (state.turnPhase !== 'MAIN_PHASE') {
        return fail(state, 'Player trades are only allowed during Main Phase.');
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can propose a domestic trade.');
      }
      if (state.activeTradeOffer && state.activeTradeOffer.status === 'open') {
        return fail(state, 'Resolve or cancel the current open trade offer first.');
      }

      const bagCheck = validateDomesticTradeBags(action.give, action.receive);
      if (!bagCheck.valid) {
        return fail(state, bagCheck.reason ?? 'Invalid trade offer.');
      }
      if (!hasResources(actor.resources, action.give)) {
        return fail(state, 'You do not hold all the resources you offered to give.');
      }

      const otherIds = state.players
        .filter((p) => p.id !== actor.id)
        .map((p) => p.id);
      const targets =
        action.targetPlayerIds && action.targetPlayerIds.length > 0
          ? action.targetPlayerIds.filter((id) => otherIds.includes(id))
          : otherIds;
      if (targets.length === 0) {
        return fail(state, 'Select at least one opponent to trade with.');
      }

      const responses: Record<string, TradeResponseStatus> = {};
      for (const tid of targets) responses[tid] = 'pending';

      const offer: TradeOffer = {
        id: `tr_${state.turnNumber}_${state.eventLog.length + 1}`,
        fromPlayerId: actor.id,
        targetPlayerIds: targets,
        give: { ...action.give },
        receive: { ...action.receive },
        responses,
        status: 'open',
        isCounter: false,
        parentOfferId: null,
      };

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'TRADE_PROPOSED',
          actor.id,
          `${actor.name} offers ${formatResourceBag(offer.give)} for ${formatResourceBag(offer.receive)}.`,
        ),
      ];

      const nextState: GameState = {
        ...state,
        activeTradeOffer: offer,
        botTradeProposalsThisTurn: actor.isBot
          ? state.botTradeProposalsThisTurn + 1
          : state.botTradeProposalsThisTurn,
        currentActorPlayerId: nextPendingTradeActor(offer, state.activePlayerId!),
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'RESPOND_TRADE': {
      if (state.turnPhase !== 'MAIN_PHASE') {
        return fail(state, 'No trade responses allowed outside Main Phase.');
      }
      const offer = state.activeTradeOffer;
      if (!offer || offer.status !== 'open' || offer.id !== action.offerId) {
        return fail(state, 'That trade offer is no longer open.');
      }
      if (!offer.targetPlayerIds.includes(actor.id)) {
        return fail(state, 'You are not a recipient of this trade offer.');
      }
      if (offer.responses[actor.id] !== 'pending') {
        return fail(state, 'You already responded to this trade offer.');
      }

      const events: GameEvent[] = [];

      if (action.response === 'counter') {
        if (!action.counterGive || !action.counterReceive) {
          return fail(state, 'Counter-offer requires both give and receive bags.');
        }
        const bagCheck = validateDomesticTradeBags(
          action.counterGive,
          action.counterReceive,
        );
        if (!bagCheck.valid) {
          return fail(state, bagCheck.reason ?? 'Invalid counter-offer.');
        }
        if (!hasResources(actor.resources, action.counterGive)) {
          return fail(state, 'You do not hold all cards in your counter-offer.');
        }

        // Direct counter-offer straight back to the proposer (must be active player or original sender)
        const counterOffer: TradeOffer = {
          id: `tr_${state.turnNumber}_${state.eventLog.length + 1}`,
          fromPlayerId: actor.id,
          targetPlayerIds: [offer.fromPlayerId],
          give: { ...action.counterGive },
          receive: { ...action.counterReceive },
          responses: { [offer.fromPlayerId]: 'pending' },
          status: 'open',
          isCounter: true,
          parentOfferId: offer.id,
        };
        events.push(
          makeEvent(
            state,
            0,
            'TRADE_RESPONDED',
            actor.id,
            `${actor.name} countered: gives ${formatResourceBag(counterOffer.give)} for ${formatResourceBag(counterOffer.receive)}.`,
          ),
        );
        const nextState: GameState = {
          ...state,
          activeTradeOffer: counterOffer,
          currentActorPlayerId: offer.fromPlayerId,
          eventLog: [...state.eventLog, ...events],
        };
        return { ok: true, state: nextState, events };
      }

      if (action.response === 'accept' && !hasResources(actor.resources, offer.receive)) {
        return fail(state, 'You do not hold the requested resources to accept this trade.');
      }

      const updatedResponses = {
        ...offer.responses,
        [actor.id]: action.response === 'accept' ? ('accepted' as const) : ('rejected' as const),
      };
      const allRejected = Object.values(updatedResponses).every((s) => s === 'rejected');

      events.push(
        makeEvent(
          state,
          0,
          'TRADE_RESPONDED',
          actor.id,
          `${actor.name} ${action.response === 'accept' ? 'accepted' : 'declined'} the trade offer.`,
        ),
      );

      // If this was a counter-offer and active player accepted it, execute atomically!
      if (offer.isCounter && action.response === 'accept') {
        const sender = getPlayerById(state, offer.fromPlayerId);
        if (!sender || !hasResources(sender.resources, offer.give)) {
          return fail(state, 'Counter-offer sender no longer holds those resources.');
        }
        let newPlayers = updatePlayer(state.players, sender.id, (p) => ({
          ...p,
          resources: addResources(subtractResources(p.resources, offer.give), offer.receive),
        }));
        newPlayers = updatePlayer(newPlayers, actor.id, (p) => ({
          ...p,
          resources: addResources(subtractResources(p.resources, offer.receive), offer.give),
        }));
        events.push(
          makeEvent(
            state,
            events.length,
            'TRADE_FINALIZED',
            actor.id,
            `Trade completed between ${sender.name} and ${actor.name}!`,
          ),
        );
        const nextState: GameState = {
          ...state,
          players: newPlayers,
          activeTradeOffer: null,
          currentActorPlayerId: state.activePlayerId,
          eventLog: [...state.eventLog, ...events],
        };
        return { ok: true, state: nextState, events };
      }

      const updatedOffer: TradeOffer = {
        ...offer,
        responses: updatedResponses,
        status: allRejected ? 'rejected' : 'open',
      };
      const nextRejected =
        action.response === 'reject'
          ? [
              ...state.rejectedTradeSignatures,
              tradeSignature(offer.fromPlayerId, offer.give, offer.receive),
            ]
          : state.rejectedTradeSignatures;

      const nextState: GameState = {
        ...state,
        activeTradeOffer: allRejected ? null : updatedOffer,
        rejectedTradeSignatures: nextRejected,
        currentActorPlayerId: allRejected
          ? state.activePlayerId
          : nextPendingTradeActor(updatedOffer, state.activePlayerId!),
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'FINALIZE_TRADE': {
      if (state.turnPhase !== 'MAIN_PHASE') {
        return fail(state, 'Trades can only be finalized during Main Phase.');
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can finalize a trade.');
      }
      const offer = state.activeTradeOffer;
      if (!offer || offer.status !== 'open' || offer.id !== action.offerId) {
        return fail(state, 'Trade offer is no longer open.');
      }
      if (offer.fromPlayerId !== actor.id) {
        return fail(state, 'Respond to this counter-offer directly instead of finalizing.');
      }
      if (offer.responses[action.partnerPlayerId] !== 'accepted') {
        return fail(state, 'Selected player has not accepted this trade offer.');
      }
      const partner = getPlayerById(state, action.partnerPlayerId);
      if (!partner) {
        return fail(state, 'Trade partner not found.');
      }
      if (
        !hasResources(actor.resources, offer.give) ||
        !hasResources(partner.resources, offer.receive)
      ) {
        return fail(state, 'One or both players no longer hold the required cards.');
      }

      let newPlayers = updatePlayer(state.players, actor.id, (p) => ({
        ...p,
        resources: addResources(subtractResources(p.resources, offer.give), offer.receive),
      }));
      newPlayers = updatePlayer(newPlayers, partner.id, (p) => ({
        ...p,
        resources: addResources(subtractResources(p.resources, offer.receive), offer.give),
      }));

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'TRADE_FINALIZED',
          actor.id,
          `${actor.name} traded ${formatResourceBag(offer.give)} to ${partner.name} for ${formatResourceBag(offer.receive)}.`,
        ),
      ];

      const nextState: GameState = {
        ...state,
        players: newPlayers,
        activeTradeOffer: null,
        currentActorPlayerId: state.activePlayerId,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'CANCEL_TRADE': {
      if (state.turnPhase !== 'MAIN_PHASE') {
        return fail(state, 'No trade to cancel outside Main Phase.');
      }
      const offer = state.activeTradeOffer;
      if (!offer) {
        return fail(state, 'There is no active trade offer to cancel.');
      }
      if (state.activePlayerId !== actor.id && offer.fromPlayerId !== actor.id) {
        return fail(state, 'Only the trade sender or active player can cancel.');
      }
      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'TRADE_CANCELLED',
          actor.id,
          `${actor.name} cancelled the trade offer.`,
        ),
      ];
      const nextState: GameState = {
        ...state,
        activeTradeOffer: null,
        currentActorPlayerId: state.activePlayerId,
        eventLog: [...state.eventLog, ...events],
      };
      return { ok: true, state: nextState, events };
    }

    case 'END_TURN': {
      if (state.turnPhase !== 'MAIN_PHASE') {
        return fail(state, `Cannot end turn during ${state.turnPhase}.`);
      }
      if (state.activePlayerId !== actor.id) {
        return fail(state, 'Only the active player can end the turn.');
      }

      const events: GameEvent[] = [];
      // Safeguard #5: Auto-clear any pending trade offer before ending turn
      if (state.activeTradeOffer) {
        events.push(
          makeEvent(
            state,
            events.length,
            'TRADE_CANCELLED',
            actor.id,
            `Pending trade offer auto-cleared as ${actor.name} ended their turn.`,
          ),
        );
      }

      events.push(
        makeEvent(
          state,
          events.length,
          'TURN_ENDED',
          actor.id,
          `${actor.name} ended their turn.`,
        ),
      );

      // 5–6P Special Building Phase after each regular turn
      if (
        state.board.mode === '6p' &&
        state.sixPlayerRuleVariant === 'special-build-phase'
      ) {
        const curIdx = state.players.findIndex((p) => p.id === actor.id);
        const sbpQueue: string[] = [];
        for (let offset = 1; offset < state.players.length; offset++) {
          sbpQueue.push(state.players[(curIdx + offset) % state.players.length].id);
        }
        const firstSbp = getPlayerById(state, sbpQueue[0])!;
        events.push(
          makeEvent(
            state,
            events.length,
            'SPECIAL_BUILD_START',
            firstSbp.id,
            `Special Building Phase begins — ${firstSbp.name} may build/buy or pass.`,
          ),
        );
        const nextState: GameState = {
          ...state,
          activeTradeOffer: null,
          botTradeProposalsThisTurn: 0,
          botActionsThisTurn: 0,
          rejectedTradeSignatures: [],
          specialBuildQueue: sbpQueue,
          turnPhase: 'SPECIAL_BUILDING_PHASE',
          currentActorPlayerId: sbpQueue[0],
          eventLog: [...state.eventLog, ...events],
        };
        return { ok: true, state: nextState, events };
      }

      // Official 5–6P Paired Players: player 2 sits three seats to the left (5 or 6 players)
      if (
        state.board.mode === '6p' &&
        state.sixPlayerRuleVariant === 'paired-players'
      ) {
        const curIdx = state.players.findIndex((p) => p.id === actor.id);
        const partnerIdx = (curIdx + 3) % state.players.length;
        const partner = state.players[partnerIdx];
        events.push(
          makeEvent(
            state,
            events.length,
            'PAIRED_PLAYER_START',
            partner.id,
            `Paired Player turn — ${partner.name} may bank-trade, build and play 1 Development Card (no player trades).`,
          ),
        );
        const paired: GameState = {
          ...state,
          activeTradeOffer: null,
          botTradeProposalsThisTurn: 0,
          botActionsThisTurn: 0,
          rejectedTradeSignatures: [],
          specialBuildQueue: [],
          pairedPartnerId: partner.id,
          isPairedTurn: true,
          turnPhase: 'PAIRED_PLAYER_PHASE',
          currentActorPlayerId: partner.id,
        };
        // Player 2 wins at once if they already hold enough points when their part begins.
        const nextState = syncAwardsAndScores(paired, events, partner.id);
        return { ok: true, state: nextState, events };
      }

      const advanced = advanceToNextRegularTurn(
        {
          ...state,
          activeTradeOffer: null,
          botTradeProposalsThisTurn: 0,
          botActionsThisTurn: 0,
          rejectedTradeSignatures: [],
        },
        events,
      );
      return {
        ok: true,
        state: {
          ...advanced,
          currentActorPlayerId: getNextActingPlayerId(advanced),
          eventLog: [...state.eventLog, ...events],
        },
        events,
      };
    }

    case 'PASS_SPECIAL_BUILD': {
      if (state.turnPhase !== 'SPECIAL_BUILDING_PHASE') {
        return fail(state, 'Not currently in the Special Building Phase.');
      }
      if (state.specialBuildQueue[0] !== actor.id) {
        return fail(state, 'It is not your turn in the Special Building Phase.');
      }

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'SPECIAL_BUILD_PASSED',
          actor.id,
          `${actor.name} finished their Special Building turn.`,
        ),
      ];

      const remaining = state.specialBuildQueue.slice(1);
      if (remaining.length > 0) {
        const nextState: GameState = {
          ...state,
          specialBuildQueue: remaining,
          currentActorPlayerId: remaining[0],
          eventLog: [...state.eventLog, ...events],
        };
        return { ok: true, state: nextState, events };
      }

      // All SBP players done -> start next player's regular turn (triggers deferred targetVP win if applicable!)
      const advanced = advanceToNextRegularTurn(state, events);
      return {
        ok: true,
        state: { ...advanced, eventLog: [...state.eventLog, ...events] },
        events,
      };
    }

    case 'PASS_PAIRED_TURN': {
      if (state.turnPhase !== 'PAIRED_PLAYER_PHASE') {
        return fail(state, 'Not currently in a Paired Player turn.');
      }
      if (state.pairedPartnerId !== actor.id) {
        return fail(state, 'It is not your turn as Paired Partner.');
      }

      const events: GameEvent[] = [
        makeEvent(
          state,
          0,
          'PAIRED_PLAYER_PASSED',
          actor.id,
          `${actor.name} finished their Paired Player mini-turn.`,
        ),
      ];

      const advanced = advanceToNextRegularTurn(
        {
          ...state,
          pairedPartnerId: null,
          isPairedTurn: false,
          botTradeProposalsThisTurn: 0,
          botActionsThisTurn: 0,
        },
        events,
      );
      return {
        ok: true,
        state: { ...advanced, eventLog: [...state.eventLog, ...events] },
        events,
      };
    }

    default: {
      return fail(state, 'Unsupported action type.');
    }
  }
}
