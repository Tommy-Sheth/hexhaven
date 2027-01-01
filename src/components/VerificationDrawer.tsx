import {
  Activity,
  Bot,
  CheckCircle2,
  Play,
  RefreshCw,
  Server,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CoachPingResponse,
  DiagnosticsReport,
  HealthResponse,
  StressTestReport,
} from '../types';

interface VerificationDrawerProps {
  open: boolean;
  onClose: () => void;
  health: HealthResponse | null;
  backendLatencyMs: number | null;
  healthLoading: boolean;
  onRefreshHealth: () => void;
  coachStatus: CoachPingResponse | null;
  coachLoading: boolean;
  onTestCoachPing: () => void;
  diagnostics: DiagnosticsReport | null;
  diagnosticsLoading: boolean;
  diagnosticsError: string | null;
  onRunDiagnostics: () => void;
  stressReport: StressTestReport | null;
  stressLoading: boolean;
  stressError: string | null;
  onRunStressTest: () => void;
}

export function VerificationDrawer({
  open,
  onClose,
  health,
  backendLatencyMs,
  healthLoading,
  onRefreshHealth,
  coachStatus,
  coachLoading,
  onTestCoachPing,
  diagnostics,
  diagnosticsLoading,
  diagnosticsError,
  onRunDiagnostics,
  stressReport,
  stressLoading,
  stressError,
  onRunStressTest,
}: VerificationDrawerProps) {
  if (!open) return null;

  const backendOnline = health?.status === 'ok';

  return (
    <aside
      aria-label="System and Backend Verification"
      className="walnut-panel fixed top-[58px] right-3 bottom-3 z-40 w-[calc(100vw-24px)] max-w-[420px] rounded-2xl border-2 border-[#8E6F4E] flex flex-col text-[#F6EFE1] overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 bg-[#1B120C] border-b border-[#4F3928]">
        <div>
          <h2
            className="text-lg font-bold tracking-tight text-[#F6EFE1]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            System &amp; Backend Verification
          </h2>
          <p className="text-xs text-[#CBBBA3] mt-0.5">
            Engine health, manual Coach ping, 50-seed maps, 8 rules, 5 Coach &amp; 6 M5 tests
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close verification drawer"
          className="p-1.5 rounded-md border border-[#5C4330] text-[#D7C6AE] hover:text-[#F6EFE1] hover:bg-[#3A271C] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Scrollable body */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 hexhaven-scroll">
        {/* Live Status Pills Section */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-[#E8DAC0]">
              Connectivity &amp; Endpoint Readiness
            </h3>
            <button
              type="button"
              onClick={onRefreshHealth}
              disabled={healthLoading}
              className="inline-flex items-center gap-1 text-[11px] text-[#E5C277] hover:text-[#FDE68A] cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3 h-3 ${healthLoading ? 'animate-spin' : ''}`}
              />
              <span>Refresh Latency</span>
            </button>
          </div>

          {/* Pill 1: Frontend <-> Backend latency */}
          <div className="rounded-lg border border-[#563E2C] bg-[#2C1D15] px-3.5 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Server className="w-4 h-4 text-[#7DD3FC] shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#F6EFE1]">
                  Frontend ↔ Backend API
                </div>
                <div className="text-[11px] text-[#BFA98E] truncate">
                  {health
                    ? `Engine ${health.engineVersion} · up ${health.uptimeSec}s`
                    : 'Waiting for health probe…'}
                </div>
              </div>
            </div>
            <span
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold tabular-nums border ${
                backendOnline
                  ? 'bg-[#14532D]/60 border-[#22C55E]/50 text-[#86EFAC]'
                  : 'bg-[#7F1D1D]/55 border-[#EF4444]/50 text-[#FCA5A5]'
              }`}
            >
              {backendOnline
                ? backendLatencyMs !== null
                  ? `ONLINE · ${backendLatencyMs} ms`
                  : 'ONLINE'
                : 'OFFLINE'}
            </span>
          </div>

          {/* Pill 2: Manual Gemini Coach Endpoint Readiness (Free-Tier Safe) */}
          <div className="rounded-lg border border-[#563E2C] bg-[#2C1D15] px-3.5 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Sparkles className="w-4 h-4 text-[#F0C259] shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#F6EFE1]">
                    Gemini Coach Endpoint
                  </div>
                  <div className="text-[11px] text-[#BFA98E]">
                    Manual check only (protects free-tier quota)
                  </div>
                </div>
              </div>
              <span
                className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-mono font-semibold tabular-nums border ${
                  coachStatus?.status === 'ready'
                    ? 'bg-[#14532D]/60 border-[#22C55E]/50 text-[#86EFAC]'
                    : coachStatus?.status === 'error'
                      ? 'bg-[#7F1D1D]/55 border-[#EF4444]/50 text-[#FCA5A5]'
                      : coachStatus?.status === 'unconfigured'
                        ? 'bg-[#78350F]/60 border-[#F59E0B]/50 text-[#FCD34D]'
                        : 'bg-[#1F140F] border-[#664A35] text-[#CBBBA3]'
                }`}
              >
                {coachLoading
                  ? 'PINGING…'
                  : coachStatus?.status === 'ready'
                    ? `READY · ${coachStatus.latencyMs} ms`
                    : coachStatus?.status === 'error'
                      ? 'ERROR'
                      : coachStatus?.status === 'unconfigured'
                        ? 'NO KEY'
                        : 'NOT TESTED'}
              </span>
            </div>

            {coachStatus && (
              <p className="text-[11px] leading-relaxed text-[#D8C7AE]">
                {coachStatus.message}
              </p>
            )}

            <button
              type="button"
              onClick={onTestCoachPing}
              disabled={coachLoading}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-md border border-[#7D5E41] bg-[#3A271C] hover:bg-[#493224] text-[#F6EFE1] text-xs font-medium cursor-pointer disabled:opacity-60 transition-colors"
            >
              <Activity className="w-3.5 h-3.5 text-[#F0C259]" />
              <span>
                {coachLoading ? 'Testing Coach Ping…' : 'Test Coach Ping'}
              </span>
            </button>
          </div>
        </section>

        {/* Divider */}
        <hr className="border-[#463223]" />

        {/* 50-Seed Verification Suite */}
        <section className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-[#E8DAC0]">
                Automated Map &amp; Rules Engine Test Suite
              </h3>
              <p className="text-[11px] text-[#BFA98E] mt-0.5">
                Runs 50 seeded maps (25×4P + 25×6P) for M1 invariants, 8 M2 rules unit tests, 5 offline M4 Coach checks, plus 6 M5 checks (2+ human fair play, Paired Players, Friendly Robber, 36-card Dice Deck, WS sanitization &amp; dynamic VP, and save/import round-trip).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onRunDiagnostics}
            disabled={diagnosticsLoading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#D99B26] hover:bg-[#E7AD39] disabled:opacity-60 text-[#1F140F] text-xs font-semibold cursor-pointer transition-colors shadow-sm"
          >
            {diagnosticsLoading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Running 29-Check Suite…</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run Map &amp; Rules Diagnostics</span>
              </>
            )}
          </button>

          {diagnosticsError && (
            <div className="rounded-lg border border-[#DC2626]/60 bg-[#7F1D1D]/35 px-3 py-2.5 text-xs text-[#FECACA]">
              {diagnosticsError}
            </div>
          )}

          {diagnostics && (
            <div className="space-y-3 pt-1">
              {/* Summary Bar */}
              <div
                className={`rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                  diagnostics.allPassed
                    ? 'bg-[#14532D]/40 border-[#22C55E]/50'
                    : 'bg-[#7F1D1D]/40 border-[#EF4444]/50'
                }`}
              >
                <div className="flex items-center gap-2">
                  {diagnostics.allPassed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-[#F87171] shrink-0" />
                  )}
                  <span className="text-xs font-semibold">
                    {diagnostics.passedChecks} / {diagnostics.totalChecks} checks passed
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#E5D7BF] tabular-nums">
                  {diagnostics.seedCount} seeds · {diagnostics.executionTimeMs} ms
                </span>
              </div>

              {/* PASS / FAIL Cards */}
              <div className="space-y-2">
                {diagnostics.checks.map((check) => (
                  <div
                    key={check.id}
                    className={`rounded-lg border px-3 py-2.5 ${
                      check.passed
                        ? 'bg-[#193322]/55 border-[#2E6B42]'
                        : 'bg-[#421818]/65 border-[#992F2F]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs font-semibold text-[#F6EFE1]">
                        {check.label}
                      </span>
                      <span
                        className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold ${
                          check.passed
                            ? 'bg-[#15803D] text-[#ECFDF5]'
                            : 'bg-[#BE123C] text-[#FFF1F2]'
                        }`}
                      >
                        {check.passed ? 'PASS' : 'FAIL'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#D8CBB8] mt-1 leading-snug">
                      {check.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Divider */}
        <hr className="border-[#463223]" />

        {/* Milestone 3: 20-Game Headless AI Stress Test */}
        <section className="space-y-3">
          <div>
            <h3 className="text-xs font-semibold text-[#E8DAC0] inline-flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5 text-[#FDE68A]" />
              <span>20-Game AI Stress Test (14× 4P + 6× 6P)</span>
            </h3>
            <p className="text-[11px] text-[#BFA98E] mt-0.5">
              Plays 20 complete Bot-vs-Bot matches with balanced Lv 1–5 turn-order rotation and lightweight stress budget to verify zero crashes, zero illegal moves, and zero soft-locks.
            </p>
          </div>

          <button
            type="button"
            onClick={onRunStressTest}
            disabled={stressLoading}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#2E6B42] hover:bg-[#388050] border border-[#4ADE80]/40 disabled:opacity-60 text-[#ECFDF5] text-xs font-semibold cursor-pointer transition-colors shadow-sm"
          >
            {stressLoading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Simulating 20 Full Matches…</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run 20-Game AI Stress Test</span>
              </>
            )}
          </button>

          {stressError && (
            <div className="rounded-lg border border-[#DC2626]/60 bg-[#7F1D1D]/35 px-3 py-2.5 text-xs text-[#FECACA]">
              {stressError}
            </div>
          )}

          {stressReport && (
            <div className="space-y-3 pt-1">
              {/* Summary Bar */}
              <div
                className={`rounded-lg border px-3.5 py-2.5 flex items-center justify-between gap-2 ${
                  stressReport.allPassed
                    ? 'bg-[#14532D]/45 border-[#22C55E]/50'
                    : 'bg-[#7F1D1D]/45 border-[#EF4444]/50'
                }`}
              >
                <div className="flex items-center gap-2">
                  {stressReport.allPassed ? (
                    <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" />
                  ) : (
                    <XCircle className="w-4 h-4 text-[#F87171] shrink-0" />
                  )}
                  <span className="text-xs font-semibold">
                    {stressReport.completedGames} / {stressReport.totalGames} Completed
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#E5D7BF] tabular-nums">
                  {stressReport.avgTurns} avg turns · {(stressReport.totalRuntimeMs / 1000).toFixed(2)}s
                </span>
              </div>

              {/* Safety Metric Cards */}
              <div className="grid grid-cols-3 gap-2 text-center">
                {[
                  { label: 'Crashes', val: stressReport.crashes },
                  { label: 'Illegal Moves', val: stressReport.illegalActions },
                  { label: 'Soft-Locks', val: stressReport.softLocks },
                ].map((stat) => {
                  const ok = stat.val === 0;
                  return (
                    <div
                      key={stat.label}
                      className={`rounded-lg border px-2 py-2 ${
                        ok
                          ? 'bg-[#193322]/55 border-[#2E6B42]'
                          : 'bg-[#421818]/65 border-[#992F2F]'
                      }`}
                    >
                      <div
                        className={`font-mono text-sm font-bold tabular-nums ${
                          ok ? 'text-[#86EFAC]' : 'text-[#FCA5A5]'
                        }`}
                      >
                        {stat.val}
                      </div>
                      <div className="text-[10px] text-[#D8CBB8] mt-0.5">{stat.label}</div>
                    </div>
                  );
                })}
              </div>

              {/* Horizontal Win Rate by AI Level Bar Chart */}
              <div className="rounded-lg border border-[#563E2C] bg-[#2C1D15] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-[#F6EFE1]">
                    Win Rate by AI Level
                  </span>
                  <span className="text-[10px] font-mono text-[#BFA98E]">
                    wins / games
                  </span>
                </div>
                <div className="space-y-2">
                  {stressReport.winRateByLevel.map((entry) => {
                    const barColor =
                      entry.level === 5
                        ? 'bg-[#D99B26]'
                        : entry.level === 4
                          ? 'bg-[#38BDF8]'
                          : entry.level === 3
                            ? 'bg-[#4ADE80]'
                            : entry.level === 2
                              ? 'bg-[#A78BFA]'
                              : 'bg-[#94A3B8]';
                    return (
                      <div key={entry.level} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-[#F6EFE1]">
                            Lv {entry.level} · {entry.label}
                          </span>
                          <span className="font-mono text-[#FDE68A] tabular-nums">
                            {entry.wins} / {entry.gamesPlayed}{' '}
                            <span className="text-[#CBBBA3]">({entry.winRate}%)</span>
                          </span>
                        </div>
                        <div className="h-2.5 rounded-full bg-[#1A110C] border border-[#4A3525] overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${barColor}`}
                            style={{ width: `${Math.max(entry.winRate, entry.wins > 0 ? 4 : 0)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </aside>
  );
}
