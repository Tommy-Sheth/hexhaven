/**
 * Zero-cost browser persistence helpers for Hexhaven:
 *  - Single rolling auto-save snapshot in localStorage (wrapped in try/catch for QuotaExceededError).
 *  - Downloadable .hexhaven.json save file export.
 *  - Game Over Match Summary JSON export (seed, variants, final scores, turn log, Solo Coach grades).
 *  - sessionStorage helper for Live Multiplayer reconnect seatToken.
 */

import type {
  GameState,
  PostGameSummary,
  RoundApprovalMode,
} from '../types';

const ROLLING_SAVE_KEY = 'hexhaven:rolling-save:v1';
const ROOM_SESSION_KEY = 'hexhaven:room-session:v1';

export interface SavedMatchMeta {
  savedAtIso: string;
  seed: string;
  turnNumber: number;
  playerCount: number;
  mode: '4p' | '6p';
  targetVP: number;
  phase: string;
}

export interface LocalSaveEnvelope {
  format: 'hexhaven-save';
  version: 1;
  savedAtIso: string;
  meta: {
    botSpeedMs: number;
    roundApprovalMode: RoundApprovalMode;
    revealBots: boolean;
  };
  state: GameState;
}

export interface StoredRoomSession {
  roomCode: string;
  seatToken: string;
  playerId: string;
  seatIndex: number;
  displayName: string;
}

export function saveRollingSnapshot(
  state: GameState,
  meta: { botSpeedMs: number; roundApprovalMode: RoundApprovalMode; revealBots: boolean },
): boolean {
  try {
    const envelope: LocalSaveEnvelope = {
      format: 'hexhaven-save',
      version: 1,
      savedAtIso: new Date().toISOString(),
      meta,
      state,
    };
    window.localStorage.setItem(ROLLING_SAVE_KEY, JSON.stringify(envelope));
    return true;
  } catch {
    // Gracefully ignore QuotaExceededError / private-browsing storage restrictions
    return false;
  }
}

export function loadRollingSnapshotMeta(): SavedMatchMeta | null {
  try {
    const raw = window.localStorage.getItem(ROLLING_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalSaveEnvelope;
    if (!parsed || parsed.format !== 'hexhaven-save' || !parsed.state?.board) {
      return null;
    }
    return {
      savedAtIso: parsed.savedAtIso,
      seed: parsed.state.board.seed,
      turnNumber: parsed.state.turnNumber,
      playerCount: parsed.state.players.length,
      mode: parsed.state.board.mode,
      targetVP: parsed.state.targetVP ?? 10,
      phase: parsed.state.turnPhase,
    };
  } catch {
    return null;
  }
}

export function loadRollingSnapshot(): LocalSaveEnvelope | null {
  try {
    const raw = window.localStorage.getItem(ROLLING_SAVE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LocalSaveEnvelope;
    if (!parsed || parsed.format !== 'hexhaven-save' || !parsed.state?.board) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearRollingSnapshot(): void {
  try {
    window.localStorage.removeItem(ROLLING_SAVE_KEY);
  } catch {
    // ignore
  }
}

function triggerJsonDownload(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadHexhavenSave(
  state: GameState,
  meta: { botSpeedMs: number; roundApprovalMode: RoundApprovalMode; revealBots: boolean },
): void {
  const envelope: LocalSaveEnvelope = {
    format: 'hexhaven-save',
    version: 1,
    savedAtIso: new Date().toISOString(),
    meta,
    state,
  };
  const safeSeed = state.board.seed.replace(/[^A-Za-z0-9_-]/g, '_');
  triggerJsonDownload(`hexhaven-${safeSeed}-t${state.turnNumber}.hexhaven.json`, envelope);
}

export function downloadMatchSummary(
  state: GameState,
  coachSummary?: PostGameSummary | null,
): void {
  const sorted = [...state.players].sort(
    (a, b) => b.totalVictoryPoints - a.totalVictoryPoints,
  );
  const summaryPayload = {
    format: 'hexhaven-match-summary',
    version: 1,
    exportedAtIso: new Date().toISOString(),
    seed: state.board.seed,
    mode: state.board.mode,
    variants: {
      mapLayoutMode: state.mapLayoutMode ?? state.board.layoutMode ?? 'pro-balanced',
      sixPlayerRuleVariant: state.sixPlayerRuleVariant,
      friendlyRobber: Boolean(state.friendlyRobber),
      diceMode: state.diceMode ?? 'pure-2d6',
      targetVP: state.targetVP ?? 10,
    },
    totalTurns: state.turnNumber,
    winnerId: state.winnerId,
    standings: sorted.map((p, idx) => ({
      rank: idx + 1,
      id: p.id,
      name: p.name,
      isBot: p.isBot,
      botLevel: p.botLevel ?? null,
      publicVP: p.publicVictoryPoints,
      totalVP: p.totalVictoryPoints,
      playedKnights: p.playedKnights,
      longestRoadLength: p.longestRoadLength,
    })),
    ...(coachSummary ? { coachSummary, coachMoveLog: state.moveReviewLog } : {}),
    turnLog: state.eventLog,
  };
  const safeSeed = state.board.seed.replace(/[^A-Za-z0-9_-]/g, '_');
  triggerJsonDownload(`hexhaven-summary-${safeSeed}.json`, summaryPayload);
}

export function saveRoomSession(session: StoredRoomSession): void {
  try {
    window.sessionStorage.setItem(ROOM_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function loadRoomSession(): StoredRoomSession | null {
  try {
    const raw = window.sessionStorage.getItem(ROOM_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRoomSession;
    if (!parsed?.roomCode || !parsed?.seatToken || !parsed?.playerId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearRoomSession(): void {
  try {
    window.sessionStorage.removeItem(ROOM_SESSION_KEY);
  } catch {
    // ignore
  }
}
