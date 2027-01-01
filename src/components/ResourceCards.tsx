import type { DevCardInstance, TradeResourceType } from '../types';
import { RESOURCE_META } from './ResourceIcons';

const CARD_ACCENT: Record<TradeResourceType, string> = {
  wood: '#1E4A26',
  brick: '#7A2E1B',
  sheep: '#3F6B1E',
  wheat: '#86590C',
  ore: '#37424F',
};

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
  const accent = CARD_ACCENT[resource];
  const label = RESOURCE_META[resource].label;
  const Wrapper = onClick ? 'button' : 'div';

  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={onClick ? disabled : undefined}
      title={`${label}: ${count}`}
      aria-label={`${label} cards: ${count}`}
      className={`relative block shrink-0 select-none rounded-[9px] p-[3px] ${
        compact ? 'w-[60px] h-[84px]' : 'w-[78px] h-[108px]'
      } ${onClick && !disabled ? 'cursor-pointer' : ''} ${count === 0 ? 'grayscale-[75%] brightness-75' : ''} ${
        selected ? 'ring-2 ring-[#FDE047] -translate-y-1.5' : ''
      }`}
      style={{ backgroundColor: '#F6ECD6', boxShadow: '0 8px 18px rgba(0,0,0,0.55)' }}
    >
      <span className="relative block h-full w-full overflow-hidden rounded-[6px]" style={{ border: `1.5px solid ${accent}` }}>
        <img
          src={`${import.meta.env.BASE_URL}assets/cards/${resource}.webp`}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover"
        />
        <span
          className="absolute inset-x-0 bottom-0 py-[3px] text-center font-semibold leading-none text-[#FFF6E2]"
          style={{ backgroundColor: accent, fontSize: compact ? 9 : 11 }}
        >
          {label}
        </span>
      </span>
      <span
        className="absolute -top-2 -right-2 flex h-[22px] min-w-[22px] items-center justify-center rounded-full border-2 border-[#F6ECD6] px-1 font-mono text-[12px] font-bold tabular-nums text-[#FFF1B8]"
        style={{ backgroundColor: accent }}
      >
        {count}
      </span>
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
  count = 1,
}: {
  card: DevCardInstance;
  playable: boolean;
  locked: boolean;
  onClick: () => void;
  count?: number;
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
      className={`tactile-card relative w-[70px] h-[104px] rounded-lg flex flex-col p-[3px] shrink-0 select-none ${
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
        {count > 1 && (
          <span className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-[#F6ECD6] bg-[#170F0A] px-1 font-mono text-[11px] font-bold text-[#FDE68A]">
            {count}
          </span>
        )}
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
