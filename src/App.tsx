/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Board3D,
  type Board3DGameOverlay,
  type CameraPreset,
  type GraphicsQuality,
} from './ui/Board3D';
import { TopBar, type AppMode } from './components/TopBar';
import { VerificationDrawer } from './components/VerificationDrawer';
import { GameLauncher } from './components/GameLauncher';
import { GameHud, type BuildTool } from './components/GameHud';
import { CoachDrawer, type CoachDrawerTab } from './components/CoachDrawer';
import { MultiplayerLobby } from './components/MultiplayerLobby';
import { RoomFeed } from './components/RoomFeed';
import {
  clearRollingSnapshot,
  clearRoomSession,
  downloadHexhavenSave,
  downloadMatchSummary,
  loadRollingSnapshot,
  loadRollingSnapshotMeta,
  loadRoomSession,
  saveRollingSnapshot,
  saveRoomSession,
  type SavedMatchMeta,
  type StoredRoomSession,
} from './utils/saveStorage';
import { tabletopAudio } from './lib/audio';
import {
  PLAYER_COLOR_META,
  getNextActingPlayerId,
  type AiStepApiResponse,
  type BoardMode,
  type BoardState,
  type BotDecisionSummary,
  type BotLevel,
  type ClientAction,
  type CoachAdviceResponse,
  type CoachAskResponse,
  type CoachExplainResponse,
  type CoachPingResponse,
  type CoachPostGameResponse,
  type CoachUsageStats,
  type DiagnosticsReport,
  type GameApiResponse,
  type GameEvent,
  type GameState,
  type HealthResponse,
  type Hex,
  type HoverCoachMarker,
  type LegalActions,
  type MatchRuleOptions,
  type MoveReviewEntry,
  type RoomSnapshotPublic,
  type RoundApprovalMode,
  type SeatConfig,
  type StressTestReport,
} from './types';

export default function App() {
  const [appMode, setAppMode] = useState<AppMode>('studio');

  // Map Studio state
  const [board, setBoard] = useState<BoardState | null>(null);
  const [mode, setMode] = useState<BoardMode>('4p');
  const [seedInput, setSeedInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedSeed, setCopiedSeed] = useState(false);

  // Play Game (Human-vs-Bot / Spectator / Hotseat) state
  const [game, setGame] = useState<GameState | null>(null);
  const [legalByPlayer, setLegalByPlayer] = useState<Record<string, LegalActions>>({});
  const [activeSeatId, setActiveSeatId] = useState<string>('p1');
  const [buildTool, setBuildTool] = useState<BuildTool>('none');
  const [launcherOpen, setLauncherOpen] = useState(false);
  const [gameLoading, setGameLoading] = useState(false);
  const [gameError, setGameError] = useState<string | null>(null);

  // Bot pacing, round-approval & privacy state
  const [botSpeedMs, setBotSpeedMs] = useState<number>(650);
  const [botsPaused, setBotsPaused] = useState(false);
  const [roundApprovalMode, setRoundApprovalMode] = useState<RoundApprovalMode>('off');
  const [waitingApprovalLabel, setWaitingApprovalLabel] = useState<string | null>(null);
  const [revealBotHands, setRevealBotHands] = useState(false);
  const [botThinking, setBotThinking] = useState(false);
  const [botHistory, setBotHistory] = useState<BotDecisionSummary[]>([]);

  // Shared tabletop inspection & accessibility controls
  const [showPorts, setShowPorts] = useState(false);
  const [showTopPips, setShowTopPips] = useState(false);
  const [robberMode, setRobberMode] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [animationsEnabled, setAnimationsEnabled] = useState(true);
  const [audioMuted, setAudioMuted] = useState(false);
  const [quality, setQuality] = useState<GraphicsQuality>(() => {
    try {
      const q = localStorage.getItem('hexhaven.quality');
      return q === 'high' || q === 'low' ? q : 'auto';
    } catch {
      return 'auto';
    }
  });
  const [cameraCommand, setCameraCommand] = useState<{
    preset: CameraPreset;
    seq: number;
  } | null>(null);
  const [rollEvent, setRollEvent] = useState<{ seq: number; value: number } | null>(null);

  // Verification drawer state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [backendLatencyMs, setBackendLatencyMs] = useState<number | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [coachStatus, setCoachStatus] = useState<CoachPingResponse | null>(null);
  const [coachLoading, setCoachLoading] = useState(false);
  const [diagnostics, setDiagnostics] = useState<DiagnosticsReport | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [stressReport, setStressReport] = useState<StressTestReport | null>(null);
  const [stressLoading, setStressLoading] = useState(false);
  const [stressError, setStressError] = useState<string | null>(null);

  // Milestone 4 Hybrid Gemini AI Coach state (strictly disabled on all-human matches)
  const [coachOpen, setCoachOpen] = useState(false);
  const [coachTab, setCoachTab] = useState<CoachDrawerTab>('advisor');
  const [coachAdvice, setCoachAdvice] = useState<CoachAdviceResponse | null>(null);
  const [coachAdviceLoading, setCoachAdviceLoading] = useState(false);
  const [coachAdviceError, setCoachAdviceError] = useState<string | null>(null);
  const [lastMoveGrade, setLastMoveGrade] = useState<MoveReviewEntry | null>(null);
  const [selectedExplain, setSelectedExplain] = useState<CoachExplainResponse | null>(null);
  const [explainLoadingId, setExplainLoadingId] = useState<string | null>(null);
  const [askHistory, setAskHistory] = useState<CoachAskResponse[]>([]);
  const [askLoading, setAskLoading] = useState(false);
  const [postGameReport, setPostGameReport] = useState<CoachPostGameResponse | null>(null);
  const [postGameLoading, setPostGameLoading] = useState(false);
  const [coachUsage, setCoachUsage] = useState<CoachUsageStats | null>(null);
  const [coachLastSource, setCoachLastSource] = useState<'gemini' | 'local-fallback' | null>(null);
  const [hoverCoachMarker, setHoverCoachMarker] = useState<HoverCoachMarker | null>(null);

  // Milestone 5 Live Multiplayer Room & Local Save state
  const [activeRoom, setActiveRoom] = useState<RoomSnapshotPublic | null>(null);
  const [myRoomSession, setMyRoomSession] = useState<StoredRoomSession | null>(null);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting'>('connecting');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [savedMatchMeta, setSavedMatchMeta] = useState<SavedMatchMeta | null>(() =>
    loadRollingSnapshotMeta(),
  );
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const manualCloseRef = useRef(false);

  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3000);
  }, []);

  const fetchHealth = useCallback(async () => {
    setHealthLoading(true);
    const t0 = performance.now();
    try {
      const res = await fetch('/api/health');
      const elapsed = Math.round(performance.now() - t0);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as HealthResponse;
      setHealth(data);
      setBackendLatencyMs(elapsed);
    } catch {
      setHealth(null);
      setBackendLatencyMs(null);
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const generateMap = useCallback(
    async (targetMode: BoardMode, seed?: string, playSound = true) => {
      setLoading(true);
      setErrorMsg(null);
      const t0 = performance.now();
      try {
        const res = await fetch('/api/map/generate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: targetMode,
            seed: seed && seed.trim().length > 0 ? seed.trim() : undefined,
          }),
        });
        const elapsed = Math.round(performance.now() - t0);
        const payload = (await res.json()) as {
          board?: BoardState;
          error?: string;
        };
        if (!res.ok || !payload.board) {
          throw new Error(payload.error || 'Unable to generate balanced map.');
        }
        setBoard(payload.board);
        setMode(payload.board.mode);
        setSeedInput(payload.board.seed);
        setBackendLatencyMs(elapsed);
        if (playSound) {
          tabletopAudio.playShuffle();
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Unable to reach backend map generator.',
        );
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void generateMap('4p', undefined, false);
    void fetchHealth();
  }, [generateMap, fetchHealth]);

  useEffect(() => {
    tabletopAudio.setMuted(audioMuted);
  }, [audioMuted]);

  const handleToggleDrawer = () => {
    tabletopAudio.playClick();
    setDrawerOpen((prev) => {
      const next = !prev;
      if (next) void fetchHealth();
      return next;
    });
  };

  const handleAppModeChange = (next: AppMode) => {
    tabletopAudio.playClick();
    setAppMode(next);
    setBuildTool('none');
    if (next === 'play' && !game) {
      setLauncherOpen(true);
    }
  };

  const isMultiplayerRoom = Boolean(activeRoom);
  const isSpectator = Boolean(game && game.players.every((p) => p.isBot));
  const hasBots = Boolean(game && game.players.some((p) => p.isBot));
  const humanPlayers = useMemo(
    () => (game ? game.players.filter((p) => !p.isBot) : []),
    [game],
  );
  // Strict Fair-Play Guard: disable AI Coach whenever 2+ human players are in the match
  const coachEnabled = Boolean(game && hasBots && humanPlayers.length < 2);
  const canRevealBotHands = Boolean(
    game && !isMultiplayerRoom && hasBots && humanPlayers.length === 1,
  );

  // Strict fair-play guard: auto-close Coach Drawer & clear markers/badges
  useEffect(() => {
    if (!coachEnabled) {
      setCoachOpen(false);
      setHoverCoachMarker(null);
      setLastMoveGrade(null);
      setCoachAdvice(null);
      setSelectedExplain(null);
      setPostGameReport(null);
    }
  }, [coachEnabled]);

  // Clear hover-only 3D Coach marker on turn or phase change
  useEffect(() => {
    setHoverCoachMarker(null);
  }, [game?.turnNumber, game?.turnPhase, game?.gameId]);

  // Rolling auto-save in Solo & Hotseat modes (skipped in Live Rooms & finished games)
  useEffect(() => {
    if (!game || isMultiplayerRoom) return;
    if (game.turnPhase === 'GAME_OVER') {
      clearRollingSnapshot();
      setSavedMatchMeta(null);
      return;
    }
    const ok = saveRollingSnapshot(game, {
      botSpeedMs,
      roundApprovalMode,
      revealBots: revealBotHands,
    });
    if (ok) {
      setSavedMatchMeta({
        savedAtIso: new Date().toISOString(),
        seed: game.board.seed,
        turnNumber: game.turnNumber,
        playerCount: game.players.length,
        mode: game.board.mode,
        targetVP: game.targetVP ?? 10,
        phase: game.turnPhase,
      });
    }
  }, [game, isMultiplayerRoom, botSpeedMs, roundApprovalMode, revealBotHands]);

  // WebSocket lifecycle helpers for 100% Free-Tier Live Multiplayer Rooms
  const closeRoomSocket = useCallback((clearStored: boolean) => {
    manualCloseRef.current = true;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    reconnectAttemptsRef.current = 0;
    if (wsRef.current) {
      try {
        wsRef.current.close(1000, 'Client closed');
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (clearStored) {
      clearRoomSession();
      setMyRoomSession(null);
      setActiveRoom(null);
    }
  }, []);

  const connectRoomWebSocket = useCallback(
    (session: StoredRoomSession) => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close(1000, 'Reconnecting');
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      manualCloseRef.current = false;
      setWsStatus(reconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws?room=${encodeURIComponent(
        session.roomCode,
      )}&token=${encodeURIComponent(session.seatToken)}`;

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        reconnectAttemptsRef.current = 0;
        setWsStatus('connected');
        setRoomError(null);
      };

      ws.onmessage = (ev) => {
        if (wsRef.current !== ws) return;
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            room?: RoomSnapshotPublic;
            state?: GameState;
            events?: GameEvent[];
            legalActionsByPlayer?: Record<string, LegalActions>;
            viewerPlayerId?: string;
            error?: string;
            message?: string;
          };
          if (msg.type === 'room:update' && msg.room) {
            setActiveRoom(msg.room);
          } else if (msg.type === 'game:update' && msg.state && msg.legalActionsByPlayer) {
            setGame(msg.state);
            setLegalByPlayer(msg.legalActionsByPlayer);
            if (msg.viewerPlayerId) {
              setActiveSeatId(msg.viewerPlayerId);
            }
            setLauncherOpen(false);
            setAppMode('play');
            if (msg.events && msg.events.length > 0) {
              const last = msg.events[msg.events.length - 1];
              if (last.type === 'MOVE_ROBBER' || last.type === 'ROBBER_MOVED') {
                tabletopAudio.playRobberThud();
              } else if (last.type === 'DICE_ROLLED') {
                tabletopAudio.playShuffle();
                if (msg.state.lastDiceRoll) {
                  const total = msg.state.lastDiceRoll[0] + msg.state.lastDiceRoll[1];
                  setRollEvent((prev) => ({ seq: (prev?.seq ?? 0) + 1, value: total }));
                }
              } else if (
                last.type === 'SETTLEMENT_BUILT' ||
                last.type === 'CITY_UPGRADED' ||
                last.type === 'ROAD_BUILT'
              ) {
                tabletopAudio.playClick();
                setBuildTool('none');
              } else if (last.type === 'TRADE_FINALIZED' || last.type === 'GAME_OVER') {
                tabletopAudio.playConfirm();
              }
              showToast(last.message);
            }
          } else if (msg.type === 'action:error' && msg.error) {
            showToast(msg.error);
          } else if (msg.type === 'error' && msg.message) {
            setRoomError(msg.message);
            showToast(msg.message);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = (ev) => {
        if (wsRef.current !== ws) return;
        wsRef.current = null;
        if (
          manualCloseRef.current ||
          ev.code === 1008 ||
          ev.code === 4001 ||
          ev.code === 4002 ||
          ev.code === 4003
        ) {
          if (ev.code === 1008 || ev.code === 4001 || ev.code === 4002 || ev.code === 4003) {
            clearRoomSession();
            setMyRoomSession(null);
            setActiveRoom(null);
          }
          return;
        }
        // Exponential backoff reconnect (1s -> 2s -> 4s -> 8s -> max 15s)
        setWsStatus('reconnecting');
        const delay = Math.min(15_000, 1000 * Math.pow(2, reconnectAttemptsRef.current));
        reconnectAttemptsRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(() => {
          connectRoomWebSocket(session);
        }, delay);
      };
    },
    [showToast],
  );

  // Seamless reconnect on page refresh via sessionStorage seatToken
  useEffect(() => {
    const stored = loadRoomSession();
    if (!stored) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(stored.roomCode)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            displayName: stored.displayName,
            seatToken: stored.seatToken,
          }),
        });
        if (!res.ok) {
          if (!cancelled) clearRoomSession();
          return;
        }
        const data = (await res.json()) as {
          ok?: boolean;
          room?: RoomSnapshotPublic;
          seatToken?: string;
          playerId?: string;
          seatIndex?: number;
          gameState?: GameState;
          legalActionsByPlayer?: Record<string, LegalActions>;
        };
        if (cancelled || !data.ok || !data.room || !data.seatToken || !data.playerId) return;
        const nextSession: StoredRoomSession = {
          roomCode: data.room.code,
          seatToken: data.seatToken,
          playerId: data.playerId,
          seatIndex: data.seatIndex ?? stored.seatIndex,
          displayName: stored.displayName,
        };
        saveRoomSession(nextSession);
        setMyRoomSession(nextSession);
        setActiveRoom(data.room);
        setAppMode('play');
        setLauncherOpen(false);
        setActiveSeatId(nextSession.playerId);
        if (data.gameState && data.legalActionsByPlayer) {
          setGame(data.gameState);
          setLegalByPlayer(data.legalActionsByPlayer);
        }
        connectRoomWebSocket(nextSession);
        showToast(`Reconnected to Room ${data.room.code}`);
      } catch {
        // leave silently
      }
    })();
    return () => {
      cancelled = true;
      closeRoomSocket(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const sendWs = useCallback((payload: Record<string, unknown>): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      showToast('Connection lost — reconnecting…');
      return false;
    }
    ws.send(JSON.stringify(payload));
    return true;
  }, [showToast]);

  const handleCreateRoom = async (params: {
    hostName: string;
    mode: BoardMode;
    playerCount: number;
    seats: { type: 'open' | 'bot'; botLevel?: BotLevel; name?: string }[];
    seed?: string;
    rules: MatchRuleOptions;
    botSpeedMs: number;
  }) => {
    setGameLoading(true);
    setGameError(null);
    setRoomError(null);
    try {
      const res = await fetch('/api/rooms/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hostName: params.hostName,
          mode: params.mode,
          playerCount: params.playerCount,
          seats: params.seats,
          seed: params.seed,
          botSpeedMs: params.botSpeedMs,
          ...params.rules,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        room?: RoomSnapshotPublic;
        seatToken?: string;
        playerId?: string;
        seatIndex?: number;
      };
      if (!res.ok || !data.room || !data.seatToken || !data.playerId) {
        throw new Error(data.error || 'Could not create multiplayer room.');
      }
      const session: StoredRoomSession = {
        roomCode: data.room.code,
        seatToken: data.seatToken,
        playerId: data.playerId,
        seatIndex: data.seatIndex ?? 0,
        displayName: params.hostName,
      };
      saveRoomSession(session);
      setMyRoomSession(session);
      setActiveRoom(data.room);
      setActiveSeatId(session.playerId);
      setGame(null);
      setLegalByPlayer({});
      setLauncherOpen(false);
      setAppMode('play');
      connectRoomWebSocket(session);
      tabletopAudio.playConfirm();
      showToast(`Created Room ${data.room.code}`);
    } catch (err) {
      setGameError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setGameLoading(false);
    }
  };

  const handleJoinRoom = async (params: { roomCode: string; displayName: string }) => {
    setGameLoading(true);
    setGameError(null);
    setRoomError(null);
    try {
      const code = params.roomCode.trim().toUpperCase();
      const res = await fetch(`/api/rooms/${encodeURIComponent(code)}/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: params.displayName }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        room?: RoomSnapshotPublic;
        seatToken?: string;
        playerId?: string;
        seatIndex?: number;
        gameState?: GameState;
        legalActionsByPlayer?: Record<string, LegalActions>;
      };
      if (!res.ok || !data.ok || !data.room || !data.seatToken || !data.playerId) {
        throw new Error(data.error || 'Unable to join room.');
      }
      const session: StoredRoomSession = {
        roomCode: data.room.code,
        seatToken: data.seatToken,
        playerId: data.playerId,
        seatIndex: data.seatIndex ?? 0,
        displayName: params.displayName,
      };
      saveRoomSession(session);
      setMyRoomSession(session);
      setActiveRoom(data.room);
      setActiveSeatId(session.playerId);
      if (data.gameState && data.legalActionsByPlayer) {
        setGame(data.gameState);
        setLegalByPlayer(data.legalActionsByPlayer);
      } else {
        setGame(null);
        setLegalByPlayer({});
      }
      setLauncherOpen(false);
      setAppMode('play');
      connectRoomWebSocket(session);
      tabletopAudio.playConfirm();
      showToast(`Joined Room ${data.room.code}`);
    } catch (err) {
      setGameError(err instanceof Error ? err.message : 'Unable to join room.');
    } finally {
      setGameLoading(false);
    }
  };

  const handleLeaveLobby = () => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'leave' }));
    }
    closeRoomSocket(true);
    setGame(null);
    setLegalByPlayer({});
    setLauncherOpen(true);
    setRoomError(null);
  };

  const importEnvelopeToServer = useCallback(
    async (envelope: unknown, fallbackMeta?: { botSpeedMs?: number; roundApprovalMode?: RoundApprovalMode; revealBots?: boolean }) => {
      setGameLoading(true);
      setGameError(null);
      try {
        const res = await fetch('/api/game/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(envelope),
        });
        const data = (await res.json()) as GameApiResponse;
        if (!res.ok || !data.ok || !data.state) {
          throw new Error(data.error || 'Save file failed validation.');
        }
        closeRoomSocket(true);
        setGame(data.state);
        setLegalByPlayer(data.legalActionsByPlayer);
        if (fallbackMeta?.botSpeedMs) setBotSpeedMs(fallbackMeta.botSpeedMs);
        if (fallbackMeta?.roundApprovalMode) setRoundApprovalMode(fallbackMeta.roundApprovalMode);
        if (typeof fallbackMeta?.revealBots === 'boolean') {
          setRevealBotHands(fallbackMeta.revealBots);
        }
        setWaitingApprovalLabel(null);
        setBotsPaused(false);
        setBotHistory([]);
        setCoachAdvice(null);
        setLastMoveGrade(null);
        setSelectedExplain(null);
        setPostGameReport(null);
        setHoverCoachMarker(null);
        const humans = data.state.players.filter((p) => !p.isBot);
        const nextId = getNextActingPlayerId(data.state);
        setActiveSeatId(
          humans.length === 1 ? humans[0].id : (nextId ?? data.state.players[0].id),
        );
        setBuildTool('none');
        setLauncherOpen(false);
        setAppMode('play');
        tabletopAudio.playConfirm();
        showToast(`Resumed match (Turn ${data.state.turnNumber} · seed ${data.state.board.seed})`);
      } catch (err) {
        setGameError(err instanceof Error ? err.message : 'Unable to import save file.');
      } finally {
        setGameLoading(false);
      }
    },
    [closeRoomSocket, showToast],
  );

  const handleResumeSavedMatch = () => {
    const snap = loadRollingSnapshot();
    if (!snap) {
      setSavedMatchMeta(null);
      return;
    }
    void importEnvelopeToServer(snap, snap.meta);
  };

  const handleDiscardSavedMatch = () => {
    clearRollingSnapshot();
    setSavedMatchMeta(null);
    showToast('Saved match cleared.');
  };

  const handleImportSaveFile = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { meta?: { botSpeedMs?: number; roundApprovalMode?: RoundApprovalMode; revealBots?: boolean } };
      await importEnvelopeToServer(parsed, parsed?.meta);
    } catch {
      setGameError('Invalid JSON save file. Choose a valid .hexhaven.json export.');
    }
  };

  const handleStartMatch = async (params: {
    mode: BoardMode;
    playerCount: number;
    seats: SeatConfig[];
    seed?: string;
    revealBots?: boolean;
    botSpeedMs?: number;
    roundApprovalMode?: RoundApprovalMode;
    rules?: MatchRuleOptions;
  }) => {
    closeRoomSocket(true);
    setGameLoading(true);
    setGameError(null);
    const allBots = params.seats.every((s) => s.type === 'bot');
    const shouldReveal = params.revealBots ?? allBots;
    const nextSpeed = params.botSpeedMs ?? (allBots ? 1800 : 650);
    const nextApproval = params.roundApprovalMode ?? (allBots ? 'round' : 'off');
    try {
      const res = await fetch('/api/game/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: params.mode,
          playerCount: params.playerCount,
          seats: params.seats,
          seed: params.seed,
          revealBots: shouldReveal,
          ...(params.rules ?? {}),
        }),
      });
      const payload = (await res.json()) as GameApiResponse;
      if (!res.ok || !payload.state) {
        throw new Error(payload.error || 'Unable to create game session.');
      }
      setGame(payload.state);
      setLegalByPlayer(payload.legalActionsByPlayer);
      setRevealBotHands(shouldReveal);
      setBotSpeedMs(nextSpeed);
      setRoundApprovalMode(nextApproval);
      setWaitingApprovalLabel(null);
      setBotsPaused(false);
      setBotHistory([]);
      setCoachOpen(false);
      setCoachAdvice(null);
      setCoachAdviceError(null);
      setLastMoveGrade(null);
      setSelectedExplain(null);
      setAskHistory([]);
      setPostGameReport(null);
      setHoverCoachMarker(null);

      const humans = payload.state.players.filter((p) => !p.isBot);
      const nextId = getNextActingPlayerId(payload.state);
      if (humans.length === 1) {
        setActiveSeatId(humans[0].id);
      } else {
        setActiveSeatId(nextId ?? payload.state.players[0].id);
      }

      setBuildTool('none');
      setLauncherOpen(false);
      tabletopAudio.playShuffle();
      showToast(
        allBots
          ? `Spectator AI match started (${payload.state.players.length}P · seed ${payload.state.board.seed})`
          : `Match started (${payload.state.players.length}P · seed ${payload.state.board.seed})`,
      );
    } catch (err) {
      setGameError(
        err instanceof Error ? err.message : 'Network error starting match.',
      );
    } finally {
      setGameLoading(false);
    }
  };

  const handleToggleRevealBotHands = async () => {
    tabletopAudio.playClick();
    const nextReveal = !revealBotHands;
    setRevealBotHands(nextReveal);
    if (!game) return;
    try {
      const res = await fetch(
        `/api/game/${encodeURIComponent(game.gameId)}?revealBots=${nextReveal}`,
      );
      if (res.ok) {
        const data = (await res.json()) as GameApiResponse;
        setGame(data.state);
        setLegalByPlayer(data.legalActionsByPlayer);
      }
    } catch {
      // ignore transient refresh failure
    }
  };

  const handleDispatchAction = useCallback(
    async (action: ClientAction): Promise<boolean> => {
      if (!game) return false;
      // Live Multiplayer Room: route exclusively through authenticated WebSocket
      if (isMultiplayerRoom) {
        return sendWs({ type: 'game:action', action });
      }
      try {
        const res = await fetch(`/api/game/${encodeURIComponent(game.gameId)}/action`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, revealBots: revealBotHands }),
        });
        const payload = (await res.json()) as GameApiResponse;
        if (!res.ok || !payload.ok || !payload.state) {
          showToast(payload.error || 'Illegal move.');
          if (payload.state && payload.legalActionsByPlayer) {
            setGame(payload.state);
            setLegalByPlayer(payload.legalActionsByPlayer);
          }
          return false;
        }
        setGame(payload.state);
        setLegalByPlayer(payload.legalActionsByPlayer);
        setHoverCoachMarker(null);
        setCoachAdvice(null);
        if (payload.lastMoveGrade) {
          setLastMoveGrade(payload.lastMoveGrade);
        }

        // Seat handoff: lock to single human in Solo-vs-Bots, auto-switch in Hotseat
        const nextId = getNextActingPlayerId(payload.state);
        const humans = payload.state.players.filter((p) => !p.isBot);
        if (humans.length === 1) {
          setActiveSeatId(humans[0].id);
        } else if (nextId) {
          setActiveSeatId(nextId);
        }

        // Tactile sound feedback based on action type
        if (action.type === 'MOVE_ROBBER') tabletopAudio.playRobberThud();
        else if (
          action.type === 'PLACE_SETTLEMENT' ||
          action.type === 'PLACE_ROAD' ||
          action.type === 'UPGRADE_CITY'
        ) {
          tabletopAudio.playClick();
          setBuildTool('none');
        } else if (action.type === 'ROLL_DICE') {
          tabletopAudio.playShuffle();
          if (payload.state.lastDiceRoll) {
            const total = payload.state.lastDiceRoll[0] + payload.state.lastDiceRoll[1];
            setRollEvent((prev) => ({ seq: (prev?.seq ?? 0) + 1, value: total }));
          }
        } else if (
          action.type === 'FINALIZE_TRADE' ||
          action.type === 'MARITIME_TRADE' ||
          action.type === 'END_TURN'
        ) {
          tabletopAudio.playConfirm();
        }

        if (payload.events && payload.events.length > 0) {
          const last = payload.events[payload.events.length - 1];
          showToast(last.message);
        }
        return true;
      } catch {
        showToast('Network error contacting backend rules engine.');
        return false;
      }
    },
    [game, isMultiplayerRoom, sendWs, revealBotHands, showToast],
  );

  const checkRoundApprovalNeeded = useCallback(
    (prev: GameState, next: GameState): string | null => {
      if (roundApprovalMode === 'off' || next.turnPhase === 'GAME_OVER') return null;

      if (prev.turnPhase === 'SETUP_R1_ROAD' && next.turnPhase === 'SETUP_R2_SETTLEMENT') {
        return 'Setup Round 1 complete — Proceed to Setup Round 2?';
      }
      if (prev.turnPhase === 'SETUP_R2_ROAD' && next.turnPhase === 'PRE_ROLL') {
        return 'Setup complete — Proceed to Round 1 (Turn 1)?';
      }
      if (next.turnNumber > prev.turnNumber) {
        const seatsCount = next.players.length;
        if (roundApprovalMode === 'turn') {
          const nextSeat = next.players.find((p) => p.id === next.activePlayerId);
          return `Turn ${prev.turnNumber} complete — Proceed to Turn ${next.turnNumber}${
            nextSeat ? ` (${nextSeat.name})` : ''
          }?`;
        }
        if (roundApprovalMode === 'round' && (next.turnNumber - 1) % seatsCount === 0) {
          const completedRound = Math.floor((next.turnNumber - 1) / seatsCount);
          return `Round ${completedRound} complete — Proceed to Round ${completedRound + 1}?`;
        }
      }
      return null;
    },
    [roundApprovalMode],
  );

  const runSingleBotStep = useCallback(
    async (opts?: { checkApproval?: boolean }) => {
      if (!game) return;
      const actorId = getNextActingPlayerId(game);
      if (!actorId) return;
      const actor = game.players.find((p) => p.id === actorId);
      if (!actor || !actor.isBot) return;

      const prevSnapshot = game;
      setBotThinking(true);
      try {
        const res = await fetch(
          `/api/game/${encodeURIComponent(game.gameId)}/ai-step`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ revealBots: revealBotHands || isSpectator }),
          },
        );
        const payload = (await res.json()) as AiStepApiResponse;
        if (!res.ok || !payload.ok || !payload.state) {
          setBotsPaused(true);
          showToast(payload.error || 'Bot step paused due to error.');
          return;
        }
        setGame(payload.state);
        setLegalByPlayer(payload.legalActionsByPlayer);
        if (payload.botSummary) {
          setBotHistory((prev) => [...prev.slice(-119), payload.botSummary!]);
        }

        if (isSpectator) {
          const nextId = getNextActingPlayerId(payload.state);
          if (nextId) setActiveSeatId(nextId);
        }

        const t = payload.appliedAction?.type;
        if (t === 'MOVE_ROBBER') tabletopAudio.playRobberThud();
        else if (t === 'ROLL_DICE') {
          tabletopAudio.playShuffle();
          if (payload.state.lastDiceRoll) {
            const total = payload.state.lastDiceRoll[0] + payload.state.lastDiceRoll[1];
            setRollEvent((prev) => ({ seq: (prev?.seq ?? 0) + 1, value: total }));
          }
        }
        else if (t === 'PLACE_SETTLEMENT' || t === 'PLACE_ROAD' || t === 'UPGRADE_CITY') {
          tabletopAudio.playClick();
        } else if (t === 'FINALIZE_TRADE' || t === 'MARITIME_TRADE' || t === 'END_TURN') {
          tabletopAudio.playConfirm();
        }

        if (payload.events && payload.events.length > 0 && !isSpectator) {
          const last = payload.events[payload.events.length - 1];
          if (
            t === 'PROPOSE_TRADE' ||
            t === 'MOVE_ROBBER' ||
            t === 'UPGRADE_CITY' ||
            payload.state.turnPhase === 'GAME_OVER'
          ) {
            showToast(last.message);
          }
        }

        if (opts?.checkApproval !== false) {
          const holdLabel = checkRoundApprovalNeeded(prevSnapshot, payload.state);
          if (holdLabel) {
            setWaitingApprovalLabel(holdLabel);
          }
        }
      } catch {
        setBotsPaused(true);
        showToast('Network error stepping AI bot — paused.');
      } finally {
        setBotThinking(false);
      }
    },
    [game, revealBotHands, isSpectator, showToast, checkRoundApprovalNeeded],
  );

  // Authoritative Bot Auto-Stepper (strictly disabled in Live Rooms — server drives bots!)
  useEffect(() => {
    if (isMultiplayerRoom) return;
    if (appMode !== 'play' || launcherOpen || !game) return;
    if (
      botsPaused ||
      waitingApprovalLabel !== null ||
      game.turnPhase === 'GAME_OVER' ||
      game.turnPhase === 'MAP_PREVIEW'
    ) {
      return;
    }

    const actorId = getNextActingPlayerId(game);
    if (!actorId) return;
    const actor = game.players.find((p) => p.id === actorId);
    if (!actor || !actor.isBot) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void runSingleBotStep({ checkApproval: true });
      }
    }, botSpeedMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isMultiplayerRoom,
    appMode,
    launcherOpen,
    game,
    botsPaused,
    waitingApprovalLabel,
    botSpeedMs,
    runSingleBotStep,
  ]);

  const handleModeChange = (nextMode: BoardMode) => {
    if (nextMode === mode && !errorMsg) return;
    tabletopAudio.playClick();
    void generateMap(nextMode, undefined, true);
  };

  const handleNewBalancedMap = () => {
    tabletopAudio.playClick();
    void generateMap(mode, undefined, true);
  };

  const handleApplySeed = () => {
    if (!seedInput.trim()) {
      handleNewBalancedMap();
      return;
    }
    tabletopAudio.playClick();
    void generateMap(mode, seedInput.trim(), true);
  };

  const handleCopySeed = async () => {
    const value = board?.seed || seedInput.trim();
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const temp = document.createElement('textarea');
      temp.value = value;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
    }
    tabletopAudio.playConfirm();
    setCopiedSeed(true);
    showToast(`Copied seed ${value}`);
    window.setTimeout(() => setCopiedSeed(false), 1800);
  };

  const handleHexClick = async (hex: Hex) => {
    if (appMode === 'play' && game) {
      if (game.turnPhase === 'MOVE_ROBBER') {
        await handleDispatchAction({
          type: 'MOVE_ROBBER',
          playerId: activeSeatId,
          targetHexId: hex.id,
        });
      }
      return;
    }
    if (!robberMode || !board) return;
    try {
      const res = await fetch('/api/board/robber', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ board, targetHexId: hex.id }),
      });
      const payload = (await res.json()) as {
        valid: boolean;
        board?: BoardState;
        error?: string;
      };
      if (!res.ok || !payload.valid || !payload.board) {
        showToast(payload.error || 'Cannot move Robber there.');
        return;
      }
      setBoard(payload.board);
      tabletopAudio.playRobberThud();
    } catch {
      showToast('Failed to reach Robber validation endpoint.');
    }
  };

  const handleTestCoachPing = async () => {
    tabletopAudio.playClick();
    setCoachLoading(true);
    try {
      const res = await fetch('/api/coach/ping', { method: 'POST' });
      const data = (await res.json()) as CoachPingResponse;
      setCoachStatus(data);
      if (data.status === 'ready') tabletopAudio.playConfirm();
    } catch {
      setCoachStatus({
        status: 'error',
        configured: false,
        reachable: false,
        model: 'gemini-helium',
        latencyMs: 0,
        message: 'Network error contacting /api/coach/ping.',
        checkedAtIso: new Date().toISOString(),
      });
    } finally {
      setCoachLoading(false);
    }
  };

  const handleRunDiagnostics = async () => {
    tabletopAudio.playClick();
    setDiagnosticsLoading(true);
    setDiagnosticsError(null);
    try {
      const res = await fetch('/api/diagnostics');
      const data = (await res.json()) as DiagnosticsReport & { error?: string };
      if (!res.ok || !data.checks) {
        throw new Error(data.error || 'Diagnostics run failed.');
      }
      setDiagnostics(data);
      if (data.allPassed) tabletopAudio.playConfirm();
    } catch (err) {
      setDiagnosticsError(
        err instanceof Error ? err.message : 'Unable to run backend verification.',
      );
    } finally {
      setDiagnosticsLoading(false);
    }
  };

  const handleRunStressTest = async () => {
    tabletopAudio.playClick();
    setStressLoading(true);
    setStressError(null);
    try {
      const res = await fetch('/api/diagnostics/stress', { method: 'POST' });
      const data = (await res.json()) as StressTestReport & { error?: string };
      if (!res.ok || !Array.isArray(data.winRateByLevel)) {
        throw new Error(data.error || 'AI stress test failed.');
      }
      setStressReport(data);
      if (data.allPassed) tabletopAudio.playConfirm();
    } catch (err) {
      setStressError(
        err instanceof Error ? err.message : 'Unable to run 20-game AI stress test.',
      );
    } finally {
      setStressLoading(false);
    }
  };

  // Milestone 4 Coach REST helpers
  const coachPlayerId = useMemo(() => {
    if (!game) return activeSeatId;
    if (humanPlayers.length === 1) return humanPlayers[0].id;
    return activeSeatId;
  }, [game, humanPlayers, activeSeatId]);

  const handleRequestAdvice = async () => {
    if (!game || !coachEnabled) return;
    tabletopAudio.playClick();
    setCoachAdviceLoading(true);
    setCoachAdviceError(null);
    try {
      const res = await fetch(
        `/api/game/${encodeURIComponent(game.gameId)}/coach/advise`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: coachPlayerId }),
        },
      );
      const data = (await res.json()) as CoachAdviceResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Coach advice unavailable.');
      }
      setCoachAdvice(data);
      setCoachUsage(data.usage);
      setCoachLastSource(data.source);
    } catch (err) {
      setCoachAdviceError(
        err instanceof Error ? err.message : 'Unable to reach AI Coach.',
      );
    } finally {
      setCoachAdviceLoading(false);
    }
  };

  const handleExplainMove = async (entryId: string) => {
    if (!game || !coachEnabled) return;
    tabletopAudio.playClick();
    setExplainLoadingId(entryId);
    try {
      const res = await fetch(
        `/api/game/${encodeURIComponent(game.gameId)}/coach/explain-move`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ entryId }),
        },
      );
      const data = (await res.json()) as CoachExplainResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to explain move.');
      }
      setSelectedExplain(data);
      setCoachUsage(data.usage);
      setCoachLastSource(data.source);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to explain move.');
    } finally {
      setExplainLoadingId(null);
    }
  };

  const handleAskCoach = async (question: string) => {
    if (!game || !coachEnabled) return;
    tabletopAudio.playClick();
    setAskLoading(true);
    try {
      const res = await fetch(
        `/api/game/${encodeURIComponent(game.gameId)}/coach/ask`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: coachPlayerId, question }),
        },
      );
      const data = (await res.json()) as CoachAskResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to answer question.');
      }
      setAskHistory((prev) => [...prev.slice(-11), data]);
      setCoachUsage(data.usage);
      setCoachLastSource(data.source);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to reach AI Coach.');
    } finally {
      setAskLoading(false);
    }
  };

  const handleGeneratePostGameReport = async () => {
    if (!game || !coachEnabled) return;
    tabletopAudio.playClick();
    setPostGameLoading(true);
    try {
      const res = await fetch(
        `/api/game/${encodeURIComponent(game.gameId)}/coach/post-game`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ playerId: coachPlayerId }),
        },
      );
      const data = (await res.json()) as CoachPostGameResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to generate post-game report.');
      }
      setPostGameReport(data);
      setCoachUsage(data.usage);
      setCoachLastSource(data.source);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setPostGameLoading(false);
    }
  };

  // Compute live 3D gameplay overlay during Play Game
  const activeBoard = appMode === 'play' && game ? game.board : board;
  const effectiveRobberMode =
    appMode === 'play' && game
      ? game.turnPhase === 'MOVE_ROBBER' && game.currentActorPlayerId === activeSeatId
      : robberMode;

  const gameOverlay = useMemo<Board3DGameOverlay | null>(() => {
    if (appMode !== 'play' || !game) return null;
    const seatPlayer =
      game.players.find((p) => p.id === activeSeatId) ?? game.players[0];
    const legal = legalByPlayer[seatPlayer.id];
    const accent = PLAYER_COLOR_META[seatPlayer.color].hex;

    const isSetupSettlement =
      game.turnPhase === 'SETUP_R1_SETTLEMENT' ||
      game.turnPhase === 'SETUP_R2_SETTLEMENT';
    const isSetupRoad =
      game.turnPhase === 'SETUP_R1_ROAD' || game.turnPhase === 'SETUP_R2_ROAD';
    const isFreeRoad = game.turnPhase === 'ROAD_BUILDING_FREE';

    let legalSettlementVertexIds: string[] = [];
    let legalCityVertexIds: string[] = [];
    let legalRoadEdgeIds: string[] = [];
    let bannerText: string | null = null;

    if (legal && !seatPlayer.isBot) {
      if (isSetupSettlement && legal.canPlaceSettlement) {
        legalSettlementVertexIds = legal.legalSettlementVertexIds;
        bannerText = `${seatPlayer.name}: Click a glowing vertex to place Setup Settlement ${
          game.turnPhase === 'SETUP_R1_SETTLEMENT' ? '1' : '2'
        }`;
      } else if (isSetupRoad && legal.canPlaceRoad) {
        legalRoadEdgeIds = legal.legalRoadEdgeIds;
        bannerText = `${seatPlayer.name}: Click an adjacent glowing edge to place your Setup Road`;
      } else if (isFreeRoad && legal.canPlaceRoad) {
        legalRoadEdgeIds = legal.legalRoadEdgeIds;
        bannerText = `${seatPlayer.name}: Place ${game.roadBuildingRemaining} free Road Building road(s)`;
      } else if (game.turnPhase === 'MOVE_ROBBER') {
        bannerText = `${seatPlayer.name}: Click any hex (except current) to move the Robber`;
      } else if (buildTool === 'settlement' && legal.canPlaceSettlement) {
        legalSettlementVertexIds = legal.legalSettlementVertexIds;
        bannerText = `${seatPlayer.name}: Click a glowing vertex to build a Settlement`;
      } else if (buildTool === 'city' && legal.canUpgradeCity) {
        legalCityVertexIds = legal.legalCityVertexIds;
        bannerText = `${seatPlayer.name}: Click one of your glowing Settlements to upgrade to a City`;
      } else if (buildTool === 'road' && legal.canPlaceRoad) {
        legalRoadEdgeIds = legal.legalRoadEdgeIds;
        bannerText = `${seatPlayer.name}: Click a glowing edge to build a Road`;
      }
    }

    return {
      players: game.players,
      highlights: {
        legalSettlementVertexIds,
        legalCityVertexIds,
        legalRoadEdgeIds,
        activePlayerColorHex: accent,
        coachMarker: coachEnabled ? hoverCoachMarker : null,
      },
      bannerText,
      onVertexClick: (vertexId, kind) => {
        if (kind === 'city') {
          void handleDispatchAction({
            type: 'UPGRADE_CITY',
            playerId: seatPlayer.id,
            vertexId,
          });
        } else {
          void handleDispatchAction({
            type: 'PLACE_SETTLEMENT',
            playerId: seatPlayer.id,
            vertexId,
          });
        }
      },
      onEdgeClick: (edgeId) => {
        void handleDispatchAction({
          type: 'PLACE_ROAD',
          playerId: seatPlayer.id,
          edgeId,
        });
      },
    };
  }, [
    appMode,
    game,
    activeSeatId,
    legalByPlayer,
    buildTool,
    handleDispatchAction,
    coachEnabled,
    hoverCoachMarker,
  ]);

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#1F140F]">
      <TopBar
        appMode={appMode}
        mode={mode}
        seedInput={seedInput}
        copiedSeed={copiedSeed}
        loading={loading}
        showPorts={showPorts}
        showTopPips={showTopPips}
        robberMode={robberMode}
        showDebug={showDebug}
        animationsEnabled={animationsEnabled}
        audioMuted={audioMuted}
        drawerOpen={drawerOpen}
        revealBotHands={revealBotHands}
        canRevealBotHands={canRevealBotHands}
        roomCode={activeRoom?.code ?? null}
        wsStatus={wsStatus}
        canDownloadSave={Boolean(appMode === 'play' && game && !isMultiplayerRoom && game.turnPhase !== 'GAME_OVER')}
        onDownloadSave={() => {
          if (!game) return;
          downloadHexhavenSave(game, {
            botSpeedMs,
            roundApprovalMode,
            revealBots: revealBotHands,
          });
          showToast('Downloaded .hexhaven.json save file.');
        }}
        onToggleRevealBotHands={() => void handleToggleRevealBotHands()}
        onAppModeChange={handleAppModeChange}
        onModeChange={handleModeChange}
        onSeedInputChange={setSeedInput}
        onApplySeed={handleApplySeed}
        onNewBalancedMap={handleNewBalancedMap}
        onCopySeed={() => void handleCopySeed()}
        onCameraPreset={(preset) => {
          tabletopAudio.playClick();
          setCameraCommand((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }));
        }}
        onTogglePorts={() => {
          tabletopAudio.playClick();
          setShowPorts((v) => !v);
        }}
        onToggleTopPips={() => {
          tabletopAudio.playClick();
          setShowTopPips((v) => !v);
        }}
        onToggleRobberMode={() => {
          tabletopAudio.playClick();
          setRobberMode((v) => !v);
        }}
        onToggleDebug={() => {
          tabletopAudio.playClick();
          setShowDebug((v) => !v);
        }}
        onToggleAnimations={() => {
          tabletopAudio.playClick();
          setAnimationsEnabled((v) => !v);
        }}
        onToggleMute={() => setAudioMuted((v) => !v)}
        onToggleDrawer={handleToggleDrawer}
        coachEnabled={coachEnabled}
        coachOpen={coachOpen}
        onToggleCoach={() => {
          tabletopAudio.playClick();
          setCoachOpen((v) => !v);
          setHoverCoachMarker(null);
        }}
      />

      {errorMsg && appMode === 'studio' && (
        <div className="z-30 flex items-center justify-between gap-4 px-5 py-2.5 bg-[#7F1D1D] border-b border-[#EF4444]/60 text-[#FEE2E2] text-xs">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => void generateMap(mode, undefined, true)}
            className="px-3 py-1 rounded bg-[#FEE2E2] text-[#7F1D1D] font-semibold cursor-pointer"
          >
            Retry
          </button>
        </div>
      )}

      <main className="relative flex-1 min-h-0 flex">
        <Board3D
          board={activeBoard}
          loading={appMode === 'studio' ? loading : gameLoading}
          showPorts={showPorts}
          showTopPips={showTopPips}
          showDebug={showDebug}
          robberMode={effectiveRobberMode}
          animationsEnabled={animationsEnabled}
          cameraCommand={cameraCommand}
          onHexClick={(h) => void handleHexClick(h)}
          onVertexHover={() => tabletopAudio.playHoverTick()}
          onPortHover={() => tabletopAudio.playHoverTick()}
          gameOverlay={gameOverlay}
          lastRollEvent={rollEvent}
          quality={quality}
        />

        {/* Match Launcher overlay in Play Game mode */}
        {appMode === 'play' && launcherOpen && !activeRoom && (
          <GameLauncher
            defaultSeed=""
            loading={gameLoading}
            error={gameError}
            savedMatchMeta={savedMatchMeta}
            onResumeSavedMatch={handleResumeSavedMatch}
            onDiscardSavedMatch={handleDiscardSavedMatch}
            onImportSaveFile={(file) => void handleImportSaveFile(file)}
            onStartMatch={(params) => void handleStartMatch(params)}
            onCreateRoom={(params) => void handleCreateRoom(params)}
            onJoinRoom={(params) => void handleJoinRoom(params)}
            onCancel={() => {
              setLauncherOpen(false);
              if (!game) setAppMode('studio');
            }}
          />
        )}

        {/* Live Multiplayer Room Lobby */}
        {appMode === 'play' && activeRoom && activeRoom.status === 'lobby' && myRoomSession && (
          <MultiplayerLobby
            room={activeRoom}
            mySeatIndex={
              activeRoom.seats.findIndex((s) => s.playerId === myRoomSession.playerId) >= 0
                ? activeRoom.seats.findIndex((s) => s.playerId === myRoomSession.playerId)
                : myRoomSession.seatIndex
            }
            wsStatus={wsStatus}
            error={roomError}
            onToggleReady={(ready) => sendWs({ type: 'ready', ready })}
            onSetSeat={(seatIndex, kind, botLevel) =>
              sendWs({ type: 'host:setSeat', seatIndex, kind, botLevel })
            }
            onStartMatch={() => sendWs({ type: 'host:start' })}
            onLeaveLobby={handleLeaveLobby}
            onSendChat={(text) => sendWs({ type: 'chat', text })}
          />
        )}

        {/* Active Match HUD in Play Game mode */}
        {appMode === 'play' && game && !launcherOpen && (!activeRoom || activeRoom.status !== 'lobby') && (
          <GameHud
            game={game}
            legalByPlayer={legalByPlayer}
            activeSeatId={isMultiplayerRoom && myRoomSession ? myRoomSession.playerId : activeSeatId}
            onSelectSeat={(pid) => {
              if (isMultiplayerRoom) return;
              tabletopAudio.playClick();
              setActiveSeatId(pid);
              setBuildTool('none');
            }}
            buildTool={buildTool}
            onBuildToolChange={(tool) => {
              tabletopAudio.playClick();
              setBuildTool(tool);
            }}
            onDispatch={handleDispatchAction}
            onRematch={() =>
              void handleStartMatch({
                mode: game.board.mode,
                playerCount: game.players.length,
                seats: game.players.map((p) => ({
                  name: p.name,
                  type: p.isBot ? 'bot' : 'human',
                  ...(p.isBot && p.botLevel ? { botLevel: p.botLevel } : {}),
                })),
                revealBots: revealBotHands,
                botSpeedMs,
                roundApprovalMode,
                rules: {
                  mapLayoutMode: game.mapLayoutMode ?? game.board.layoutMode ?? 'pro-balanced',
                  sixPlayerRuleVariant: game.sixPlayerRuleVariant,
                  friendlyRobber: Boolean(game.friendlyRobber),
                  diceMode: game.diceMode ?? 'pure-2d6',
                  targetVP: game.targetVP ?? 10,
                },
              })
            }
            onNewSetup={() => {
              tabletopAudio.playClick();
              if (isMultiplayerRoom) {
                closeRoomSocket(true);
                setGame(null);
                setLegalByPlayer({});
              }
              setLauncherOpen(true);
            }}
            isMultiplayerRoom={isMultiplayerRoom}
            multiplayerViewerId={isMultiplayerRoom && myRoomSession ? myRoomSession.playerId : null}
            roomSeats={activeRoom?.seats}
            onExportSummary={() => {
              downloadMatchSummary(game, postGameReport?.summary ?? null);
              showToast('Exported Match Summary JSON.');
            }}
            botThinking={botThinking}
            botsPaused={botsPaused}
            botSpeedMs={botSpeedMs}
            roundApprovalMode={roundApprovalMode}
            onBotSpeedChange={(ms) => {
              tabletopAudio.playClick();
              setBotSpeedMs(ms);
            }}
            onRoundApprovalModeChange={(nextMode) => {
              tabletopAudio.playClick();
              setRoundApprovalMode(nextMode);
              if (nextMode === 'off') setWaitingApprovalLabel(null);
            }}
            onToggleBotsPaused={() => {
              tabletopAudio.playClick();
              if (waitingApprovalLabel !== null) {
                setWaitingApprovalLabel(null);
                setBotsPaused(false);
              } else {
                setBotsPaused((v) => !v);
              }
            }}
            onStepBotOnce={() => {
              tabletopAudio.playClick();
              setWaitingApprovalLabel(null);
              void runSingleBotStep({ checkApproval: false });
            }}
            botHistory={botHistory}
            isSpectator={isSpectator}
            initialLogOpen={isSpectator}
            waitingApprovalLabel={waitingApprovalLabel}
            onApproveProceed={() => {
              tabletopAudio.playConfirm();
              setWaitingApprovalLabel(null);
              setBotsPaused(false);
            }}
            onDisableRoundHold={() => {
              tabletopAudio.playClick();
              setRoundApprovalMode('off');
              setWaitingApprovalLabel(null);
              setBotsPaused(false);
            }}
            coachEnabled={coachEnabled}
            lastMoveGrade={lastMoveGrade}
            onDismissMoveGrade={() => setLastMoveGrade(null)}
            onExplainGrade={(entry) => {
              setCoachOpen(true);
              setCoachTab('review');
              void handleExplainMove(entry.id);
            }}
            postGameReport={postGameReport}
            postGameLoading={postGameLoading}
            onGeneratePostGameReport={() => void handleGeneratePostGameReport()}
            onOpenTurningPoint={(entry) => {
              setCoachOpen(true);
              setCoachTab('review');
              void handleExplainMove(entry.id);
            }}
          />
        )}

        {/* Live Multiplayer Chat, Presence & Host Controls during active room play */}
        {appMode === 'play' && activeRoom && activeRoom.status !== 'lobby' && myRoomSession && (
          <RoomFeed
            room={activeRoom}
            mySeatIndex={
              activeRoom.seats.findIndex((s) => s.playerId === myRoomSession.playerId) >= 0
                ? activeRoom.seats.findIndex((s) => s.playerId === myRoomSession.playerId)
                : myRoomSession.seatIndex
            }
            wsStatus={wsStatus}
            onSendChat={(text) => sendWs({ type: 'chat', text })}
            onSwapSeatToBot={(seatIndex, botLevel) =>
              sendWs({ type: 'host:setSeat', seatIndex, kind: 'bot', botLevel })
            }
            onClaimHost={() => sendWs({ type: 'claimHost' })}
          />
        )}

        {/* Milestone 4 Hybrid Gemini AI Coach Drawer (strictly hidden on 2+ human matches) */}
        {appMode === 'play' && game && coachEnabled && !launcherOpen && (
          <CoachDrawer
            open={coachOpen}
            activeTab={coachTab}
            onTabChange={setCoachTab}
            onClose={() => setCoachOpen(false)}
            advice={coachAdvice}
            adviceLoading={coachAdviceLoading}
            adviceError={coachAdviceError}
            onRequestAdvice={() => void handleRequestAdvice()}
            reviewLog={game.moveReviewLog ?? []}
            selectedExplain={selectedExplain}
            explainLoadingId={explainLoadingId}
            onExplainMove={(entryId) => void handleExplainMove(entryId)}
            askHistory={askHistory}
            askLoading={askLoading}
            onAskQuestion={(q) => void handleAskCoach(q)}
            usage={coachUsage}
            lastSource={coachLastSource}
            onHoverMarker={setHoverCoachMarker}
          />
        )}

        <VerificationDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          health={health}
          backendLatencyMs={backendLatencyMs}
          healthLoading={healthLoading}
          onRefreshHealth={() => void fetchHealth()}
          coachStatus={coachStatus}
          coachLoading={coachLoading}
          onTestCoachPing={() => void handleTestCoachPing()}
          diagnostics={diagnostics}
          diagnosticsLoading={diagnosticsLoading}
          diagnosticsError={diagnosticsError}
          onRunDiagnostics={() => void handleRunDiagnostics()}
          stressReport={stressReport}
          stressLoading={stressLoading}
          stressError={stressError}
          onRunStressTest={() => void handleRunStressTest()}
        />
      </main>

      {/* Subtle toast notification positioned clear of the bottom-right dock */}
      {toastMsg && (
        <div
          role="status"
          className={`walnut-panel fixed right-3 z-50 px-4 py-2 rounded-xl border border-[#D99B26]/80 text-[#F6EFE1] text-xs font-medium pointer-events-none max-w-[320px] truncate ${
            appMode === 'play' && game && !launcherOpen ? 'bottom-[138px]' : 'bottom-5'
          }`}
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
