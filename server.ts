/**
 * Hexhaven Backend Server (Express + Vite Middleware in Dev, Static Dist in Prod).
 * Keeps all game engine logic and Gemini API calls strictly server-side.
 */

import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { ENGINE_VERSION } from './server/engine/boardGraph.ts';
import { runDiagnosticsSuite } from './server/engine/diagnostics.ts';
import { generateBalancedBoard } from './server/engine/mapGen.ts';
import {
  applyAction,
  applyMoveRobber,
  createGameSession,
} from './server/engine/rules.ts';
import {
  getLegalActions,
  getNextActingPlayerId,
  sanitizeGameStateForPlayer,
} from './server/engine/validator.ts';
import { executeBotStep } from './server/engine/ai/bots.ts';
import { runAiStressTest } from './server/engine/ai/stressTest.ts';
import {
  gradeHumanMove,
  isCoachEnabledForMatch,
} from './server/engine/coach/analyzer.ts';
import {
  askCoachQuestion,
  explainReviewedMove,
  generatePostGameReport,
  getCoachAdvice,
} from './server/coach/geminiCoach.ts';
import { validateAndNormalizeImportedGame } from './server/engine/saveValidator.ts';
import { MultiplayerRoomManager } from './server/multiplayer/roomManager.ts';
import type {
  BoardMode,
  BoardState,
  BotLevel,
  ClientAction,
  DiceMode,
  GameState,
  LegalActions,
  MapLayoutMode,
  SeatConfig,
  SixPlayerRuleVariant,
  TargetVP,
} from './server/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';
const startedAtMs = Date.now();
const MAX_ACTIVE_GAMES = 200;
const gameSessions = new Map<string, GameState>();
const roomManager = new MultiplayerRoomManager({
  onGameStateStored: (state) => {
    storeSession(state);
  },
});

function buildLegalActionsMap(state: GameState): Record<string, LegalActions> {
  const map: Record<string, LegalActions> = {};
  for (const p of state.players) {
    map[p.id] = getLegalActions(state, p.id);
  }
  return map;
}

function storeSession(state: GameState) {
  if (!gameSessions.has(state.gameId) && gameSessions.size >= MAX_ACTIVE_GAMES) {
    const oldestKey = gameSessions.keys().next().value;
    if (oldestKey) gameSessions.delete(oldestKey);
  }
  gameSessions.set(state.gameId, state);
}

/**
 * Privacy helper: in Solo Human-vs-Bot matches, hides bot resource/Dev Card hands
 * unless revealBots=true or GAME_OVER. In Spectator (all bots) or Local Hotseat
 * (2+ humans), hands stay visible for clean tabletop play/explanation.
 */
function presentGameState(
  state: GameState,
  revealBots: boolean,
  explicitViewerId?: string | null,
): GameState {
  if (explicitViewerId) {
    return sanitizeGameStateForPlayer(state, explicitViewerId);
  }
  if (revealBots || state.turnPhase === 'GAME_OVER') {
    return sanitizeGameStateForPlayer(state, null);
  }
  const humans = state.players.filter((p) => !p.isBot);
  if (humans.length === 1) {
    return sanitizeGameStateForPlayer(state, humans[0].id);
  }
  return sanitizeGameStateForPlayer(state, null);
}

function validateSeatConfigs(raw: unknown): SeatConfig[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const seats: SeatConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') {
      throw new Error('Each seat configuration must be an object.');
    }
    const obj = item as Record<string, unknown>;
    const type = obj.type === 'bot' ? 'bot' : obj.type === 'human' ? 'human' : null;
    if (!type) {
      throw new Error('Seat type must be "human" or "bot".');
    }
    let botLevel: BotLevel | undefined;
    if (type === 'bot') {
      const lv = Number(obj.botLevel ?? 2);
      if (!Number.isInteger(lv) || lv < 1 || lv > 5) {
        throw new Error('Bot level must be an integer between 1 and 5.');
      }
      botLevel = lv as BotLevel;
    }
    const name =
      typeof obj.name === 'string' && obj.name.trim().length > 0
        ? obj.name.trim().slice(0, 28)
        : undefined;
    seats.push({ name, type, ...(botLevel ? { botLevel } : {}) });
  }
  if (seats.length < 3 || seats.length > 6) {
    throw new Error('Seat count must be between 3 and 6.');
  }
  return seats;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Health & Uptime Endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY?.trim() &&
        process.env.GEMINI_API_KEY.trim() !== 'MY_GEMINI_API_KEY',
    );
    res.json({
      status: 'ok',
      engineVersion: ENGINE_VERSION,
      uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
      geminiKeyConfigured: hasKey,
      timestamp: new Date().toISOString(),
    });
  });

  // 2. Seeded, Tournament-Balanced Map Generation
  app.post('/api/map/generate', (req: Request, res: Response) => {
    try {
      const rawMode = req.body?.mode;
      const mode: BoardMode = rawMode === '6p' ? '6p' : '4p';
      const rawSeed =
        typeof req.body?.seed === 'string' ? req.body.seed : undefined;

      const board = generateBalancedBoard(mode, rawSeed);
      res.json({ board });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to generate balanced map.';
      res.status(500).json({ error: message });
    }
  });

  // 3. Stateless Robber Move Validator & State Update
  app.post('/api/board/robber', (req: Request, res: Response) => {
    try {
      const board = req.body?.board as BoardState | undefined;
      const targetHexId = req.body?.targetHexId;

      if (!board || !Array.isArray(board.hexes) || typeof targetHexId !== 'string') {
        res.status(400).json({
          valid: false,
          error: 'Request must include a valid board object and targetHexId string.',
        });
        return;
      }

      const { board: updatedBoard, validation } = applyMoveRobber(
        board,
        targetHexId,
      );

      if (!validation.valid) {
        res.status(400).json({
          valid: false,
          error: validation.reason ?? 'Invalid Robber destination.',
        });
        return;
      }

      res.json({
        valid: true,
        previousRobberHexId: board.robberHexId,
        robberHexId: updatedBoard.robberHexId,
        board: updatedBoard,
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Robber validation failed.';
      res.status(500).json({ valid: false, error: message });
    }
  });

  // 4. Automated Diagnostics Suite (50-Seed M1 + 8 M2 Rules + 5 M4 Coach = 23 Checks)
  app.get('/api/diagnostics', async (_req: Request, res: Response) => {
    try {
      const report = await runDiagnosticsSuite();
      res.json(report);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Diagnostics suite failed.';
      res.status(500).json({ error: message });
    }
  });

  // 4b. Headless 20-Game AI Stress Test (14x 4P + 6x 6P, stressMode: true)
  app.post('/api/diagnostics/stress', (_req: Request, res: Response) => {
    try {
      const report = runAiStressTest();
      res.json(report);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'AI stress test failed.';
      res.status(500).json({ error: message });
    }
  });

  // 5. Milestone 2/3 Game Session API
  app.post('/api/game/create', (req: Request, res: Response) => {
    try {
      const seats = validateSeatConfigs(req.body?.seats);
      const rawCount = seats ? seats.length : Number(req.body?.playerCount ?? 4);
      if (!Number.isInteger(rawCount) || rawCount < 3 || rawCount > 6) {
        res.status(400).json({ error: 'playerCount must be an integer between 3 and 6.' });
        return;
      }
      const mode: BoardMode =
        req.body?.mode === '6p' || req.body?.mode === '4p'
          ? req.body.mode
          : rawCount >= 5
            ? '6p'
            : '4p';
      const seed =
        typeof req.body?.seed === 'string' && req.body.seed.trim().length > 0
          ? req.body.seed.trim()
          : undefined;
      const playerNames = Array.isArray(req.body?.playerNames)
        ? req.body.playerNames.filter((n: unknown): n is string => typeof n === 'string')
        : undefined;
      const revealBots = req.body?.revealBots === true;
      const mapLayoutMode: MapLayoutMode =
        req.body?.mapLayoutMode === 'official-spiral' ? 'official-spiral' : 'pro-balanced';
      const sixPlayerRuleVariant: SixPlayerRuleVariant =
        req.body?.sixPlayerRuleVariant === 'paired-players'
          ? 'paired-players'
          : 'special-build-phase';
      const friendlyRobber = req.body?.friendlyRobber === true;
      const diceMode: DiceMode =
        req.body?.diceMode === 'balanced-deck' ? 'balanced-deck' : 'pure-2d6';
      const rawVP = Number(req.body?.targetVP ?? 10);
      const targetVP: TargetVP = rawVP === 8 ? 8 : rawVP === 12 ? 12 : 10;

      const state = createGameSession({
        mode,
        playerCount: rawCount,
        seed,
        playerNames,
        seats,
        mapLayoutMode,
        sixPlayerRuleVariant,
        friendlyRobber,
        diceMode,
        targetVP,
      });
      storeSession(state);

      res.status(201).json({
        state: presentGameState(state, revealBots),
        events: state.eventLog,
        legalActionsByPlayer: buildLegalActionsMap(state),
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to create game session.';
      res.status(400).json({ error: message });
    }
  });

  // 5a. Free Save / Import (.hexhaven.json) — strictly validates & re-keys session
  app.post('/api/game/import', (req: Request, res: Response) => {
    const rawPayload = req.body?.saveData ?? req.body;
    const result = validateAndNormalizeImportedGame(rawPayload);
    if (!result.ok || !result.state) {
      res.status(400).json({
        ok: false,
        error: result.error ?? 'Invalid save file.',
      });
      return;
    }
    const revealBots = req.body?.revealBots === true;
    storeSession(result.state);
    res.status(201).json({
      ok: true,
      state: presentGameState(result.state, revealBots),
      legalActionsByPlayer: buildLegalActionsMap(result.state),
    });
  });

  // 5b. Live Multiplayer Room Lobby API (100% Free-Tier, in-memory + WS)
  app.post('/api/rooms/create', (req: Request, res: Response) => {
    try {
      const created = roomManager.createRoom(req.body as Record<string, unknown> | undefined);
      res.status(201).json({ ok: true, ...created });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to create room.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  app.post('/api/rooms/:code/join', (req: Request, res: Response) => {
    const result = roomManager.joinRoom(
      req.params.code,
      req.body?.displayName ?? req.body?.name,
      req.body?.seatToken,
    );
    if (!result.ok) {
      res.status(result.status ?? 400).json({ ok: false, error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/rooms/:code', (req: Request, res: Response) => {
    const room = roomManager.getRoomSnapshot(req.params.code);
    if (!room) {
      res.status(404).json({ error: `Room "${req.params.code}" not found.` });
      return;
    }
    res.json({ ok: true, room });
  });

  app.get('/api/game/:gameId', (req: Request, res: Response) => {
    const gameId = req.params.gameId;
    const state = gameSessions.get(gameId);
    if (!state) {
      res.status(404).json({ error: `Game session "${gameId}" not found.` });
      return;
    }
    const viewerId =
      typeof req.query.viewerId === 'string' ? req.query.viewerId : null;
    const revealBots = req.query.revealBots === 'true';
    res.json({
      state: presentGameState(state, revealBots, viewerId),
      legalActionsByPlayer: buildLegalActionsMap(state),
    });
  });

  app.post('/api/game/:gameId/action', (req: Request, res: Response) => {
    const gameId = req.params.gameId;
    const current = gameSessions.get(gameId);
    if (!current) {
      res.status(404).json({ error: `Game session "${gameId}" not found.` });
      return;
    }
    const action = req.body?.action as ClientAction | undefined;
    const revealBots = req.body?.revealBots === true;
    if (!action || typeof action !== 'object' || typeof action.type !== 'string' || typeof action.playerId !== 'string') {
      res.status(400).json({
        ok: false,
        error: 'Request must include a valid action object with type and playerId.',
      });
      return;
    }

    const result = applyAction(current, action);
    if (!result.ok) {
      res.status(400).json({
        ok: false,
        error: result.error ?? 'Illegal action.',
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current),
      });
      return;
    }

    let nextState = result.state;
    let lastMoveGrade = null;

    // All-human fair-play guard: skip move grading completely when every seat is human
    const actor = current.players.find((p) => p.id === action.playerId);
    if (isCoachEnabledForMatch(current) && actor && !actor.isBot) {
      const grade = gradeHumanMove(current, action, action.playerId);
      if (grade) {
        lastMoveGrade = grade;
        nextState = {
          ...nextState,
          moveReviewLog: [...current.moveReviewLog, grade],
        };
      }
    }

    storeSession(nextState);
    res.json({
      ok: true,
      state: presentGameState(nextState, revealBots),
      events: result.events,
      legalActionsByPlayer: buildLegalActionsMap(nextState),
      lastMoveGrade,
    });
  });

  // 5b. Authoritative Single Bot Step Endpoint
  app.post('/api/game/:gameId/ai-step', (req: Request, res: Response) => {
    const gameId = req.params.gameId;
    const current = gameSessions.get(gameId);
    if (!current) {
      res.status(404).json({ ok: false, error: `Game session "${gameId}" not found.` });
      return;
    }
    const revealBots = req.body?.revealBots === true;
    const actorId = getNextActingPlayerId(current);
    if (!actorId) {
      res.status(400).json({
        ok: false,
        error: 'Game is already over or has no acting player.',
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current),
      });
      return;
    }
    const actor = current.players.find((p) => p.id === actorId);
    if (!actor || !actor.isBot) {
      res.status(400).json({
        ok: false,
        error: `It is ${actor?.name ?? actorId}'s turn (human seat), not a bot seat.`,
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current),
      });
      return;
    }

    try {
      const stepRes = executeBotStep(current, { stressMode: false });
      if (!stepRes.ok) {
        res.status(500).json({
          ok: false,
          error: stepRes.error ?? 'Bot step failed.',
          state: presentGameState(current, revealBots),
          legalActionsByPlayer: buildLegalActionsMap(current),
        });
        return;
      }
      storeSession(stepRes.state);
      res.json({
        ok: true,
        state: presentGameState(stepRes.state, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(stepRes.state),
        appliedAction: stepRes.appliedAction,
        events: stepRes.events,
        botSummary: stepRes.summary,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected AI step error.';
      res.status(500).json({
        ok: false,
        error: message,
        state: presentGameState(current, revealBots),
        legalActionsByPlayer: buildLegalActionsMap(current),
      });
    }
  });

  // 5c. Milestone 4 Hybrid Gemini AI Coach Endpoints (strictly blocked 403 on all-human matches)
  const ensureCoachAllowed = (
    req: Request,
    res: Response,
  ): GameState | null => {
    const gameId = req.params.gameId;
    const state = gameSessions.get(gameId);
    if (!state) {
      res.status(404).json({ error: `Game session "${gameId}" not found.` });
      return null;
    }
    if (!isCoachEnabledForMatch(state)) {
      res.status(403).json({
        error: 'AI Coach is disabled whenever 2 or more human players are in the match (fair play).',
      });
      return null;
    }
    return state;
  };

  const resolveCoachPlayerId = (state: GameState, requested?: unknown): string => {
    if (typeof requested === 'string' && state.players.some((p) => p.id === requested)) {
      return requested;
    }
    const human = state.players.find((p) => !p.isBot);
    if (human) return human.id;
    return getNextActingPlayerId(state) ?? state.players[0].id;
  };

  app.post('/api/game/:gameId/coach/advise', async (req: Request, res: Response) => {
    const state = ensureCoachAllowed(req, res);
    if (!state) return;
    try {
      const playerId = resolveCoachPlayerId(state, req.body?.playerId);
      const data = await getCoachAdvice(state, playerId);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to compute coach advice.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/game/:gameId/coach/explain-move', async (req: Request, res: Response) => {
    const state = ensureCoachAllowed(req, res);
    if (!state) return;
    try {
      const entryId = typeof req.body?.entryId === 'string' ? req.body.entryId : '';
      const entry =
        state.moveReviewLog.find((e) => e.id === entryId) ??
        state.moveReviewLog[state.moveReviewLog.length - 1];
      if (!entry) {
        res.status(404).json({ error: 'No reviewed move found to explain yet.' });
        return;
      }
      const data = await explainReviewedMove(state, entry);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to explain move.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/game/:gameId/coach/ask', async (req: Request, res: Response) => {
    const state = ensureCoachAllowed(req, res);
    if (!state) return;
    try {
      const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
      if (!question) {
        res.status(400).json({ error: 'Question text is required.' });
        return;
      }
      const playerId = resolveCoachPlayerId(state, req.body?.playerId);
      const data = await askCoachQuestion(state, playerId, question);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to answer coach question.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/game/:gameId/coach/post-game', async (req: Request, res: Response) => {
    const state = ensureCoachAllowed(req, res);
    if (!state) return;
    try {
      const playerId = resolveCoachPlayerId(state, req.body?.playerId);
      const data = await generatePostGameReport(state, playerId);
      res.json(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to generate post-game report.';
      res.status(500).json({ error: message });
    }
  });

  // 6. Manual Free-Tier-Safe Gemini Coach Readiness Ping
  app.post('/api/coach/ping', async (_req: Request, res: Response) => {
    const start = performance.now();
    const ai = getGeminiClient();

    if (!ai) {
      res.status(200).json({
        status: 'unconfigured',
        configured: false,
        reachable: false,
        model: 'gemini-helium',
        latencyMs: Math.round(performance.now() - start),
        message:
          'GEMINI_API_KEY is not configured yet. Set it in Settings > Secrets to enable the Milestone 4 AI Coach.',
        checkedAtIso: new Date().toISOString(),
      });
      return;
    }

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: 'Reply with strictly: READY',
        generation_config: { thinking_level: 'minimal' },
        store: false,
      });

      const latencyMs = Math.round(performance.now() - start);
      const reply = (interaction.output_text ?? '').trim();

      res.status(200).json({
        status: 'ready',
        configured: true,
        reachable: true,
        model: 'gemini-helium',
        latencyMs,
        message: reply
          ? `Coach endpoint reachable (${reply.slice(0, 24)}).`
          : 'Coach endpoint reachable.',
        checkedAtIso: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const latencyMs = Math.round(performance.now() - start);
      const errMsg =
        err instanceof Error ? err.message : 'Unable to reach Gemini API.';
      const isQuota =
        errMsg.includes('RESOURCE_EXHAUSTED') || errMsg.includes('429');
      const isAuth =
        errMsg.includes('API_KEY_INVALID') ||
        errMsg.includes('PERMISSION_DENIED') ||
        errMsg.includes('403');

      let friendly = errMsg;
      if (isQuota) {
        friendly =
          'Rate limit or quota reached on the Gemini API key. Try again shortly or verify billing in Settings > Secrets.';
      } else if (isAuth) {
        friendly =
          'Gemini API key was rejected. Check the key configured in Settings > Secrets.';
      }

      res.status(200).json({
        status: 'error',
        configured: true,
        reachable: false,
        model: 'gemini-helium',
        latencyMs,
        message: friendly,
        checkedAtIso: new Date().toISOString(),
      });
    }
  });

  // Frontend middleware (Vite in dev, static dist in prod)
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response) => {
        if (req.path.startsWith('/api/')) {
          res.status(404).json({ error: 'API route not found.' });
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  const server = http.createServer(app);
  roomManager.attachWebSocketServer(server);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[Hexhaven] Engine ${ENGINE_VERSION} listening on http://localhost:${PORT} (WS /ws ready)`,
    );
  });
}

startServer().catch((err) => {
  console.error('[Hexhaven] Fatal startup error:', err);
  process.exit(1);
});
