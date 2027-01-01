/**
 * Server-side Free-Tier Gemini AI Coach Service for Hexhaven (Milestone 4).
 * Strictly uses free-tier `gemini-helium` via `@google/genai` Interactions API
 * (`store: false`, `thinking_level: 'low'`, `User-Agent: 'aistudio-build'`).
 * Includes deterministic response caching and graceful local-engine fallback.
 */

import { GoogleGenAI } from '@google/genai';
import {
  buildPostGameSummary,
  computeCoachStateHash,
  getCoachRecommendations,
} from '../engine/coach/analyzer.ts';
import type {
  CoachAdviceResponse,
  CoachAskResponse,
  CoachExplainResponse,
  CoachPostGameResponse,
  CoachSource,
  CoachUsageStats,
  GameState,
  MoveReviewEntry,
  PositionSnapshot,
  PostGameSummary,
  CoachRecommendation,
} from '../engine/types.ts';

const FREE_TIER_MODEL = 'gemini-helium';
const MAX_CACHE_ENTRIES = 250;

const COACH_SYSTEM_INSTRUCTION = `You are a calm, razor-sharp Grandmaster Catan coach mentoring a player in Hexhaven.
RULES:
1. Base EVERY fact, recommendation, port, resource, pip, threat, and score STRICTLY on the JSON engine analysis provided in the prompt.
2. NEVER invent legal moves, tile IDs, dice rolls, hidden opponent cards, or rules not present in the JSON.
3. Keep answers crisp, concrete, and tabletop-practical (2–4 short sentences, no markdown headings, no fluff).
4. Highlight concrete Catan fundamentals: pip odds, resource diversity, 2:1/3:1 port synergy, robber risk (>7 cards), blocking leaders near 8–10 VP, and Longest Road / Largest Army tempo.`;

interface CacheRecord {
  readonly text: string;
  readonly source: CoachSource;
}

export interface CoachProvider {
  generate: (prompt: string) => Promise<{ text: string; source: CoachSource }>;
}

const responseCache = new Map<string, CacheRecord>();
let callsThisSession = 0;
let cachedHits = 0;
let lastLatencyMs = 0;

function isGeminiKeyConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

function getGeminiClient(): GoogleGenAI | null {
  if (!isGeminiKeyConfigured()) return null;
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY!.trim(),
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export function getCoachUsageStats(): CoachUsageStats {
  return {
    callsThisSession,
    cachedHits,
    lastLatencyMs,
    model: FREE_TIER_MODEL,
    keyConfigured: isGeminiKeyConfigured(),
  };
}

export function buildCoachCacheKey(params: {
  gameId: string;
  turnNumber: number;
  phase: string;
  stateHash: string;
  requestType: 'advise' | 'explain-move' | 'ask' | 'post-game';
  extra?: string;
}): string {
  const normalizedExtra = (params.extra ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return `${params.gameId}::T${params.turnNumber}::${params.phase}::${params.stateHash}::${params.requestType}::${normalizedExtra}`;
}

function storeCache(key: string, record: CacheRecord) {
  if (!responseCache.has(key) && responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = responseCache.keys().next().value;
    if (oldest) responseCache.delete(oldest);
  }
  responseCache.set(key, record);
}

/**
 * Core cached free-tier caller. Reuses cache hits before ever touching Gemini.
 * Accepts optional `providerOverride` exclusively for zero-API offline unit tests.
 */
export async function generateCachedCoachText(params: {
  cacheKey: string;
  prompt: string;
  fallbackText: string;
  providerOverride?: CoachProvider;
  trackGlobalStats?: boolean;
}): Promise<{ text: string; source: CoachSource; cached: boolean; usage: CoachUsageStats }> {
  const track = params.trackGlobalStats !== false;
  const hit = responseCache.get(params.cacheKey);
  if (hit) {
    if (track) cachedHits += 1;
    return {
      text: hit.text,
      source: hit.source,
      cached: true,
      usage: getCoachUsageStats(),
    };
  }

  const start = performance.now();
  let text = params.fallbackText;
  let source: CoachSource = 'local-fallback';

  if (params.providerOverride) {
    const res = await params.providerOverride.generate(params.prompt);
    text = res.text.trim() || params.fallbackText;
    source = res.source;
    if (track) {
      callsThisSession += 1;
      lastLatencyMs = Math.round(performance.now() - start);
    }
  } else {
    const ai = getGeminiClient();
    if (ai) {
      try {
        const interaction = await ai.interactions.create({
          model: FREE_TIER_MODEL,
          system_instruction: COACH_SYSTEM_INSTRUCTION,
          input: params.prompt,
          generation_config: { thinking_level: 'low' },
          store: false,
        });
        const out = (interaction.output_text ?? '').trim();
        if (out.length > 0) {
          text = out;
          source = 'gemini';
        }
        if (track) {
          callsThisSession += 1;
          lastLatencyMs = Math.round(performance.now() - start);
        }
      } catch {
        // Quota reached (429), offline, or transient error -> graceful local fallback
        text = params.fallbackText;
        source = 'local-fallback';
        if (track) {
          lastLatencyMs = Math.round(performance.now() - start);
        }
      }
    }
  }

  storeCache(params.cacheKey, { text, source });
  return {
    text,
    source,
    cached: false,
    usage: getCoachUsageStats(),
  };
}

function buildLocalAdviceFallback(
  recommendations: readonly CoachRecommendation[],
  snapshot: PositionSnapshot,
): string {
  if (recommendations.length === 0) {
    return `${snapshot.playerName} has no active legal decisions right now (${snapshot.turnPhase}).`;
  }
  const top = recommendations[0];
  const parts: string[] = [
    `Best move: ${top.label} (${top.reason}).`,
  ];
  if (snapshot.warnings.length > 0) {
    parts.push(snapshot.warnings[0]);
  } else if (snapshot.missingResources.length > 0) {
    parts.push(`Watch for access to missing ${snapshot.missingResources.join(' & ')}.`);
  }
  parts.push(`Lean into the ${snapshot.recommendedArchetype} archetype (${snapshot.currentVP} VP).`);
  return parts.join(' ');
}

function buildLocalExplainFallback(entry: MoveReviewEntry): string {
  if (entry.grade === 'BEST') {
    return `${entry.actionLabel} matched the top engine move (${entry.bestAlternativeReason}). Keep up this tempo.`;
  }
  const flags =
    entry.habitFlags.length > 0
      ? ` Key habit flagged: ${entry.habitFlags.join(', ').toLowerCase().replace(/_/g, ' ')}.`
      : '';
  return `You played ${entry.actionLabel} (${entry.grade}, -${entry.scoreDelta.toFixed(1)}). Stronger option: ${entry.bestAlternativeLabel} — ${entry.bestAlternativeReason}.${flags}`;
}

function buildLocalAskFallback(
  question: string,
  snapshot: PositionSnapshot,
  recommendations: readonly CoachRecommendation[],
): string {
  const q = question.toLowerCase();
  if (q.includes('rob') || q.includes('threat') || q.includes('leader')) {
    if (snapshot.threats.length > 0) {
      const t = snapshot.threats[0];
      return `Top target is ${t.name} (${t.publicVP} public VP). ${t.note}.${
        recommendations[0]?.boardTarget.type === 'hex'
          ? ` Best hex right now: ${recommendations[0].label}.`
          : ''
      }`;
    }
    return `No rival is at 7+ public VP yet. Target whichever opponent holds the highest-pip City or Wheat/Ore hex without harming your own tiles.`;
  }
  if (q.includes('port')) {
    const entries = Object.entries(snapshot.productionPipsByResource).sort((a, b) => b[1] - a[1]);
    const bestRes = entries[0];
    return snapshot.ownedPorts.length > 0
      ? `You already hold ${snapshot.ownedPorts.join(', ')} port(s). Lean into your ${bestRes[0]} production (${bestRes[1]} pips) to convert surpluses cleanly.`
      : `Best 2:1 port target matches your highest income: ${bestRes[0]} (${bestRes[1]} pips). Otherwise grab any accessible 3:1 port to offset missing ${snapshot.missingResources.join(', ') || 'cards'}.`;
  }
  if (q.includes('win') || q.includes('plan') || q.includes('archetype')) {
    return `Your strongest path is ${snapshot.recommendedArchetype} from ${snapshot.currentVP}/10 VP. Longest Road: ${snapshot.longestRoadStatus}. Largest Army: ${snapshot.largestArmyStatus}.`;
  }
  return buildLocalAdviceFallback(recommendations, snapshot);
}

function buildLocalPostGameFallback(summary: PostGameSummary): string {
  const topLine = `${summary.playerName} finished with ${summary.overallAccuracy}% accuracy across ${summary.totalGradedMoves} graded moves (${summary.countsByGrade.BEST} Best, ${summary.countsByGrade.MISTAKE} Mistakes, ${summary.countsByGrade.BLUNDER} Blunders).`;
  const strongest = [...summary.categoryGrades]
    .filter((c) => c.movesCount > 0)
    .sort((a, b) => b.score - a.score)[0];
  const tp = summary.topTurningPoints[0];
  const parts = [topLine];
  if (strongest) parts.push(`Strongest phase: ${strongest.label} (${strongest.letter}).`);
  if (tp) {
    parts.push(
      `Biggest turning point on Turn ${tp.turnNumber}: ${tp.actionLabel} vs. ${tp.bestAlternativeLabel} (-${tp.scoreDelta.toFixed(1)}).`,
    );
  }
  return parts.join(' ');
}

export async function getCoachAdvice(
  state: GameState,
  playerId: string,
): Promise<CoachAdviceResponse> {
  const { recommendations, snapshot } = getCoachRecommendations(state, playerId);
  const stateHash = computeCoachStateHash(state, playerId);
  const cacheKey = buildCoachCacheKey({
    gameId: state.gameId,
    turnNumber: state.turnNumber,
    phase: state.turnPhase,
    stateHash,
    requestType: 'advise',
  });

  const prompt = `Explain the best tactical move for this Catan position using ONLY this JSON analysis:\n${JSON.stringify({
    snapshot,
    topMoves: recommendations.map((r) => ({
      rank: r.rank,
      label: r.label,
      score: r.score,
      deltaFromBest: r.scoreDeltaFromBest,
      reason: r.reason,
    })),
  })}`;

  const result = await generateCachedCoachText({
    cacheKey,
    prompt,
    fallbackText: buildLocalAdviceFallback(recommendations, snapshot),
  });

  return {
    ok: true,
    recommendations,
    snapshot,
    explanation: result.text,
    source: result.source,
    cached: result.cached,
    usage: result.usage,
  };
}

export async function explainReviewedMove(
  state: GameState,
  entry: MoveReviewEntry,
): Promise<CoachExplainResponse> {
  const stateHash = computeCoachStateHash(state, entry.playerId);
  const cacheKey = buildCoachCacheKey({
    gameId: state.gameId,
    turnNumber: entry.turnNumber,
    phase: entry.phase,
    stateHash,
    requestType: 'explain-move',
    extra: entry.id,
  });

  const prompt = `Explain why this player move received its grade, grounded strictly in this JSON review entry:\n${JSON.stringify({
    turnNumber: entry.turnNumber,
    phase: entry.phase,
    played: entry.actionLabel,
    grade: entry.grade,
    scoreDelta: entry.scoreDelta,
    bestAlternative: entry.bestAlternativeLabel,
    bestAlternativeReason: entry.bestAlternativeReason,
    habitFlags: entry.habitFlags,
  })}`;

  const result = await generateCachedCoachText({
    cacheKey,
    prompt,
    fallbackText: buildLocalExplainFallback(entry),
  });

  return {
    ok: true,
    entry,
    explanation: result.text,
    source: result.source,
    cached: result.cached,
    usage: result.usage,
  };
}

export async function askCoachQuestion(
  state: GameState,
  playerId: string,
  question: string,
): Promise<CoachAskResponse> {
  const { recommendations, snapshot } = getCoachRecommendations(state, playerId);
  const cleanedQ = question.trim().slice(0, 260);
  const stateHash = computeCoachStateHash(state, playerId);
  const cacheKey = buildCoachCacheKey({
    gameId: state.gameId,
    turnNumber: state.turnNumber,
    phase: state.turnPhase,
    stateHash,
    requestType: 'ask',
    extra: cleanedQ,
  });

  const prompt = `Player question: "${cleanedQ}"\nAnswer concisely grounded ONLY in this JSON state:\n${JSON.stringify({
    snapshot,
    topMoves: recommendations.map((r) => ({
      rank: r.rank,
      label: r.label,
      score: r.score,
      reason: r.reason,
    })),
  })}`;

  const result = await generateCachedCoachText({
    cacheKey,
    prompt,
    fallbackText: buildLocalAskFallback(cleanedQ, snapshot, recommendations),
  });

  return {
    ok: true,
    question: cleanedQ,
    answer: result.text,
    snapshot,
    source: result.source,
    cached: result.cached,
    usage: result.usage,
  };
}

export async function generatePostGameReport(
  state: GameState,
  playerId: string,
): Promise<CoachPostGameResponse> {
  const summary = buildPostGameSummary(state, state.moveReviewLog, playerId);
  const stateHash = `${state.turnNumber}|${state.winnerId ?? 'none'}|${summary.totalGradedMoves}|${summary.overallAccuracy}`;
  const cacheKey = buildCoachCacheKey({
    gameId: state.gameId,
    turnNumber: state.turnNumber,
    phase: state.turnPhase,
    stateHash,
    requestType: 'post-game',
    extra: playerId,
  });

  const winner = state.players.find((p) => p.id === state.winnerId);
  const prompt = `Write a concise Grandmaster post-game coaching report grounded strictly in this JSON match summary:\n${JSON.stringify({
    winnerName: winner?.name ?? 'Unknown',
    totalTurns: state.turnNumber,
    summary,
  })}`;

  const result = await generateCachedCoachText({
    cacheKey,
    prompt,
    fallbackText: buildLocalPostGameFallback(summary),
  });

  return {
    ok: true,
    summary,
    report: result.text,
    source: result.source,
    cached: result.cached,
    usage: result.usage,
  };
}
