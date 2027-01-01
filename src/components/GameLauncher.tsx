import { useRef, useState, type FormEvent } from 'react';
import {
  Bot,
  Eye,
  FolderOpen,
  Globe,
  Play,
  RotateCcw,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  BOT_LEVEL_INFO,
  DEFAULT_MATCH_RULES,
  PLAYER_COLOR_META,
  type BoardMode,
  type BotLevel,
  type DiceMode,
  type MapLayoutMode,
  type MatchRuleOptions,
  type PlayerColor,
  type RoundApprovalMode,
  type SeatConfig,
  type SixPlayerRuleVariant,
  type TargetVP,
} from '../types';
import type { SavedMatchMeta } from '../utils/saveStorage';

const DEFAULT_NAMES = [
  'Capt. Elena',
  'Nikos',
  'Thalia',
  'Damon',
  'Lyra',
  'Orpheus',
];

const SEAT_COLORS: PlayerColor[] = [
  'crimson',
  'azure',
  'amber',
  'emerald',
  'violet',
  'slate',
];

type PresetId = 'solo-mixed' | 'watch-bots' | 'solo-gm' | 'ext-6p' | 'hotseat';

interface PresetDef {
  id: PresetId;
  label: string;
  sublabel: string;
  count: number;
  seats: SeatConfig[];
}

const PRESETS: readonly PresetDef[] = [
  {
    id: 'solo-mixed',
    label: 'Solo vs Mixed Bots',
    sublabel: 'You vs Lv 2 / Lv 3 / Lv 4',
    count: 4,
    seats: [
      { name: 'Capt. Elena', type: 'human' },
      { name: 'Nikos', type: 'bot', botLevel: 2 },
      { name: 'Thalia', type: 'bot', botLevel: 3 },
      { name: 'Damon', type: 'bot', botLevel: 4 },
    ],
  },
  {
    id: 'watch-bots',
    label: 'Watch Bots (Spectator)',
    sublabel: 'Lv 2–5 AI · Moves explained',
    count: 4,
    seats: [
      { name: 'Atlas (Lv 5)', type: 'bot', botLevel: 5 },
      { name: 'Thalia (Lv 4)', type: 'bot', botLevel: 4 },
      { name: 'Nikos (Lv 3)', type: 'bot', botLevel: 3 },
      { name: 'Damon (Lv 2)', type: 'bot', botLevel: 2 },
    ],
  },
  {
    id: 'solo-gm',
    label: 'Solo vs Grandmasters',
    sublabel: 'You vs 3× Lv 5 AI',
    count: 4,
    seats: [
      { name: 'Capt. Elena', type: 'human' },
      { name: 'Atlas (Lv 5)', type: 'bot', botLevel: 5 },
      { name: 'Solon (Lv 5)', type: 'bot', botLevel: 5 },
      { name: 'Clio (Lv 5)', type: 'bot', botLevel: 5 },
    ],
  },
  {
    id: 'ext-6p',
    label: '6P Extension vs Bots',
    sublabel: '30-hex map · SBP rules',
    count: 6,
    seats: [
      { name: 'Capt. Elena', type: 'human' },
      { name: 'Nikos', type: 'bot', botLevel: 2 },
      { name: 'Thalia', type: 'bot', botLevel: 3 },
      { name: 'Damon', type: 'bot', botLevel: 3 },
      { name: 'Lyra', type: 'bot', botLevel: 4 },
      { name: 'Orpheus', type: 'bot', botLevel: 5 },
    ],
  },
  {
    id: 'hotseat',
    label: 'Local Hotseat',
    sublabel: '4 Human seats',
    count: 4,
    seats: [
      { name: 'Capt. Elena', type: 'human' },
      { name: 'Nikos', type: 'human' },
      { name: 'Thalia', type: 'human' },
      { name: 'Damon', type: 'human' },
    ],
  },
];

interface GameLauncherProps {
  defaultSeed?: string;
  loading: boolean;
  error: string | null;
  savedMatchMeta?: SavedMatchMeta | null;
  onResumeSavedMatch?: () => void;
  onDiscardSavedMatch?: () => void;
  onImportSaveFile?: (file: File) => void;
  onStartMatch: (params: {
    mode: BoardMode;
    playerCount: number;
    seats: SeatConfig[];
    seed?: string;
    revealBots?: boolean;
    botSpeedMs?: number;
    roundApprovalMode?: RoundApprovalMode;
    rules?: MatchRuleOptions;
  }) => void;
  onCreateRoom?: (params: {
    hostName: string;
    mode: BoardMode;
    playerCount: number;
    seats: { type: 'open' | 'bot'; botLevel?: BotLevel; name?: string }[];
    seed?: string;
    rules: MatchRuleOptions;
    botSpeedMs: number;
  }) => void;
  onJoinRoom?: (params: { roomCode: string; displayName: string }) => void;
  onCancel?: () => void;
}

export function GameLauncher({
  defaultSeed = '',
  loading,
  error,
  savedMatchMeta,
  onResumeSavedMatch,
  onDiscardSavedMatch,
  onImportSaveFile,
  onStartMatch,
  onCreateRoom,
  onJoinRoom,
  onCancel,
}: GameLauncherProps) {
  const initialPreset = PRESETS[0];
  const [launcherTab, setLauncherTab] = useState<'local' | 'multiplayer'>('local');
  const [activePreset, setActivePreset] = useState<PresetId | 'custom'>(initialPreset.id);
  const [playerCount, setPlayerCount] = useState<number>(initialPreset.count);
  const [seats, setSeats] = useState<SeatConfig[]>(() => [
    ...initialPreset.seats,
    { name: DEFAULT_NAMES[4], type: 'bot', botLevel: 3 },
    { name: DEFAULT_NAMES[5], type: 'bot', botLevel: 4 },
  ]);
  const [seed, setSeed] = useState<string>(defaultSeed);
  const [botSpeedMs, setBotSpeedMs] = useState<number>(650);
  const [roundApprovalMode, setRoundApprovalMode] = useState<RoundApprovalMode>('off');
  const [rules, setRules] = useState<MatchRuleOptions>({ ...DEFAULT_MATCH_RULES });

  // Live Multiplayer room state
  const [hostName, setHostName] = useState<string>(DEFAULT_NAMES[0]);
  const [joinCode, setJoinCode] = useState<string>('');
  const [joinName, setJoinName] = useState<string>('');
  const [roomSeats, setRoomSeats] = useState<
    { type: 'open' | 'bot'; botLevel?: BotLevel; name?: string }[]
  >([
    { type: 'open' },
    { type: 'open' },
    { type: 'open' },
    { type: 'bot', botLevel: 3, name: DEFAULT_NAMES[3] },
    { type: 'bot', botLevel: 3, name: DEFAULT_NAMES[4] },
    { type: 'bot', botLevel: 4, name: DEFAULT_NAMES[5] },
  ]);
  const [roomBotSpeedMs, setRoomBotSpeedMs] = useState<number>(750);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const mode: BoardMode = playerCount >= 5 ? '6p' : '4p';
  const activeSeats = seats.slice(0, playerCount);
  const isAllBots = activeSeats.every((s) => s.type === 'bot');
  const hasAnyBots = activeSeats.some((s) => s.type === 'bot');
  const humanCount = activeSeats.filter((s) => s.type === 'human').length;

  const applyPreset = (preset: PresetDef) => {
    setActivePreset(preset.id);
    setPlayerCount(preset.count);
    setSeats((prev) =>
      Array.from({ length: 6 }, (_, i) => {
        if (i < preset.seats.length) return { ...preset.seats[i] };
        return prev[i] ?? { name: DEFAULT_NAMES[i], type: 'bot', botLevel: 3 };
      }),
    );
    if (preset.id === 'watch-bots') {
      setBotSpeedMs(1800);
      setRoundApprovalMode('round');
    } else if (preset.id === 'hotseat') {
      setRoundApprovalMode('off');
    } else {
      setBotSpeedMs(650);
      setRoundApprovalMode('off');
    }
  };

  const updateSeat = (idx: number, patch: Partial<SeatConfig>) => {
    setActivePreset('custom');
    setSeats((prev) => {
      const next = [...prev];
      const merged: SeatConfig = { ...next[idx], ...patch };
      if (merged.type === 'bot' && !merged.botLevel) merged.botLevel = 3;
      if (merged.type === 'human') delete merged.botLevel;
      next[idx] = merged;
      return next;
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (launcherTab === 'multiplayer') return;
    const cleanedSeats: SeatConfig[] = activeSeats.map((s, i) => ({
      name: s.name?.trim() || DEFAULT_NAMES[i],
      type: s.type,
      ...(s.type === 'bot' ? { botLevel: s.botLevel ?? 3 } : {}),
    }));
    onStartMatch({
      mode,
      playerCount,
      seats: cleanedSeats,
      seed: seed.trim() || undefined,
      revealBots: isAllBots,
      botSpeedMs,
      roundApprovalMode: hasAnyBots ? roundApprovalMode : 'off',
      rules,
    });
  };

  const handleCreateRoomSubmit = () => {
    if (!onCreateRoom) return;
    onCreateRoom({
      hostName: hostName.trim() || DEFAULT_NAMES[0],
      mode,
      playerCount,
      seats: roomSeats.slice(0, playerCount),
      seed: seed.trim() || undefined,
      rules,
      botSpeedMs: roomBotSpeedMs,
    });
  };

  const handleJoinRoomSubmit = () => {
    if (!onJoinRoom || !joinCode.trim()) return;
    onJoinRoom({
      roomCode: joinCode.trim().toUpperCase(),
      displayName: joinName.trim() || 'Guest',
    });
  };

  const segBtn = (active: boolean) =>
    `py-1.5 px-2.5 rounded-md text-[11px] font-semibold border cursor-pointer transition-colors whitespace-nowrap ${
      active
        ? 'bg-[#D99B26]/25 border-[#D99B26] text-[#FDE68A]'
        : 'bg-[#261912] border-[#523B29] text-[#CBBBA3] hover:text-[#F6EFE1]'
    }`;

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center p-4 bg-[#0B0805]/68">
      <form
        onSubmit={handleSubmit}
        className="walnut-panel w-full max-w-xl rounded-2xl border-2 border-[#B48545] text-[#F6EFE1] overflow-hidden max-h-[88vh] flex flex-col"
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1B120C] border-b border-[#523B29] shrink-0">
          <div>
            <h2
              className="text-xl font-bold tracking-tight text-[#F6EFE1]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Match Launcher
            </h2>
            <p className="text-xs text-[#CBBBA3] mt-0.5">
              Solo vs AI, Watch Bots, Local Hotseat, or Live Multiplayer Rooms
            </p>
          </div>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Back to Map Studio"
              className="p-1.5 rounded-md border border-[#5C4330] text-[#D7C6AE] hover:text-[#F6EFE1] hover:bg-[#3A271C] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-1 px-5 pt-3 shrink-0">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#1A110C] border border-[#523B29] w-full">
            <button
              type="button"
              onClick={() => setLauncherTab('local')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
                launcherTab === 'local'
                  ? 'brass-btn'
                  : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Local &amp; AI Bots</span>
            </button>
            <button
              type="button"
              onClick={() => setLauncherTab('multiplayer')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer whitespace-nowrap ${
                launcherTab === 'multiplayer'
                  ? 'brass-btn'
                  : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Live Multiplayer Rooms</span>
            </button>
          </div>
        </div>

        <div className="px-5 py-4 space-y-4 overflow-y-auto hexhaven-scroll">
          {/* Resume Saved Match / Import (.hexhaven.json) */}
          {launcherTab === 'local' && (savedMatchMeta || onImportSaveFile) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#1A110C] border border-[#6B4F37] px-3 py-2.5">
              {savedMatchMeta ? (
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#FDE68A]">
                    Saved Match Found
                  </div>
                  <div className="text-[11px] text-[#CBBBA3] tabular-nums truncate">
                    {savedMatchMeta.mode.toUpperCase()} · {savedMatchMeta.playerCount}P · Turn {savedMatchMeta.turnNumber} · {savedMatchMeta.targetVP} VP · {savedMatchMeta.seed}
                  </div>
                </div>
              ) : (
                <div className="text-xs text-[#CBBBA3]">
                  Load a saved <span className="font-mono text-[#FDE68A]">.hexhaven.json</span> file
                </div>
              )}

              <div className="flex items-center gap-1.5 shrink-0">
                {savedMatchMeta && onResumeSavedMatch && (
                  <>
                    <button
                      type="button"
                      onClick={onResumeSavedMatch}
                      disabled={loading}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#D99B26] hover:bg-[#E7AD39] text-[#1F140F] text-[11px] font-bold cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Resume</span>
                    </button>
                    {onDiscardSavedMatch && (
                      <button
                        type="button"
                        onClick={onDiscardSavedMatch}
                        title="Discard saved match"
                        aria-label="Discard saved match"
                        className="p-1.5 rounded border border-[#5C4330] text-[#CBBBA3] hover:text-[#FCA5A5] hover:border-[#7F1D1D] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </>
                )}
                {onImportSaveFile && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".json,.hexhaven.json,application/json"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onImportSaveFile(file);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={loading}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#6B4F37] bg-[#2C1D15] hover:bg-[#3A271C] text-[11px] font-medium text-[#E5D7BF] cursor-pointer whitespace-nowrap"
                    >
                      <FolderOpen className="w-3 h-3" />
                      <span>Import Save</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          )}

          {launcherTab === 'local' && (
            <>
              {/* Quick Presets */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#E8DAC0]">Quick Presets</span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {PRESETS.map((preset) => {
                    const selected = activePreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        className={`text-left px-3 py-2 rounded-lg border transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#D99B26]/22 border-[#D99B26] text-[#FDE68A]'
                            : 'bg-[#1A110C] border-[#523B29] text-[#E5D7BF] hover:bg-[#332218]'
                        }`}
                      >
                        <div className="text-[11px] font-bold flex items-center gap-1.5">
                          {preset.id === 'watch-bots' && <Eye className="w-3 h-3 shrink-0" />}
                          <span className="truncate">{preset.label}</span>
                        </div>
                        <div className="text-[10px] text-[#BFA98E] mt-0.5 truncate">
                          {preset.sublabel}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {launcherTab === 'multiplayer' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <a href="?table" className="rounded-lg bg-[#3A271C] border border-[#D99B26]/80 p-3 hover:bg-[#4B3325]">
                  <b className="block text-[#FDE68A]">Around one table</b>
                  <span className="text-[#CBBBA3]">This screen shows the island. Players scan a code and hold their cards on their phones.</span>
                </a>
                <div className="rounded-lg border border-[#6B4F37] p-3">
                  <b className="block text-[#FDE68A]">Each on their own device</b>
                  <span className="text-[#CBBBA3]">Create or join a room below. Everyone sees the island and only their own cards.</span>
                </div>
              </div>

              {/* Join Existing Room */}
              <div className="rounded-lg bg-[#1A110C] border border-[#6B4F37] p-3.5 space-y-2.5">
                <div className="text-xs font-semibold text-[#FDE68A]">
                  Join Existing Room by Code
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr_auto] gap-2">
                  <input
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="HEX-4K9P"
                    maxLength={10}
                    aria-label="Room code"
                    className="px-3 py-2 rounded-lg bg-[#261912] border border-[#523B29] text-xs font-mono font-bold tracking-wider text-[#FDE68A] placeholder-[#8E7A65] focus:border-[#D99B26]"
                  />
                  <input
                    type="text"
                    value={joinName}
                    onChange={(e) => setJoinName(e.target.value)}
                    placeholder="Your display name"
                    maxLength={24}
                    aria-label="Your display name"
                    className="px-3 py-2 rounded-lg bg-[#261912] border border-[#523B29] text-xs text-[#F6EFE1] placeholder-[#8E7A65] focus:border-[#D99B26]"
                  />
                  <button
                    type="button"
                    onClick={handleJoinRoomSubmit}
                    disabled={loading || !joinCode.trim()}
                    className="px-4 py-2 rounded-lg bg-[#3A271C] hover:bg-[#4B3325] disabled:opacity-50 border border-[#D99B26]/80 text-xs font-bold text-[#FDE68A] cursor-pointer whitespace-nowrap"
                  >
                    Join Room
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 text-[11px] text-[#9E8B74]">
                <div className="flex-1 h-px bg-[#4F3928]" />
                <span>or host a new room</span>
                <div className="flex-1 h-px bg-[#4F3928]" />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-[#E8DAC0]" htmlFor="host-name-input">
                  Host Display Name
                </label>
                <input
                  id="host-name-input"
                  type="text"
                  value={hostName}
                  onChange={(e) => setHostName(e.target.value)}
                  maxLength={24}
                  placeholder="Your name"
                  className="w-full px-3 py-2 rounded-lg bg-[#1A110C] border border-[#523B29] text-xs text-[#F6EFE1] placeholder-[#8E7A65] focus:border-[#D99B26]"
                />
              </div>
            </div>
          )}

          {/* Player count & map mode */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-[#E8DAC0] inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-[#D99B26]" />
                <span>Players &amp; Map Topology</span>
              </label>
              <span className="text-[11px] font-mono text-[#FDE68A]">
                {mode === '4p' ? 'Classic 3–4P (19 hexes)' : 'Extension 5–6P (30 hexes)'}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[3, 4, 5, 6].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setActivePreset('custom');
                    setPlayerCount(cnt);
                  }}
                  className={`py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    playerCount === cnt
                      ? 'bg-[#D99B26] border-[#FDE68A] text-[#1F140F]'
                      : 'bg-[#1A110C] border-[#523B29] text-[#E5D7BF] hover:bg-[#332218]'
                  }`}
                >
                  {cnt} Players
                </button>
              ))}
            </div>
          </div>

          {/* Seat Roster (Local or Room Host setup) */}
          {launcherTab === 'local' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#E8DAC0]">Seat Roster</span>
                {isAllBots ? (
                  <span className="text-[10px] font-semibold text-[#7DD3FC] inline-flex items-center gap-1">
                    <Eye className="w-3 h-3" />
                    Spectator · Bot hands visible &amp; explained
                  </span>
                ) : humanCount >= 2 ? (
                  <span className="text-[10px] text-[#CBBBA3]">
                    AI Coach disabled with 2+ human players
                  </span>
                ) : null}
              </div>
              <div className="space-y-1.5">
                {activeSeats.map((seat, idx) => {
                  const colorKey = SEAT_COLORS[idx];
                  const meta = PLAYER_COLOR_META[colorKey];
                  const selectValue = seat.type === 'human' ? 'human' : `bot-${seat.botLevel ?? 3}`;
                  return (
                    <div
                      key={colorKey}
                      className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#1A110C] border border-[#523B29] focus-within:border-[#D99B26]"
                    >
                      <span
                        className="w-3 h-3 rounded-sm shrink-0 border border-white/25"
                        style={{ backgroundColor: meta.hex }}
                        aria-hidden="true"
                      />
                      <span className="text-[10px] font-mono text-[#BFA98E] shrink-0 w-5">
                        P{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={seat.name ?? DEFAULT_NAMES[idx]}
                        maxLength={24}
                        aria-label={`Player ${idx + 1} name`}
                        onChange={(e) => updateSeat(idx, { name: e.target.value })}
                        className="flex-1 min-w-0 bg-transparent text-xs text-[#F6EFE1] focus:outline-none"
                      />
                      <div className="flex items-center gap-1.5 shrink-0">
                        {seat.type === 'bot' ? (
                          <Bot className="w-3.5 h-3.5 text-[#FDE68A]" />
                        ) : (
                          <User className="w-3.5 h-3.5 text-[#86EFAC]" />
                        )}
                        <select
                          value={selectValue}
                          aria-label={`Player ${idx + 1} controller`}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === 'human') {
                              updateSeat(idx, { type: 'human', botLevel: undefined });
                            } else {
                              const lvl = Number(v.replace('bot-', '')) as BotLevel;
                              updateSeat(idx, { type: 'bot', botLevel: lvl });
                            }
                          }}
                          className="px-2 py-1 rounded bg-[#2A1C14] border border-[#6B4F37] text-[11px] font-medium text-[#F6EFE1] focus:border-[#D99B26] cursor-pointer"
                        >
                          <option value="human">Human</option>
                          {([1, 2, 3, 4, 5] as BotLevel[]).map((lvl) => (
                            <option key={lvl} value={`bot-${lvl}`}>
                              {BOT_LEVEL_INFO[lvl].short} · {BOT_LEVEL_INFO[lvl].label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#E8DAC0]">Room Seats</span>
                <span className="text-[10px] text-[#BFA98E]">
                  Mix Open Human seats + AI Bots (Default pace 0.75s)
                </span>
              </div>
              <div className="space-y-1.5">
                {Array.from({ length: playerCount }, (_, idx) => {
                  const colorKey = SEAT_COLORS[idx];
                  const meta = PLAYER_COLOR_META[colorKey];
                  if (idx === 0) {
                    return (
                      <div
                        key={colorKey}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#332218] border border-[#D99B26]/70 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-sm border border-white/25"
                            style={{ backgroundColor: meta.hex }}
                          />
                          <span className="font-mono text-[10px] text-[#BFA98E]">P1</span>
                          <span className="font-semibold text-[#F6EFE1]">
                            {hostName.trim() || DEFAULT_NAMES[0]} (Host)
                          </span>
                        </div>
                        <span className="text-[11px] text-[#FDE68A]">Human</span>
                      </div>
                    );
                  }
                  const seat = roomSeats[idx];
                  const val = seat.type === 'open' ? 'open' : `bot-${seat.botLevel ?? 3}`;
                  return (
                    <div
                      key={colorKey}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#1A110C] border border-[#523B29]"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-sm border border-white/25"
                          style={{ backgroundColor: meta.hex }}
                        />
                        <span className="font-mono text-[10px] text-[#BFA98E]">P{idx + 1}</span>
                        <span className="text-xs text-[#E5D7BF]">
                          {seat.type === 'open' ? 'Open for friend' : seat.name ?? DEFAULT_NAMES[idx]}
                        </span>
                      </div>
                      <select
                        value={val}
                        aria-label={`Room seat ${idx + 1} type`}
                        onChange={(e) => {
                          const v = e.target.value;
                          setRoomSeats((prev) => {
                            const next = [...prev];
                            if (v === 'open') {
                              next[idx] = { type: 'open' };
                            } else {
                              const lv = Number(v.slice(4)) as BotLevel;
                              next[idx] = { type: 'bot', botLevel: lv, name: DEFAULT_NAMES[idx] };
                            }
                            return next;
                          });
                        }}
                        className="px-2 py-1 rounded bg-[#2A1C14] border border-[#6B4F37] text-[11px] text-[#F6EFE1] cursor-pointer"
                      >
                        <option value="open">Open Human Seat</option>
                        {([1, 2, 3, 4, 5] as BotLevel[]).map((lvl) => (
                          <option key={lvl} value={`bot-${lvl}`}>
                            AI {BOT_LEVEL_INFO[lvl].short} · {BOT_LEVEL_INFO[lvl].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center justify-between pt-1 text-xs">
                <label htmlFor="room-bot-pace" className="text-[#E8DAC0]">Room Bot Pace</label>
                <select
                  id="room-bot-pace"
                  value={roomBotSpeedMs}
                  onChange={(e) => setRoomBotSpeedMs(Number(e.target.value))}
                  className="px-2 py-1 rounded bg-[#1A110C] border border-[#523B29] text-[11px] font-mono text-[#FDE68A] cursor-pointer"
                >
                  <option value={350}>Fast (0.35s)</option>
                  <option value={750}>Normal (0.75s)</option>
                  <option value={1500}>Slow (1.5s)</option>
                </select>
              </div>
            </div>
          )}

          {/* Table Rules Panel (Official Catan Rule Variants) */}
          <div className="rounded-lg bg-[#1A110C] border border-[#523B29] p-3 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E8DAC0]">Table Rules</span>
              <span className="text-[10px] text-[#BFA98E]">Official Variants</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Map Layout */}
              <div className="space-y-1">
                <span className="text-[11px] text-[#BFA98E]">Map Layout</span>
                <div className="grid grid-cols-2 gap-1">
                  {([
                    { id: 'pro-balanced', label: 'Pro Balanced' },
                    { id: 'official-spiral', label: 'Official Spiral' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRules((r) => ({ ...r, mapLayoutMode: opt.id as MapLayoutMode }))}
                      className={segBtn(rules.mapLayoutMode === opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Dice Mode */}
              <div className="space-y-1">
                <span className="text-[11px] text-[#BFA98E]">Dice Mode</span>
                <div className="grid grid-cols-2 gap-1">
                  {([
                    { id: 'pure-2d6', label: 'Pure 2d6' },
                    { id: 'balanced-deck', label: '36-Card Deck' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRules((r) => ({ ...r, diceMode: opt.id as DiceMode }))}
                      className={segBtn(rules.diceMode === opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Target VP */}
              <div className="space-y-1">
                <span className="text-[11px] text-[#BFA98E]">Target Victory Points</span>
                <div className="grid grid-cols-3 gap-1">
                  {([8, 10, 12] as TargetVP[]).map((vp) => (
                    <button
                      key={vp}
                      type="button"
                      onClick={() => setRules((r) => ({ ...r, targetVP: vp }))}
                      className={segBtn(rules.targetVP === vp)}
                    >
                      {vp} VP{vp === 8 ? ' Quick' : vp === 12 ? ' Ext.' : ''}
                    </button>
                  ))}
                </div>
              </div>

              {/* Friendly Robber */}
              <div className="space-y-1">
                <span className="text-[11px] text-[#BFA98E]">Friendly Robber</span>
                <button
                  type="button"
                  onClick={() => setRules((r) => ({ ...r, friendlyRobber: !r.friendlyRobber }))}
                  aria-pressed={rules.friendlyRobber}
                  className={`w-full ${segBtn(rules.friendlyRobber)}`}
                >
                  {rules.friendlyRobber ? 'On (Protects ≤ 2 VP)' : 'Off (Standard)'}
                </button>
              </div>
            </div>

            {/* 5–6P Turn Variant */}
            {mode === '6p' && (
              <div className="space-y-1 pt-2 border-t border-[#3B2A1E]">
                <span className="text-[11px] text-[#BFA98E]">5–6 Player Turn Variant</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {([
                    { id: 'special-build-phase', label: 'Special Building Phase' },
                    { id: 'paired-players', label: 'Paired Players (2022)' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setRules((r) => ({
                          ...r,
                          sixPlayerRuleVariant: opt.id as SixPlayerRuleVariant,
                        }))
                      }
                      className={segBtn(rules.sixPlayerRuleVariant === opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Bot Move Speed & Manual Round Approval (Local AI only) */}
          {launcherTab === 'local' && hasAnyBots && (
            <div className="rounded-lg bg-[#1A110C] border border-[#523B29] p-3 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="launcher-speed-slider" className="font-semibold text-[#E8DAC0]">
                    Bot Move Speed
                  </label>
                  <span className="font-mono text-[11px] text-[#FDE68A] tabular-nums">
                    {(botSpeedMs / 1000).toFixed(botSpeedMs < 1000 ? 2 : 1)}s per move
                  </span>
                </div>
                <input
                  id="launcher-speed-slider"
                  type="range"
                  min={200}
                  max={5000}
                  step={100}
                  value={Math.max(200, botSpeedMs)}
                  onChange={(e) => setBotSpeedMs(Number(e.target.value))}
                  className="w-full accent-[#D99B26] cursor-pointer"
                />
                <div className="flex items-center justify-between gap-1">
                  {[
                    { ms: 250, label: '0.25s Fast' },
                    { ms: 650, label: '0.65s Normal' },
                    { ms: 1800, label: '1.8s Relaxed' },
                    { ms: 2500, label: '2.5s Slow' },
                    { ms: 4000, label: '4.0s Study' },
                  ].map((p) => (
                    <button
                      key={p.ms}
                      type="button"
                      onClick={() => setBotSpeedMs(p.ms)}
                      className={`px-2 py-0.5 rounded text-[10px] font-medium border cursor-pointer whitespace-nowrap ${
                        botSpeedMs === p.ms
                          ? 'bg-[#D99B26] border-[#FDE68A] text-[#1F140F]'
                          : 'bg-[#261912] border-[#523B29] text-[#CBBBA3] hover:text-[#F6EFE1]'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5 pt-2 border-t border-[#3B2A1E]">
                <span className="text-xs font-semibold text-[#E8DAC0]">
                  Round Progression
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {([
                    { id: 'off', label: 'Continuous Auto' },
                    { id: 'round', label: 'Wait Every Round' },
                    { id: 'turn', label: 'Wait Every Turn' },
                  ] as const).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setRoundApprovalMode(opt.id)}
                      className={segBtn(roundApprovalMode === opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Optional Seed */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#E8DAC0]" htmlFor="match-seed-input">
              Optional Map Seed
            </label>
            <input
              id="match-seed-input"
              type="text"
              value={seed}
              onChange={(e) => setSeed(e.target.value)}
              placeholder="Leave blank for random seed"
              className="w-full px-3 py-2 rounded-lg bg-[#1A110C] border border-[#523B29] text-xs font-mono text-[#F6EFE1] placeholder-[#8E7A65] focus:border-[#D99B26]"
            />
          </div>

          {error && (
            <div className="rounded-lg bg-[#7F1D1D]/55 border border-[#EF4444]/60 px-3 py-2 text-xs text-[#FECACA]">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3.5 bg-[#1D130D] border-t border-[#4F3928] shrink-0">
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-3.5 py-2 rounded-lg border border-[#5C4330] text-xs font-medium text-[#E5D7BF] hover:bg-[#3A271C] cursor-pointer"
            >
              Cancel
            </button>
          )}
          {launcherTab === 'local' ? (
            <button
              type="submit"
              disabled={loading}
              className="brass-btn inline-flex items-center gap-2 px-5 py-2 rounded-xl disabled:opacity-60 text-xs font-bold cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>
                {loading
                  ? 'Starting Match…'
                  : isAllBots
                    ? 'Watch AI Match'
                    : 'Start Match'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCreateRoomSubmit}
              disabled={loading}
              className="brass-btn inline-flex items-center gap-2 px-5 py-2 rounded-xl disabled:opacity-60 text-xs font-bold cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{loading ? 'Creating Room…' : 'Create Live Room'}</span>
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
