import { useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Compass,
  HelpCircle,
  MessageSquare,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  HABIT_LABELS,
  type CoachAdviceResponse,
  type CoachAskResponse,
  type CoachExplainResponse,
  type CoachUsageStats,
  type HoverCoachMarker,
  type MoveReviewEntry,
} from '../types';
import {
  ARCHETYPE_LABELS,
  COACH_RANK_META,
  MOVE_GRADE_META,
} from './coachMeta';

export type CoachDrawerTab = 'advisor' | 'review' | 'ask';

const QUICK_PROMPTS = [
  "What's my win condition?",
  'Best port to target?',
  'Who should I rob?',
] as const;

interface CoachDrawerProps {
  open: boolean;
  activeTab: CoachDrawerTab;
  onTabChange: (tab: CoachDrawerTab) => void;
  onClose: () => void;
  advice: CoachAdviceResponse | null;
  adviceLoading: boolean;
  adviceError: string | null;
  onRequestAdvice: () => void;
  reviewLog: MoveReviewEntry[];
  selectedExplain: CoachExplainResponse | null;
  explainLoadingId: string | null;
  onExplainMove: (entryId: string) => void;
  askHistory: CoachAskResponse[];
  askLoading: boolean;
  onAskQuestion: (question: string) => void;
  usage: CoachUsageStats | null;
  lastSource: 'gemini' | 'local-fallback' | null;
  onHoverMarker: (marker: HoverCoachMarker | null) => void;
}

export function CoachDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  advice,
  adviceLoading,
  adviceError,
  onRequestAdvice,
  reviewLog,
  selectedExplain,
  explainLoadingId,
  onExplainMove,
  askHistory,
  askLoading,
  onAskQuestion,
  usage,
  lastSource,
  onHoverMarker,
}: CoachDrawerProps) {
  const [mistakesOnly, setMistakesOnly] = useState(false);
  const [questionInput, setQuestionInput] = useState('');

  if (!open) return null;

  const filteredMoves = mistakesOnly
    ? reviewLog.filter(
        (m) =>
          m.grade === 'INACCURACY' ||
          m.grade === 'MISTAKE' ||
          m.grade === 'BLUNDER',
      )
    : reviewLog;

  const orderedMoves = [...filteredMoves].reverse();

  const handleAskSubmit = (e: FormEvent) => {
    e.preventDefault();
    const q = questionInput.trim();
    if (!q || askLoading) return;
    onAskQuestion(q);
    setQuestionInput('');
  };

  return (
    <aside
      aria-label="AI Coach Drawer"
      className="walnut-panel fixed top-[58px] right-3 bottom-[134px] z-40 w-[356px] max-w-[calc(100vw-24px)] rounded-2xl border-2 border-[#A87D4B] flex flex-col text-[#F6EFE1] overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 bg-[#1B120C] border-b border-[#523B29] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[#FDE68A] shrink-0" />
          <h2
            className="text-sm font-bold tracking-tight truncate"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            AI Coach
          </h2>
          <span className="text-[10px] font-mono text-[#BFA98E] whitespace-nowrap">
            · Free Tier
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            onHoverMarker(null);
            onClose();
          }}
          aria-label="Close AI Coach"
          className="p-1 rounded border border-[#523B29] text-[#CBBBA3] hover:text-[#F6EFE1] hover:bg-[#332218] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-3 gap-1 p-1.5 bg-[#1A110C] border-b border-[#4A3525] shrink-0">
        {(
          [
            { id: 'advisor', label: 'Advisor', icon: Compass },
            { id: 'review', label: `Review (${reviewLog.length})`, icon: HelpCircle },
            { id: 'ask', label: 'Ask Q&A', icon: MessageSquare },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                onHoverMarker(null);
                onTabChange(tab.id);
              }}
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                active
                  ? 'bg-[#D99B26] text-[#1F140F]'
                  : 'text-[#CBBBA3] hover:text-[#F6EFE1] hover:bg-[#2C1D15]'
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 hexhaven-scroll">
        {/* === ADVISOR TAB === */}
        {activeTab === 'advisor' && (
          <>
            <button
              type="button"
              disabled={adviceLoading}
              onClick={onRequestAdvice}
              className="w-full py-2 px-3 rounded-lg bg-[#D99B26] hover:bg-[#E7AD39] disabled:opacity-60 text-[#1F140F] text-xs font-bold cursor-pointer flex items-center justify-center gap-1.5 shadow-sm"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {adviceLoading
                  ? 'Analyzing position…'
                  : advice
                    ? 'Refresh Coach Advice'
                    : 'Analyze Top 3 Moves'}
              </span>
            </button>

            {adviceError && (
              <div className="rounded-lg bg-[#5F1818] border border-[#F87171]/70 px-3 py-2 text-[11px] text-[#FEE2E2]">
                {adviceError}
              </div>
            )}

            {!advice && !adviceLoading && !adviceError && (
              <div className="parchment-panel rounded-xl p-3 text-xs leading-relaxed">
                Click <strong>Analyze Top 3 Moves</strong> to rank your legal plays with the local Grandmaster evaluator and explain them with free-tier Gemini. Hover any suggestion to preview its 3D marker on the board.
              </div>
            )}

            {advice && (
              <>
                {/* Position Snapshot & Archetype */}
                <div className="rounded-lg bg-[#1A110C] border border-[#523B29] p-2.5 space-y-1.5 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#FDE68A]">
                      {ARCHETYPE_LABELS[advice.snapshot.recommendedArchetype] ??
                        advice.snapshot.recommendedArchetype}
                    </span>
                    <span className="font-mono text-[#E8DAC0] tabular-nums">
                      {advice.snapshot.currentVP}/10 VP · {advice.snapshot.handSize}c
                    </span>
                  </div>
                  <div className="text-[10px] text-[#CBBBA3] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>{advice.snapshot.longestRoadStatus}</span>
                    <span aria-hidden="true">·</span>
                    <span>{advice.snapshot.largestArmyStatus}</span>
                  </div>
                  {advice.snapshot.warnings.length > 0 && (
                    <div className="pt-1.5 border-t border-[#3B2A1E] space-y-1">
                      {advice.snapshot.warnings.map((w, i) => (
                        <div
                          key={i}
                          className="flex items-start gap-1.5 text-[10px] text-[#FDBA74]"
                        >
                          <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Top 3 Recommendations (Hover-only 3D Markers!) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-[#BFA98E]">
                    <span className="font-semibold text-[#E8DAC0]">
                      Top 3 Legal Moves
                    </span>
                    <span>Hover to mark on 3D board</span>
                  </div>
                  {advice.recommendations.length === 0 ? (
                    <div className="rounded-lg bg-[#1A110C] border border-[#523B29] p-2.5 text-[11px] text-[#CBBBA3]">
                      No active decisions right now ({advice.snapshot.turnPhase}).
                    </div>
                  ) : (
                    advice.recommendations.map((rec) => {
                      const rankMeta = COACH_RANK_META[rec.rank];
                      return (
                        <div
                          key={`${rec.rank}-${rec.label}`}
                          onMouseEnter={() => {
                            if (rec.boardTarget.type !== 'none') {
                              onHoverMarker({ rank: rec.rank, target: rec.boardTarget });
                            }
                          }}
                          onMouseLeave={() => onHoverMarker(null)}
                          className={`rounded-lg bg-[#1A110C] border ${rankMeta.border} hover:bg-[#2F2016] p-2.5 transition-colors cursor-default space-y-1`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold shrink-0 ${rankMeta.badgeBg} ${rankMeta.text}`}
                              >
                                #{rec.rank}
                              </span>
                              <span className="text-xs font-semibold text-[#F6EFE1] truncate">
                                {rec.label}
                              </span>
                            </div>
                            <span className="font-mono text-[10px] text-[#E5D7BF] tabular-nums shrink-0">
                              {rec.scoreDeltaFromBest === 0
                                ? rec.score.toFixed(1)
                                : `-${rec.scoreDeltaFromBest.toFixed(1)}`}
                            </span>
                          </div>
                          <div className="text-[11px] text-[#D7C6AE] leading-snug">
                            {rec.reason}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Parchment Coach Explanation Card */}
                <div className="parchment-panel rounded-xl p-3 space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] font-mono text-[#6B4F37]">
                    <span className="font-semibold">
                      Coach Explanation
                    </span>
                    <span>
                      {advice.source === 'gemini' ? 'Gemini Live' : 'Local Fallback'}
                      {advice.cached ? ' · Cached' : ''}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#2D2118]">
                    {advice.explanation}
                  </p>
                </div>
              </>
            )}
          </>
        )}

        {/* === MOVE REVIEW TAB === */}
        {activeTab === 'review' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#E8DAC0]">
                Human Move Timeline
              </span>
              <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#1A110C] border border-[#523B29]">
                <button
                  type="button"
                  onClick={() => setMistakesOnly(false)}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                    !mistakesOnly
                      ? 'bg-[#D99B26] text-[#1F140F]'
                      : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
                  }`}
                >
                  All Moves
                </button>
                <button
                  type="button"
                  onClick={() => setMistakesOnly(true)}
                  className={`px-2 py-0.5 rounded text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                    mistakesOnly
                      ? 'bg-[#D99B26] text-[#1F140F]'
                      : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
                  }`}
                >
                  Mistakes
                </button>
              </div>
            </div>

            {selectedExplain && (
              <div className="parchment-panel rounded-xl p-3 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono text-[#6B4F37]">
                  <span className="font-semibold">
                    T{selectedExplain.entry.turnNumber} · {selectedExplain.entry.actionLabel}
                  </span>
                  <span>
                    {selectedExplain.source === 'gemini' ? 'Gemini Live' : 'Local Fallback'}
                    {selectedExplain.cached ? ' · Cached' : ''}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-[#2D2118]">
                  {selectedExplain.explanation}
                </p>
              </div>
            )}

            {orderedMoves.length === 0 ? (
              <div className="rounded-lg bg-[#1A110C] border border-[#523B29] p-3 text-[11px] text-[#CBBBA3]">
                {mistakesOnly
                  ? 'Zero inaccuracies, mistakes, or blunders flagged so far.'
                  : 'Play a move on the 3D board to see instant local grading here.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {orderedMoves.map((entry) => {
                  const meta = MOVE_GRADE_META[entry.grade];
                  const isExplaining = explainLoadingId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      onMouseEnter={() => {
                        if (entry.bestBoardTarget.type !== 'none') {
                          onHoverMarker({ rank: 1, target: entry.bestBoardTarget });
                        }
                      }}
                      onMouseLeave={() => onHoverMarker(null)}
                      className={`rounded-lg ${meta.bgClass} border ${meta.borderClass} p-2.5 space-y-1.5`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-[11px] font-bold ${meta.textClass}`}>
                          {meta.label}
                        </span>
                        <span className="font-mono text-[10px] text-[#D7C6AE] tabular-nums">
                          T{entry.turnNumber}
                          {entry.scoreDelta > 0
                            ? ` · -${entry.scoreDelta.toFixed(1)}`
                            : ''}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-[#F6EFE1]">
                        {entry.actionLabel}
                      </div>
                      <div className="text-[11px] text-[#E5D7BF] leading-snug">
                        {entry.summaryReason}
                      </div>
                      {entry.habitFlags.length > 0 && (
                        <div className="text-[10px] font-medium text-[#FDE68A]">
                          {entry.habitFlags.map((f) => HABIT_LABELS[f]).join(' · ')}
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1 border-t border-white/10">
                        <span className="font-mono text-[9px] text-[#BFA98E] tabular-nums">
                          {entry.gradingMs}ms local
                        </span>
                        <button
                          type="button"
                          disabled={isExplaining}
                          onClick={() => onExplainMove(entry.id)}
                          className="text-[10px] font-semibold text-[#FDE68A] hover:underline cursor-pointer disabled:opacity-50"
                        >
                          {isExplaining ? 'Explaining…' : 'Explain with Gemini'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* === ASK COACH Q&A TAB === */}
        {activeTab === 'ask' && (
          <>
            <div className="space-y-1.5">
              <span className="text-[10px] font-semibold text-[#BFA98E]">
                Quick Strategy Prompts
              </span>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={askLoading}
                    onClick={() => onAskQuestion(chip)}
                    className="px-2.5 py-1 rounded-md bg-[#1A110C] hover:bg-[#332218] border border-[#6F523A] text-[11px] text-[#FDE68A] font-medium cursor-pointer disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleAskSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={questionInput}
                onChange={(e) => setQuestionInput(e.target.value)}
                maxLength={240}
                placeholder="Ask about your board or plan…"
                className="flex-1 min-w-0 px-2.5 py-2 rounded-lg bg-[#1A110C] border border-[#5B422F] text-xs text-[#F6EFE1] placeholder-[#8E7A65] focus:border-[#D99B26]"
              />
              <button
                type="submit"
                disabled={askLoading || !questionInput.trim()}
                aria-label="Send question"
                className="inline-flex items-center justify-center p-2 rounded-lg bg-[#D99B26] hover:bg-[#E7AD39] disabled:opacity-50 text-[#1F140F] cursor-pointer shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>

            {askLoading && (
              <div className="rounded-lg bg-[#1A110C] border border-[#523B29] p-3 text-[11px] text-[#E5D7BF]">
                Thinking through your board state…
              </div>
            )}

            {askHistory.length === 0 && !askLoading ? (
              <div className="rounded-lg bg-[#1A110C] border border-[#523B29] p-3 text-[11px] text-[#CBBBA3] leading-relaxed">
                Ask anything about your win condition, ports, robber target, or hand risk. Answers are grounded strictly in the live engine snapshot.
              </div>
            ) : (
              <div className="space-y-2">
                {[...askHistory].reverse().map((item, idx) => (
                  <div
                    key={`${idx}-${item.question}`}
                    className="parchment-panel rounded-xl p-3 space-y-1.5"
                  >
                    <div className="text-[11px] font-bold text-[#3E2A1A]">
                      Q: {item.question}
                    </div>
                    <p className="text-xs leading-relaxed text-[#2D2118]">
                      {item.answer}
                    </p>
                    <div className="text-[9px] font-mono text-[#6B4F37] text-right">
                      {item.source === 'gemini' ? 'Gemini Live' : 'Local Fallback'}
                      {item.cached ? ' · Cached' : ''}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Free-Tier Usage Footer */}
      <footer className="px-3.5 py-2 bg-[#1A110C] border-t border-[#4F3928] flex items-center justify-between text-[10px] font-mono text-[#BFA98E] tabular-nums shrink-0">
        <span>
          Gemini Calls: {usage?.callsThisSession ?? 0} · Cached:{' '}
          {usage?.cachedHits ?? 0}
        </span>
        <span
          className={
            lastSource === 'gemini'
              ? 'text-[#86EFAC] font-semibold'
              : 'text-[#E5D7BF]'
          }
        >
          {lastSource === 'gemini'
            ? 'Gemini Live'
            : lastSource === 'local-fallback'
              ? 'Local Fallback'
              : usage?.keyConfigured
                ? 'Ready (Free)'
                : 'Local Fallback'}
        </span>
      </footer>
    </aside>
  );
}
