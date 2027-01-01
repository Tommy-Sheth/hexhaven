/**
 * Pure server-side validator & sanitizer for Hexhaven Save / Import (.hexhaven.json).
 * ZERO DOM / React / API calls.
 * Protects server memory from malformed, oversized, or tampered JSON uploads:
 *  - Clears any stale room references (re-keys session cleanly with fresh gameId).
 *  - Validates player count (3..6), mode compatibility, board topology counts,
 *    non-negative integer resources, piece supply bounds, targetVP (8 | 10 | 12),
 *    diceMode / diceDeck bounds (<= 36 valid [1..6, 1..6] pairs), and valid turnPhase.
 */

import { MODE_SPEC } from './boardGraph.ts';
import {
  PLAYER_COLORS,
  TRADE_RESOURCES,
  type DiceCard,
  type DiceMode,
  type GameState,
  type MapLayoutMode,
  type Player,
  type SixPlayerRuleVariant,
  type TargetVP,
  type TurnPhase,
} from './types.ts';
import { isValidNonNegativeBag } from './validator.ts';

const VALID_PHASES: ReadonlySet<TurnPhase> = new Set<TurnPhase>([
  'MAP_PREVIEW',
  'SETUP_R1_SETTLEMENT',
  'SETUP_R1_ROAD',
  'SETUP_R2_SETTLEMENT',
  'SETUP_R2_ROAD',
  'PRE_ROLL',
  'ROLL_7_DISCARD',
  'MOVE_ROBBER',
  'STEAL',
  'MAIN_PHASE',
  'ROAD_BUILDING_FREE',
  'SPECIAL_BUILDING_PHASE',
  'PAIRED_PLAYER_PHASE',
  'GAME_OVER',
]);

const VALID_DEV_TYPES = new Set([
  'knight',
  'victory-point',
  'road-building',
  'year-of-plenty',
  'monopoly',
]);

export interface SaveEnvelope {
  readonly format: 'hexhaven-save';
  readonly version: 1;
  readonly savedAtIso: string;
  readonly state: GameState;
}

export interface ValidateImportResult {
  readonly ok: boolean;
  readonly state?: GameState;
  readonly error?: string;
}

/**
 * Strips any stale multiplayer metadata and wraps a GameState in a versioned envelope.
 */
export function buildSaveEnvelope(state: GameState): SaveEnvelope {
  return {
    format: 'hexhaven-save',
    version: 1,
    savedAtIso: new Date().toISOString(),
    state,
  };
}

function isValidDiceCard(card: unknown): card is DiceCard {
  if (!Array.isArray(card) || card.length !== 2) return false;
  const [d1, d2] = card;
  return (
    typeof d1 === 'number' &&
    typeof d2 === 'number' &&
    Number.isInteger(d1) &&
    Number.isInteger(d2) &&
    d1 >= 1 &&
    d1 <= 6 &&
    d2 >= 1 &&
    d2 <= 6
  );
}

/**
 * Strictly validates an untrusted JSON payload (either a raw GameState or a SaveEnvelope)
 * and returns a clean, freshly keyed GameState ready to mount into the session store.
 */
export function validateAndNormalizeImportedGame(rawInput: unknown): ValidateImportResult {
  if (!rawInput || typeof rawInput !== 'object') {
    return { ok: false, error: 'Save file must be a JSON object.' };
  }

  const root = rawInput as Record<string, unknown>;
  // Reject explicit multiplayer room wrappers or unwrap versioned envelope safely
  let candidate: Record<string, unknown>;
  if (root.format === 'hexhaven-save') {
    if (root.version !== 1) {
      return { ok: false, error: `Unsupported save format version "${String(root.version)}".` };
    }
    if (!root.state || typeof root.state !== 'object') {
      return { ok: false, error: 'Save envelope is missing the game state object.' };
    }
    candidate = root.state as Record<string, unknown>;
  } else if (root.state && typeof root.state === 'object' && !root.board) {
    candidate = root.state as Record<string, unknown>;
  } else {
    candidate = root;
  }

  // Board integrity checks
  const board = candidate.board as Record<string, unknown> | undefined;
  if (!board || typeof board !== 'object') {
    return { ok: false, error: 'Save state is missing board topology.' };
  }
  const mode = board.mode;
  if (mode !== '4p' && mode !== '6p') {
    return { ok: false, error: 'Board mode must be "4p" or "6p".' };
  }
  const spec = MODE_SPEC[mode];
  if (
    !Array.isArray(board.hexes) ||
    board.hexes.length !== spec.hexCount ||
    !Array.isArray(board.vertices) ||
    board.vertices.length !== spec.vertexCount ||
    !Array.isArray(board.edges) ||
    board.edges.length !== spec.edgeCount ||
    !Array.isArray(board.ports) ||
    board.ports.length !== spec.portCount
  ) {
    return {
      ok: false,
      error: `Board topology does not match official ${mode.toUpperCase()} counts.`,
    };
  }
  if (typeof board.robberHexId !== 'string' || !board.hexes.some((h: { id?: unknown }) => h?.id === board.robberHexId)) {
    return { ok: false, error: 'Robber hex ID does not exist on the board.' };
  }
  if (typeof board.seed !== 'string' || board.seed.trim().length === 0) {
    return { ok: false, error: 'Board seed is missing.' };
  }

  // Players validation
  const players = candidate.players;
  if (!Array.isArray(players) || players.length < 3 || players.length > 6) {
    return { ok: false, error: 'Save must contain between 3 and 6 players.' };
  }
  if (mode === '4p' && players.length > 4) {
    return { ok: false, error: '4P board cannot host more than 4 players.' };
  }
  if (mode === '6p' && players.length < 5) {
    return { ok: false, error: '6P board requires 5 or 6 players.' };
  }

  const seenIds = new Set<string>();
  const normalizedPlayers: Player[] = [];
  for (let i = 0; i < players.length; i++) {
    const p = players[i] as Record<string, unknown>;
    if (!p || typeof p !== 'object') {
      return { ok: false, error: `Player at index ${i} is invalid.` };
    }
    if (typeof p.id !== 'string' || p.id.length === 0 || seenIds.has(p.id)) {
      return { ok: false, error: `Player ID at index ${i} is missing or duplicated.` };
    }
    seenIds.add(p.id);
    if (!isValidNonNegativeBag(p.resources)) {
      return { ok: false, error: `Player "${p.id}" has invalid or negative resource counts.` };
    }
    const pieces = p.remainingPieces as Record<string, unknown> | undefined;
    if (
      !pieces ||
      typeof pieces.settlements !== 'number' ||
      typeof pieces.cities !== 'number' ||
      typeof pieces.roads !== 'number' ||
      !Number.isInteger(pieces.settlements) ||
      !Number.isInteger(pieces.cities) ||
      !Number.isInteger(pieces.roads) ||
      pieces.settlements < 0 ||
      pieces.settlements > 5 ||
      pieces.cities < 0 ||
      pieces.cities > 4 ||
      pieces.roads < 0 ||
      pieces.roads > 15
    ) {
      return { ok: false, error: `Player "${p.id}" has out-of-bounds piece supply.` };
    }
    if (!Array.isArray(p.devCards)) {
      return { ok: false, error: `Player "${p.id}" is missing devCards array.` };
    }
    for (const card of p.devCards) {
      const c = card as Record<string, unknown>;
      if (!c || typeof c.id !== 'string' || !VALID_DEV_TYPES.has(String(c.type))) {
        return { ok: false, error: `Player "${p.id}" contains an invalid Development Card.` };
      }
    }
    const color = PLAYER_COLORS.includes(p.color as (typeof PLAYER_COLORS)[number])
      ? (p.color as (typeof PLAYER_COLORS)[number])
      : PLAYER_COLORS[i];
    const isBot = p.isBot === true;
    const rawLv = Number(p.botLevel);
    const botLevel = isBot
      ? ((Number.isInteger(rawLv) && rawLv >= 1 && rawLv <= 5 ? rawLv : 2) as 1 | 2 | 3 | 4 | 5)
      : undefined;

    normalizedPlayers.push({
      id: p.id,
      name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 24) : `Player ${i + 1}`,
      color,
      seatIndex: i,
      isBot,
      ...(botLevel ? { botLevel } : {}),
      resources: {
        wood: p.resources.wood,
        brick: p.resources.brick,
        sheep: p.resources.sheep,
        wheat: p.resources.wheat,
        ore: p.resources.ore,
      },
      devCards: p.devCards.map((c) => {
        const dc = c as Record<string, unknown>;
        return {
          id: String(dc.id),
          type: String(dc.type) as Player['devCards'][number]['type'],
          boughtTurnNumber: Number.isInteger(dc.boughtTurnNumber) ? Number(dc.boughtTurnNumber) : 0,
        };
      }),
      playedKnights: Number.isInteger(p.playedKnights) && Number(p.playedKnights) >= 0 ? Number(p.playedKnights) : 0,
      devCardPlayedThisTurn: p.devCardPlayedThisTurn === true,
      remainingPieces: {
        settlements: pieces.settlements,
        cities: pieces.cities,
        roads: pieces.roads,
      },
      longestRoadLength: Number.isInteger(p.longestRoadLength) && Number(p.longestRoadLength) >= 0 ? Number(p.longestRoadLength) : 0,
      publicVictoryPoints: Number.isInteger(p.publicVictoryPoints) && Number(p.publicVictoryPoints) >= 0 ? Number(p.publicVictoryPoints) : 0,
      totalVictoryPoints: Number.isInteger(p.totalVictoryPoints) && Number(p.totalVictoryPoints) >= 0 ? Number(p.totalVictoryPoints) : 0,
      hasPortTypes: Array.isArray(p.hasPortTypes) ? (p.hasPortTypes as Player['hasPortTypes']) : [],
      pendingDiscardCount: Number.isInteger(p.pendingDiscardCount) && Number(p.pendingDiscardCount) >= 0 ? Number(p.pendingDiscardCount) : 0,
    });
  }

  // Bank validation
  if (!isValidNonNegativeBag(candidate.bankResources)) {
    return { ok: false, error: 'Bank resources must be non-negative integers.' };
  }
  const bankMax = mode === '4p' ? 24 : 30;
  for (const r of TRADE_RESOURCES) {
    if (candidate.bankResources[r] > bankMax) {
      return { ok: false, error: `Bank resource "${r}" exceeds sane limit (${bankMax}).` };
    }
  }

  // Phase validation
  const turnPhase = candidate.turnPhase;
  if (typeof turnPhase !== 'string' || !VALID_PHASES.has(turnPhase as TurnPhase)) {
    return { ok: false, error: `Invalid turnPhase "${String(turnPhase)}".` };
  }

  // Target VP strict validation (8 | 10 | 12)
  const rawTargetVP = candidate.targetVP === undefined ? 10 : candidate.targetVP;
  if (rawTargetVP !== 8 && rawTargetVP !== 10 && rawTargetVP !== 12) {
    return { ok: false, error: 'targetVP must be strictly 8, 10, or 12.' };
  }
  const targetVP: TargetVP = rawTargetVP;

  // Dice mode & deck bounds validation
  const rawDiceMode = candidate.diceMode === undefined ? 'pure-2d6' : candidate.diceMode;
  if (rawDiceMode !== 'pure-2d6' && rawDiceMode !== 'balanced-deck') {
    return { ok: false, error: 'diceMode must be "pure-2d6" or "balanced-deck".' };
  }
  const diceMode: DiceMode = rawDiceMode;
  let diceDeck: DiceCard[] = [];
  if (candidate.diceDeck !== undefined) {
    if (!Array.isArray(candidate.diceDeck) || candidate.diceDeck.length > 36) {
      return { ok: false, error: 'diceDeck must be an array of at most 36 die pairs.' };
    }
    for (const card of candidate.diceDeck) {
      if (!isValidDiceCard(card)) {
        return { ok: false, error: 'diceDeck contains an invalid die pair (must be [1..6, 1..6]).' };
      }
      diceDeck.push([card[0], card[1]]);
    }
  }

  // Dev card deck validation
  if (!Array.isArray(candidate.devCardDeck) || candidate.devCardDeck.length > 40) {
    return { ok: false, error: 'devCardDeck must be an array of at most 40 cards.' };
  }
  for (const c of candidate.devCardDeck) {
    const obj = c as Record<string, unknown>;
    if (!obj || typeof obj.id !== 'string' || !VALID_DEV_TYPES.has(String(obj.type))) {
      return { ok: false, error: 'devCardDeck contains an invalid Development Card.' };
    }
  }

  // Variant fields
  const rawVariant =
    candidate.sixPlayerRuleVariant === undefined
      ? 'special-build-phase'
      : candidate.sixPlayerRuleVariant;
  if (rawVariant !== 'special-build-phase' && rawVariant !== 'paired-players') {
    return { ok: false, error: 'sixPlayerRuleVariant must be "special-build-phase" or "paired-players".' };
  }
  const rawLayout =
    candidate.mapLayoutMode === undefined
      ? (board.layoutMode ?? 'pro-balanced')
      : candidate.mapLayoutMode;
  if (rawLayout !== 'pro-balanced' && rawLayout !== 'official-spiral') {
    return { ok: false, error: 'mapLayoutMode must be "pro-balanced" or "official-spiral".' };
  }

  const rawTurnNumber = Number(candidate.turnNumber ?? 0);
  if (!Number.isInteger(rawTurnNumber) || rawTurnNumber < 0 || rawTurnNumber > 10000) {
    return { ok: false, error: 'turnNumber is out of bounds.' };
  }

  // Always mint a fresh session ID & clear any stale room reference properties
  const freshGameId = `resumed_${mode}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const cleaned: GameState = {
    ...(candidate as unknown as GameState),
    gameId: freshGameId,
    board: {
      ...(board as unknown as GameState['board']),
      layoutMode: rawLayout as MapLayoutMode,
    },
    players: normalizedPlayers,
    turnNumber: rawTurnNumber,
    turnPhase: turnPhase as TurnPhase,
    sixPlayerRuleVariant: rawVariant as SixPlayerRuleVariant,
    mapLayoutMode: rawLayout as MapLayoutMode,
    friendlyRobber: candidate.friendlyRobber === true,
    diceMode,
    diceDeck,
    targetVP,
    pairedPartnerId:
      typeof candidate.pairedPartnerId === 'string' && seenIds.has(candidate.pairedPartnerId)
        ? candidate.pairedPartnerId
        : null,
    isPairedTurn: candidate.isPairedTurn === true,
    moveReviewLog: Array.isArray(candidate.moveReviewLog)
      ? (candidate.moveReviewLog.slice(-500) as GameState['moveReviewLog'])
      : [],
    eventLog: Array.isArray(candidate.eventLog)
      ? (candidate.eventLog.slice(-500) as GameState['eventLog'])
      : [],
    rejectedTradeSignatures: Array.isArray(candidate.rejectedTradeSignatures)
      ? candidate.rejectedTradeSignatures.filter((s): s is string => typeof s === 'string').slice(-64)
      : [],
  };

  // Defensively strip any rogue multiplayer/room keys injected into raw JSON
  const scrubbed = { ...cleaned } as Record<string, unknown>;
  delete scrubbed.roomCode;
  delete scrubbed.roomId;
  delete scrubbed.seatToken;
  delete scrubbed.hostSeatToken;
  delete scrubbed.wsRoom;

  return { ok: true, state: scrubbed as unknown as GameState };
}
