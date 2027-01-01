import type { DevCardInstance, TradeResourceType } from '../types';
import { RESOURCE_META } from './ResourceIcons';

interface CardTheme {
  frameOuter: string;
  frameInner: string;
  skyTop: string;
  skyBottom: string;
  labelBg: string;
  labelText: string;
  badgeBg: string;
  badgeText: string;
}

const RESOURCE_CARD_THEMES: Record<TradeResourceType, CardTheme> = {
  wood: {
    frameOuter: '#274B2A',
    frameInner: '#4F7A46',
    skyTop: '#B8D9B0',
    skyBottom: '#6CA263',
    labelBg: '#1E3C22',
    labelText: '#EEF7E8',
    badgeBg: '#16301A',
    badgeText: '#FDE68A',
  },
  brick: {
    frameOuter: '#6D2B1B',
    frameInner: '#B45334',
    skyTop: '#F0C4A5',
    skyBottom: '#D27A52',
    labelBg: '#572013',
    labelText: '#FDEEE4',
    badgeBg: '#46180D',
    badgeText: '#FDE68A',
  },
  sheep: {
    frameOuter: '#426B22',
    frameInner: '#82B54C',
    skyTop: '#D4ECFB',
    skyBottom: '#93CD62',
    labelBg: '#325318',
    labelText: '#F1FBE6',
    badgeBg: '#253E11',
    badgeText: '#FDE68A',
  },
  wheat: {
    frameOuter: '#8B6110',
    frameInner: '#D9A126',
    skyTop: '#FFF1B8',
    skyBottom: '#E7B438',
    labelBg: '#6B480A',
    labelText: '#FFF8DC',
    badgeBg: '#4D3205',
    badgeText: '#FEF08A',
  },
  ore: {
    frameOuter: '#353F4B',
    frameInner: '#6D7A8A',
    skyTop: '#CFD9E3',
    skyBottom: '#7E8D9E',
    labelBg: '#262E37',
    labelText: '#EDF2F7',
    badgeBg: '#192028',
    badgeText: '#FDE68A',
  },
};

function ResourceIllustrationSvg({ resource }: { resource: TradeResourceType }) {
  switch (resource) {
    case 'wood':
      return (
        <svg viewBox="0 0 64 56" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="card-wood-bg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#CBE4BE" />
              <stop offset="65%" stopColor="#7AB06D" />
              <stop offset="100%" stopColor="#3B6E38" />
            </linearGradient>
          </defs>
          <rect width="64" height="56" fill="url(#card-wood-bg)" />
          {/* Distant sunlit hill */}
          <ellipse cx="14" cy="48" rx="28" ry="14" fill="#467C3F" />
          <ellipse cx="52" cy="49" rx="26" ry="13" fill="#325F30" />
          {/* Stacked timber logs bottom-right */}
          <circle cx="48" cy="48" r="3.4" fill="#8B5A34" stroke="#4D2F18" strokeWidth="0.9" />
          <circle cx="54" cy="48" r="3.4" fill="#784B2A" stroke="#4D2F18" strokeWidth="0.9" />
          <circle cx="51" cy="43" r="3.2" fill="#9A663C" stroke="#4D2F18" strokeWidth="0.9" />
          {/* Back pine left */}
          <rect x="13.5" y="34" width="3.5" height="12" rx="0.8" fill="#5A391E" />
          <polygon points="15.2,12 5,30 25.5,30" fill="#1F4A27" />
          <polygon points="15.2,21 3.5,39 27,39" fill="#2A5F31" />
          {/* Back pine right */}
          <rect x="44" y="31" width="3.5" height="13" rx="0.8" fill="#5A391E" />
          <polygon points="45.8,11 36,27 55.5,27" fill="#1C4223" />
          <polygon points="45.8,19 34.5,34 57,34" fill="#28592E" />
          {/* Hero center pine */}
          <rect x="29.5" y="33" width="5" height="17" rx="1" fill="#5D3A1E" />
          <polygon points="32,5 20,24 44,24" fill="#215329" />
          <polygon points="32,14 16,33 48,33" fill="#2C6C34" />
          <polygon points="32,24 14,42 50,42" fill="#357D3D" />
          {/* Sunlit edge highlights */}
          <polygon points="32,5 25,24 32,24" fill="#63A85A" opacity="0.55" />
          <polygon points="32,14 21,33 32,33" fill="#63A85A" opacity="0.4" />
        </svg>
      );
    case 'brick':
      return (
        <svg viewBox="0 0 64 56" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="card-brick-bg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#F5D3B3" />
              <stop offset="65%" stopColor="#DB8A5B" />
              <stop offset="100%" stopColor="#9C4327" />
            </linearGradient>
          </defs>
          <rect width="64" height="56" fill="url(#card-brick-bg)" />
          {/* Terracotta ridge */}
          <path d="M0,40 Q20,28 38,37 T64,34 L64,56 L0,56 Z" fill="#A64B2C" />
          <path d="M0,44 Q24,36 46,44 T64,42 L64,56 L0,56 Z" fill="#81351D" />
          {/* Kiln-fired clay brick stack */}
          {/* Bottom row */}
          <g stroke="#5D2212" strokeWidth="1.1">
            <rect x="8" y="34" width="16" height="10" rx="1.6" fill="#C45735" />
            <rect x="24" y="34" width="16" height="10" rx="1.6" fill="#B24829" />
            <rect x="40" y="34" width="16" height="10" rx="1.6" fill="#C95E3B" />
            {/* Middle row */}
            <rect x="15" y="24" width="17" height="10" rx="1.6" fill="#D46A44" />
            <rect x="32" y="24" width="17" height="10" rx="1.6" fill="#BD5030" />
            {/* Top hero brick */}
            <rect x="22" y="14" width="19" height="10" rx="1.6" fill="#E0794F" />
          </g>
          {/* Top-face sunlit bevels */}
          <rect x="23.5" y="15.2" width="16" height="2.4" rx="0.8" fill="#F3B08C" opacity="0.7" />
          <rect x="16.5" y="25.2" width="14" height="2.2" rx="0.8" fill="#F3B08C" opacity="0.55" />
          <rect x="9.5" y="35.2" width="13" height="2" rx="0.8" fill="#F3B08C" opacity="0.45" />
          {/* Warm sun orb */}
          <circle cx="51" cy="12" r="5" fill="#FFE6B3" opacity="0.8" />
        </svg>
      );
    case 'sheep':
      return (
        <svg viewBox="0 0 64 56" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="card-sheep-bg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#CBE8FA" />
              <stop offset="48%" stopColor="#E6F5DB" />
              <stop offset="100%" stopColor="#75B543" />
            </linearGradient>
          </defs>
          <rect width="64" height="56" fill="url(#card-sheep-bg)" />
          {/* Rolling emerald pasture */}
          <ellipse cx="18" cy="48" rx="34" ry="18" fill="#77B944" />
          <ellipse cx="52" cy="50" rx="30" ry="16" fill="#5FA032" />
          {/* Soft cloud */}
          <g fill="#FFFFFF" opacity="0.82">
            <circle cx="14" cy="12" r="4.5" />
            <circle cx="20" cy="11" r="5.5" />
            <circle cx="26" cy="13" r="4" />
          </g>
          {/* Wooden fence rail */}
          <rect x="4" y="31" width="56" height="2.2" rx="0.8" fill="#7A5434" />
          <rect x="12" y="28" width="2.4" height="9" fill="#5E3D22" />
          <rect x="50" y="28" width="2.4" height="9" fill="#5E3D22" />
          {/* Hero fluffy sheep */}
          <line x1="25" y1="39" x2="25" y2="48" stroke="#362A22" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="31" y1="40" x2="31" y2="49" stroke="#362A22" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="40" y1="39" x2="40" y2="48" stroke="#362A22" strokeWidth="2.8" strokeLinecap="round" />
          <line x1="45" y1="38" x2="45" y2="47" stroke="#362A22" strokeWidth="2.8" strokeLinecap="round" />
          <g fill="#FBF8F1" stroke="#C7BBA4" strokeWidth="0.9">
            <circle cx="25" cy="31" r="8.2" />
            <circle cx="33" cy="26" r="9" />
            <circle cx="42" cy="29" r="8.5" />
            <circle cx="36" cy="34" r="8" />
            <circle cx="28" cy="35" r="7" />
          </g>
          {/* Highlighted fleece top */}
          <circle cx="33" cy="25" r="5" fill="#FFFFFF" opacity="0.8" />
          {/* Face & ears */}
          <ellipse cx="19" cy="30" rx="5.2" ry="4.6" fill="#3B2F27" />
          <ellipse cx="22.8" cy="27.2" rx="2.8" ry="1.5" transform="rotate(-30 22.8 27.2)" fill="#4B3D33" />
          <circle cx="17.5" cy="29.3" r="1.05" fill="#FFFFFF" />
          {/* Wildflowers */}
          <circle cx="10" cy="48" r="1.8" fill="#FFF3B0" />
          <circle cx="54" cy="49" r="1.7" fill="#FFFFFF" />
        </svg>
      );
    case 'wheat':
      return (
        <svg viewBox="0 0 64 56" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="card-wheat-bg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FFF4C2" />
              <stop offset="55%" stopColor="#F0C74D" />
              <stop offset="100%" stopColor="#C18716" />
            </linearGradient>
          </defs>
          <rect width="64" height="56" fill="url(#card-wheat-bg)" />
          {/* Golden furrowed hills */}
          <path d="M0,38 Q32,26 64,40 L64,56 L0,56 Z" fill="#C9901C" />
          <path d="M0,45 Q32,37 64,47 L64,56 L0,56 Z" fill="#A67110" />
          {/* Bound wheat sheaf */}
          <g stroke="#7A4F0B" strokeWidth="1.6" strokeLinecap="round" fill="none">
            <path d="M32,50 Q29,34 22,12" />
            <path d="M32,50 Q31,32 32,8" />
            <path d="M32,50 Q35,34 42,12" />
          </g>
          {/* Left golden ear */}
          <g fill="#F8D254" stroke="#9A680F" strokeWidth="0.65">
            <ellipse cx="19" cy="18" rx="4.2" ry="2" transform="rotate(-48 19 18)" />
            <ellipse cx="25" cy="16" rx="4.2" ry="2" transform="rotate(-12 25 16)" />
            <ellipse cx="21" cy="24" rx="4.2" ry="2" transform="rotate(-48 21 24)" />
            <ellipse cx="27" cy="22" rx="4.2" ry="2" transform="rotate(-10 27 22)" />
          </g>
          {/* Right golden ear */}
          <g fill="#EAB731" stroke="#9A680F" strokeWidth="0.65">
            <ellipse cx="45" cy="18" rx="4.2" ry="2" transform="rotate(48 45 18)" />
            <ellipse cx="39" cy="16" rx="4.2" ry="2" transform="rotate(12 39 16)" />
            <ellipse cx="43" cy="24" rx="4.2" ry="2" transform="rotate(48 43 24)" />
            <ellipse cx="37" cy="22" rx="4.2" ry="2" transform="rotate(10 37 22)" />
          </g>
          {/* Hero center ear */}
          <g fill="#FFE06E" stroke="#8C5B0B" strokeWidth="0.7">
            <ellipse cx="28" cy="14" rx="4.6" ry="2.2" transform="rotate(-32 28 14)" />
            <ellipse cx="36" cy="14" rx="4.6" ry="2.2" transform="rotate(32 36 14)" />
            <ellipse cx="28" cy="20" rx="4.8" ry="2.2" transform="rotate(-32 28 20)" />
            <ellipse cx="36" cy="20" rx="4.8" ry="2.2" transform="rotate(32 36 20)" />
            <ellipse cx="29" cy="26" rx="4.6" ry="2.1" transform="rotate(-30 29 26)" />
            <ellipse cx="35" cy="26" rx="4.6" ry="2.1" transform="rotate(30 35 26)" />
            <ellipse cx="32" cy="9" rx="2.6" ry="4.4" />
          </g>
          {/* Red twine tie around sheaf */}
          <rect x="26" y="39" width="12" height="3.8" rx="1.6" fill="#A63420" stroke="#61190C" strokeWidth="0.8" />
        </svg>
      );
    case 'ore':
      return (
        <svg viewBox="0 0 64 56" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="card-ore-bg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#D6E2EC" />
              <stop offset="65%" stopColor="#8596A8" />
              <stop offset="100%" stopColor="#3B4654" />
            </linearGradient>
          </defs>
          <rect width="64" height="56" fill="url(#card-ore-bg)" />
          {/* Rear peak */}
          <polygon points="46,10 28,48 64,48" fill="#526070" />
          <polygon points="46,10 53,24 44,21 38,25" fill="#F0F5F9" />
          {/* Left peak */}
          <polygon points="16,18 0,48 34,48" fill="#465363" />
          <polygon points="16,18 22,29 14,27 9,30" fill="#E6EEF5" />
          {/* Hero central iron-ore peak */}
          <polygon points="32,7 10,50 54,50" fill="#637080" stroke="#2D3642" strokeWidth="0.9" />
          <polygon points="32,7 54,50 32,50" fill="#424E5E" />
          {/* Crisp snow cap */}
          <polygon points="32,7 22,25 27,22 32,27 37,22 42,25" fill="#F8FBFE" />
          <polygon points="32,7 32,27 37,22 42,25" fill="#D5E2EE" />
          {/* Gleaming metallic iron ore veins */}
          <polygon points="21,36 27,32 29,40 23,43" fill="#B6C6D6" stroke="#2E3844" strokeWidth="0.7" />
          <polygon points="36,34 43,38 39,45 34,41" fill="#CFDCE8" stroke="#2E3844" strokeWidth="0.7" />
          <circle cx="24" cy="36" r="1.4" fill="#FFFFFF" opacity="0.85" />
          <circle cx="38" cy="38" r="1.5" fill="#FFFFFF" opacity="0.8" />
        </svg>
      );
  }
}

export function ResourcePlayingCard({
  resource,
  count,
  onClick,
  selected = false,
  disabled = false,
  compact = false,
}: {
  resource: TradeResourceType;
  count: number;
  onClick?: () => void;
  selected?: boolean;
  disabled?: boolean;
  compact?: boolean;
}) {
  const theme = RESOURCE_CARD_THEMES[resource];
  const label = RESOURCE_META[resource].label;
  const isEmpty = count === 0;
  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={onClick ? disabled : undefined}
      title={`${label}: ${count}`}
      aria-label={`${label} cards: ${count}`}
      className={`tactile-card relative flex flex-col overflow-hidden rounded-lg select-none shrink-0 ${
        compact ? 'w-[54px] h-[74px]' : 'w-[62px] h-[86px]'
      } ${onClick && !disabled ? 'cursor-pointer' : ''} ${
        isEmpty ? 'opacity-45 grayscale-[35%]' : ''
      } ${selected ? 'ring-2 ring-[#FDE047] -translate-y-1.5' : ''}`}
      style={{
        backgroundColor: '#F5EBDA',
        border: `2px solid ${selected ? '#FDE047' : theme.frameOuter}`,
        boxShadow: selected
          ? '0 0 18px rgba(253,224,71,0.45), 0 8px 18px rgba(0,0,0,0.5)'
          : '0 6px 14px rgba(0,0,0,0.48), inset 0 1px 0 rgba(255,255,255,0.65)',
        padding: '3px',
      }}
    >
      {/* Inner color frame + SVG artwork */}
      <div
        className="relative flex-1 w-full rounded-[4px] overflow-hidden"
        style={{ border: `1px solid ${theme.frameInner}` }}
      >
        <ResourceIllustrationSvg resource={resource} />
        {/* Crisp top-right count badge */}
        <span
          className="absolute top-0.5 right-0.5 min-w-[20px] h-[16px] px-1 rounded flex items-center justify-center font-mono text-[10px] font-bold leading-none tabular-nums shadow"
          style={{
            backgroundColor: theme.badgeBg,
            color: count > 0 ? theme.badgeText : '#CBBBA3',
            border: '1px solid rgba(253,230,138,0.42)',
          }}
        >
          ×{count}
        </span>
      </div>

      {/* Bottom parchment/colored name ribbon */}
      <div
        className="mt-[2px] w-full rounded-[3px] py-[2px] text-center font-semibold tracking-tight leading-none whitespace-nowrap"
        style={{
          backgroundColor: theme.labelBg,
          color: theme.labelText,
          fontSize: compact ? '9px' : '10px',
        }}
      >
        {label}
      </div>
    </Wrapper>
  );
}

const DEV_CARD_META: Record<
  DevCardInstance['type'],
  { label: string; short: string; bg: string; border: string; accent: string }
> = {
  knight: {
    label: 'Knight',
    short: 'Knight',
    bg: '#4E1C1A',
    border: '#C94F42',
    accent: '#FCA5A5',
  },
  'victory-point': {
    label: 'Victory Point',
    short: '+1 VP',
    bg: '#3B280D',
    border: '#E5B23E',
    accent: '#FDE68A',
  },
  'road-building': {
    label: 'Road Building',
    short: '2 Roads',
    bg: '#1E3C2B',
    border: '#4DA66F',
    accent: '#86EFAC',
  },
  'year-of-plenty': {
    label: 'Year of Plenty',
    short: 'Plenty',
    bg: '#1A344B',
    border: '#4C9ED4',
    accent: '#BAE6FD',
  },
  monopoly: {
    label: 'Monopoly',
    short: 'Monopoly',
    bg: '#371F4D',
    border: '#A76BD6',
    accent: '#E9D5FF',
  },
};

function DevCardArtwork({ type, accent }: { type: DevCardInstance['type']; accent: string }) {
  switch (type) {
    case 'knight':
      return (
        <svg viewBox="0 0 36 32" className="w-7 h-6" aria-hidden="true">
          <path d="M18 3 L30 7 V16 C30 22.5 24.5 27.5 18 30 C11.5 27.5 6 22.5 6 16 V7 Z" fill={accent} fillOpacity="0.22" stroke={accent} strokeWidth="2" />
          <path d="M13 21 L23 11 M23 21 L13 11" stroke={accent} strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'victory-point':
      return (
        <svg viewBox="0 0 36 32" className="w-7 h-6" aria-hidden="true">
          <polygon points="18,4 22.2,12.5 31.5,13.8 24.7,20.4 26.3,29.5 18,25.2 9.7,29.5 11.3,20.4 4.5,13.8 13.8,12.5" fill={accent} fillOpacity="0.3" stroke={accent} strokeWidth="1.8" />
        </svg>
      );
    case 'road-building':
      return (
        <svg viewBox="0 0 36 32" className="w-7 h-6" aria-hidden="true">
          <path d="M6,26 L18,6 L30,26" stroke={accent} strokeWidth="4.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M12,26 L18,16 L24,26" stroke="#1E3C2B" strokeWidth="1.6" fill="none" strokeDasharray="2 3" />
        </svg>
      );
    case 'year-of-plenty':
      return (
        <svg viewBox="0 0 36 32" className="w-7 h-6" aria-hidden="true">
          <circle cx="13" cy="18" r="6" fill={accent} fillOpacity="0.28" stroke={accent} strokeWidth="1.8" />
          <circle cx="23" cy="14" r="6" fill={accent} fillOpacity="0.35" stroke={accent} strokeWidth="1.8" />
        </svg>
      );
    case 'monopoly':
      return (
        <svg viewBox="0 0 36 32" className="w-7 h-6" aria-hidden="true">
          <path d="M7,23 L9,10 L15,17 L18,7 L21,17 L27,10 L29,23 Z" fill={accent} fillOpacity="0.3" stroke={accent} strokeWidth="1.8" strokeLinejoin="round" />
        </svg>
      );
  }
}

export function DevPlayingCard({
  card,
  playable,
  locked,
  onClick,
}: {
  card: DevCardInstance;
  playable: boolean;
  locked: boolean;
  onClick: () => void;
}) {
  const meta = DEV_CARD_META[card.type];
  return (
    <button
      type="button"
      disabled={!playable}
      onClick={onClick}
      title={
        card.type === 'victory-point'
          ? 'Secret Victory Point (+1 VP)'
          : locked
            ? 'Bought this turn — playable next turn'
            : `Play ${meta.label}`
      }
      className={`tactile-card relative w-[58px] h-[86px] rounded-lg flex flex-col p-[3px] shrink-0 select-none ${
        playable ? 'cursor-pointer ring-1 ring-[#FDE68A]/75' : 'opacity-65 cursor-not-allowed'
      }`}
      style={{
        backgroundColor: '#F5EBDA',
        border: `2px solid ${meta.border}`,
        boxShadow: playable
          ? '0 0 12px rgba(217,155,38,0.45), 0 6px 14px rgba(0,0,0,0.48)'
          : '0 4px 10px rgba(0,0,0,0.42)',
      }}
    >
      <div
        className="flex-1 w-full rounded-[4px] flex flex-col items-center justify-center relative"
        style={{ backgroundColor: meta.bg, border: `1px solid ${meta.border}` }}
      >
        <DevCardArtwork type={card.type} accent={meta.accent} />
        {locked && card.type !== 'victory-point' && (
          <span className="absolute bottom-0.5 text-[7px] font-mono uppercase tracking-tight text-[#D6C5A9]">
            Wait
          </span>
        )}
      </div>
      <div
        className="mt-[2px] w-full rounded-[3px] py-[2px] text-center text-[8.5px] font-bold leading-none whitespace-nowrap overflow-hidden text-ellipsis px-0.5"
        style={{ backgroundColor: meta.bg, color: '#FAF4E6' }}
      >
        {meta.short}
      </div>
    </button>
  );
}

/** Tiny inline dot/swatch cost chips used inside floating action dock tooltips */
export function BuildCostDots({
  costs,
}: {
  costs: Array<{ res: TradeResourceType; amount: number }>;
}) {
  return (
    <span className="inline-flex items-center gap-1 font-mono text-[10px] tabular-nums">
      {costs.map((c) => (
        <span key={c.res} className="inline-flex items-center gap-0.5 text-[#F6EFE1]">
          <span
            className="w-2 h-2 rounded-full inline-block border border-black/30"
            style={{ backgroundColor: RESOURCE_META[c.res].accent }}
          />
          {c.amount}
        </span>
      ))}
    </span>
  );
}
