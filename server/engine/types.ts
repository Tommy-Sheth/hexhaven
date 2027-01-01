/**
 * Pure immutable domain types for Hexhaven.
 * Zero DOM / React imports — shared across backend engine and API contracts.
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

export type DiceCard = readonly [number, number];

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
  readonly id: string;
  readonly type: DevCardType;
  readonly boughtTurnNumber: number;
}

export type BotLevel = 1 | 2 | 3 | 4 | 5;

export type BotArchetype = 'balanced' | 'city-dev-rush' | 'road-expansion';

export interface SeatConfig {
  readonly name?: string;
  readonly type: 'human' | 'bot';
  readonly botLevel?: BotLevel;
}

export type PlayerColor =
  | 'crimson'
  | 'azure'
  | 'amber'
  | 'emerald'
  | 'violet'
  | 'slate';

export const PLAYER_COLORS: readonly PlayerColor[] = [
  'crimson',
  'azure',
  'amber',
  'emerald',
  'violet',
  'slate',
];

export interface AxialCoord {
  readonly q: number;
  readonly r: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

export interface LatticeCoord {
  readonly lx: number;
  readonly ly: number;
}

export interface Hex {
  readonly id: string;
  readonly q: number;
  readonly r: number;
  readonly resource: ResourceType;
  readonly numberToken: number | null;
  readonly pips: number;
  readonly center: Point2D;
  readonly vertexIds: readonly string[]; // clockwise N, NE, SE, S, SW, NW
  readonly edgeIds: readonly string[]; // clockwise matching edge i -> corner i..(i+1)%6
  readonly neighborHexIds: readonly string[];
  readonly animDelaySec: number; // deterministic staggered animation delay
}

export interface Vertex {
  readonly id: string;
  readonly lattice: LatticeCoord;
  readonly position: Point2D;
  readonly adjacentHexIds: readonly string[];
  readonly adjacentVertexIds: readonly string[];
  readonly edgeIds: readonly string[];
  readonly isCoastal: boolean;
  readonly portId: string | null;
  readonly totalPips: number;
  readonly ownerId: string | null;
  readonly building: 'none' | 'settlement' | 'city';
}

export interface Edge {
  readonly id: string;
  readonly v1: string;
  readonly v2: string;
  readonly adjacentHexIds: readonly string[];
  readonly isCoastal: boolean;
  readonly portId: string | null;
  readonly ownerId: string | null;
  readonly hasRoad: boolean;
}

export interface Port {
  readonly id: string;
  readonly edgeId: string;
  readonly vertexIds: readonly [string, string];
  readonly coastalHexId: string;
  readonly type: PortType;
  readonly ratio: 2 | 3;
  readonly label: string; // e.g., "2:1 Ore Port" or "3:1 Any Port"
  readonly outwardNormal: Point2D;
  readonly midpoint: Point2D;
  readonly dockPosition: Point2D;
  readonly animDelaySec: number;
}

export interface ResourceBag {
  readonly wood: number;
  readonly sheep: number;
  readonly wheat: number;
  readonly brick: number;
  readonly ore: number;
}

export interface PieceSupply {
  readonly settlements: number; // max 5
  readonly cities: number; // max 4
  readonly roads: number; // max 15
}

export interface Player {
  readonly id: string;
  readonly name: string;
  readonly color: PlayerColor;
  readonly seatIndex: number;
  readonly isBot: boolean;
  readonly botLevel?: BotLevel;
  readonly resources: ResourceBag;
  readonly devCards: readonly DevCardInstance[];
  readonly cardCount?: number; // Populated when hand is sanitized for privacy
  readonly devCardCount?: number; // Populated when hand is sanitized for privacy
  readonly isHandHidden?: boolean;
  readonly playedKnights: number;
  readonly devCardPlayedThisTurn: boolean;
  readonly remainingPieces: PieceSupply;
  readonly longestRoadLength: number;
  readonly publicVictoryPoints: number;
  readonly totalVictoryPoints: number; // includes unrevealed VP dev cards
  readonly hasPortTypes: readonly PortType[];
  readonly pendingDiscardCount: number;
}

export interface BoardBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly width: number;
  readonly height: number;
}

export interface BoardStats {
  readonly hexCount: number;
  readonly vertexCount: number;
  readonly edgeCount: number;
  readonly coastalEdgeCount: number;
  readonly portCount: number;
  readonly distinctPortVertexCount: number;
  readonly maxVertexPips: number;
  readonly topPipValue: number;
  readonly topPipVertexIds: readonly string[];
  readonly resourceCounts: Readonly<Record<ResourceType, number>>;
  readonly tokenCounts: Readonly<Record<string, number>>;
  readonly portCounts: Readonly<Record<PortType, number>>;
  readonly hexSize: number;
  readonly attemptsUsed: number;
  readonly generationTimeMs: number;
}

export interface BoardState {
  readonly mode: BoardMode;
  readonly seed: string;
  readonly engineVersion: string;
  readonly layoutMode?: MapLayoutMode;
  readonly robberHexId: string;
  readonly hexes: readonly Hex[];
  readonly vertices: readonly Vertex[];
  readonly edges: readonly Edge[];
  readonly ports: readonly Port[];
  readonly bounds: BoardBounds;
  readonly stats: BoardStats;
}

export type TradeResponseStatus = 'pending' | 'accepted' | 'rejected' | 'countered';

export interface TradeOffer {
  readonly id: string;
  readonly fromPlayerId: string;
  readonly targetPlayerIds: readonly string[];
  readonly give: ResourceBag;
  readonly receive: ResourceBag;
  readonly responses: Readonly<Record<string, TradeResponseStatus>>;
  readonly status: 'open' | 'accepted' | 'rejected' | 'cancelled' | 'finalized';
  readonly isCounter: boolean;
  readonly parentOfferId: string | null;
}

export type GameEventType =
  | 'GAME_STARTED'
  | 'SETUP_SETTLEMENT_PLACED'
  | 'SETUP_ROAD_PLACED'
  | 'STARTING_RESOURCES'
  | 'DICE_ROLLED'
  | 'RESOURCES_PRODUCED'
  | 'BANK_SHORTAGE'
  | 'DISCARD_REQUIRED'
  | 'RESOURCES_DISCARDED'
  | 'ROBBER_MOVED'
  | 'STEAL_SKIPPED'
  | 'RESOURCE_STOLEN'
  | 'SETTLEMENT_BUILT'
  | 'ROAD_BUILT'
  | 'CITY_UPGRADED'
  | 'DEV_CARD_BOUGHT'
  | 'DEV_CARD_PLAYED'
  | 'LONGEST_ROAD_CHANGED'
  | 'LARGEST_ARMY_CHANGED'
  | 'MARITIME_TRADE'
  | 'TRADE_PROPOSED'
  | 'TRADE_RESPONDED'
  | 'TRADE_FINALIZED'
  | 'TRADE_CANCELLED'
  | 'TURN_ENDED'
  | 'SPECIAL_BUILD_START'
  | 'SPECIAL_BUILD_PASSED'
  | 'PAIRED_PLAYER_START'
  | 'PAIRED_PLAYER_PASSED'
  | 'DICE_DECK_RESHUFFLED'
  | 'GAME_OVER';

export interface GameEvent {
  readonly id: string;
  readonly type: GameEventType;
  readonly turnNumber: number;
  readonly actorPlayerId: string | null;
  readonly message: string;
  readonly timestampIso: string;
}

export interface LegalActions {
  readonly playerId: string;
  readonly mustAct: boolean;
  readonly canRollDice: boolean;
  readonly canDiscard: boolean;
  readonly discardCountRequired: number;
  readonly canMoveRobber: boolean;
  readonly legalRobberHexIds: readonly string[];
  readonly canSteal: boolean;
  readonly stealCandidateIds: readonly string[];
  readonly canPlaceSettlement: boolean;
  readonly legalSettlementVertexIds: readonly string[];
  readonly canPlaceRoad: boolean;
  readonly legalRoadEdgeIds: readonly string[];
  readonly canUpgradeCity: boolean;
  readonly legalCityVertexIds: readonly string[];
  readonly canBuyDevCard: boolean;
  readonly playableDevCardIds: readonly string[];
  readonly canMaritimeTrade: boolean;
  readonly portRates: Readonly<Record<TradeResourceType, 2 | 3 | 4>>;
  readonly canProposeTrade: boolean;
  readonly canRespondTrade: boolean;
  readonly canFinalizeTrade: boolean;
  readonly canCancelTrade: boolean;
  readonly canEndTurn: boolean;
  readonly canPassSpecialBuild: boolean;
  readonly canPassPairedTurn: boolean;
}

export interface GameState {
  readonly gameId: string;
  readonly board: BoardState;
  readonly players: readonly Player[];
  readonly activePlayerId: string | null;
  readonly currentActorPlayerId: string | null; // whoever must act next (for hotseat/turns)
  readonly turnNumber: number;
  readonly turnPhase: TurnPhase;
  readonly robberReturnPhase: 'PRE_ROLL' | 'MAIN_PHASE' | 'PAIRED_PLAYER_PHASE';
  readonly hasRolledThisTurn: boolean;
  readonly setupOrder: readonly string[]; // e.g. [p1, p2, p3, p4, p4, p3, p2, p1]
  readonly setupIndex: number;
  readonly lastPlacedSetupVertexId: string | null;
  readonly discardQueue: readonly string[];
  readonly stealCandidateIds: readonly string[];
  readonly specialBuildQueue: readonly string[];
  readonly roadBuildingRemaining: number;
  readonly activeTradeOffer: TradeOffer | null;
  readonly bankResources: ResourceBag;
  readonly devCardDeck: readonly DevCardInstance[];
  readonly longestRoadHolder: string | null;
  readonly longestRoadLength: number;
  readonly largestArmyHolder: string | null;
  readonly largestArmySize: number;
  readonly sixPlayerRuleVariant: SixPlayerRuleVariant;
  readonly mapLayoutMode: MapLayoutMode;
  readonly friendlyRobber: boolean;
  readonly diceMode: DiceMode;
  readonly diceDeck: readonly DiceCard[];
  readonly targetVP: TargetVP;
  readonly pairedPartnerId: string | null;
  readonly isPairedTurn: boolean;
  readonly lastDiceRoll: readonly [number, number] | null;
  readonly rngSeed: string;
  readonly rngCursor: number;
  readonly winnerId: string | null;
  readonly botTradeProposalsThisTurn: number;
  readonly botActionsThisTurn: number;
  readonly rejectedTradeSignatures: readonly string[];
  readonly lastBotSummary: BotDecisionSummary | null;
  readonly moveReviewLog: readonly MoveReviewEntry[];
  readonly eventLog: readonly GameEvent[];
  readonly createdAtIso: string;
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

export type CoachTargetType = 'vertex' | 'edge' | 'hex' | 'none';

export interface CoachBoardTarget {
  readonly type: CoachTargetType;
  readonly id?: string;
}

export interface CoachRecommendation {
  readonly rank: 1 | 2 | 3;
  readonly action: ClientAction;
  readonly label: string;
  readonly score: number;
  readonly scoreDeltaFromBest: number;
  readonly boardTarget: CoachBoardTarget;
  readonly reason: string;
}

export interface PositionSnapshot {
  readonly playerId: string;
  readonly playerName: string;
  readonly turnNumber: number;
  readonly turnPhase: TurnPhase;
  readonly currentVP: number;
  readonly publicVP: number;
  readonly productionPipsByResource: Readonly<Record<TradeResourceType, number>>;
  readonly missingResources: readonly TradeResourceType[];
  readonly ownedPorts: readonly PortType[];
  readonly handSize: number;
  readonly robberRisk: boolean;
  readonly longestRoadStatus: string;
  readonly largestArmyStatus: string;
  readonly recommendedArchetype: BotArchetype;
  readonly threats: readonly {
    readonly playerId: string;
    readonly name: string;
    readonly publicVP: number;
    readonly note: string;
  }[];
  readonly warnings: readonly string[];
}

export interface MoveReviewEntry {
  readonly id: string;
  readonly playerId: string;
  readonly turnNumber: number;
  readonly phase: TurnPhase;
  readonly actionType: ClientAction['type'];
  readonly actionLabel: string;
  readonly category: 'setup' | 'build' | 'robber' | 'trade' | 'dev' | 'pass';
  readonly grade: MoveGradeLabel;
  readonly chosenScore: number;
  readonly bestScore: number;
  readonly scoreDelta: number; // >= 0 (best - chosen)
  readonly bestAlternativeLabel: string;
  readonly bestAlternativeReason: string;
  readonly boardTarget: CoachBoardTarget;
  readonly bestBoardTarget: CoachBoardTarget;
  readonly habitFlags: readonly HabitFlag[];
  readonly summaryReason: string;
  readonly gradingMs: number;
  readonly timestampIso: string;
}

export interface CoachCategoryGrade {
  readonly category: 'setup' | 'production-ports' | 'robber' | 'trade';
  readonly label: string;
  readonly score: number; // 0..100
  readonly letter: 'A+' | 'A' | 'B' | 'C' | 'D' | '—';
  readonly movesCount: number;
}

export interface PostGameSummary {
  readonly playerId: string;
  readonly playerName: string;
  readonly overallAccuracy: number; // 0..100
  readonly totalGradedMoves: number;
  readonly countsByGrade: Readonly<Record<MoveGradeLabel, number>>;
  readonly categoryGrades: readonly CoachCategoryGrade[];
  readonly topTurningPoints: readonly MoveReviewEntry[];
  readonly commonHabits: readonly { readonly flag: HabitFlag; readonly count: number }[];
}

export interface CoachUsageStats {
  readonly callsThisSession: number;
  readonly cachedHits: number;
  readonly lastLatencyMs: number;
  readonly model: string;
  readonly keyConfigured: boolean;
}

export type CoachSource = 'gemini' | 'local-fallback';

export interface CoachAdviceResponse {
  readonly ok: true;
  readonly recommendations: readonly CoachRecommendation[];
  readonly snapshot: PositionSnapshot;
  readonly explanation: string;
  readonly source: CoachSource;
  readonly cached: boolean;
  readonly usage: CoachUsageStats;
}

export interface CoachExplainResponse {
  readonly ok: true;
  readonly entry: MoveReviewEntry;
  readonly explanation: string;
  readonly source: CoachSource;
  readonly cached: boolean;
  readonly usage: CoachUsageStats;
}

export interface CoachAskResponse {
  readonly ok: true;
  readonly question: string;
  readonly answer: string;
  readonly snapshot: PositionSnapshot;
  readonly source: CoachSource;
  readonly cached: boolean;
  readonly usage: CoachUsageStats;
}

export interface CoachPostGameResponse {
  readonly ok: true;
  readonly summary: PostGameSummary;
  readonly report: string;
  readonly source: CoachSource;
  readonly cached: boolean;
  readonly usage: CoachUsageStats;
}

export interface StateEvaluation {
  readonly playerId: string;
  readonly totalScore: number;
  readonly vpScore: number;
  readonly productionPipsByResource: Readonly<Record<TradeResourceType, number>>;
  readonly resourceDiversity: number;
  readonly portSynergy: number;
  readonly expansionSpots: number;
  readonly longestRoadProgress: number;
  readonly largestArmyProgress: number;
  readonly robberRiskPenalty: number;
  readonly devCardValue: number;
  readonly archetypeFit: number;
  readonly archetype: BotArchetype;
}

export interface RankedAction {
  readonly action: ClientAction;
  readonly score: number;
  readonly reason: string;
  readonly category: 'setup' | 'roll' | 'build' | 'dev' | 'trade' | 'robber' | 'discard' | 'pass';
}

export interface BotDecisionSummary {
  readonly playerId: string;
  readonly playerName: string;
  readonly botLevel: BotLevel;
  readonly actionType: ClientAction['type'];
  readonly label: string;
  readonly reason: string;
  readonly score: number;
  readonly archetype: BotArchetype;
  readonly decisionMs: number;
  readonly topAlternatives: readonly {
    readonly label: string;
    readonly score: number;
    readonly reason: string;
  }[];
  readonly turnNumber: number;
}

export interface WinRateByLevelEntry {
  readonly level: BotLevel;
  readonly label: string;
  readonly wins: number;
  readonly gamesPlayed: number;
  readonly winRate: number; // 0..100
}

export interface StressTestMatchLog {
  readonly gameIndex: number;
  readonly mode: BoardMode;
  readonly seed: string;
  readonly turns: number;
  readonly winnerLevel: BotLevel | null;
  readonly winnerName: string | null;
  readonly status: 'completed' | 'soft-lock' | 'crash' | 'illegal-action';
  readonly error?: string;
}

export interface StressTestReport {
  readonly totalGames: number;
  readonly completedGames: number;
  readonly crashes: number;
  readonly illegalActions: number;
  readonly softLocks: number;
  readonly avgTurns: number;
  readonly totalRuntimeMs: number;
  readonly winRateByLevel: readonly WinRateByLevelEntry[];
  readonly sampleMatchLogs: readonly StressTestMatchLog[];
  readonly allPassed: boolean;
  readonly ranAtIso: string;
}

/**
 * Discriminated union of authoritative client-to-engine intents.
 */
export type ClientAction =
  | { readonly type: 'PLACE_SETTLEMENT'; readonly playerId: string; readonly vertexId: string }
  | { readonly type: 'PLACE_ROAD'; readonly playerId: string; readonly edgeId: string }
  | { readonly type: 'UPGRADE_CITY'; readonly playerId: string; readonly vertexId: string }
  | { readonly type: 'ROLL_DICE'; readonly playerId: string }
  | { readonly type: 'DISCARD_RESOURCES'; readonly playerId: string; readonly resources: ResourceBag }
  | { readonly type: 'MOVE_ROBBER'; readonly playerId: string; readonly targetHexId: string }
  | { readonly type: 'STEAL_RESOURCE'; readonly playerId: string; readonly victimPlayerId: string }
  | { readonly type: 'BUY_DEV_CARD'; readonly playerId: string }
  | { readonly type: 'PLAY_KNIGHT'; readonly playerId: string; readonly cardId: string }
  | { readonly type: 'PLAY_ROAD_BUILDING'; readonly playerId: string; readonly cardId: string }
  | {
      readonly type: 'PLAY_YEAR_OF_PLENTY';
      readonly playerId: string;
      readonly cardId: string;
      readonly resource1: TradeResourceType;
      readonly resource2: TradeResourceType;
    }
  | {
      readonly type: 'PLAY_MONOPOLY';
      readonly playerId: string;
      readonly cardId: string;
      readonly resource: TradeResourceType;
    }
  | {
      readonly type: 'MARITIME_TRADE';
      readonly playerId: string;
      readonly giveResource: TradeResourceType;
      readonly giveAmount: number;
      readonly receiveResource: TradeResourceType;
    }
  | {
      readonly type: 'PROPOSE_TRADE';
      readonly playerId: string;
      readonly targetPlayerIds?: readonly string[];
      readonly give: ResourceBag;
      readonly receive: ResourceBag;
    }
  | {
      readonly type: 'RESPOND_TRADE';
      readonly playerId: string;
      readonly offerId: string;
      readonly response: 'accept' | 'reject' | 'counter';
      readonly counterGive?: ResourceBag; // from active player's perspective OR responder's: responder gives counterGive, receives counterReceive
      readonly counterReceive?: ResourceBag;
    }
  | {
      readonly type: 'FINALIZE_TRADE';
      readonly playerId: string;
      readonly offerId: string;
      readonly partnerPlayerId: string;
    }
  | { readonly type: 'CANCEL_TRADE'; readonly playerId: string; readonly offerId?: string }
  | { readonly type: 'END_TURN'; readonly playerId: string }
  | { readonly type: 'PASS_SPECIAL_BUILD'; readonly playerId: string }
  | { readonly type: 'PASS_PAIRED_TURN'; readonly playerId: string };

export interface ApplyActionResult {
  readonly ok: boolean;
  readonly state: GameState;
  readonly events: readonly GameEvent[];
  readonly error?: string;
}

export interface RobberValidationResult {
  readonly valid: boolean;
  readonly reason?: string;
}

export interface DiagnosticCheck {
  readonly id: string;
  readonly category: 'topology' | 'ports' | 'determinism' | 'balance' | 'robber' | 'rules' | 'coach' | 'variants' | 'multiplayer';
  readonly label: string;
  readonly description: string;
  readonly passed: boolean;
  readonly totalTested: number;
  readonly failureCount: number;
  readonly detail: string;
}

export interface DiagnosticsReport {
  readonly engineVersion: string;
  readonly seedCount: number;
  readonly seedsPerMode: number;
  readonly executionTimeMs: number;
  readonly allPassed: boolean;
  readonly totalChecks: number;
  readonly passedChecks: number;
  readonly failedChecks: number;
  readonly checks: readonly DiagnosticCheck[];
  readonly sampleSeeds4p: readonly string[];
  readonly sampleSeeds6p: readonly string[];
  readonly ranAtIso: string;
}
