/**
 * Client-side API contract types mirroring server/engine/types.ts.
 * Kept decoupled so zero server modules enter the browser bundle.
 */

export type ResourceType =
  | 'wood'
  | 'sheep'
  | 'wheat'
  | 'brick'
  | 'ore'
  | 'desert';

export type TradeResourceType = Exclude<ResourceType, 'desert'>;

export const TRADE_RESOURCES: readonly TradeResourceType[] = [
  'wood',
  'brick',
  'sheep',
  'wheat',
  'ore',
];

export type PortType = 'generic' | TradeResourceType;

export type BoardMode = '4p' | '6p';

export type SixPlayerRuleVariant = 'special-build-phase' | 'paired-players';

export type MapLayoutMode = 'pro-balanced' | 'official-spiral';

export type DiceMode = 'pure-2d6' | 'balanced-deck';

export type TargetVP = 8 | 10 | 12;

export interface MatchRuleOptions {
  mapLayoutMode: MapLayoutMode;
  sixPlayerRuleVariant: SixPlayerRuleVariant;
  friendlyRobber: boolean;
  diceMode: DiceMode;
  targetVP: TargetVP;
}

export const DEFAULT_MATCH_RULES: MatchRuleOptions = {
  mapLayoutMode: 'pro-balanced',
  sixPlayerRuleVariant: 'special-build-phase',
  friendlyRobber: false,
  diceMode: 'pure-2d6',
  targetVP: 10,
};

export type TurnPhase =
  | 'MAP_PREVIEW'
  | 'SETUP_R1_SETTLEMENT'
  | 'SETUP_R1_ROAD'
  | 'SETUP_R2_SETTLEMENT'
  | 'SETUP_R2_ROAD'
  | 'PRE_ROLL'
  | 'ROLL_7_DISCARD'
  | 'MOVE_ROBBER'
  | 'STEAL'
  | 'MAIN_PHASE'
  | 'ROAD_BUILDING_FREE'
  | 'SPECIAL_BUILDING_PHASE'
  | 'PAIRED_PLAYER_PHASE'
  | 'GAME_OVER';

export type DevCardType =
  | 'knight'
  | 'victory-point'
  | 'road-building'
  | 'year-of-plenty'
  | 'monopoly';

export interface DevCardInstance {
  id: string;
  type: DevCardType;
  boughtTurnNumber: number;
}

export type BotLevel = 1 | 2 | 3 | 4 | 5;

export type BotArchetype = 'balanced' | 'city-dev-rush' | 'road-expansion';

export const BOT_LEVEL_INFO: Readonly<Record<BotLevel, { label: string; short: string; desc: string }>> = {
  1: { label: 'Novice', short: 'Lv 1', desc: 'Casual random leans' },
  2: { label: 'Settler', short: 'Lv 2', desc: 'Greedy 1-step pips' },
  3: { label: 'Merchant', short: 'Lv 3', desc: 'Ports & fair trades' },
  4: { label: 'Tactician', short: 'Lv 4', desc: '2-ply lookahead' },
  5: { label: 'Grandmaster', short: 'Lv 5', desc: 'Archetype & EV robber' },
};

export interface SeatConfig {
  name?: string;
  type: 'human' | 'bot';
  botLevel?: BotLevel;
}

export type RoundApprovalMode = 'off' | 'turn' | 'round';

export const BOT_SPEED_OPTIONS: readonly { ms: number; label: string; short: string }[] = [
  { ms: 60, label: 'Turbo (0.06s)', short: '0.06s' },
  { ms: 250, label: 'Fast (0.25s)', short: '0.25s' },
  { ms: 650, label: 'Normal (0.65s)', short: '0.65s' },
  { ms: 1200, label: 'Steady (1.2s)', short: '1.2s' },
  { ms: 1800, label: 'Relaxed (1.8s)', short: '1.8s' },
  { ms: 2500, label: 'Slow (2.5s)', short: '2.5s' },
  { ms: 3500, label: 'Very Slow (3.5s)', short: '3.5s' },
  { ms: 5000, label: 'Study (5.0s)', short: '5.0s' },
];

export type PlayerColor =
  | 'crimson'
  | 'azure'
  | 'amber'
  | 'emerald'
  | 'violet'
  | 'slate';

export const PLAYER_COLOR_META: Record<
  PlayerColor,
  { hex: string; darkHex: string; label: string; badgeBg: string; ringHex: string }
> = {
  crimson: {
    hex: '#C53030',
    darkHex: '#8B1E1E',
    label: 'Crimson',
    badgeBg: 'bg-[#C53030]',
    ringHex: '#FCA5A5',
  },
  azure: {
    hex: '#2563EB',
    darkHex: '#1D44A3',
    label: 'Azure',
    badgeBg: 'bg-[#2563EB]',
    ringHex: '#93C5FD',
  },
  amber: {
    hex: '#D97706',
    darkHex: '#9A5204',
    label: 'Amber',
    badgeBg: 'bg-[#D97706]',
    ringHex: '#FCD34D',
  },
  emerald: {
    hex: '#15803D',
    darkHex: '#0F5C2B',
    label: 'Emerald',
    badgeBg: 'bg-[#15803D]',
    ringHex: '#86EFAC',
  },
  violet: {
    hex: '#7C3AED',
    darkHex: '#5626B2',
    label: 'Violet',
    badgeBg: 'bg-[#7C3AED]',
    ringHex: '#C4B5FD',
  },
  slate: {
    hex: '#475569',
    darkHex: '#2C3748',
    label: 'Slate',
    badgeBg: 'bg-[#475569]',
    ringHex: '#CBD5E1',
  },
};

export interface Point2D {
  x: number;
  y: number;
}

export interface LatticeCoord {
  lx: number;
  ly: number;
}

export interface Hex {
  id: string;
  q: number;
  r: number;
  resource: ResourceType;
  numberToken: number | null;
  pips: number;
  center: Point2D;
  vertexIds: string[];
  edgeIds: string[];
  neighborHexIds: string[];
  animDelaySec: number;
}

export interface Vertex {
  id: string;
  lattice: LatticeCoord;
  position: Point2D;
  adjacentHexIds: string[];
  adjacentVertexIds: string[];
  edgeIds: string[];
  isCoastal: boolean;
  portId: string | null;
  totalPips: number;
  ownerId: string | null;
  building: 'none' | 'settlement' | 'city';
}

export interface Edge {
  id: string;
  v1: string;
  v2: string;
  adjacentHexIds: string[];
  isCoastal: boolean;
  portId: string | null;
  ownerId: string | null;
  hasRoad: boolean;
}

export interface Port {
  id: string;
  edgeId: string;
  vertexIds: [string, string];
  coastalHexId: string;
  type: PortType;
  ratio: 2 | 3;
  label: string;
  outwardNormal: Point2D;
  midpoint: Point2D;
  dockPosition: Point2D;
  animDelaySec: number;
}

export interface ResourceBag {
  wood: number;
  sheep: number;
  wheat: number;
  brick: number;
  ore: number;
}

export const EMPTY_BAG: ResourceBag = {
  wood: 0,
  brick: 0,
  sheep: 0,
  wheat: 0,
  ore: 0,
};

export interface PieceSupply {
  settlements: number;
  cities: number;
  roads: number;
}

export interface Player {
  id: string;
  name: string;
  color: PlayerColor;
  seatIndex: number;
  isBot: boolean;
  botLevel?: BotLevel;
  resources: ResourceBag;
  devCards: DevCardInstance[];
  cardCount?: number;
  devCardCount?: number;
  isHandHidden?: boolean;
  playedKnights: number;
  devCardPlayedThisTurn: boolean;
  remainingPieces: PieceSupply;
  longestRoadLength: number;
  publicVictoryPoints: number;
  totalVictoryPoints: number;
  hasPortTypes: PortType[];
  pendingDiscardCount: number;
}

export interface BoardBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface BoardStats {
  hexCount: number;
  vertexCount: number;
  edgeCount: number;
  coastalEdgeCount: number;
  portCount: number;
  distinctPortVertexCount: number;
  maxVertexPips: number;
  topPipValue: number;
  topPipVertexIds: string[];
  resourceCounts: Record<ResourceType, number>;
  tokenCounts: Record<string, number>;
  portCounts: Record<PortType, number>;
  hexSize: number;
  attemptsUsed: number;
  generationTimeMs: number;
}

export interface BoardState {
  mode: BoardMode;
  layoutMode?: MapLayoutMode;
  seed: string;
  engineVersion: string;
  robberHexId: string;
  hexes: Hex[];
  vertices: Vertex[];
  edges: Edge[];
  ports: Port[];
  bounds: BoardBounds;
  stats: BoardStats;
}

export type TradeResponseStatus = 'pending' | 'accepted' | 'rejected' | 'countered';

export interface TradeOffer {
  id: string;
  fromPlayerId: string;
  targetPlayerIds: string[];
  give: ResourceBag;
  receive: ResourceBag;
  responses: Record<string, TradeResponseStatus>;
  status: 'open' | 'accepted' | 'rejected' | 'cancelled' | 'finalized';
  isCounter: boolean;
  parentOfferId: string | null;
}

export interface GameEvent {
  id: string;
  type: string;
  turnNumber: number;
  actorPlayerId: string | null;
  message: string;
  timestampIso: string;
}

export interface LegalActions {
  playerId: string;
  mustAct: boolean;
  canRollDice: boolean;
  canDiscard: boolean;
  discardCountRequired: number;
  canMoveRobber: boolean;
  legalRobberHexIds: string[];
  canSteal: boolean;
  stealCandidateIds: string[];
  canPlaceSettlement: boolean;
  legalSettlementVertexIds: string[];
  canPlaceRoad: boolean;
  legalRoadEdgeIds: string[];
  canUpgradeCity: boolean;
  legalCityVertexIds: string[];
  canBuyDevCard: boolean;
  playableDevCardIds: string[];
  canMaritimeTrade: boolean;
  portRates: Record<TradeResourceType, 2 | 3 | 4>;
  canProposeTrade: boolean;
  canRespondTrade: boolean;
  canFinalizeTrade: boolean;
  canCancelTrade: boolean;
  canEndTurn: boolean;
  canPassSpecialBuild: boolean;
  canPassPairedTurn: boolean;
}

export interface GameState {
  gameId: string;
  board: BoardState;
  players: Player[];
  activePlayerId: string | null;
  currentActorPlayerId: string | null;
  turnNumber: number;
  turnPhase: TurnPhase;
  robberReturnPhase: 'PRE_ROLL' | 'MAIN_PHASE' | 'PAIRED_PLAYER_PHASE';
  hasRolledThisTurn: boolean;
  setupOrder: string[];
  setupIndex: number;
  lastPlacedSetupVertexId: string | null;
  discardQueue: string[];
  stealCandidateIds: string[];
  specialBuildQueue: string[];
  roadBuildingRemaining: number;
  activeTradeOffer: TradeOffer | null;
  bankResources: ResourceBag;
  devCardDeck: DevCardInstance[];
  longestRoadHolder: string | null;
  longestRoadLength: number;
  largestArmyHolder: string | null;
  largestArmySize: number;
  sixPlayerRuleVariant: SixPlayerRuleVariant;
  mapLayoutMode?: MapLayoutMode;
  friendlyRobber?: boolean;
  diceMode?: DiceMode;
  diceDeck?: [number, number][];
  targetVP?: TargetVP;
  pairedPartnerId?: string | null;
  isPairedTurn?: boolean;
  lastDiceRoll: [number, number] | null;
  rngSeed: string;
  rngCursor: number;
  winnerId: string | null;
  botTradeProposalsThisTurn: number;
  botActionsThisTurn: number;
  rejectedTradeSignatures: string[];
  lastBotSummary: BotDecisionSummary | null;
  moveReviewLog: MoveReviewEntry[];
  eventLog: GameEvent[];
  createdAtIso: string;
}

export type RoomSeatKind = 'open' | 'human' | 'bot';
export type SeatConnectionState = 'connected' | 'offline' | 'bot' | 'open';

export interface RoomSeatPublic {
  seatIndex: number;
  playerId: string;
  kind: RoomSeatKind;
  name: string;
  botLevel?: BotLevel;
  ready: boolean;
  isHost: boolean;
  connection: SeatConnectionState;
  disconnectedAtMs: number | null;
}

export interface RoomChatMessage {
  id: string;
  senderId: string | null;
  senderName: string;
  kind: 'chat' | 'system' | 'event';
  text: string;
  timestampIso: string;
}

export interface RoomRuleConfig {
  mode: BoardMode;
  playerCount: number;
  seed?: string;
  mapLayoutMode: MapLayoutMode;
  sixPlayerRuleVariant: SixPlayerRuleVariant;
  friendlyRobber: boolean;
  diceMode: DiceMode;
  targetVP: TargetVP;
  botSpeedMs: number;
}

export interface RoomSnapshotPublic {
  code: string;
  status: 'lobby' | 'playing' | 'ended';
  hostSeatIndex: number;
  canClaimHost: boolean;
  hostOfflineSec: number;
  config: RoomRuleConfig;
  seats: RoomSeatPublic[];
  chat: RoomChatMessage[];
  gameId: string | null;
  createdAtIso: string;
}

export type MoveGradeLabel =
  | 'BEST'
  | 'GOOD'
  | 'INACCURACY'
  | 'MISTAKE'
  | 'BLUNDER';

export type HabitFlag =
  | 'PASSED_WITH_8_PLUS_CARDS'
  | 'MISSED_AFFORDABLE_BUILD'
  | 'WEAK_SETUP_DIVERSITY'
  | 'SUBOPTIMAL_ROBBER_TARGET'
  | 'SELF_HARM_ROBBER'
  | 'FEEDING_LEADER_TRADE'
  | 'IGNORED_PORT_SYNERGY';

export const HABIT_LABELS: Readonly<Record<HabitFlag, string>> = {
  PASSED_WITH_8_PLUS_CARDS: 'Passed w/ 8+ cards',
  MISSED_AFFORDABLE_BUILD: 'Missed affordable build',
  WEAK_SETUP_DIVERSITY: 'Weak setup diversity',
  SUBOPTIMAL_ROBBER_TARGET: 'Suboptimal robber target',
  SELF_HARM_ROBBER: 'Blocked own tile',
  FEEDING_LEADER_TRADE: 'Fed leader via trade',
  IGNORED_PORT_SYNERGY: 'Ignored port synergy',
};

export interface CoachBoardTarget {
  type: 'vertex' | 'edge' | 'hex' | 'none';
  id?: string;
}

export interface CoachRecommendation {
  rank: 1 | 2 | 3;
  action: ClientAction;
  label: string;
  score: number;
  scoreDeltaFromBest: number;
  boardTarget: CoachBoardTarget;
  reason: string;
}

export interface PositionSnapshot {
  playerId: string;
  playerName: string;
  turnNumber: number;
  turnPhase: TurnPhase;
  currentVP: number;
  publicVP: number;
  productionPipsByResource: Record<TradeResourceType, number>;
  missingResources: TradeResourceType[];
  ownedPorts: PortType[];
  handSize: number;
  robberRisk: boolean;
  longestRoadStatus: string;
  largestArmyStatus: string;
  recommendedArchetype: BotArchetype;
  threats: {
    playerId: string;
    name: string;
    publicVP: number;
    note: string;
  }[];
  warnings: string[];
}

export interface MoveReviewEntry {
  id: string;
  playerId: string;
  turnNumber: number;
  phase: TurnPhase;
  actionType: ClientAction['type'];
  actionLabel: string;
  category: 'setup' | 'build' | 'robber' | 'trade' | 'dev' | 'pass';
  grade: MoveGradeLabel;
  chosenScore: number;
  bestScore: number;
  scoreDelta: number;
  bestAlternativeLabel: string;
  bestAlternativeReason: string;
  boardTarget: CoachBoardTarget;
  bestBoardTarget: CoachBoardTarget;
  habitFlags: HabitFlag[];
  summaryReason: string;
  gradingMs: number;
  timestampIso: string;
}

export interface CoachCategoryGrade {
  category: 'setup' | 'production-ports' | 'robber' | 'trade';
  label: string;
  score: number;
  letter: 'A+' | 'A' | 'B' | 'C' | 'D' | '—';
  movesCount: number;
}

export interface PostGameSummary {
  playerId: string;
  playerName: string;
  overallAccuracy: number;
  totalGradedMoves: number;
  countsByGrade: Record<MoveGradeLabel, number>;
  categoryGrades: CoachCategoryGrade[];
  topTurningPoints: MoveReviewEntry[];
  commonHabits: { flag: HabitFlag; count: number }[];
}

export interface CoachUsageStats {
  callsThisSession: number;
  cachedHits: number;
  lastLatencyMs: number;
  model: string;
  keyConfigured: boolean;
}

export type CoachSource = 'gemini' | 'local-fallback';

export interface CoachAdviceResponse {
  ok: true;
  recommendations: CoachRecommendation[];
  snapshot: PositionSnapshot;
  explanation: string;
  source: CoachSource;
  cached: boolean;
  usage: CoachUsageStats;
}

export interface CoachExplainResponse {
  ok: true;
  entry: MoveReviewEntry;
  explanation: string;
  source: CoachSource;
  cached: boolean;
  usage: CoachUsageStats;
}

export interface CoachAskResponse {
  ok: true;
  question: string;
  answer: string;
  snapshot: PositionSnapshot;
  source: CoachSource;
  cached: boolean;
  usage: CoachUsageStats;
}

export interface CoachPostGameResponse {
  ok: true;
  summary: PostGameSummary;
  report: string;
  source: CoachSource;
  cached: boolean;
  usage: CoachUsageStats;
}

export interface HoverCoachMarker {
  rank: 1 | 2 | 3;
  target: CoachBoardTarget;
}

export interface BotDecisionSummary {
  playerId: string;
  playerName: string;
  botLevel: BotLevel;
  actionType: ClientAction['type'];
  label: string;
  reason: string;
  score: number;
  archetype: BotArchetype;
  decisionMs: number;
  topAlternatives: {
    label: string;
    score: number;
    reason: string;
  }[];
  turnNumber: number;
}

export interface WinRateByLevelEntry {
  level: BotLevel;
  label: string;
  wins: number;
  gamesPlayed: number;
  winRate: number;
}

export interface StressTestMatchLog {
  gameIndex: number;
  mode: BoardMode;
  seed: string;
  turns: number;
  winnerLevel: BotLevel | null;
  winnerName: string | null;
  status: 'completed' | 'soft-lock' | 'crash' | 'illegal-action';
  error?: string;
}

export interface StressTestReport {
  totalGames: number;
  completedGames: number;
  crashes: number;
  illegalActions: number;
  softLocks: number;
  avgTurns: number;
  totalRuntimeMs: number;
  winRateByLevel: WinRateByLevelEntry[];
  sampleMatchLogs: StressTestMatchLog[];
  allPassed: boolean;
  ranAtIso: string;
}

/**
 * Single authoritative multi-actor helper mirrored from backend validator.ts.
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
      // During the paired part of a turn, "player 2" is the one acting.
      return state.isPairedTurn && state.pairedPartnerId ? state.pairedPartnerId : state.activePlayerId;
    case 'PRE_ROLL':
    default:
      return state.activePlayerId;
  }
}

export type ClientAction =
  | { type: 'PLACE_SETTLEMENT'; playerId: string; vertexId: string }
  | { type: 'PLACE_ROAD'; playerId: string; edgeId: string }
  | { type: 'UPGRADE_CITY'; playerId: string; vertexId: string }
  | { type: 'ROLL_DICE'; playerId: string }
  | { type: 'DISCARD_RESOURCES'; playerId: string; resources: ResourceBag }
  | { type: 'MOVE_ROBBER'; playerId: string; targetHexId: string }
  | { type: 'STEAL_RESOURCE'; playerId: string; victimPlayerId: string }
  | { type: 'BUY_DEV_CARD'; playerId: string }
  | { type: 'PLAY_KNIGHT'; playerId: string; cardId: string }
  | { type: 'PLAY_ROAD_BUILDING'; playerId: string; cardId: string }
  | {
      type: 'PLAY_YEAR_OF_PLENTY';
      playerId: string;
      cardId: string;
      resource1: TradeResourceType;
      resource2: TradeResourceType;
    }
  | {
      type: 'PLAY_MONOPOLY';
      playerId: string;
      cardId: string;
      resource: TradeResourceType;
    }
  | {
      type: 'MARITIME_TRADE';
      playerId: string;
      giveResource: TradeResourceType;
      giveAmount: number;
      receiveResource: TradeResourceType;
    }
  | {
      type: 'PROPOSE_TRADE';
      playerId: string;
      targetPlayerIds?: string[];
      give: ResourceBag;
      receive: ResourceBag;
    }
  | {
      type: 'RESPOND_TRADE';
      playerId: string;
      offerId: string;
      response: 'accept' | 'reject' | 'counter';
      counterGive?: ResourceBag;
      counterReceive?: ResourceBag;
    }
  | {
      type: 'FINALIZE_TRADE';
      playerId: string;
      offerId: string;
      partnerPlayerId: string;
    }
  | { type: 'CANCEL_TRADE'; playerId: string; offerId?: string }
  | { type: 'END_TURN'; playerId: string }
  | { type: 'PASS_SPECIAL_BUILD'; playerId: string }
  | { type: 'PASS_PAIRED_TURN'; playerId: string };

export interface GameApiResponse {
  ok?: boolean;
  error?: string;
  state: GameState;
  events?: GameEvent[];
  legalActionsByPlayer: Record<string, LegalActions>;
  lastMoveGrade?: MoveReviewEntry | null;
}

export interface AiStepApiResponse {
  ok: boolean;
  error?: string;
  state: GameState;
  legalActionsByPlayer: Record<string, LegalActions>;
  appliedAction?: ClientAction;
  events?: GameEvent[];
  botSummary?: BotDecisionSummary;
}

export interface HealthResponse {
  status: string;
  engineVersion: string;
  uptimeSec: number;
  geminiKeyConfigured: boolean;
  timestamp: string;
}

export interface CoachPingResponse {
  status: 'ready' | 'unconfigured' | 'error';
  configured: boolean;
  reachable: boolean;
  model: string;
  latencyMs: number;
  message: string;
  checkedAtIso: string;
}

export interface DiagnosticCheck {
  id: string;
  category: 'topology' | 'ports' | 'determinism' | 'balance' | 'robber' | 'rules' | 'coach' | 'variants' | 'multiplayer';
  label: string;
  description: string;
  passed: boolean;
  totalTested: number;
  failureCount: number;
  detail: string;
}

export interface DiagnosticsReport {
  engineVersion: string;
  seedCount: number;
  seedsPerMode: number;
  executionTimeMs: number;
  allPassed: boolean;
  totalChecks: number;
  passedChecks: number;
  failedChecks: number;
  checks: DiagnosticCheck[];
  sampleSeeds4p: string[];
  sampleSeeds6p: string[];
  ranAtIso: string;
}
