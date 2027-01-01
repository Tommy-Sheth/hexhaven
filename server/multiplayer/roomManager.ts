/**
 * Hexhaven 100% Free-Tier Live Multiplayer Room Hub (`ws` on existing HTTP server).
 * ZERO paid services, ZERO cloud DBs, ZERO Gemini API calls.
 *
 * Security & Reliability Safeguards:
 *  - Cryptographically random seatToken per human seat (never exposes tokens to peers).
 *  - Derives playerId strictly from authenticated seatToken on ALL actions & chat messages.
 *  - Per-player sanitizeGameStateForPlayer fan-out (NO opponent hands/VP Dev Cards/deck order).
 *  - 25s WebSocket ping/pong heartbeat so proxy idle timeouts never silently drop players.
 *  - Server-only authoritative bot auto-stepper (750ms default) with strict timer cleanup.
 *  - Auto host transfer on lobby leave + 60s offline host failover claim during active play.
 */

import crypto from 'crypto';
import type { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { executeBotStep } from '../engine/ai/bots.ts';
import { applyAction, createGameSession } from '../engine/rules.ts';
import type {
  BoardMode,
  BotLevel,
  ClientAction,
  DiceMode,
  GameEvent,
  GameState,
  LegalActions,
  MapLayoutMode,
  SixPlayerRuleVariant,
  TargetVP,
} from '../engine/types.ts';
import {
  getLegalActions,
  getNextActingPlayerId,
  sanitizeGameStateForPlayer,
} from '../engine/validator.ts';

export type RoomSeatKind = 'open' | 'human' | 'bot';
export type SeatConnectionState = 'connected' | 'offline' | 'bot' | 'open';

export interface RoomSeatPublic {
  readonly seatIndex: number;
  readonly playerId: string;
  readonly kind: RoomSeatKind;
  readonly name: string;
  readonly botLevel?: BotLevel;
  readonly ready: boolean;
  readonly isHost: boolean;
  readonly connection: SeatConnectionState;
  readonly disconnectedAtMs: number | null;
}

export interface RoomChatMessage {
  readonly id: string;
  readonly senderId: string | null;
  readonly senderName: string;
  readonly kind: 'chat' | 'system' | 'event';
  readonly text: string;
  readonly timestampIso: string;
}

export interface RoomRuleConfig {
  readonly mode: BoardMode;
  readonly playerCount: number;
  readonly seed?: string;
  readonly mapLayoutMode: MapLayoutMode;
  readonly sixPlayerRuleVariant: SixPlayerRuleVariant;
  readonly friendlyRobber: boolean;
  readonly diceMode: DiceMode;
  readonly targetVP: TargetVP;
  readonly botSpeedMs: number;
}

export interface RoomSnapshotPublic {
  readonly code: string;
  readonly status: 'lobby' | 'playing' | 'ended';
  readonly hostSeatIndex: number;
  readonly canClaimHost: boolean;
  readonly hostOfflineSec: number;
  readonly config: RoomRuleConfig;
  readonly seats: readonly RoomSeatPublic[];
  readonly chat: readonly RoomChatMessage[];
  readonly gameId: string | null;
  readonly createdAtIso: string;
}

interface InternalSeat {
  seatIndex: number;
  playerId: string;
  kind: RoomSeatKind;
  name: string;
  botLevel?: BotLevel;
  ready: boolean;
  seatToken: string | null;
  ws: WebSocket | null;
  isAlive: boolean;
  disconnectedAtMs: number | null;
}

interface InternalRoom {
  code: string;
  status: 'lobby' | 'playing' | 'ended';
  hostSeatIndex: number;
  config: RoomRuleConfig;
  seats: InternalSeat[];
  chat: RoomChatMessage[];
  gameState: GameState | null;
  botTimer: NodeJS.Timeout | null;
  createdAtIso: string;
  lastActivityMs: number;
}

const MAX_ROOMS = 80;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const HEARTBEAT_INTERVAL_MS = 25_000; // 25s ping/pong keep-alive
const HOST_CLAIM_OFFLINE_MS = 60_000; // 60s offline before another human can claim host
const MAX_CHAT_HISTORY = 80;
const MAX_CHAT_LENGTH = 220;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_NAMES = ['Capt. Elena', 'Nikos', 'Thalia', 'Damon', 'Lyra', 'Orpheus'];

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
}

function generateRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 40; attempt++) {
    let tail = '';
    for (let i = 0; i < 4; i++) {
      tail += ROOM_CODE_ALPHABET[crypto.randomInt(ROOM_CODE_ALPHABET.length)];
    }
    const code = `HEX-${tail}`;
    if (!existing.has(code)) return code;
  }
  return `HEX-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

function mintSeatToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function sanitizeDisplayName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/[\r\n\t]+/g, ' ').slice(0, MAX_CHAT_LENGTH);
}

function sanitizeRuleConfig(
  raw: Record<string, unknown> | undefined,
  seatCount: number,
): RoomRuleConfig {
  const count = Math.min(6, Math.max(3, Math.floor(seatCount)));
  const mode: BoardMode =
    raw?.mode === '6p' || raw?.mode === '4p'
      ? raw.mode === '4p' && count > 4
        ? '6p'
        : raw.mode === '6p' && count < 5
          ? '4p'
          : raw.mode
      : count >= 5
        ? '6p'
        : '4p';
  const mapLayoutMode: MapLayoutMode =
    raw?.mapLayoutMode === 'official-spiral' ? 'official-spiral' : 'pro-balanced';
  const sixPlayerRuleVariant: SixPlayerRuleVariant =
    raw?.sixPlayerRuleVariant === 'paired-players'
      ? 'paired-players'
      : 'special-build-phase';
  const friendlyRobber = raw?.friendlyRobber === true;
  const diceMode: DiceMode =
    raw?.diceMode === 'balanced-deck' ? 'balanced-deck' : 'pure-2d6';
  const rawVP = Number(raw?.targetVP ?? 10);
  const targetVP: TargetVP = rawVP === 8 ? 8 : rawVP === 12 ? 12 : 10;
  const rawSpeed = Number(raw?.botSpeedMs ?? 750);
  const botSpeedMs = Number.isFinite(rawSpeed)
    ? Math.min(5000, Math.max(200, Math.round(rawSpeed)))
    : 750;
  const seed =
    typeof raw?.seed === 'string' && raw.seed.trim().length > 0
      ? raw.seed.trim().slice(0, 64)
      : undefined;

  return {
    mode,
    playerCount: count,
    seed,
    mapLayoutMode,
    sixPlayerRuleVariant,
    friendlyRobber,
    diceMode,
    targetVP,
    botSpeedMs,
  };
}

export class MultiplayerRoomManager {
  private readonly rooms = new Map<string, InternalRoom>();
  private wss: WebSocketServer | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private cleanupTimer: NodeJS.Timeout | null = null;
  private readonly onGameStateStored?: (state: GameState) => void;

  constructor(options?: { onGameStateStored?: (state: GameState) => void }) {
    this.onGameStateStored = options?.onGameStateStored;
  }

  public attachWebSocketServer(httpServer: HttpServer): void {
    if (this.wss) return;
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });

    this.wss.on('connection', (ws, req) => {
      try {
        const reqUrl = new URL(req.url ?? '/ws', 'http://localhost');
        const roomCode = normalizeRoomCode(reqUrl.searchParams.get('room') ?? '');
        const token = (reqUrl.searchParams.get('token') ?? '').trim();

        const room = this.rooms.get(roomCode);
        if (!room || !token) {
          this.sendJson(ws, { type: 'error', message: 'Room not found or missing seat token.' });
          ws.close(1008, 'Unauthorized');
          return;
        }
        const seat = room.seats.find((s) => s.kind === 'human' && s.seatToken === token);
        if (!seat) {
          this.sendJson(ws, { type: 'error', message: 'Invalid or expired seat token.' });
          ws.close(1008, 'Invalid token');
          return;
        }

        // Cleanly replace any prior stale socket for this seat
        if (seat.ws && seat.ws !== ws && seat.ws.readyState === WebSocket.OPEN) {
          try {
            seat.ws.close(4000, 'Replaced by reconnect');
          } catch {
            // ignore
          }
        }

        const wasOffline = seat.disconnectedAtMs !== null;
        seat.ws = ws;
        seat.isAlive = true;
        seat.disconnectedAtMs = null;
        room.lastActivityMs = Date.now();

        ws.on('pong', () => {
          seat.isAlive = true;
        });

        ws.on('message', (data) => {
          this.handleWsMessage(room, seat, data.toString());
        });

        ws.on('close', () => {
          if (seat.ws === ws) {
            seat.ws = null;
            seat.isAlive = false;
            seat.disconnectedAtMs = Date.now();
            room.lastActivityMs = Date.now();
            this.appendSystemMessage(room, `${seat.name} disconnected — waiting to reconnect.`);
            this.broadcastRoomState(room);
          }
        });

        ws.on('error', () => {
          // Handled by close event
        });

        if (wasOffline) {
          this.appendSystemMessage(room, `${seat.name} reconnected.`);
        }

        // Immediately push welcome + room state + individually sanitized game state
        this.sendJson(ws, {
          type: 'welcome',
          roomCode: room.code,
          playerId: seat.playerId,
          seatIndex: seat.seatIndex,
        });
        this.broadcastRoomState(room);
        if (room.gameState) {
          this.sendGameStateToSeat(room, seat, []);
        }
      } catch {
        ws.close(1011, 'Connection error');
      }
    });

    // 25s ping/pong keep-alive heartbeat
    this.heartbeatTimer = setInterval(() => {
      for (const room of this.rooms.values()) {
        for (const seat of room.seats) {
          if (!seat.ws) continue;
          if (!seat.isAlive) {
            try {
              seat.ws.terminate();
            } catch {
              // ignore
            }
            seat.ws = null;
            seat.disconnectedAtMs = Date.now();
            this.broadcastRoomState(room);
            continue;
          }
          seat.isAlive = false;
          try {
            seat.ws.ping();
          } catch {
            // ignore
          }
        }
      }
    }, HEARTBEAT_INTERVAL_MS);

    // Periodic idle room TTL cleanup
    this.cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [code, room] of this.rooms.entries()) {
        const anyConnected = room.seats.some(
          (s) => s.ws && s.ws.readyState === WebSocket.OPEN,
        );
        if (!anyConnected && now - room.lastActivityMs > ROOM_IDLE_TTL_MS) {
          this.destroyRoom(code);
        }
      }
    }, 5 * 60 * 1000);
  }

  public dispose(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
    for (const code of [...this.rooms.keys()]) {
      this.destroyRoom(code);
    }
    if (this.wss) {
      this.wss.close();
      this.wss = null;
    }
  }

  private destroyRoom(code: string): void {
    const room = this.rooms.get(code);
    if (!room) return;
    this.clearBotTimer(room);
    for (const seat of room.seats) {
      if (seat.ws) {
        try {
          seat.ws.close(1000, 'Room closed');
        } catch {
          // ignore
        }
        seat.ws = null;
      }
    }
    this.rooms.delete(code);
  }

  private clearBotTimer(room: InternalRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
  }

  private sendJson(ws: WebSocket | null, payload: unknown): void {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // socket close event will clean up
    }
  }

  private appendSystemMessage(room: InternalRoom, text: string, kind: 'system' | 'event' = 'system'): void {
    const msg: RoomChatMessage = {
      id: `sys_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      senderId: null,
      senderName: 'Table',
      kind,
      text: text.slice(0, MAX_CHAT_LENGTH),
      timestampIso: new Date().toISOString(),
    };
    room.chat = [...room.chat.slice(-(MAX_CHAT_HISTORY - 1)), msg];
  }

  private getHostOfflineMs(room: InternalRoom): number {
    const host = room.seats[room.hostSeatIndex];
    if (!host || host.kind !== 'human') return HOST_CLAIM_OFFLINE_MS;
    if (host.ws && host.ws.readyState === WebSocket.OPEN) return 0;
    if (host.disconnectedAtMs === null) return 0;
    return Math.max(0, Date.now() - host.disconnectedAtMs);
  }

  public toPublicRoomSnapshot(room: InternalRoom): RoomSnapshotPublic {
    const hostOfflineMs = this.getHostOfflineMs(room);
    return {
      code: room.code,
      status: room.status,
      hostSeatIndex: room.hostSeatIndex,
      canClaimHost: room.status === 'playing' && hostOfflineMs >= HOST_CLAIM_OFFLINE_MS,
      hostOfflineSec: Math.floor(hostOfflineMs / 1000),
      config: room.config,
      seats: room.seats.map((s) => ({
        seatIndex: s.seatIndex,
        playerId: s.playerId,
        kind: s.kind,
        name: s.name,
        ...(s.kind === 'bot' && s.botLevel ? { botLevel: s.botLevel } : {}),
        ready: s.kind === 'bot' ? true : s.ready,
        isHost: s.seatIndex === room.hostSeatIndex,
        connection:
          s.kind === 'bot'
            ? 'bot'
            : s.kind === 'open'
              ? 'open'
              : s.ws && s.ws.readyState === WebSocket.OPEN
                ? 'connected'
                : 'offline',
        disconnectedAtMs: s.disconnectedAtMs,
      })),
      chat: room.chat,
      gameId: room.gameState?.gameId ?? null,
      createdAtIso: room.createdAtIso,
    };
  }

  private broadcastRoomState(room: InternalRoom): void {
    const snapshot = this.toPublicRoomSnapshot(room);
    for (const seat of room.seats) {
      if (seat.kind === 'human' && seat.ws) {
        this.sendJson(seat.ws, {
          type: 'room:update',
          room: snapshot,
        });
      }
    }
  }

  private buildLegalActionsForSeat(state: GameState, playerId: string): Record<string, LegalActions> {
    // Only reveal exact legal actions for the authenticated seat
    return {
      [playerId]: getLegalActions(state, playerId),
    };
  }

  private sendGameStateToSeat(
    room: InternalRoom,
    seat: InternalSeat,
    events: readonly GameEvent[],
  ): void {
    if (!room.gameState || !seat.ws) return;
    // CRITICAL PRIVACY: individually sanitize state strictly for THIS seat's playerId!
    const sanitized = sanitizeGameStateForPlayer(room.gameState, seat.playerId);
    this.sendJson(seat.ws, {
      type: 'game:update',
      state: sanitized,
      events,
      legalActionsByPlayer: this.buildLegalActionsForSeat(room.gameState, seat.playerId),
      viewerPlayerId: seat.playerId,
    });
  }

  private broadcastGameState(room: InternalRoom, events: readonly GameEvent[]): void {
    if (!room.gameState) return;
    this.onGameStateStored?.(room.gameState);
    if (events.length > 0) {
      const last = events[events.length - 1];
      if (
        last.type === 'DICE_ROLLED' ||
        last.type === 'SETTLEMENT_BUILT' ||
        last.type === 'CITY_UPGRADED' ||
        last.type === 'ROAD_BUILT' ||
        last.type === 'TRADE_PROPOSED' ||
        last.type === 'TRADE_FINALIZED' ||
        last.type === 'ROBBER_MOVED' ||
        last.type === 'GAME_OVER'
      ) {
        this.appendSystemMessage(room, last.message, 'event');
      }
    }
    this.broadcastRoomState(room);
    for (const seat of room.seats) {
      if (seat.kind === 'human' && seat.ws) {
        this.sendGameStateToSeat(room, seat, events);
      }
    }
  }

  public createRoom(body: Record<string, unknown> | undefined): {
    room: RoomSnapshotPublic;
    seatToken: string;
    playerId: string;
    seatIndex: number;
  } {
    if (this.rooms.size >= MAX_ROOMS) {
      // Evict oldest inactive room cleanly
      let oldestCode: string | null = null;
      let oldestMs = Infinity;
      for (const [c, r] of this.rooms.entries()) {
        if (r.lastActivityMs < oldestMs) {
          oldestMs = r.lastActivityMs;
          oldestCode = c;
        }
      }
      if (oldestCode) this.destroyRoom(oldestCode);
    }

    const rawSeats = Array.isArray(body?.seats) ? body!.seats : null;
    const rawCount = rawSeats ? rawSeats.length : Number(body?.playerCount ?? 4);
    const config = sanitizeRuleConfig(body, rawCount);
    const hostName = sanitizeDisplayName(body?.hostName, DEFAULT_NAMES[0]);

    const code = generateRoomCode(new Set(this.rooms.keys()));
    const hostToken = mintSeatToken();

    const seats: InternalSeat[] = Array.from({ length: config.playerCount }, (_, idx) => {
      const playerId = `p${idx + 1}`;
      if (idx === 0) {
        return {
          seatIndex: 0,
          playerId,
          kind: 'human',
          name: hostName,
          ready: true,
          seatToken: hostToken,
          ws: null,
          isAlive: false,
          disconnectedAtMs: null,
        };
      }
      const cfg = rawSeats?.[idx] as Record<string, unknown> | undefined;
      const requestedKind = cfg?.kind ?? cfg?.type;
      if (requestedKind === 'bot') {
        const lv = Number(cfg?.botLevel ?? (idx === 1 ? 2 : idx === 2 ? 3 : 4));
        const botLevel = (Number.isInteger(lv) && lv >= 1 && lv <= 5 ? lv : 2) as BotLevel;
        return {
          seatIndex: idx,
          playerId,
          kind: 'bot',
          name: sanitizeDisplayName(cfg?.name, DEFAULT_NAMES[idx]),
          botLevel,
          ready: true,
          seatToken: null,
          ws: null,
          isAlive: false,
          disconnectedAtMs: null,
        };
      }
      return {
        seatIndex: idx,
        playerId,
        kind: 'open',
        name: `Open Seat ${idx + 1}`,
        ready: false,
        seatToken: null,
        ws: null,
        isAlive: false,
        disconnectedAtMs: null,
      };
    });

    const room: InternalRoom = {
      code,
      status: 'lobby',
      hostSeatIndex: 0,
      config,
      seats,
      chat: [],
      gameState: null,
      botTimer: null,
      createdAtIso: new Date().toISOString(),
      lastActivityMs: Date.now(),
    };
    this.appendSystemMessage(room, `Room ${code} created by ${hostName}.`);
    this.rooms.set(code, room);

    return {
      room: this.toPublicRoomSnapshot(room),
      seatToken: hostToken,
      playerId: 'p1',
      seatIndex: 0,
    };
  }

  public joinRoom(
    rawCode: string,
    rawName: unknown,
    existingToken?: unknown,
  ): {
    ok: boolean;
    error?: string;
    status?: number;
    room?: RoomSnapshotPublic;
    seatToken?: string;
    playerId?: string;
    seatIndex?: number;
    gameState?: GameState;
    legalActionsByPlayer?: Record<string, LegalActions>;
  } {
    const code = normalizeRoomCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, status: 404, error: `Room "${code}" not found.` };
    }
    room.lastActivityMs = Date.now();

    // Seamless reconnect with existing seatToken
    if (typeof existingToken === 'string' && existingToken.trim().length > 0) {
      const match = room.seats.find(
        (s) => s.kind === 'human' && s.seatToken === existingToken.trim(),
      );
      if (match) {
        return {
          ok: true,
          room: this.toPublicRoomSnapshot(room),
          seatToken: match.seatToken!,
          playerId: match.playerId,
          seatIndex: match.seatIndex,
          ...(room.gameState
            ? {
                gameState: sanitizeGameStateForPlayer(room.gameState, match.playerId),
                legalActionsByPlayer: this.buildLegalActionsForSeat(room.gameState, match.playerId),
              }
            : {}),
        };
      }
    }

    if (room.status !== 'lobby') {
      return {
        ok: false,
        status: 409,
        error: 'This match is already underway. Reconnect using your original tab or ask the host to start a new room.',
      };
    }

    const openSeat = room.seats.find((s) => s.kind === 'open');
    if (!openSeat) {
      return { ok: false, status: 409, error: 'All seats in this room are already filled.' };
    }

    const token = mintSeatToken();
    const displayName = sanitizeDisplayName(rawName, DEFAULT_NAMES[openSeat.seatIndex]);
    openSeat.kind = 'human';
    openSeat.name = displayName;
    openSeat.ready = false;
    openSeat.seatToken = token;
    openSeat.botLevel = undefined;
    openSeat.disconnectedAtMs = null;

    this.appendSystemMessage(room, `${displayName} joined Seat ${openSeat.seatIndex + 1}.`);
    this.broadcastRoomState(room);

    return {
      ok: true,
      room: this.toPublicRoomSnapshot(room),
      seatToken: token,
      playerId: openSeat.playerId,
      seatIndex: openSeat.seatIndex,
    };
  }

  public getRoomSnapshot(rawCode: string): RoomSnapshotPublic | null {
    const room = this.rooms.get(normalizeRoomCode(rawCode));
    return room ? this.toPublicRoomSnapshot(room) : null;
  }

  public hasGameId(gameId: string): boolean {
    for (const room of this.rooms.values()) {
      if (room.gameState?.gameId === gameId) return true;
    }
    return false;
  }

  public findGameRoom(gameId: string): RoomSnapshotPublic | null {
    for (const room of this.rooms.values()) {
      if (room.gameState?.gameId === gameId) {
        return this.toPublicRoomSnapshot(room);
      }
    }
    return null;
  }

  private scheduleBotStepIfNeeded(room: InternalRoom): void {
    this.clearBotTimer(room);
    if (room.status !== 'playing' || !room.gameState) return;
    if (room.gameState.turnPhase === 'GAME_OVER') {
      room.status = 'ended';
      this.broadcastRoomState(room);
      return;
    }
    const actorId = getNextActingPlayerId(room.gameState);
    if (!actorId) return;
    const actor = room.gameState.players.find((p) => p.id === actorId);
    if (!actor || !actor.isBot) return;

    const delayMs = Math.min(5000, Math.max(200, room.config.botSpeedMs));
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      if (room.status !== 'playing' || !room.gameState) return;
      const curActorId = getNextActingPlayerId(room.gameState);
      const curActor = room.gameState.players.find((p) => p.id === curActorId);
      if (!curActor || !curActor.isBot) return;

      const step = executeBotStep(room.gameState, { stressMode: false });
      if (!step.ok) {
        this.appendSystemMessage(room, `Bot error: ${step.error ?? 'skipped'}`);
        this.broadcastRoomState(room);
        return;
      }
      room.gameState = step.state;
      room.lastActivityMs = Date.now();
      if (room.gameState.turnPhase === 'GAME_OVER') {
        room.status = 'ended';
        this.clearBotTimer(room);
      }
      this.broadcastGameState(room, step.events);
      if (room.status === 'playing') {
        this.scheduleBotStepIfNeeded(room);
      }
    }, delayMs);
  }

  private autoTransferHostIfNeeded(room: InternalRoom, departingSeatIndex: number): void {
    if (room.hostSeatIndex !== departingSeatIndex) return;
    const nextHuman =
      room.seats.find(
        (s) =>
          s.seatIndex !== departingSeatIndex &&
          s.kind === 'human' &&
          s.ws &&
          s.ws.readyState === WebSocket.OPEN,
      ) ??
      room.seats.find(
        (s) => s.seatIndex !== departingSeatIndex && s.kind === 'human',
      );
    if (nextHuman) {
      room.hostSeatIndex = nextHuman.seatIndex;
      this.appendSystemMessage(room, `Host transferred to ${nextHuman.name}.`);
    }
  }

  private handleWsMessage(room: InternalRoom, seat: InternalSeat, raw: string): void {
    room.lastActivityMs = Date.now();
    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      msg = parsed as Record<string, unknown>;
    } catch {
      this.sendJson(seat.ws, { type: 'error', message: 'Invalid JSON message.' });
      return;
    }

    const type = String(msg.type ?? '');

    if (type === 'chat') {
      const text = sanitizeChatText(msg.text);
      if (!text) return;
      // SECURITY: Derive sender strictly from authenticated seat token!
      const chatMsg: RoomChatMessage = {
        id: `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        senderId: seat.playerId,
        senderName: seat.name,
        kind: 'chat',
        text,
        timestampIso: new Date().toISOString(),
      };
      room.chat = [...room.chat.slice(-(MAX_CHAT_HISTORY - 1)), chatMsg];
      this.broadcastRoomState(room);
      return;
    }

    if (type === 'ready') {
      if (room.status !== 'lobby') return;
      seat.ready = msg.ready === true;
      this.broadcastRoomState(room);
      return;
    }

    if (type === 'leave') {
      if (room.status === 'lobby') {
        const idx = seat.seatIndex;
        const oldName = seat.name;
        this.autoTransferHostIfNeeded(room, idx);
        seat.kind = 'open';
        seat.name = `Open Seat ${idx + 1}`;
        seat.ready = false;
        seat.seatToken = null;
        seat.disconnectedAtMs = null;
        const oldWs = seat.ws;
        seat.ws = null;
        if (oldWs) {
          try {
            oldWs.close(1000, 'Left room');
          } catch {
            // ignore
          }
        }
        this.appendSystemMessage(room, `${oldName} left the lobby.`);
        this.broadcastRoomState(room);
      }
      return;
    }

    if (type === 'claimHost') {
      if (room.status !== 'playing') return;
      if (room.hostSeatIndex === seat.seatIndex) return;
      const offlineMs = this.getHostOfflineMs(room);
      if (offlineMs < HOST_CLAIM_OFFLINE_MS) {
        const remaining = Math.ceil((HOST_CLAIM_OFFLINE_MS - offlineMs) / 1000);
        this.sendJson(seat.ws, {
          type: 'error',
          message: `Host can be claimed in ${remaining}s if they remain offline.`,
        });
        return;
      }
      room.hostSeatIndex = seat.seatIndex;
      this.appendSystemMessage(room, `${seat.name} claimed host controls.`);
      this.broadcastRoomState(room);
      return;
    }

    if (type === 'host:configure') {
      if (seat.seatIndex !== room.hostSeatIndex || room.status !== 'lobby') {
        this.sendJson(seat.ws, { type: 'error', message: 'Only the host can edit room settings in the lobby.' });
        return;
      }
      const nextConfig = sanitizeRuleConfig(msg.config as Record<string, unknown>, room.config.playerCount);
      room.config = nextConfig;
      this.broadcastRoomState(room);
      return;
    }

    if (type === 'host:setSeat') {
      if (seat.seatIndex !== room.hostSeatIndex) {
        this.sendJson(seat.ws, { type: 'error', message: 'Only the host can manage seats.' });
        return;
      }
      const targetIdx = Number(msg.seatIndex);
      if (!Number.isInteger(targetIdx) || targetIdx < 0 || targetIdx >= room.seats.length) return;
      const target = room.seats[targetIdx];
      const nextKind = msg.kind === 'bot' ? 'bot' : msg.kind === 'open' ? 'open' : null;
      if (!nextKind) return;

      if (room.status === 'playing') {
        // Mid-game: allow swapping a seat to an AI bot cleanly
        if (nextKind === 'bot' && target.kind === 'human' && target.seatIndex !== seat.seatIndex) {
          const lv = Number(msg.botLevel ?? 3);
          const botLevel = (Number.isInteger(lv) && lv >= 1 && lv <= 5 ? lv : 3) as BotLevel;
          this.clearBotTimer(room);
          if (target.ws) {
            this.sendJson(target.ws, { type: 'error', message: 'The host replaced your seat with an AI Bot.' });
            try {
              target.ws.close(4001, 'Replaced by bot');
            } catch {
              // ignore
            }
          }
          target.kind = 'bot';
          target.botLevel = botLevel;
          target.seatToken = null;
          target.ws = null;
          target.disconnectedAtMs = null;
          target.ready = true;
          if (room.gameState) {
            room.gameState = {
              ...room.gameState,
              players: room.gameState.players.map((p) =>
                p.id === target.playerId
                  ? { ...p, isBot: true, botLevel, name: `${target.name} (Bot)` }
                  : p,
              ),
            };
          }
          this.appendSystemMessage(room, `${target.name} was replaced by an AI Bot (Lv ${botLevel}).`);
          this.broadcastGameState(room, []);
          this.scheduleBotStepIfNeeded(room);
        }
        return;
      }

      if (room.status !== 'lobby') return;
      if (target.seatIndex === room.hostSeatIndex) return;

      if (nextKind === 'bot') {
        const lv = Number(msg.botLevel ?? 3);
        const botLevel = (Number.isInteger(lv) && lv >= 1 && lv <= 5 ? lv : 3) as BotLevel;
        if (target.ws) {
          try {
            target.ws.close(4002, 'Seat changed to bot');
          } catch {
            // ignore
          }
        }
        target.kind = 'bot';
        target.botLevel = botLevel;
        target.name = DEFAULT_NAMES[target.seatIndex];
        target.ready = true;
        target.seatToken = null;
        target.ws = null;
        target.disconnectedAtMs = null;
      } else {
        // Kick human or clear bot back to open seat
        const prevName = target.kind === 'human' ? target.name : null;
        if (target.ws) {
          this.sendJson(target.ws, { type: 'error', message: 'You were removed from the lobby by the host.' });
          try {
            target.ws.close(4003, 'Removed by host');
          } catch {
            // ignore
          }
        }
        target.kind = 'open';
        target.botLevel = undefined;
        target.name = `Open Seat ${target.seatIndex + 1}`;
        target.ready = false;
        target.seatToken = null;
        target.ws = null;
        target.disconnectedAtMs = null;
        if (prevName) {
          this.appendSystemMessage(room, `${prevName} was removed from Seat ${target.seatIndex + 1}.`);
        }
      }
      this.broadcastRoomState(room);
      return;
    }

    if (type === 'host:start') {
      if (seat.seatIndex !== room.hostSeatIndex || room.status !== 'lobby') {
        this.sendJson(seat.ws, { type: 'error', message: 'Only the host can start the match.' });
        return;
      }
      const openSeats = room.seats.filter((s) => s.kind === 'open');
      if (openSeats.length > 0) {
        this.sendJson(seat.ws, {
          type: 'error',
          message: `Fill all open seats first (${openSeats.length} remaining) — invite friends or assign AI Bots.`,
        });
        return;
      }
      const notReady = room.seats.filter(
        (s) => s.kind === 'human' && s.seatIndex !== room.hostSeatIndex && !s.ready,
      );
      if (notReady.length > 0) {
        this.sendJson(seat.ws, {
          type: 'error',
          message: `Waiting for ${notReady.map((s) => s.name).join(', ')} to click Ready.`,
        });
        return;
      }

      try {
        const gameState = createGameSession({
          mode: room.config.mode,
          playerCount: room.config.playerCount,
          seed: room.config.seed,
          mapLayoutMode: room.config.mapLayoutMode,
          sixPlayerRuleVariant: room.config.sixPlayerRuleVariant,
          friendlyRobber: room.config.friendlyRobber,
          diceMode: room.config.diceMode,
          targetVP: room.config.targetVP,
          seats: room.seats.map((s) => ({
            name: s.name,
            type: s.kind === 'bot' ? 'bot' : 'human',
            ...(s.kind === 'bot' && s.botLevel ? { botLevel: s.botLevel } : {}),
          })),
        });
        room.gameState = gameState;
        room.status = 'playing';
        this.appendSystemMessage(
          room,
          `Match started (${room.config.targetVP} VP · ${room.config.mapLayoutMode === 'official-spiral' ? 'Official Spiral' : 'Pro Balanced'}).`,
        );
        this.broadcastGameState(room, gameState.eventLog);
        this.scheduleBotStepIfNeeded(room);
      } catch (err) {
        this.sendJson(seat.ws, {
          type: 'error',
          message: err instanceof Error ? err.message : 'Could not start match.',
        });
      }
      return;
    }

    if (type === 'game:action') {
      if (room.status !== 'playing' || !room.gameState) {
        this.sendJson(seat.ws, { type: 'error', message: 'Match is not active.' });
        return;
      }
      const rawAction = msg.action as Record<string, unknown> | undefined;
      if (!rawAction || typeof rawAction !== 'object' || typeof rawAction.type !== 'string') {
        this.sendJson(seat.ws, { type: 'error', message: 'Invalid action payload.' });
        return;
      }
      // CRITICAL SECURITY: Always overwrite playerId from authenticated seat token!
      const authoritativeAction = {
        ...rawAction,
        playerId: seat.playerId,
      } as ClientAction;

      const res = applyAction(room.gameState, authoritativeAction);
      if (!res.ok) {
        this.sendJson(seat.ws, {
          type: 'action:error',
          error: res.error ?? 'Illegal action.',
        });
        // Re-sync viewer's sanitized snapshot so optimistic UI stays consistent
        this.sendGameStateToSeat(room, seat, []);
        return;
      }

      room.gameState = res.state;
      if (room.gameState.turnPhase === 'GAME_OVER') {
        room.status = 'ended';
        this.clearBotTimer(room);
      }
      this.broadcastGameState(room, res.events);
      if (room.status === 'playing') {
        this.scheduleBotStepIfNeeded(room);
      }
      return;
    }
  }
}
