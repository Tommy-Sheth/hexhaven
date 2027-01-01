import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Anchor,
  Bug,
  Check,
  Compass,
  Copy,
  Download,
  Eye,
  EyeOff,
  Gamepad2,
  Map as MapIcon,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import type { BoardMode } from '../types';
import type { CameraPreset } from '../ui/Board3D';

export type AppMode = 'studio' | 'play';

interface TopBarProps {
  appMode: AppMode;
  mode: BoardMode;
  seedInput: string;
  copiedSeed: boolean;
  loading: boolean;
  showPorts: boolean;
  showTopPips: boolean;
  robberMode: boolean;
  showDebug: boolean;
  animationsEnabled: boolean;
  audioMuted: boolean;
  drawerOpen: boolean;
  revealBotHands?: boolean;
  canRevealBotHands?: boolean;
  roomCode?: string | null;
  wsStatus?: 'connecting' | 'connected' | 'reconnecting';
  canDownloadSave?: boolean;
  onDownloadSave?: () => void;
  onToggleRevealBotHands?: () => void;
  onAppModeChange: (next: AppMode) => void;
  onModeChange: (mode: BoardMode) => void;
  onSeedInputChange: (val: string) => void;
  onApplySeed: () => void;
  onNewBalancedMap: () => void;
  onCopySeed: () => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onTogglePorts: () => void;
  onToggleTopPips: () => void;
  onToggleRobberMode: () => void;
  onToggleDebug: () => void;
  onToggleAnimations: () => void;
  onToggleMute: () => void;
  onToggleDrawer: () => void;
  coachEnabled?: boolean;
  coachOpen?: boolean;
  onToggleCoach?: () => void;
}

export function TopBar({
  appMode,
  mode,
  seedInput,
  copiedSeed,
  loading,
  showPorts,
  showTopPips,
  robberMode,
  showDebug,
  animationsEnabled,
  audioMuted,
  drawerOpen,
  revealBotHands = false,
  canRevealBotHands = false,
  roomCode = null,
  wsStatus = 'connected',
  canDownloadSave = false,
  onDownloadSave,
  onToggleRevealBotHands,
  onAppModeChange,
  onModeChange,
  onSeedInputChange,
  onApplySeed,
  onNewBalancedMap,
  onCopySeed,
  onCameraPreset,
  onTogglePorts,
  onToggleTopPips,
  onToggleRobberMode,
  onToggleDebug,
  onToggleAnimations,
  onToggleMute,
  onToggleDrawer,
  coachEnabled = false,
  coachOpen = false,
  onToggleCoach,
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<'isometric' | 'topdown'>('isometric');
  const [copiedRoom, setCopiedRoom] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onApplySeed();
  };

  const handleToggleCamera = () => {
    const next = cameraMode === 'isometric' ? 'topdown' : 'isometric';
    setCameraMode(next);
    onCameraPreset(next);
  };

  const handleCopyRoomCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedRoom(true);
      window.setTimeout(() => setCopiedRoom(false), 1600);
    } catch {
      // ignore
    }
  };

  const connDot =
    wsStatus === 'connected'
      ? 'bg-[#4ADE80]'
      : wsStatus === 'reconnecting'
        ? 'bg-[#F59E0B]'
        : 'bg-[#94A3B8]';

  const iconBtn = (active = false) =>
    `inline-flex items-center justify-center w-8 h-8 rounded-lg border transition-colors cursor-pointer shrink-0 ${
      active
        ? 'bg-[#D99B26]/28 border-[#D99B26] text-[#FDE68A]'
        : 'bg-transparent border-transparent text-[#E9DCC2] hover:bg-[#3A271B] hover:text-[#FDE68A]'
    }`;

  const menuRow = (active: boolean) =>
    `w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
      active
        ? 'bg-[#D99B26]/22 text-[#FDE68A] border border-[#D99B26]/60'
        : 'text-[#EAE0CC] hover:bg-[#382519] border border-transparent'
    }`;

  return (
    <header className="pointer-events-none fixed top-0 inset-x-0 z-30 flex items-start justify-between gap-3 px-3 pt-2.5">
      {/* Top-Left: Hexhaven Emblem + Play / Map Studio Switch + Live Room Code */}
      <div className="pointer-events-auto flex items-center gap-2 flex-wrap">
        <div className="walnut-panel rounded-xl px-2.5 py-1.5 flex items-center gap-2.5">
          {/* Compact carved brass crest + brand */}
          <div className="flex items-center gap-1.5 pl-0.5 pr-1 shrink-0">
            <svg
              viewBox="0 0 24 24"
              className="w-5 h-5 shrink-0"
              aria-hidden="true"
            >
              <polygon
                points="12,1.8 20.8,6.9 20.8,17.1 12,22.2 3.2,17.1 3.2,6.9"
                fill="#D99B26"
                stroke="#FDE68A"
                strokeWidth="1.4"
              />
              <polygon
                points="12,5.6 17.5,8.8 17.5,15.2 12,18.4 6.5,15.2 6.5,8.8"
                fill="#2B1C14"
              />
              <circle cx="12" cy="12" r="2.2" fill="#FDE68A" />
            </svg>
            <span
              className="text-base font-bold tracking-tight text-[#F6EFE1] whitespace-nowrap leading-none"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Hexhaven
            </span>
          </div>

          <div className="h-5 w-px bg-[#6B4F37]/60 shrink-0" aria-hidden="true" />

          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#170F0A] border border-[#523B29]"
            role="group"
            aria-label="Workspace mode"
          >
            <button
              type="button"
              onClick={() => onAppModeChange('play')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                appMode === 'play'
                  ? 'brass-btn'
                  : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
              }`}
            >
              <Gamepad2 className="w-3.5 h-3.5" />
              <span>Play</span>
            </button>
            <button
              type="button"
              onClick={() => onAppModeChange('studio')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                appMode === 'studio'
                  ? 'bg-[#F4EBDA] text-[#231A13] shadow-sm'
                  : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              <span>Map Studio</span>
            </button>
          </div>
        </div>

        {/* Room Code Pill (ONLY shown in a live multiplayer room) */}
        {roomCode && (
          <button
            type="button"
            onClick={() => void handleCopyRoomCode()}
            title="Copy room code"
            className="walnut-panel rounded-xl px-3 py-1.5 inline-flex items-center gap-2 text-xs text-[#FDE68A] hover:border-[#D99B26] cursor-pointer whitespace-nowrap shrink-0"
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${connDot}`} aria-hidden="true" />
            <span className="font-mono font-bold tracking-wider tabular-nums">
              {roomCode}
            </span>
            {copiedRoom ? (
              <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
            ) : (
              <Copy className="w-3 h-3 text-[#CBBBA3]" />
            )}
          </button>
        )}
      </div>

      {/* Center Compact Map Studio Seed Strip (ONLY visible in Map Studio mode) */}
      {appMode === 'studio' && (
        <div className="pointer-events-auto walnut-panel rounded-xl px-2 py-1.5 hidden lg:flex items-center gap-2 shrink-0">
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#170F0A] border border-[#523B29]"
            role="group"
            aria-label="Board player mode"
          >
            <button
              type="button"
              onClick={() => onModeChange('4p')}
              disabled={loading}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mode === '4p'
                  ? 'bg-[#F4EBDA] text-[#231A13]'
                  : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
              }`}
            >
              3–4P
            </button>
            <button
              type="button"
              onClick={() => onModeChange('6p')}
              disabled={loading}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mode === '6p'
                  ? 'bg-[#F4EBDA] text-[#231A13]'
                  : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
              }`}
            >
              5–6P
            </button>
          </div>

          <form onSubmit={handleSubmit} className="flex items-center gap-1">
            <input
              type="text"
              value={seedInput}
              onChange={(e) => onSeedInputChange(e.target.value)}
              placeholder="Seed..."
              aria-label="Map seed"
              className="w-32 px-2 py-1 rounded-md bg-[#170F0A] border border-[#5B422F] text-[#F6EFE1] placeholder-[#8E7A65] text-[11px] font-mono tracking-tight tabular-nums focus:border-[#D99B26]"
            />
            <button
              type="button"
              onClick={onCopySeed}
              title="Copy current seed"
              aria-label="Copy Seed"
              className={iconBtn(copiedSeed)}
            >
              {copiedSeed ? (
                <Check className="w-3.5 h-3.5 text-[#4ADE80]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </form>

          <button
            type="button"
            onClick={onNewBalancedMap}
            disabled={loading}
            className="brass-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>New Map</span>
          </button>
        </div>
      )}

      {/* Top-Right: Clean Icon-Driven Tabletop Utility Cluster + Gear Popover */}
      <div className="pointer-events-auto relative flex items-center gap-1.5 shrink-0" ref={menuRef}>
        {appMode === 'play' && coachEnabled && onToggleCoach && (
          <button
            type="button"
            onClick={onToggleCoach}
            aria-expanded={coachOpen}
            className={`inline-flex items-center gap-1.5 h-[42px] px-3 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors border ${
              coachOpen
                ? 'brass-btn'
                : 'walnut-panel text-[#FDE68A] hover:border-[#D99B26]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Coach</span>
          </button>
        )}

        <div className="walnut-panel rounded-xl px-1.5 py-1 flex items-center gap-0.5">
          <button
            type="button"
            onClick={handleToggleCamera}
            title={
              cameraMode === 'isometric'
                ? 'Switch to Top-Down Tactical view'
                : 'Switch to 3D Isometric view'
            }
            aria-label={
              cameraMode === 'isometric'
                ? 'Switch to Top-Down camera'
                : 'Switch to Isometric camera'
            }
            className={iconBtn(cameraMode === 'topdown')}
          >
            <Compass className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setCameraMode('isometric');
              onCameraPreset('reset');
            }}
            title="Reset camera angle"
            aria-label="Reset camera"
            className={iconBtn(false)}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <div className="h-4 w-px bg-[#6B4F37]/50 mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={!audioMuted}
            aria-label={audioMuted ? 'Unmute sounds' : 'Mute sounds'}
            title={audioMuted ? 'Unmute tabletop sounds' : 'Mute tabletop sounds'}
            className={iconBtn(!audioMuted)}
          >
            {audioMuted ? (
              <VolumeX className="w-4 h-4" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-expanded={menuOpen}
            aria-label="Tabletop settings and diagnostics"
            title="Settings & Diagnostics"
            className={iconBtn(menuOpen || drawerOpen || showPorts || showTopPips || showDebug)}
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>

        {/* Settings & Diagnostics Popover (zero backdrop-blur) */}
        {menuOpen && (
          <div
            role="menu"
            className="walnut-panel absolute top-[48px] right-0 w-64 rounded-xl p-2 space-y-1 z-50 text-[#F6EFE1]"
          >
            <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-semibold text-[#CBBBA3] tracking-wide border-b border-[#523B29]/70 flex items-center justify-between">
              <span>Board Overlays</span>
              <span className="font-mono text-[#9E8A74]">Display</span>
            </div>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={showPorts}
              onClick={onTogglePorts}
              className={menuRow(showPorts)}
            >
              <span className="inline-flex items-center gap-2">
                <Anchor className="w-3.5 h-3.5 text-[#FDE68A]" />
                <span>Show Ports</span>
              </span>
              <span className="font-mono text-[10px]">{showPorts ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={showTopPips}
              onClick={onToggleTopPips}
              className={menuRow(showTopPips)}
            >
              <span className="inline-flex items-center gap-2">
                <Sparkles className="w-3.5 h-3.5 text-[#FDE68A]" />
                <span>Top Pips</span>
              </span>
              <span className="font-mono text-[10px]">{showTopPips ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={showDebug}
              onClick={onToggleDebug}
              className={menuRow(showDebug)}
            >
              <span className="inline-flex items-center gap-2">
                <Bug className="w-3.5 h-3.5 text-[#FDE68A]" />
                <span>Debug Vertex IDs</span>
              </span>
              <span className="font-mono text-[10px]">{showDebug ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={animationsEnabled}
              onClick={onToggleAnimations}
              className={menuRow(animationsEnabled)}
            >
              <span className="inline-flex items-center gap-2">
                <Wind className="w-3.5 h-3.5 text-[#FDE68A]" />
                <span>3D Animations</span>
              </span>
              <span className="font-mono text-[10px]">{animationsEnabled ? 'On' : 'Off'}</span>
            </button>

            {appMode === 'studio' && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={robberMode}
                onClick={() => {
                  onToggleRobberMode();
                  setMenuOpen(false);
                }}
                className={menuRow(robberMode)}
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#FCA5A5]" />
                  <span>Move Robber Tool</span>
                </span>
                <span className="font-mono text-[10px]">{robberMode ? 'On' : 'Off'}</span>
              </button>
            )}

            {appMode === 'play' && canRevealBotHands && onToggleRevealBotHands && (
              <button
                type="button"
                role="menuitemcheckbox"
                aria-checked={revealBotHands}
                onClick={onToggleRevealBotHands}
                className={menuRow(revealBotHands)}
              >
                <span className="inline-flex items-center gap-2">
                  {revealBotHands ? (
                    <Eye className="w-3.5 h-3.5 text-[#FDE68A]" />
                  ) : (
                    <EyeOff className="w-3.5 h-3.5 text-[#CBBBA3]" />
                  )}
                  <span>Reveal Bot Hands</span>
                </span>
                <span className="font-mono text-[10px]">
                  {revealBotHands ? 'Shown' : 'Hidden'}
                </span>
              </button>
            )}

            <div className="pt-1.5 mt-1 border-t border-[#523B29]/70 space-y-1">
              {appMode === 'studio' && (
                <div className="lg:hidden flex items-center gap-1 px-1 pb-1">
                  <button
                    type="button"
                    onClick={() => onModeChange('4p')}
                    className={`flex-1 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      mode === '4p'
                        ? 'bg-[#F4EBDA] text-[#231A13]'
                        : 'bg-[#170F0A] text-[#CBBBA3]'
                    }`}
                  >
                    3–4P
                  </button>
                  <button
                    type="button"
                    onClick={() => onModeChange('6p')}
                    className={`flex-1 py-1 rounded text-[11px] font-semibold cursor-pointer ${
                      mode === '6p'
                        ? 'bg-[#F4EBDA] text-[#231A13]'
                        : 'bg-[#170F0A] text-[#CBBBA3]'
                    }`}
                  >
                    5–6P
                  </button>
                  <button
                    type="button"
                    onClick={onNewBalancedMap}
                    className="px-2 py-1 rounded brass-btn text-[11px] font-bold cursor-pointer"
                  >
                    New
                  </button>
                </div>
              )}

              {canDownloadSave && onDownloadSave && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onDownloadSave();
                    setMenuOpen(false);
                  }}
                  className={menuRow(false)}
                >
                  <span className="inline-flex items-center gap-2">
                    <Download className="w-3.5 h-3.5 text-[#FDE68A]" />
                    <span>Save / Export Match</span>
                  </span>
                  <span className="font-mono text-[10px] text-[#CBBBA3]">.json</span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleDrawer();
                  setMenuOpen(false);
                }}
                className={menuRow(drawerOpen)}
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#86EFAC]" />
                  <span>Diagnostics Drawer</span>
                </span>
                <span className="font-mono text-[10px] text-[#CBBBA3]">
                  {drawerOpen ? 'Open' : '29 checks'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
