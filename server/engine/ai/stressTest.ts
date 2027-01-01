/**
 * 20-Game Headless AI Stress Test Suite for Hexhaven Milestone 3.
 * Mix: 14x 4-Player Classic + 6x 6-Player Extension, balanced deterministic Lv 1–5 seat rotation.
 * Runs with stressMode: true so all 20 complete matches finish reliably in < 10–15 seconds.
 */

import { createGameSession } from '../rules.ts';
import type {
  BoardMode,
  BotLevel,
  SeatConfig,
  StressTestMatchLog,
  StressTestReport,
  WinRateByLevelEntry,
} from '../types.ts';
import { getNextActingPlayerId } from '../validator.ts';
import { BOT_LEVEL_LABELS, executeBotStep } from './bots.ts';

const MAX_TURNS_PER_MATCH = 300;
const MAX_STEPS_PER_MATCH = 2400;

const FOUR_PLAYER_ROSTERS: readonly (readonly BotLevel[])[] = [
  [1, 2, 3, 4],
  [2, 3, 4, 5],
  [5, 4, 2, 1],
  [3, 5, 1, 2],
  [4, 1, 5, 3],
  [1, 3, 5, 4],
  [2, 5, 3, 1],
  [4, 2, 1, 5],
  [3, 1, 4, 2],
  [5, 3, 2, 4],
  [1, 4, 2, 3],
  [2, 4, 5, 1],
  [4, 5, 3, 2],
  [5, 1, 3, 4],
];

const SIX_PLAYER_ROSTERS: readonly (readonly BotLevel[])[] = [
  [1, 2, 3, 4, 5, 3],
  [5, 4, 3, 2, 1, 4],
  [2, 5, 1, 4, 3, 5],
  [3, 1, 5, 2, 4, 2],
  [4, 3, 2, 5, 1, 1],
  [1, 5, 4, 3, 2, 5],
];

export function runAiStressTest(): StressTestReport {
  const suiteStart = performance.now();
  const winsByLevel: Record<BotLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const gamesByLevel: Record<BotLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  let completedGames = 0;
  let crashes = 0;
  let illegalActions = 0;
  let softLocks = 0;
  let totalTurns = 0;
  const matchLogs: StressTestMatchLog[] = [];

  const schedules: Array<{ mode: BoardMode; levels: readonly BotLevel[] }> = [
    ...FOUR_PLAYER_ROSTERS.map((levels) => ({ mode: '4p' as const, levels })),
    ...SIX_PLAYER_ROSTERS.map((levels) => ({ mode: '6p' as const, levels })),
  ];

  for (let i = 0; i < schedules.length; i++) {
    const sched = schedules[i];
    const seed = `stress-${sched.mode}-${String(i + 1).padStart(2, '0')}`;
    const seats: SeatConfig[] = sched.levels.map((lvl, idx) => ({
      name: `P${idx + 1} ${BOT_LEVEL_LABELS[lvl]}`,
      type: 'bot',
      botLevel: lvl,
    }));

    for (const lvl of sched.levels) {
      gamesByLevel[lvl] += 1;
    }

    let status: StressTestMatchLog['status'] = 'soft-lock';
    let errorMsg: string | undefined;
    let turns = 0;
    let winnerLevel: BotLevel | null = null;
    let winnerName: string | null = null;

    try {
      let state = createGameSession({
        mode: sched.mode,
        playerCount: seats.length,
        seed,
        seats,
      });

      let steps = 0;
      while (state.turnPhase !== 'GAME_OVER' && steps < MAX_STEPS_PER_MATCH) {
        if (state.turnNumber > MAX_TURNS_PER_MATCH) {
          status = 'soft-lock';
          errorMsg = `Exceeded ${MAX_TURNS_PER_MATCH} turns without winner.`;
          break;
        }
        const actorId = getNextActingPlayerId(state);
        if (!actorId) {
          status = 'soft-lock';
          errorMsg = `No acting player in phase ${state.turnPhase}.`;
          break;
        }

        const stepRes = executeBotStep(state, { stressMode: true });
        if (!stepRes.ok) {
          status = 'illegal-action';
          illegalActions += 1;
          errorMsg = stepRes.error ?? 'Bot returned illegal action even after fallback.';
          break;
        }
        if (stepRes.usedFallback) {
          illegalActions += 1;
        }
        state = stepRes.state;
        steps += 1;
      }

      turns = state.turnNumber;

      if (state.turnPhase === 'GAME_OVER' && state.winnerId) {
        const winner = state.players.find((p) => p.id === state.winnerId);
        winnerLevel = winner?.botLevel ?? null;
        winnerName = winner?.name ?? state.winnerId;
        if (winnerLevel) {
          winsByLevel[winnerLevel] += 1;
        }
        completedGames += 1;
        totalTurns += turns;
        status = 'completed';
      } else if (status === 'soft-lock') {
        softLocks += 1;
        if (!errorMsg) {
          errorMsg = `Hit step cap (${MAX_STEPS_PER_MATCH}) in phase ${state.turnPhase}.`;
        }
      }
    } catch (err) {
      crashes += 1;
      status = 'crash';
      errorMsg = err instanceof Error ? err.message : 'Unexpected crash during match.';
    }

    matchLogs.push({
      gameIndex: i + 1,
      mode: sched.mode,
      seed,
      turns,
      winnerLevel,
      winnerName,
      status,
      ...(errorMsg ? { error: errorMsg } : {}),
    });
  }

  const levels: readonly BotLevel[] = [1, 2, 3, 4, 5];
  const winRateByLevel: WinRateByLevelEntry[] = levels.map((lvl) => {
    const wins = winsByLevel[lvl];
    const gamesPlayed = gamesByLevel[lvl];
    return {
      level: lvl,
      label: BOT_LEVEL_LABELS[lvl],
      wins,
      gamesPlayed,
      winRate: gamesPlayed > 0 ? Math.round((wins / gamesPlayed) * 1000) / 10 : 0,
    };
  });

  const totalRuntimeMs = Math.round(performance.now() - suiteStart);
  const avgTurns =
    completedGames > 0 ? Math.round((totalTurns / completedGames) * 10) / 10 : 0;
  const totalGames = schedules.length;

  return {
    totalGames,
    completedGames,
    crashes,
    illegalActions,
    softLocks,
    avgTurns,
    totalRuntimeMs,
    winRateByLevel,
    sampleMatchLogs: matchLogs,
    allPassed:
      completedGames === totalGames &&
      crashes === 0 &&
      illegalActions === 0 &&
      softLocks === 0,
    ranAtIso: new Date().toISOString(),
  };
}
