import { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Award,
  Bot,
  Castle,
  ChevronLeft,
  ChevronRight,
  Dices,
  EyeOff,
  FileJson,
  Hammer,
  Home,
  Layers,
  Minus,
  Pause,
  Play,
  Plus,
  Route,
  ScrollText,
  Shield,
  SkipForward,
  Sparkles,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import {
  BOT_LEVEL_INFO,
  BOT_SPEED_OPTIONS,
  EMPTY_BAG,
  HABIT_LABELS,
  PLAYER_COLOR_META,
  TRADE_RESOURCES,
  getNextActingPlayerId,
  type BotDecisionSummary,
  type ClientAction,
  type CoachPostGameResponse,
  type DevCardInstance,
  type GameState,
  type LegalActions,
  type MoveReviewEntry,
  type Player,
  type ResourceBag,
  type RoomSnapshotPublic,
  type RoundApprovalMode,
  type TradeResourceType,
} from '../types';
import { RESOURCE_META, ResourceSwatchIcon } from './ResourceIcons';
import { BuildCostDots, DevPlayingCard, ResourcePlayingCard } from './ResourceCards';
import { TradeModal } from './TradeModal';
import { MOVE_GRADE_META } from './coachMeta';

export type BuildTool = 'none' | 'road' | 'settlement' | 'city';

interface GameHudProps {
  game: GameState;
  legalByPlayer: Record<string, LegalActions>;
  activeSeatId: string;
  onSelectSeat: (playerId: string) => void;
  buildTool: BuildTool;
  onBuildToolChange: (tool: BuildTool) => void;
  onDispatch: (action: ClientAction) => Promise<boolean>;
  onRematch: () => void;
  onNewSetup: () => void;
  botThinking?: boolean;
  botsPaused?: boolean;
  botSpeedMs?: number;
  roundApprovalMode?: RoundApprovalMode;
  onBotSpeedChange?: (ms: number) => void;
  onRoundApprovalModeChange?: (mode: RoundApprovalMode) => void;
  onToggleBotsPaused?: () => void;
  onStepBotOnce?: () => void;
  botHistory?: BotDecisionSummary[];
  isSpectator?: boolean;
  initialLogOpen?: boolean;
  waitingApprovalLabel?: string | null;
  onApproveProceed?: () => void;
  onDisableRoundHold?: () => void;
  coachEnabled?: boolean;
  lastMoveGrade?: MoveReviewEntry | null;
  onDismissMoveGrade?: () => void;
  onExplainGrade?: (entry: MoveReviewEntry) => void;
  postGameReport?: CoachPostGameResponse | null;
  postGameLoading?: boolean;
  onGeneratePostGameReport?: () => void;
  onOpenTurningPoint?: (entry: MoveReviewEntry) => void;
  isMultiplayerRoom?: boolean;
  multiplayerViewerId?: string | null;
  roomSeats?: RoomSnapshotPublic['seats'];
  onExportSummary?: () => void;
}

const PIP_COORDS: Record<number, Array<[number, number]>> = {
  1: [[50, 50]],
  2: [
    [27, 27],
    [73, 73],
  ],
  3: [
    [27, 27],
    [50, 50],
    [73, 73],
  ],
  4: [
    [27, 27],
    [73, 27],
    [27, 73],
    [73, 73],
  ],
  5: [
    [27, 27],
    [73, 27],
    [50, 50],
    [27, 73],
    [73, 73],
  ],
  6: [
    [28, 23],
    [72, 23],
    [28, 50],
    [72, 50],
    [28, 77],
    [72, 77],
  ],
};

function ChunkyDie({
  value,
  rolling,
  tone = 'ivory',
}: {
  value: number;
  rolling: boolean;
  tone?: 'ivory' | 'amber';
}) {
  const safeVal = Math.min(6, Math.max(1, value));
  const pips = PIP_COORDS[safeVal] ?? PIP_COORDS[1];
  const isRedPip = safeVal === 1 || safeVal === 6;

  return (
    <div
      className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 select-none ${
        rolling ? 'anim-dice-tumble' : ''
      }`}
      style={{
        background:
          tone === 'amber'
            ? 'linear-gradient(145deg, #FCE3A1 0%, #DFAA42 100%)'
            : 'linear-gradient(145deg, #FFFBF2 0%, #E7D8B9 100%)',
        border: tone === 'amber' ? '2px solid #8A5A12' : '2px solid #967247',
        boxShadow:
          'inset 0 2px 2px rgba(255,255,255,0.75), inset 0 -2px 3px rgba(80,50,20,0.22), 0 5px 12px rgba(0,0,0,0.52)',
      }}
      aria-label={`Die showing ${safeVal}`}
    >
      <svg viewBox="0 0 100 100" className="w-8 h-8" aria-hidden="true">
        {pips.map(([cx, cy], i) => (
          <circle
            key={i}
            cx={cx}
            cy={cy}
            r={safeVal === 1 ? 12 : 9.5}
            fill={isRedPip ? '#9E1F1F' : '#241811'}
          />
        ))}
      </svg>
    </div>
  );
}

function PlayerCrestShield({ colorHex, active }: { colorHex: string; active: boolean }) {
  return (
    <svg viewBox="0 0 28 32" className="w-6 h-7 shrink-0" aria-hidden="true">
      <path
        d="M14 2 L25 6 V15.5 C25 22.8 20.1 27.9 14 30 C7.9 27.9 3 22.8 3 15.5 V6 Z"
        fill={colorHex}
        stroke={active ? '#FDE68A' : '#B58D54'}
        strokeWidth={active ? '2.4' : '1.8'}
      />
      <path
        d="M14 5.2 L22 8.1 V15.2 C22 20.6 18.4 24.5 14 26.3"
        fill="none"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.2"
      />
      <circle cx="14" cy="14" r="3" fill="rgba(255,250,235,0.72)" />
    </svg>
  );
}

function bagTotal(bag: ResourceBag): number {
  return bag.wood + bag.brick + bag.sheep + bag.wheat + bag.ore;
}

function getDisplayCardCount(p: Player): number {
  return p.cardCount ?? bagTotal(p.resources);
}

function summarizeBag(bag: ResourceBag): string {
  const parts: string[] = [];
  for (const r of TRADE_RESOURCES) {
    if (bag[r] > 0) parts.push(`${bag[r]} ${RESOURCE_META[r].label}`);
  }
  return parts.join(', ') || 'nothing';
}

export function GameHud({
  game,
  legalByPlayer,
  activeSeatId,
  onSelectSeat,
  buildTool,
  onBuildToolChange,
  onDispatch,
  onRematch,
  onNewSetup,
  botThinking = false,
  botsPaused = false,
  botSpeedMs = 650,
  roundApprovalMode = 'off',
  onBotSpeedChange,
  onRoundApprovalModeChange,
  onToggleBotsPaused,
  onStepBotOnce,
  botHistory = [],
  isSpectator = false,
  initialLogOpen = false,
  waitingApprovalLabel = null,
  onApproveProceed,
  onDisableRoundHold,
  coachEnabled = false,
  lastMoveGrade = null,
  onDismissMoveGrade,
  onExplainGrade,
  postGameReport = null,
  postGameLoading = false,
  onGeneratePostGameReport,
  onOpenTurningPoint,
  isMultiplayerRoom = false,
  multiplayerViewerId = null,
  roomSeats,
  onExportSummary,
}: GameHudProps) {
  const [tradeOpen, setTradeOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(initialLogOpen);
  const [logTab, setLogTab] = useState<'events' | 'ai'>(isSpectator ? 'ai' : 'events');
  const [diceRolling, setDiceRolling] = useState(false);
  const [discardBag, setDiscardBag] = useState<ResourceBag>({ ...EMPTY_BAG });
  const [yopCardId, setYopCardId] = useState<string | null>(null);
  const [yopRes1, setYopRes1] = useState<TradeResourceType>('wood');
  const [yopRes2, setYopRes2] = useState<TradeResourceType>('ore');
  const [monoCardId, setMonoCardId] = useState<string | null>(null);
  const [monoRes, setMonoRes] = useState<TradeResourceType>('wheat');

  const [counterMode, setCounterMode] = useState(false);
  const [counterGive, setCounterGive] = useState<ResourceBag>({ ...EMPTY_BAG });
  const [counterReceive, setCounterReceive] = useState<ResourceBag>({ ...EMPTY_BAG });

  const seatPlayer =
    (multiplayerViewerId
      ? game.players.find((p) => p.id === multiplayerViewerId)
      : game.players.find((p) => p.id === activeSeatId)) ?? game.players[0];
  const legal = legalByPlayer[seatPlayer.id];
  const nextActorId = getNextActingPlayerId(game) ?? game.currentActorPlayerId;
  const activeActor = game.players.find((p) => p.id === nextActorId);
  const latestBot =
    game.lastBotSummary ?? (botHistory.length > 0 ? botHistory[botHistory.length - 1] : null);
  const hasAnyBots = game.players.some((p) => p.isBot);
  const targetVP = game.targetVP ?? 10;

  useEffect(() => {
    if (isSpectator) {
      setLogOpen(true);
      setLogTab('ai');
    }
  }, [isSpectator, game.gameId]);

  useEffect(() => {
    setDiscardBag({ ...EMPTY_BAG });
  }, [game.turnPhase, nextActorId]);

  useEffect(() => {
    setCounterMode(false);
    setCounterGive({ ...EMPTY_BAG });
    setCounterReceive({ ...EMPTY_BAG });
  }, [game.activeTradeOffer?.id]);

  // Brief tumble animation whenever lastDiceRoll updates (even from opponent or bot rolls!)
  const rollKey = game.lastDiceRoll ? `${game.turnNumber}-${game.lastDiceRoll[0]}-${game.lastDiceRoll[1]}` : '';
  useEffect(() => {
    if (!rollKey) return;
    setDiceRolling(true);
    const t = window.setTimeout(() => setDiceRolling(false), 450);
    return () => window.clearTimeout(t);
  }, [rollKey]);

  const handleRollDice = async () => {
    setDiceRolling(true);
    await onDispatch({ type: 'ROLL_DICE', playerId: seatPlayer.id });
    window.setTimeout(() => setDiceRolling(false), 450);
  };

  const handlePlayDevCard = async (card: DevCardInstance) => {
    if (card.type === 'knight') {
      await onDispatch({ type: 'PLAY_KNIGHT', playerId: seatPlayer.id, cardId: card.id });
    } else if (card.type === 'road-building') {
      await onDispatch({
        type: 'PLAY_ROAD_BUILDING',
        playerId: seatPlayer.id,
        cardId: card.id,
      });
    } else if (card.type === 'year-of-plenty') {
      setYopCardId(card.id);
    } else if (card.type === 'monopoly') {
      setMonoCardId(card.id);
    }
  };

  const openOffer = game.activeTradeOffer;
  const offerSender = openOffer
    ? game.players.find((p) => p.id === openOffer.fromPlayerId)
    : null;

  const canAffordYoP =
    yopRes1 === yopRes2
      ? game.bankResources[yopRes1] >= 2
      : game.bankResources[yopRes1] >= 1 && game.bankResources[yopRes2] >= 1;

  const winner = game.winnerId
    ? game.players.find((p) => p.id === game.winnerId)
    : null;

  const phaseLabel: Record<GameState['turnPhase'], string> = {
    MAP_PREVIEW: 'Preview',
    SETUP_R1_SETTLEMENT: 'Setup R1 · Settlement',
    SETUP_R1_ROAD: 'Setup R1 · Road',
    SETUP_R2_SETTLEMENT: 'Setup R2 · Settlement',
    SETUP_R2_ROAD: 'Setup R2 · Road',
    PRE_ROLL: 'Roll Dice',
    ROLL_7_DISCARD: 'Roll 7 · Discard',
    MOVE_ROBBER: 'Move Robber',
    STEAL: 'Steal Card',
    MAIN_PHASE: 'Main Phase',
    ROAD_BUILDING_FREE: `Road Building (${game.roadBuildingRemaining})`,
    SPECIAL_BUILDING_PHASE: 'Special Building',
    PAIRED_PLAYER_PHASE: 'Paired Turn',
    GAME_OVER: 'Game Over',
  };

  const handTotal = bagTotal(seatPlayer.resources);
  const diceSum = game.lastDiceRoll ? game.lastDiceRoll[0] + game.lastDiceRoll[1] : null;
  const showBuildActions =
    !seatPlayer.isBot &&
    (game.turnPhase === 'MAIN_PHASE' ||
      game.turnPhase === 'SPECIAL_BUILDING_PHASE' ||
      game.turnPhase === 'PAIRED_PLAYER_PHASE');
  const showTradeAction =
    !seatPlayer.isBot &&
    (game.turnPhase === 'MAIN_PHASE' || game.turnPhase === 'PAIRED_PLAYER_PHASE');

  // Floating circular dock button style
  const dockBtn = (state: 'active' | 'ready' | 'disabled') =>
    `group relative w-12 h-12 rounded-full flex flex-col items-center justify-center border-2 transition-transform duration-150 shrink-0 ${
      state === 'active'
        ? 'brass-btn scale-105 cursor-pointer ring-2 ring-[#FDE68A]/70'
        : state === 'ready'
          ? 'bg-[#2C1D14] border-[#A87D4B] text-[#F6EFE1] hover:bg-[#3F2A1D] hover:border-[#E5B23E] hover:-translate-y-0.5 cursor-pointer shadow-[0_6px_14px_rgba(0,0,0,0.48)]'
          : 'bg-[#1B120C]/90 border-[#4A3628] text-[#7D6B59] cursor-not-allowed opacity-65'
    }`;

  return (
    <>
      {/* 1. Left-Edge Carved Walnut & Brass Player Banners */}
      <aside
        aria-label="Players scoreboard"
        className="absolute top-[56px] left-3 z-20 w-[230px] max-w-[calc(100vw-24px)] space-y-1.5 pointer-events-auto"
      >
        {/* Compact Turn & Phase Header + Mini Bank Strip */}
        <div className="walnut-panel rounded-xl px-3 py-1.5 space-y-1">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="font-mono font-bold text-[#E8DAC0] tabular-nums">
              Turn {game.turnNumber}
            </span>
            <span className="font-semibold text-[#FDE68A] truncate">
              {phaseLabel[game.turnPhase]}
            </span>
          </div>
          <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#523B29]/60 text-[10px] font-mono text-[#D6C5A9] tabular-nums">
            <span className="text-[#9E8A74] font-sans">Bank</span>
            <div className="flex items-center gap-1.5">
              {TRADE_RESOURCES.map((r) => (
                <span key={r} className="inline-flex items-center gap-0.5" title={`${RESOURCE_META[r].label}: ${game.bankResources[r]}`}>
                  <ResourceSwatchIcon resource={r} size={10} />
                  {game.bankResources[r]}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Player Plaques */}
        <div className="space-y-1.5 max-h-[calc(100vh-230px)] overflow-y-auto pr-0.5 hexhaven-scroll">
          {game.players.map((p) => {
            const meta = PLAYER_COLOR_META[p.color];
            const isViewing = p.id === seatPlayer.id;
            const mustAct = nextActorId === p.id;
            const hasLR = game.longestRoadHolder === p.id;
            const hasLA = game.largestArmyHolder === p.id;
            const devCnt = p.devCardCount ?? p.devCards.length;
            const vpShown =
              isViewing && !p.isHandHidden ? p.totalVictoryPoints : p.publicVictoryPoints;
            const roomSeat = roomSeats?.find((s) => s.playerId === p.id);

            return (
              <button
                key={p.id}
                type="button"
                disabled={isMultiplayerRoom}
                onClick={() => {
                  if (!isMultiplayerRoom) onSelectSeat(p.id);
                }}
                className={`w-full text-left rounded-xl px-2.5 py-2 border transition-all duration-150 relative ${
                  isMultiplayerRoom ? 'cursor-default' : 'cursor-pointer'
                } ${
                  mustAct
                    ? 'bg-[#332116]/[0.97] border-[#E8B242] shadow-[0_0_18px_rgba(217,155,38,0.38),0_8px_20px_rgba(0,0,0,0.52)]'
                    : isViewing
                      ? 'bg-[#2B1C14]/[0.95] border-[#B48545] shadow-[0_6px_16px_rgba(0,0,0,0.45)]'
                      : 'bg-[#20150E]/[0.92] border-[#5B422E] hover:border-[#8E6A44]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <PlayerCrestShield colorHex={meta.hex} active={mustAct} />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="text-xs font-bold text-[#F6EFE1] truncate leading-tight">
                          {p.name}
                        </span>
                        {p.isBot && p.botLevel && (
                          <span className="shrink-0 font-mono text-[9px] font-semibold text-[#FDE68A]/90">
                            {BOT_LEVEL_INFO[p.botLevel].short}
                          </span>
                        )}
                      </div>

                      {/* Victory Point Shield */}
                      <span
                        className={`shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md font-mono text-[11px] font-bold tabular-nums leading-none ${
                          mustAct
                            ? 'bg-[#D99B26] text-[#1F140D]'
                            : 'bg-[#170F0A] text-[#FDE68A] border border-[#6B4F37]/80'
                        }`}
                        title={`Victory Points: ${vpShown} / ${targetVP}`}
                      >
                        <Trophy className="w-2.5 h-2.5" />
                        {vpShown}/{targetVP}
                      </span>
                    </div>

                    {/* Icon counters: Cards, Dev, Roads, Knights */}
                    <div className="mt-1 flex items-center justify-between gap-1 text-[10px] font-mono text-[#D6C5A9] tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-0.5" title="Resource cards">
                          <Layers className="w-2.5 h-2.5 text-[#E5C277]" />
                          {getDisplayCardCount(p)}
                        </span>
                        <span className="inline-flex items-center gap-0.5" title="Development cards">
                          <Award className="w-2.5 h-2.5 text-[#93C5FD]" />
                          {devCnt}
                        </span>
                        <span className="inline-flex items-center gap-0.5" title="Longest road chain">
                          <Route className="w-2.5 h-2.5 text-[#FDBA74]" />
                          {p.longestRoadLength}
                        </span>
                        <span className="inline-flex items-center gap-0.5" title="Knights played">
                          <Swords className="w-2.5 h-2.5 text-[#FCA5A5]" />
                          {p.playedKnights}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {hasLR && (
                          <span
                            title="Longest Road (+2 VP)"
                            className="inline-flex items-center gap-0.5 px-1 py-[1px] rounded bg-[#D99B26]/30 border border-[#FDE68A]/50 text-[#FDE68A] text-[9px] font-bold"
                          >
                            LR
                          </span>
                        )}
                        {hasLA && (
                          <span
                            title="Largest Army (+2 VP)"
                            className="inline-flex items-center gap-0.5 px-1 py-[1px] rounded bg-[#991B1B]/55 border border-[#FCA5A5]/50 text-[#FECACA] text-[9px] font-bold"
                          >
                            LA
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Live multiplayer connection dot + text label (when in room) */}
                    {isMultiplayerRoom && roomSeat && roomSeat.kind === 'human' && (
                      <div className="mt-1 flex items-center gap-1 text-[9.5px] font-sans">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            roomSeat.connection === 'connected'
                              ? 'bg-[#4ADE80]'
                              : 'bg-[#F59E0B]'
                          }`}
                          aria-hidden="true"
                        />
                        <span
                          className={
                            roomSeat.connection === 'connected'
                              ? 'text-[#86EFAC]'
                              : 'text-[#FCD34D]'
                          }
                        >
                          {roomSeat.connection === 'connected' ? 'Connected' : 'Reconnecting'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </aside>

      {/* 2. Floating Top-Center Bot Pacing Pill (visible ONLY while bots are in the match) */}
      {hasAnyBots && game.turnPhase !== 'GAME_OVER' && (
        <div className="pointer-events-none fixed top-2.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-1 max-w-[calc(100vw-460px)]">
          {!isMultiplayerRoom && (
            <div className="pointer-events-auto walnut-panel rounded-full px-2.5 py-1 flex items-center gap-1.5 text-[11px] text-[#F6EFE1]">
              <Bot
                className={`w-3.5 h-3.5 text-[#FDE68A] shrink-0 ${
                  botThinking ? 'animate-pulse' : ''
                }`}
              />
              <select
                aria-label="Bot pacing speed"
                value={
                  BOT_SPEED_OPTIONS.some((o) => o.ms === botSpeedMs) ? botSpeedMs : 'custom'
                }
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0) onBotSpeedChange?.(v);
                }}
                className="bg-transparent text-[#FDE68A] font-mono text-[11px] font-semibold focus:outline-none cursor-pointer"
              >
                {BOT_SPEED_OPTIONS.map((opt) => (
                  <option key={opt.ms} value={opt.ms} className="bg-[#261912] text-[#F6EFE1]">
                    {opt.label}
                  </option>
                ))}
                {!BOT_SPEED_OPTIONS.some((o) => o.ms === botSpeedMs) && (
                  <option value="custom" className="bg-[#261912] text-[#F6EFE1]">
                    {(botSpeedMs / 1000).toFixed(1)}s
                  </option>
                )}
              </select>

              <span className="text-[#6B4F37]" aria-hidden="true">·</span>

              <select
                aria-label="Round approval hold"
                value={roundApprovalMode}
                onChange={(e) =>
                  onRoundApprovalModeChange?.(e.target.value as RoundApprovalMode)
                }
                className="bg-transparent text-[#E5D7BF] text-[10px] font-medium focus:outline-none cursor-pointer"
              >
                <option value="off" className="bg-[#261912] text-[#F6EFE1]">
                  Auto
                </option>
                <option value="round" className="bg-[#261912] text-[#F6EFE1]">
                  Hold Round
                </option>
                <option value="turn" className="bg-[#261912] text-[#F6EFE1]">
                  Hold Turn
                </option>
              </select>

              {onToggleBotsPaused && (
                <button
                  type="button"
                  onClick={onToggleBotsPaused}
                  aria-pressed={botsPaused || waitingApprovalLabel !== null}
                  title={botsPaused || waitingApprovalLabel ? 'Resume bots' : 'Pause bots'}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition-colors ${
                    botsPaused || waitingApprovalLabel
                      ? 'bg-[#D99B26] text-[#1F140D]'
                      : 'bg-[#382519] text-[#E8DAC0] hover:bg-[#4B3222]'
                  }`}
                >
                  {botsPaused || waitingApprovalLabel ? (
                    <>
                      <Play className="w-2.5 h-2.5 fill-current" />
                      <span>{waitingApprovalLabel ? 'Go' : 'Resume'}</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-2.5 h-2.5" />
                      <span>Pause</span>
                    </>
                  )}
                </button>
              )}

              {(botsPaused || waitingApprovalLabel) && onStepBotOnce && (
                <button
                  type="button"
                  onClick={onStepBotOnce}
                  title="Step 1 bot move"
                  className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full bg-[#382519] hover:bg-[#4B3222] text-[#FDE68A] text-[10px] font-semibold cursor-pointer"
                >
                  <SkipForward className="w-2.5 h-2.5" />
                  <span>Step</span>
                </button>
              )}
            </div>
          )}

          {/* Subtle one-line bot reasoning readout */}
          {(latestBot || (botThinking && activeActor?.isBot)) && (
            <div className="hidden md:flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1E130D]/[0.90] border border-[#6B4F37]/70 text-[10.5px] text-[#EDE2CE] max-w-[460px] truncate shadow-md">
              {latestBot ? (
                <span className="truncate">
                  <strong className="text-[#FDE68A]">
                    Lv {latestBot.botLevel} {latestBot.playerName}:
                  </strong>{' '}
                  {latestBot.label}
                  {latestBot.reason ? (
                    <span className="text-[#CBBBA3]"> — {latestBot.reason}</span>
                  ) : null}
                </span>
              ) : (
                <span className="text-[#E5D7BF]">
                  {activeActor?.name} is thinking…
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2b. Manual Round/Turn Approval Banner */}
      {waitingApprovalLabel && game.turnPhase !== 'GAME_OVER' && onApproveProceed && (
        <div className="fixed bottom-[114px] left-1/2 -translate-x-1/2 z-40 max-w-[92vw]">
          <div className="walnut-panel flex items-center gap-3 px-4 py-2.5 rounded-xl border-2 border-[#D99B26] text-[#F6EFE1]">
            <Bot className="w-4 h-4 text-[#FDE68A] shrink-0" />
            <span className="text-xs font-medium whitespace-nowrap">
              {waitingApprovalLabel}
            </span>
            <button
              type="button"
              onClick={onApproveProceed}
              className="brass-btn inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <SkipForward className="w-3.5 h-3.5" />
              <span>Proceed</span>
            </button>
            {onDisableRoundHold && (
              <button
                type="button"
                onClick={onDisableRoundHold}
                className="text-[11px] text-[#CBBBA3] hover:text-[#FDE68A] underline cursor-pointer whitespace-nowrap"
              >
                Auto
              </button>
            )}
          </div>
        </div>
      )}

      {/* 2c. Live Move Feedback Badge (strictly hidden on 2+ human matches) */}
      {coachEnabled &&
        lastMoveGrade &&
        game.turnPhase !== 'GAME_OVER' &&
        !waitingApprovalLabel &&
        (() => {
          const gMeta = MOVE_GRADE_META[lastMoveGrade.grade];
          return (
            <div className="fixed bottom-[114px] left-1/2 -translate-x-1/2 z-30 max-w-[92vw]">
              <div
                className={`flex items-center gap-2.5 px-3.5 py-2 rounded-xl ${gMeta.bgClass} border ${gMeta.borderClass} shadow-[0_10px_28px_rgba(0,0,0,0.58)] text-[#F6EFE1]`}
              >
                <span className={`text-xs font-bold whitespace-nowrap ${gMeta.textClass}`}>
                  {gMeta.label}
                </span>
                <span className="text-[11px] text-[#E5D7BF] truncate max-w-[260px]">
                  {lastMoveGrade.actionLabel}
                  {lastMoveGrade.scoreDelta > 0
                    ? ` (-${lastMoveGrade.scoreDelta.toFixed(1)})`
                    : ''}
                  {lastMoveGrade.habitFlags.length > 0
                    ? ` · ${HABIT_LABELS[lastMoveGrade.habitFlags[0]]}`
                    : ''}
                </span>
                {onExplainGrade && (
                  <button
                    type="button"
                    onClick={() => onExplainGrade(lastMoveGrade)}
                    className="brass-btn px-2 py-0.5 rounded text-[11px] font-bold cursor-pointer whitespace-nowrap"
                  >
                    Why?
                  </button>
                )}
                {onDismissMoveGrade && (
                  <button
                    type="button"
                    onClick={onDismissMoveGrade}
                    aria-label="Dismiss move badge"
                    className="text-[#CBBBA3] hover:text-[#F6EFE1] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          );
        })()}

      {/* 3. Collapsible Right-Side Turn Log / AI Logic Tab */}
      <div
        className={`fixed z-20 right-0 flex items-center transition-transform duration-200 ${
          isMultiplayerRoom ? 'top-[130px]' : 'top-1/2 -translate-y-1/2'
        }`}
      >
        {!logOpen && (
          <button
            type="button"
            onClick={() => setLogOpen(true)}
            title={isSpectator ? 'Open AI Explanations' : 'Open Turn Log'}
            aria-label={isSpectator ? 'Open AI Explanations' : 'Open Turn Log'}
            className="walnut-panel rounded-l-xl rounded-r-none border-r-0 px-2 py-3 flex flex-col items-center gap-1.5 text-[#E8DAC0] hover:text-[#FDE68A] hover:border-[#D99B26] cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <ScrollText className="w-3.5 h-3.5 text-[#FDE68A]" />
            <span
              className="text-[10px] font-semibold tracking-wide"
              style={{ writingMode: 'vertical-rl' }}
            >
              {isSpectator ? 'AI Logic' : 'Turn Log'}
            </span>
          </button>
        )}
      </div>

      {logOpen && (
        <aside
          aria-label="Turn log and AI explanations"
          className={`walnut-panel fixed right-3 z-30 w-80 max-w-[calc(100vw-24px)] rounded-xl flex flex-col text-[#F6EFE1] overflow-hidden ${
            isMultiplayerRoom ? 'top-[58px] bottom-[290px]' : 'top-[58px] bottom-[126px]'
          }`}
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-[#4F3928] gap-2 bg-[#1B120C]">
            {hasAnyBots ? (
              <div className="flex items-center gap-1 bg-[#140D09] p-0.5 rounded-lg border border-[#523B29]">
                <button
                  type="button"
                  onClick={() => setLogTab('events')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                    logTab === 'events'
                      ? 'brass-btn'
                      : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
                  }`}
                >
                  Events ({game.eventLog.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogTab('ai')}
                  className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                    logTab === 'ai'
                      ? 'brass-btn'
                      : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
                  }`}
                >
                  AI ({botHistory.length})
                </button>
              </div>
            ) : (
              <span className="text-xs font-bold text-[#FDE68A]">
                Turn Log ({game.eventLog.length})
              </span>
            )}
            <button
              type="button"
              onClick={() => setLogOpen(false)}
              aria-label="Collapse turn log"
              className="p-1 rounded hover:bg-[#3A271C] text-[#CBBBA3] hover:text-[#F6EFE1] cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-3 space-y-2 hexhaven-scroll">
            {logTab === 'ai' && hasAnyBots ? (
              botHistory.length === 0 ? (
                <div className="text-[11px] text-[#BFA98E]">
                  Waiting for first bot decision…
                </div>
              ) : (
                [...botHistory].reverse().map((item, idx) => (
                  <div
                    key={`${item.turnNumber}-${item.playerId}-${idx}`}
                    className="rounded-lg bg-[#1A110C] border border-[#4F3928] p-2.5 text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#FDE68A] truncate">
                        T{item.turnNumber} · Lv {item.botLevel} {item.playerName}
                      </span>
                      <span className="font-mono text-[10px] text-[#BFA98E] shrink-0 tabular-nums">
                        {item.decisionMs}ms
                      </span>
                    </div>
                    <div className="font-semibold text-[#F6EFE1]">{item.label}</div>
                    <div className="text-[#D8CBB8] leading-snug">{item.reason}</div>
                    <div className="flex items-center justify-between text-[10px] font-mono text-[#9E8A74]">
                      <span>score {item.score}</span>
                      <span>{item.archetype}</span>
                    </div>
                    {item.topAlternatives.length > 0 && (
                      <div className="pt-1 border-t border-[#36261B] space-y-0.5 text-[10px] text-[#A89680]">
                        {item.topAlternatives.map((alt, aIdx) => (
                          <div key={aIdx} className="truncate">
                            Alt: {alt.label} ({alt.score})
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )
            ) : (
              [...game.eventLog].reverse().map((ev) => (
                <div
                  key={ev.id}
                  className="text-[11px] leading-snug border-b border-[#3E2C1F]/80 pb-1.5 text-[#E5D7BF]"
                >
                  <span className="font-mono text-[10px] text-[#E5C277] mr-1.5">
                    T{ev.turnNumber}
                  </span>
                  <span>{ev.message}</span>
                </div>
              ))
            )}
          </div>
        </aside>
      )}

      {/* 4. Open Trade Offer Response / Finalize Card */}
      {openOffer && offerSender && game.turnPhase === 'MAIN_PHASE' && (
        <div className="walnut-panel fixed top-[64px] left-1/2 -translate-x-1/2 z-40 w-[340px] max-w-[calc(100vw-24px)] rounded-xl border-2 border-[#D99B26] p-4 text-[#F6EFE1] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#FDE68A]">
              {openOffer.isCounter ? 'Counter-Offer' : 'Trade Offer'} from{' '}
              {offerSender.name}
            </span>
            {(seatPlayer.id === game.activePlayerId ||
              seatPlayer.id === openOffer.fromPlayerId) && (
              <button
                type="button"
                onClick={() =>
                  void onDispatch({
                    type: 'CANCEL_TRADE',
                    playerId: seatPlayer.id,
                    offerId: openOffer.id,
                  })
                }
                className="text-[11px] text-[#FCA5A5] hover:underline cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
          <div className="parchment-panel rounded-lg px-3 py-2 text-xs space-y-0.5">
            <div>
              Gives: <strong className="text-[#166534]">{summarizeBag(openOffer.give)}</strong>
            </div>
            <div>
              Wants:{' '}
              <strong className="text-[#92400E]">{summarizeBag(openOffer.receive)}</strong>
            </div>
          </div>

          {legal.canRespondTrade && !counterMode && (
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void onDispatch({
                    type: 'RESPOND_TRADE',
                    playerId: seatPlayer.id,
                    offerId: openOffer.id,
                    response: 'accept',
                  })
                }
                className="flex-1 py-1.5 rounded-lg bg-[#15803D] hover:bg-[#16A34A] text-[#ECFDF5] text-xs font-bold cursor-pointer"
              >
                Accept
              </button>
              <button
                type="button"
                onClick={() => setCounterMode(true)}
                className="flex-1 py-1.5 rounded-lg bg-[#3A271C] border border-[#A87D4B] text-[#FDE68A] text-xs font-bold cursor-pointer"
              >
                Counter
              </button>
              <button
                type="button"
                onClick={() =>
                  void onDispatch({
                    type: 'RESPOND_TRADE',
                    playerId: seatPlayer.id,
                    offerId: openOffer.id,
                    response: 'reject',
                  })
                }
                className="flex-1 py-1.5 rounded-lg bg-[#7F1D1D] hover:bg-[#991B1B] text-[#FEE2E2] text-xs font-bold cursor-pointer"
              >
                Reject
              </button>
            </div>
          )}

          {legal.canRespondTrade && counterMode && (
            <div className="space-y-2 border-t border-[#4F3928] pt-2">
              <div className="grid grid-cols-2 gap-2 text-[10px]">
                {(['give', 'receive'] as const).map((side) => {
                  const bag = side === 'give' ? counterGive : counterReceive;
                  const setter = side === 'give' ? setCounterGive : setCounterReceive;
                  return (
                    <div key={side} className="space-y-1">
                      <div className="font-semibold text-[#CBBBA3]">
                        {side === 'give' ? 'You give' : 'You want'}
                      </div>
                      {TRADE_RESOURCES.map((r) => (
                        <div key={r} className="flex items-center justify-between">
                          <span>{RESOURCE_META[r].label}</span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                setter((prev) => ({
                                  ...prev,
                                  [r]: Math.max(0, prev[r] - 1),
                                }))
                              }
                              className="px-1.5 rounded bg-[#3A271C] cursor-pointer"
                            >
                              -
                            </button>
                            <span className="font-mono w-3 text-center">{bag[r]}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setter((prev) => ({ ...prev, [r]: prev[r] + 1 }))
                              }
                              className="px-1.5 rounded bg-[#3A271C] cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setCounterMode(false)}
                  className="flex-1 py-1.5 rounded-lg border border-[#5C4330] text-xs cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void onDispatch({
                      type: 'RESPOND_TRADE',
                      playerId: seatPlayer.id,
                      offerId: openOffer.id,
                      response: 'counter',
                      counterGive,
                      counterReceive,
                    })
                  }
                  className="brass-btn flex-1 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                >
                  Send Counter
                </button>
              </div>
            </div>
          )}

          {legal.canFinalizeTrade && !openOffer.isCounter && (
            <div className="space-y-1.5 border-t border-[#4F3928] pt-2">
              <div className="text-[11px] text-[#86EFAC] font-semibold">
                Accepted by:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {openOffer.targetPlayerIds
                  .filter((id) => openOffer.responses[id] === 'accepted')
                  .map((id) => {
                    const partner = game.players.find((p) => p.id === id);
                    if (!partner) return null;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() =>
                          void onDispatch({
                            type: 'FINALIZE_TRADE',
                            playerId: seatPlayer.id,
                            offerId: openOffer.id,
                            partnerPlayerId: id,
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#15803D] hover:bg-[#16A34A] text-[#ECFDF5] text-xs font-semibold cursor-pointer"
                      >
                        Finalize w/ {partner.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. Roll 7 Discard Picker Modal */}
      {game.turnPhase === 'ROLL_7_DISCARD' && legal.canDiscard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0805]/72">
          <div className="walnut-panel w-full max-w-sm rounded-2xl border-2 border-[#D99B26] p-5 text-[#F6EFE1] space-y-4">
            <div>
              <h3
                className="text-lg font-bold"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Discard {legal.discardCountRequired} Cards
              </h3>
              <p className="text-xs text-[#CBBBA3] mt-0.5">
                {seatPlayer.name} holds {handTotal} cards — choose{' '}
                {legal.discardCountRequired} to return to the bank.
              </p>
            </div>
            <div className="space-y-2">
              {TRADE_RESOURCES.map((r) => (
                <div
                  key={r}
                  className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#1A110C] border border-[#523B29] text-xs"
                >
                  <div className="flex items-center gap-2">
                    <ResourceSwatchIcon resource={r} size={15} />
                    <span className="font-semibold">{RESOURCE_META[r].label}</span>
                    <span className="font-mono text-[10px] text-[#9E8A74]">
                      ({seatPlayer.resources[r]})
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDiscardBag((prev) => ({
                          ...prev,
                          [r]: Math.max(0, prev[r] - 1),
                        }))
                      }
                      className="p-1 rounded-lg bg-[#2E1F16] border border-[#6B4F37] hover:bg-[#3F2B1F] cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="w-4 text-center font-mono font-bold tabular-nums">
                      {discardBag[r]}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDiscardBag((prev) => ({
                          ...prev,
                          [r]: Math.min(seatPlayer.resources[r], prev[r] + 1),
                        }))
                      }
                      className="p-1 rounded-lg bg-[#2E1F16] border border-[#6B4F37] hover:bg-[#3F2B1F] cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              disabled={bagTotal(discardBag) !== legal.discardCountRequired}
              onClick={() =>
                void onDispatch({
                  type: 'DISCARD_RESOURCES',
                  playerId: seatPlayer.id,
                  resources: discardBag,
                })
              }
              className="brass-btn w-full py-2.5 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold cursor-pointer"
            >
              Discard ({bagTotal(discardBag)} / {legal.discardCountRequired})
            </button>
          </div>
        </div>
      )}

      {/* 6. Steal Victim Picker Modal */}
      {game.turnPhase === 'STEAL' && legal.canSteal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0805]/70">
          <div className="walnut-panel w-full max-w-sm rounded-2xl border-2 border-[#D99B26] p-5 text-[#F6EFE1] space-y-3">
            <h3
              className="text-lg font-bold"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Choose Victim to Steal From
            </h3>
            <div className="space-y-2">
              {legal.stealCandidateIds.map((vid) => {
                const victim = game.players.find((p) => p.id === vid);
                if (!victim) return null;
                return (
                  <button
                    key={vid}
                    type="button"
                    onClick={() =>
                      void onDispatch({
                        type: 'STEAL_RESOURCE',
                        playerId: seatPlayer.id,
                        victimPlayerId: vid,
                      })
                    }
                    className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-[#1A110C] hover:bg-[#3A271C] border border-[#6F523A] hover:border-[#D99B26] cursor-pointer text-xs font-semibold transition-colors"
                  >
                    <span className="flex items-center gap-2.5">
                      <PlayerCrestShield
                        colorHex={PLAYER_COLOR_META[victim.color].hex}
                        active={false}
                      />
                      <span>{victim.name}</span>
                    </span>
                    <span className="font-mono text-[#FDE68A] tabular-nums">
                      {getDisplayCardCount(victim)} card(s)
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* 7. Year of Plenty Picker */}
      {yopCardId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0805]/72">
          <div className="walnut-panel w-full max-w-sm rounded-2xl border-2 border-[#D99B26] p-5 text-[#F6EFE1] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold" style={{ fontFamily: 'var(--font-display)' }}>
                Year of Plenty
              </h3>
              <button
                type="button"
                onClick={() => setYopCardId(null)}
                className="p-1 rounded hover:bg-[#3A271C] text-[#CBBBA3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#CBBBA3]">
              Take any 2 free resources currently available in the bank.
            </p>
            <div className="grid grid-cols-2 gap-3">
              {[0, 1].map((slot) => {
                const value = slot === 0 ? yopRes1 : yopRes2;
                const setter = slot === 0 ? setYopRes1 : setYopRes2;
                return (
                  <label key={slot} className="space-y-1 text-xs">
                    <span className="text-[#E8DAC0] font-semibold">
                      Resource {slot + 1}
                    </span>
                    <select
                      value={value}
                      onChange={(e) => setter(e.target.value as TradeResourceType)}
                      className="w-full px-2.5 py-2 rounded-xl bg-[#1A110C] border border-[#6F523A] text-[#F6EFE1]"
                    >
                      {TRADE_RESOURCES.map((r) => (
                        <option key={r} value={r} disabled={game.bankResources[r] <= 0}>
                          {RESOURCE_META[r].label} (Bank {game.bankResources[r]})
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              disabled={!canAffordYoP}
              onClick={async () => {
                const ok = await onDispatch({
                  type: 'PLAY_YEAR_OF_PLENTY',
                  playerId: seatPlayer.id,
                  cardId: yopCardId,
                  resource1: yopRes1,
                  resource2: yopRes2,
                });
                if (ok) setYopCardId(null);
              }}
              className="brass-btn w-full py-2.5 rounded-xl disabled:opacity-45 text-xs font-bold cursor-pointer"
            >
              Claim 2 Resources
            </button>
          </div>
        </div>
      )}

      {/* 8. Monopoly Picker */}
      {monoCardId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0805]/72">
          <div className="walnut-panel w-full max-w-md rounded-2xl border-2 border-[#D99B26] p-5 text-[#F6EFE1] space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold" style={{ fontFamily: 'var(--font-display)' }}>
                Monopoly
              </h3>
              <button
                type="button"
                onClick={() => setMonoCardId(null)}
                className="p-1 rounded hover:bg-[#3A271C] text-[#CBBBA3] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#CBBBA3]">
              Choose 1 resource to claim every card of that type held by opponents.
            </p>
            <div className="flex items-center justify-center gap-2">
              {TRADE_RESOURCES.map((r) => (
                <ResourcePlayingCard
                  key={r}
                  resource={r}
                  count={game.bankResources[r]}
                  selected={monoRes === r}
                  onClick={() => setMonoRes(r)}
                  compact
                />
              ))}
            </div>
            <button
              type="button"
              onClick={async () => {
                const ok = await onDispatch({
                  type: 'PLAY_MONOPOLY',
                  playerId: seatPlayer.id,
                  cardId: monoCardId,
                  resource: monoRes,
                });
                if (ok) setMonoCardId(null);
              }}
              className="brass-btn w-full py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              Claim All {RESOURCE_META[monoRes].label}
            </button>
          </div>
        </div>
      )}

      {/* 9. Trade Modal */}
      {tradeOpen && (
        <TradeModal
          game={game}
          player={seatPlayer}
          legal={legal}
          onDispatch={onDispatch}
          onClose={() => setTradeOpen(false)}
        />
      )}

      {/* 10. Game Over Victory Modal (+ Coach Match Review when coachEnabled) */}
      {game.turnPhase === 'GAME_OVER' && winner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#080604]/80">
          <div className="walnut-panel w-full max-w-lg max-h-[90vh] overflow-y-auto hexhaven-scroll rounded-2xl border-2 border-[#D99B26] p-6 text-[#F6EFE1] space-y-4">
            <div className="text-center space-y-1">
              <div className="inline-flex items-center justify-center w-14 h-14 rounded-full bg-[#3B2613] border-2 border-[#FDE68A] mx-auto shadow-lg">
                <Trophy className="w-7 h-7 text-[#FDE08A]" />
              </div>
              <h2
                className="text-2xl font-bold pt-1"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                {winner.name} Wins!
              </h2>
              <p className="text-xs text-[#CBBBA3]">
                Victory with {winner.totalVictoryPoints}/{targetVP} Victory Points on Turn{' '}
                {game.turnNumber}
              </p>
            </div>
            <div className="space-y-1.5">
              {[...game.players]
                .sort((a, b) => b.totalVictoryPoints - a.totalVictoryPoints)
                .map((p, idx) => (
                  <div
                    key={p.id}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs ${
                      p.id === winner.id
                        ? 'bg-[#D99B26]/22 border-[#D99B26]'
                        : 'bg-[#1A110C] border-[#523B29]'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-semibold">
                      <span className="font-mono text-[#BFA98E] w-5">#{idx + 1}</span>
                      <span
                        className="w-3 h-3 rounded-sm"
                        style={{ backgroundColor: PLAYER_COLOR_META[p.color].hex }}
                      />
                      <span>{p.name}</span>
                    </span>
                    <span className="font-mono font-bold text-[#FDE68A] tabular-nums">
                      {p.totalVictoryPoints} VP
                    </span>
                  </div>
                ))}
            </div>

            {coachEnabled && onGeneratePostGameReport && (
              <div className="rounded-xl bg-[#1A110C] border border-[#6F523A] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-[#FDE68A]" />
                    <span className="text-xs font-bold text-[#FDE68A]">
                      Coach Match Review
                    </span>
                  </div>
                  {postGameReport && (
                    <span className="font-mono text-sm font-bold text-[#86EFAC] tabular-nums">
                      {postGameReport.summary.overallAccuracy}% Accuracy
                    </span>
                  )}
                </div>

                {!postGameReport ? (
                  <div className="space-y-2">
                    <p className="text-[11px] text-[#CBBBA3]">
                      Analyze your Setup, Production &amp; Ports, Robber, and Trading grades plus your Top 3 Turning Points ({game.moveReviewLog.length} graded move{game.moveReviewLog.length === 1 ? '' : 's'}).
                    </p>
                    <button
                      type="button"
                      disabled={postGameLoading}
                      onClick={onGeneratePostGameReport}
                      className="w-full py-2 px-3 rounded-lg bg-[#2C1D15] hover:bg-[#3E2A1E] border border-[#D99B26] text-[#FDE68A] text-xs font-bold cursor-pointer disabled:opacity-60"
                    >
                      {postGameLoading
                        ? 'Generating Grandmaster Report…'
                        : 'Generate Grandmaster Post-Game Report'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {postGameReport.summary.categoryGrades.map((cg) => (
                        <div
                          key={cg.category}
                          className="rounded-lg bg-[#261912] border border-[#4F3928] px-2 py-1.5 text-center"
                        >
                          <div className="text-[10px] text-[#BFA98E] truncate">
                            {cg.label}
                          </div>
                          <div className="font-mono text-sm font-bold text-[#FDE68A] tabular-nums">
                            {cg.letter}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="parchment-panel rounded-lg p-3 space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-mono text-[#6B4F37]">
                        <span className="font-semibold">Grandmaster Summary</span>
                        <span>
                          {postGameReport.source === 'gemini' ? 'Gemini Live' : 'Local Fallback'}
                          {postGameReport.cached ? ' · Cached' : ''}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-[#2D2118]">
                        {postGameReport.report}
                      </p>
                    </div>

                    {postGameReport.summary.topTurningPoints.length > 0 && (
                      <div className="space-y-1">
                        <div className="text-[10px] font-semibold text-[#CBBBA3]">
                          Top Turning Points
                        </div>
                        {postGameReport.summary.topTurningPoints.map((tp) => {
                          const gMeta = MOVE_GRADE_META[tp.grade];
                          return (
                            <button
                              key={tp.id}
                              type="button"
                              onClick={() => onOpenTurningPoint?.(tp)}
                              className="w-full text-left flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#261912] hover:bg-[#3A271C] border border-[#523B29] text-[11px] cursor-pointer"
                            >
                              <span className="truncate">
                                <span className={`font-bold mr-1.5 ${gMeta.textClass}`}>
                                  {gMeta.shortLabel}
                                </span>
                                <span>
                                  T{tp.turnNumber}: {tp.actionLabel}
                                </span>
                              </span>
                              <span className="font-mono text-[10px] text-[#FCA5A5] shrink-0 tabular-nums">
                                -{tp.scoreDelta.toFixed(1)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              {onExportSummary && (
                <button
                  type="button"
                  onClick={onExportSummary}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-xl bg-[#1A110C] hover:bg-[#322218] border border-[#6F523A] text-[#E8DAC0] text-xs font-semibold cursor-pointer"
                >
                  <FileJson className="w-3.5 h-3.5 text-[#FDE68A]" />
                  <span>Export Match Summary (JSON)</span>
                </button>
              )}
              <div className="flex gap-2">
                {!isMultiplayerRoom && (
                  <button
                    type="button"
                    onClick={onRematch}
                    className="brass-btn flex-1 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Rematch (Same Seats)
                  </button>
                )}
                <button
                  type="button"
                  onClick={onNewSetup}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    isMultiplayerRoom
                      ? 'brass-btn font-bold'
                      : 'border border-[#8E6F4E] text-[#F6EFE1] hover:bg-[#3A271C]'
                  }`}
                >
                  {isMultiplayerRoom ? 'Back to Launcher' : 'New Setup'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 11. BOTTOM-CENTER: Tactile Illustrated Playing Card Hand Tray */}
      <div className="pointer-events-none fixed bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center max-w-[calc(100vw-430px)] min-w-fit">
        {seatPlayer.isHandHidden ? (
          <div className="pointer-events-auto walnut-panel rounded-xl px-4 py-3 flex items-center gap-3 text-xs text-[#E8DAC0]">
            <EyeOff className="w-4 h-4 text-[#CBBBA3]" />
            <div className="font-mono tabular-nums">
              <strong className="text-[#FDE68A]">{getDisplayCardCount(seatPlayer)}</strong>{' '}
              resource card(s) hidden
              {(seatPlayer.devCardCount ?? 0) > 0 && (
                <span className="text-[#93C5FD]"> · {seatPlayer.devCardCount} dev</span>
              )}
            </div>
          </div>
        ) : (
          <div className="pointer-events-auto flex items-end gap-1.5 px-2.5 pb-1.5 pt-2 rounded-2xl bg-[#1D130D]/[0.86] border border-[#7E5D3D]/75 shadow-[0_12px_30px_rgba(0,0,0,0.58)]">
            {TRADE_RESOURCES.map((r) => (
              <ResourcePlayingCard
                key={r}
                resource={r}
                count={seatPlayer.resources[r]}
                compact
              />
            ))}

            {seatPlayer.devCards.length > 0 && (
              <>
                <div className="h-14 w-px bg-[#6B4F37]/70 mx-1 self-center" aria-hidden="true" />
                <div className="flex items-end gap-1.5 max-w-[240px] overflow-x-auto pb-0.5 hexhaven-scroll">
                  {seatPlayer.devCards.map((card) => {
                    const playable =
                      !seatPlayer.isBot && legal.playableDevCardIds.includes(card.id);
                    const locked = card.boughtTurnNumber === game.turnNumber;
                    return (
                      <DevPlayingCard
                        key={card.id}
                        card={card}
                        playable={playable}
                        locked={locked}
                        onClick={() => void handlePlayDevCard(card)}
                      />
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 12. BOTTOM-RIGHT: Floating Circular Tabletop Action Dock & Tactile 2d6 Dice Tray */}
      <div className="pointer-events-none fixed bottom-3 right-3 z-20 flex flex-col items-end gap-2">
        {/* Dice + Primary Turn Action Row (when rolled or waiting to roll/end turn) */}
        <div className="pointer-events-auto walnut-panel rounded-2xl px-2.5 py-2 flex items-center gap-2">
          {/* Tactile 2d6 Dice Pair + Sum Callout */}
          <div className="flex items-center gap-1.5">
            {game.lastDiceRoll ? (
              <>
                <ChunkyDie value={game.lastDiceRoll[0]} rolling={diceRolling} tone="ivory" />
                <ChunkyDie value={game.lastDiceRoll[1]} rolling={diceRolling} tone="amber" />
                <div className="flex flex-col items-center justify-center min-w-[28px] px-1 leading-none">
                  <span
                    className={`font-mono text-base font-bold tabular-nums ${
                      diceSum === 7 ? 'text-[#FCA5A5]' : 'text-[#FDE68A]'
                    }`}
                  >
                    {diceSum}
                  </span>
                  {game.diceMode === 'balanced-deck' && (
                    <span className="font-mono text-[8px] text-[#CBBBA3] mt-0.5">
                      D:{game.diceDeck?.length ?? 36}
                    </span>
                  )}
                </div>
              </>
            ) : (
              <div className="px-2 text-[11px] font-mono text-[#BFA98E]">
                2d6
              </div>
            )}
          </div>

          <div className="h-8 w-px bg-[#6B4F37]/60" aria-hidden="true" />

          {/* Prominent Golden Primary Turn Button */}
          {seatPlayer.isBot ? (
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#1A110C] border border-[#523B29] text-[11px] text-[#CBBBA3] whitespace-nowrap">
              <Bot
                className={`w-3.5 h-3.5 text-[#FDE68A] ${botThinking ? 'animate-pulse' : ''}`}
              />
              <span>
                {waitingApprovalLabel
                  ? 'Awaiting Approval'
                  : botsPaused
                    ? 'Bots Paused'
                    : activeActor?.isBot
                      ? `${activeActor.name.split(' ')[0]} acting…`
                      : 'AI Seat'}
              </span>
            </div>
          ) : legal?.canRollDice ? (
            <button
              type="button"
              onClick={() => void handleRollDice()}
              className="brass-btn inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <Dices className="w-4 h-4" />
              <span>Roll Dice</span>
            </button>
          ) : legal?.canEndTurn ? (
            <button
              type="button"
              onClick={() => {
                onBuildToolChange('none');
                void onDispatch({ type: 'END_TURN', playerId: seatPlayer.id });
              }}
              className="brass-btn inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <SkipForward className="w-4 h-4" />
              <span>End Turn</span>
            </button>
          ) : legal?.canPassSpecialBuild ? (
            <button
              type="button"
              onClick={() => {
                onBuildToolChange('none');
                void onDispatch({ type: 'PASS_SPECIAL_BUILD', playerId: seatPlayer.id });
              }}
              className="brass-btn inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <SkipForward className="w-4 h-4" />
              <span>Done Building</span>
            </button>
          ) : legal?.canPassPairedTurn ? (
            <button
              type="button"
              onClick={() => {
                onBuildToolChange('none');
                void onDispatch({ type: 'PASS_PAIRED_TURN', playerId: seatPlayer.id });
              }}
              className="brass-btn inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              <SkipForward className="w-4 h-4" />
              <span>Pass Paired</span>
            </button>
          ) : (
            <div className="px-2.5 text-[11px] font-medium text-[#E5D7BF] whitespace-nowrap">
              {activeActor?.id === seatPlayer.id
                ? phaseLabel[game.turnPhase]
                : activeActor
                  ? `Wait: ${activeActor.name.split(' ')[0]}`
                  : 'Finished'}
            </div>
          )}
        </div>

        {/* Carved-Wood Circular Build & Trade Dock (only shown for human seats during build/trade phases) */}
        {(showBuildActions || showTradeAction) && (
          <div className="pointer-events-auto flex items-center gap-2 px-1">
            {showBuildActions && (
              <>
                <button
                  type="button"
                  disabled={!legal.canPlaceRoad && buildTool !== 'road'}
                  onClick={() => onBuildToolChange(buildTool === 'road' ? 'none' : 'road')}
                  aria-label={`Build Road (${seatPlayer.remainingPieces.roads} left)`}
                  className={dockBtn(
                    buildTool === 'road'
                      ? 'active'
                      : legal.canPlaceRoad
                        ? 'ready'
                        : 'disabled',
                  )}
                >
                  <Hammer className="w-4 h-4" />
                  <span className="text-[8.5px] font-mono font-bold leading-none mt-0.5 tabular-nums">
                    {seatPlayer.remainingPieces.roads}
                  </span>
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 right-0 walnut-panel rounded-lg px-2 py-1 text-[10px] whitespace-nowrap flex flex-col items-end gap-0.5 z-50">
                    <span className="font-bold text-[#FDE68A]">Build Road</span>
                    <BuildCostDots
                      costs={[
                        { res: 'wood', amount: 1 },
                        { res: 'brick', amount: 1 },
                      ]}
                    />
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!legal.canPlaceSettlement && buildTool !== 'settlement'}
                  onClick={() =>
                    onBuildToolChange(buildTool === 'settlement' ? 'none' : 'settlement')
                  }
                  aria-label={`Build Settlement (${seatPlayer.remainingPieces.settlements} left)`}
                  className={dockBtn(
                    buildTool === 'settlement'
                      ? 'active'
                      : legal.canPlaceSettlement
                        ? 'ready'
                        : 'disabled',
                  )}
                >
                  <Home className="w-4 h-4" />
                  <span className="text-[8.5px] font-mono font-bold leading-none mt-0.5 tabular-nums">
                    {seatPlayer.remainingPieces.settlements}
                  </span>
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 right-0 walnut-panel rounded-lg px-2 py-1 text-[10px] whitespace-nowrap flex flex-col items-end gap-0.5 z-50">
                    <span className="font-bold text-[#FDE68A]">Settlement</span>
                    <BuildCostDots
                      costs={[
                        { res: 'wood', amount: 1 },
                        { res: 'brick', amount: 1 },
                        { res: 'sheep', amount: 1 },
                        { res: 'wheat', amount: 1 },
                      ]}
                    />
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!legal.canUpgradeCity && buildTool !== 'city'}
                  onClick={() => onBuildToolChange(buildTool === 'city' ? 'none' : 'city')}
                  aria-label={`Upgrade City (${seatPlayer.remainingPieces.cities} left)`}
                  className={dockBtn(
                    buildTool === 'city'
                      ? 'active'
                      : legal.canUpgradeCity
                        ? 'ready'
                        : 'disabled',
                  )}
                >
                  <Castle className="w-4 h-4" />
                  <span className="text-[8.5px] font-mono font-bold leading-none mt-0.5 tabular-nums">
                    {seatPlayer.remainingPieces.cities}
                  </span>
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 right-0 walnut-panel rounded-lg px-2 py-1 text-[10px] whitespace-nowrap flex flex-col items-end gap-0.5 z-50">
                    <span className="font-bold text-[#FDE68A]">Upgrade City</span>
                    <BuildCostDots
                      costs={[
                        { res: 'wheat', amount: 2 },
                        { res: 'ore', amount: 3 },
                      ]}
                    />
                  </span>
                </button>

                <button
                  type="button"
                  disabled={!legal.canBuyDevCard}
                  onClick={() =>
                    void onDispatch({ type: 'BUY_DEV_CARD', playerId: seatPlayer.id })
                  }
                  aria-label="Buy Development Card"
                  className={dockBtn(legal.canBuyDevCard ? 'ready' : 'disabled')}
                >
                  <Award className="w-4 h-4" />
                  <span className="text-[8px] font-semibold leading-none mt-0.5">Dev</span>
                  <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 right-0 walnut-panel rounded-lg px-2 py-1 text-[10px] whitespace-nowrap flex flex-col items-end gap-0.5 z-50">
                    <span className="font-bold text-[#FDE68A]">Buy Dev Card</span>
                    <BuildCostDots
                      costs={[
                        { res: 'sheep', amount: 1 },
                        { res: 'wheat', amount: 1 },
                        { res: 'ore', amount: 1 },
                      ]}
                    />
                  </span>
                </button>
              </>
            )}

            {showTradeAction && (
              <button
                type="button"
                disabled={!legal?.canMaritimeTrade && !legal?.canProposeTrade}
                onClick={() => setTradeOpen(true)}
                aria-label="Open Trade Desk"
                className={`group relative w-12 h-12 rounded-full flex flex-col items-center justify-center border-2 transition-transform duration-150 shrink-0 ${
                  legal.canMaritimeTrade || legal.canProposeTrade
                    ? 'bg-[#144B63] border-[#66C2E0] text-[#E6F7FF] hover:bg-[#1A607F] hover:-translate-y-0.5 cursor-pointer shadow-[0_6px_14px_rgba(0,0,0,0.48)]'
                    : 'bg-[#1B120C]/90 border-[#4A3628] text-[#7D6B59] cursor-not-allowed opacity-65'
                }`}
              >
                <ArrowLeftRight className="w-4 h-4" />
                <span className="text-[8px] font-semibold leading-none mt-0.5">Trade</span>
                <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute bottom-full mb-2 right-0 walnut-panel rounded-lg px-2 py-1 text-[10px] whitespace-nowrap text-[#BAE6FD] font-semibold z-50">
                  Bank / Player Trade
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
