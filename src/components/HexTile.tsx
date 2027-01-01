import { memo } from 'react';
import type { Hex } from '../types';

interface HexTileProps {
  hex: Hex;
  hexSize: number;
  hasRobber: boolean;
  isHighlighted: boolean;
  isDimmed: boolean;
  isRobberMode: boolean;
  isValidRobberTarget: boolean;
  enterDelayMs: number;
  onClick?: (hex: Hex) => void;
}

const SQRT3 = Math.sqrt(3);

export function getHexPolygonPoints(radius: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 90);
    pts.push(`${(Math.cos(angle) * radius).toFixed(2)},${(Math.sin(angle) * radius).toFixed(2)}`);
  }
  return pts.join(' ');
}

function ForestArt({ delay }: { delay: number }) {
  return (
    <g>
      {/* Rich sunlit forest floor */}
      <circle cx="-12" cy="8" r="24" fill="#29522B" opacity="0.55" />
      <circle cx="14" cy="-6" r="22" fill="#3B6E35" opacity="0.45" />
      {/* Subtle forest clearing path */}
      <path
        d="M-30,22 Q-8,12 10,16 T36,4"
        fill="none"
        stroke="#6B5136"
        strokeWidth="3.5"
        opacity="0.38"
      />
      {/* Back pine trees */}
      <g className="anim-pine-sway" style={{ animationDelay: `${delay}s` }}>
        <polygon points="-24,-10 -34,10 -14,10" fill="#1D4221" />
        <polygon points="-24,-19 -32,-1 -16,-1" fill="#28582C" />
        <polygon points="-24,-26 -29,-12 -19,-12" fill="#367038" />
      </g>
      <g className="anim-pine-sway" style={{ animationDelay: `${(delay + 1.1) % 6}s` }}>
        <polygon points="22,-14 12,5 32,5" fill="#1E4623" />
        <polygon points="22,-22 14,-5 30,-5" fill="#2D6231" />
        <polygon points="22,-28 17,-15 27,-15" fill="#3F7E3E" />
      </g>
      <g className="anim-pine-sway" style={{ animationDelay: `${(delay + 2.2) % 6}s` }}>
        <polygon points="0,-24 -10,-6 10,-6" fill="#214A25" />
        <polygon points="0,-32 -8,-16 8,-16" fill="#316A34" />
        <polygon points="0,-38 -5,-25 5,-25" fill="#468A43" />
      </g>
      {/* Front layered pines */}
      <g className="anim-pine-sway" style={{ animationDelay: `${(delay + 0.6) % 6}s` }}>
        <rect x="-15" y="25" width="3" height="6" fill="#5A3921" />
        <polygon points="-13.5,8 -25,26 -2,26" fill="#1F4A23" />
        <polygon points="-13.5,-1 -23,16 -4,16" fill="#2E6732" />
        <polygon points="-13.5,-9 -20,5 -7,5" fill="#478D42" />
      </g>
      <g className="anim-pine-sway" style={{ animationDelay: `${(delay + 1.9) % 6}s` }}>
        <rect x="17" y="22" width="3" height="6" fill="#5A3921" />
        <polygon points="18.5,6 7,24 30,24" fill="#1B4220" />
        <polygon points="18.5,-3 9,14 28,14" fill="#2A5E2E" />
        <polygon points="18.5,-10 12,4 25,4" fill="#428640" />
      </g>
      {/* Fallen sunlit timber log */}
      <rect x="-4" y="29" width="14" height="3.2" rx="1.4" transform="rotate(-12 3 30)" fill="#7A4F2C" />
      <circle cx="-3.5" cy="31.5" r="1.5" fill="#B68452" />
      {/* Drifting sunlit leaf/pollen motes */}
      <circle className="anim-pollen" cx="-8" cy="-4" r="1.5" fill="#E8E496" style={{ animationDelay: `${delay}s` }} />
      <circle className="anim-pollen" cx="10" cy="6" r="1.3" fill="#D4F09A" style={{ animationDelay: `${(delay + 2.4) % 5.2}s` }} />
      <circle className="anim-pollen" cx="-16" cy="14" r="1.1" fill="#F2EA9A" style={{ animationDelay: `${(delay + 1.2) % 5.2}s` }} />
    </g>
  );
}

function HillsArt({ delay }: { delay: number }) {
  return (
    <g>
      {/* Warm ochre clay base */}
      <ellipse cx="0" cy="14" rx="44" ry="26" fill="#A64B2C" opacity="0.45" />
      {/* Stepped terracotta ridges */}
      <path d="M-56,12 Q-28,-22 -4,-10 Q18,-28 54,-4 L54,56 L-56,56 Z" fill="#BC5D38" />
      <path d="M-56,20 Q-26,-6 4,10 Q28,-10 56,10 L56,56 L-56,56 Z" fill="#9E4227" />
      <path d="M-54,32 Q-18,14 14,28 Q36,16 56,30 L56,56 L-54,56 Z" fill="#82341E" />
      {/* Sunlit ledge highlights */}
      <path d="M-38,2 Q-22,-16 -6,-7" fill="none" stroke="#DF8E5E" strokeWidth="2.8" strokeLinecap="round" opacity="0.85" />
      <path d="M8,-10 Q24,-22 40,-10" fill="none" stroke="#E49767" strokeWidth="2.6" strokeLinecap="round" opacity="0.8" />
      <path d="M-24,18 Q-6,8 12,18" fill="none" stroke="#D17448" strokeWidth="2.2" strokeLinecap="round" opacity="0.7" />
      {/* Warm kiln quarry strata */}
      <rect x="-28" y="-1" width="12" height="5" rx="1" fill="#CF6B3E" opacity="0.7" />
      <rect x="14" y="18" width="14" height="6" rx="1" fill="#BA522D" opacity="0.75" />
      {/* Slow-rising terracotta dust / kiln heat wisps */}
      <ellipse
        className="anim-kiln-wisp"
        cx="-18"
        cy="-8"
        rx="10"
        ry="4.2"
        fill="#F0B584"
        style={{ animationDelay: `${delay}s` }}
      />
      <ellipse
        className="anim-kiln-wisp"
        cx="20"
        cy="4"
        rx="11"
        ry="4.6"
        fill="#F2BF92"
        style={{ animationDelay: `${(delay + 2.6) % 5.6}s` }}
      />
      <ellipse
        className="anim-kiln-wisp"
        cx="-2"
        cy="20"
        rx="9"
        ry="3.8"
        fill="#EBA873"
        style={{ animationDelay: `${(delay + 1.3) % 5.6}s` }}
      />
    </g>
  );
}

function FieldsArt({ delay }: { delay: number }) {
  return (
    <g>
      {/* Terraced golden farmland */}
      <path d="M-56,-14 Q-10,-28 56,-12 L56,56 L-56,56 Z" fill="#CFA025" />
      <path d="M-56,8 Q-8,-6 56,12 L56,56 L-56,56 Z" fill="#BE8B1B" />
      {/* Diagonal plowed furrows */}
      <g stroke="#9E7115" strokeWidth="1.6" opacity="0.55" fill="none">
        <path d="M-48,-24 L42,-4" />
        <path d="M-52,-14 L46,8" />
        <path d="M-52,-2 L44,20" />
        <path d="M-50,12 L42,32" />
        <path d="M-46,24 L36,42" />
      </g>
      {/* Sunlit wheat stalk clusters */}
      <g className="anim-wheat-stalk" style={{ animationDelay: `${delay}s` }}>
        <path d="M-28,-10 Q-26,-20 -23,-26" stroke="#F6D45C" strokeWidth="2.1" fill="none" strokeLinecap="round" />
        <path d="M-23,-8 Q-21,-18 -18,-23" stroke="#FFE173" strokeWidth="1.9" fill="none" strokeLinecap="round" />
      </g>
      <g className="anim-wheat-stalk" style={{ animationDelay: `${(delay + 1.2) % 3.6}s` }}>
        <path d="M18,-18 Q20,-28 24,-33" stroke="#F6D45C" strokeWidth="2.1" fill="none" strokeLinecap="round" />
        <path d="M24,-16 Q26,-25 29,-30" stroke="#FFE173" strokeWidth="1.9" fill="none" strokeLinecap="round" />
      </g>
      <g className="anim-wheat-stalk" style={{ animationDelay: `${(delay + 2.1) % 3.6}s` }}>
        <path d="M-14,28 Q-12,18 -9,13" stroke="#F8DA69" strokeWidth="2" fill="none" strokeLinecap="round" />
        <path d="M14,32 Q16,22 19,17" stroke="#F0C74B" strokeWidth="2" fill="none" strokeLinecap="round" />
      </g>
      {/* Sweeping golden wind wave */}
      <rect
        className="anim-wheat-wave"
        x="-14"
        y="-62"
        width="28"
        height="124"
        fill="#FFF3A8"
        style={{ animationDelay: `${delay}s` }}
      />
    </g>
  );
}

function PastureArt({ delay }: { delay: number }) {
  return (
    <g>
      {/* Rolling sunlit emerald hills */}
      <path d="M-56,-8 Q-18,-26 24,-10 Q42,-4 56,-14 L56,56 L-56,56 Z" fill="#6AA841" />
      <path d="M-56,16 Q-8,2 56,18 L56,56 L-56,56 Z" fill="#5A9635" />
      {/* Tiny wooden fence post line */}
      <g stroke="#7A5636" strokeWidth="1.8" strokeLinecap="round" opacity="0.72">
        <line x1="-30" y1="22" x2="-8" y2="18" />
        <line x1="-29" y1="19" x2="-29" y2="26" />
        <line x1="-19" y1="17" x2="-19" y2="24" />
        <line x1="-9" y1="15" x2="-9" y2="22" />
      </g>
      {/* Swaying grass tufts */}
      <g className="anim-grass-sway" style={{ animationDelay: `${delay}s` }} stroke="#B2E47A" strokeWidth="1.5" fill="none" strokeLinecap="round">
        <path d="M-24,-14 L-26,-21 M-24,-14 L-21,-20" />
        <path d="M22,26 L20,19 M22,26 L25,20" />
      </g>
      {/* Grazing sheep gently bobbing */}
      <g className="anim-sheep-bob" style={{ animationDelay: `${delay}s` }} transform="translate(-20, -24)">
        <circle cx="0" cy="0" r="4.2" fill="#FCFBF5" />
        <circle cx="3.8" cy="0.5" r="3.6" fill="#F2EDE0" />
        <circle cx="-4" cy="0.6" r="2.2" fill="#3A2F27" />
      </g>
      <g className="anim-sheep-bob" style={{ animationDelay: `${(delay + 1.4) % 4.1}s` }} transform="translate(22, -16)">
        <circle cx="0" cy="0" r="3.9" fill="#FCFBF5" />
        <circle cx="-3.6" cy="0.5" r="3.3" fill="#F2EDE0" />
        <circle cx="3.8" cy="0.4" r="2" fill="#3A2F27" />
      </g>
      <g className="anim-sheep-bob" style={{ animationDelay: `${(delay + 2.3) % 4.1}s` }} transform="translate(-6, 31)">
        <circle cx="0" cy="0" r="4" fill="#FCFBF5" />
        <circle cx="3.6" cy="0.4" r="3.4" fill="#F2EDE0" />
        <circle cx="-3.8" cy="0.6" r="2" fill="#3A2F27" />
      </g>
      {/* Slow drifting cloud shadow */}
      <ellipse
        className="anim-cloud-shadow"
        cx="0"
        cy="0"
        rx="28"
        ry="15"
        fill="#1E3A1A"
        style={{ animationDelay: `${delay}s` }}
      />
    </g>
  );
}

function MountainsArt({ delay }: { delay: number }) {
  return (
    <g>
      {/* Deep slate alpine basin */}
      <rect x="-56" y="-56" width="112" height="112" fill="#525C68" />
      {/* Back peaks */}
      <polygon points="-24,-34 -52,18 6,18" fill="#68727E" />
      <polygon points="-24,-34 -12,18 6,18" fill="#46505C" />
      <polygon points="-24,-34 -33,-16 -24,-21 -16,-15" fill="#EFF5FA" />

      <polygon points="22,-32 -8,20 50,20" fill="#707B87" />
      <polygon points="22,-32 34,20 50,20" fill="#4B5561" />
      <polygon points="22,-32 12,-14 21,-19 31,-13" fill="#F3F8FC" />

      {/* Foreground main granite peak */}
      <polygon points="0,-24 -36,36 36,36" fill="#7E8894" />
      <polygon points="0,-24 36,36 4,36" fill="#4C5663" />
      <polygon points="0,-24 -12,-4 -4,-10 3,-4 12,-6" fill="#F8FBFE" />
      {/* Exposed ore veins */}
      <path d="M-16,18 L-10,10 L-5,18" stroke="#BAC7D6" strokeWidth="1.6" fill="none" opacity="0.7" />
      <path d="M12,24 L19,16 L24,26" stroke="#C5D2DF" strokeWidth="1.5" fill="none" opacity="0.65" />

      {/* Periodic subtle metallic ore glint */}
      <g className="anim-ore-glint" style={{ animationDelay: `${delay}s` }} transform="translate(-14, 15)">
        <path d="M0,-4.5 L1.2,-1.2 L4.5,0 L1.2,1.2 L0,4.5 L-1.2,1.2 L-4.5,0 L-1.2,-1.2 Z" fill="#FFFFFF" />
      </g>
      <g className="anim-ore-glint" style={{ animationDelay: `${(delay + 2.3) % 4.9}s` }} transform="translate(18, 22)">
        <path d="M0,-4 L1,-1 L4,0 L1,1 L0,4 L-1,1 L-4,0 L-1,-1 Z" fill="#E0F2FE" />
      </g>

      {/* Wispy alpine mist gliding past snow caps */}
      <ellipse
        className="anim-alpine-mist"
        cx="0"
        cy="-14"
        rx="22"
        ry="5.5"
        fill="#EDF5FC"
        style={{ animationDelay: `${delay}s` }}
      />
      <ellipse
        className="anim-alpine-mist"
        cx="-4"
        cy="6"
        rx="20"
        ry="4.8"
        fill="#E2EDF7"
        style={{ animationDelay: `${(delay + 3.1) % 6.8}s` }}
      />
    </g>
  );
}

function DesertArt({ delay }: { delay: number }) {
  return (
    <g>
      {/* Wind-rippled dunes */}
      <path d="M-56,-8 Q-14,-28 22,-8 Q42,2 56,-10 L56,56 L-56,56 Z" fill="#D5B274" />
      <path d="M-56,16 Q-20,-4 16,18 Q40,30 56,14 L56,56 L-56,56 Z" fill="#C49C5C" />
      {/* Sunlit crest lines */}
      <path d="M-42,-4 Q-12,-20 18,-6" fill="none" stroke="#F0D8A6" strokeWidth="2.4" opacity="0.8" />
      <path d="M-36,18 Q-10,4 18,18" fill="none" stroke="#EAD09A" strokeWidth="2" opacity="0.7" />
      {/* Subtle sand ripples */}
      <path d="M-30,-22 Q-10,-26 8,-20" fill="none" stroke="#B68B4B" strokeWidth="1" opacity="0.45" />
      <path d="M-24,34 Q-2,28 22,36" fill="none" stroke="#9F763B" strokeWidth="1" opacity="0.45" />
      {/* Oasis palm leaning gently */}
      <g transform="translate(26, 20)">
        <path d="M0,10 Q-2,0 -5,-8" stroke="#7A5230" strokeWidth="2.8" fill="none" strokeLinecap="round" />
        <g className="anim-palm-sway" style={{ animationDelay: `${delay}s` }} transform="translate(-5, -8)">
          <path d="M0,0 Q-8,-6 -13,-1" stroke="#3D6B35" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          <path d="M0,0 Q-2,-9 5,-10" stroke="#4D823F" strokeWidth="2.3" fill="none" strokeLinecap="round" />
          <path d="M0,0 Q8,-4 11,3" stroke="#3D6B35" strokeWidth="2.2" fill="none" strokeLinecap="round" />
        </g>
      </g>
      {/* Wind-blown sand drift streaks */}
      <path
        className="anim-sand-drift"
        d="M-34,-8 Q-16,-12 0,-6"
        stroke="#FAF0D4"
        strokeWidth="1.8"
        strokeLinecap="round"
        fill="none"
        style={{ animationDelay: `${delay}s` }}
      />
      <path
        className="anim-sand-drift"
        d="M-12,24 Q8,20 26,26"
        stroke="#F5E5BF"
        strokeWidth="1.6"
        strokeLinecap="round"
        fill="none"
        style={{ animationDelay: `${(delay + 2.6) % 5.8}s` }}
      />
    </g>
  );
}

const TERRAIN_BASE_GRADIENT_ID: Record<Hex['resource'], string> = {
  wood: 'url(#grad-wood)',
  brick: 'url(#grad-brick)',
  sheep: 'url(#grad-sheep)',
  wheat: 'url(#grad-wheat)',
  ore: 'url(#grad-ore)',
  desert: 'url(#grad-desert)',
};

export const HexTile = memo(function HexTile({
  hex,
  hexSize,
  hasRobber,
  isHighlighted,
  isDimmed,
  isRobberMode,
  isValidRobberTarget,
  enterDelayMs,
  onClick,
}: HexTileProps) {
  const outerPts = getHexPolygonPoints(hexSize - 0.8);
  const innerPts = getHexPolygonPoints(hexSize - 3.6);
  const isRed = hex.numberToken === 6 || hex.numberToken === 8;
  // Slightly offset token downward when Robber shares a numbered hex so BOTH stay legible
  const tokenOffsetY = hasRobber && hex.numberToken !== null ? 15 : 4;
  const tokenRadius = hasRobber && hex.numberToken !== null ? 16.5 : 19.5;
  const clipId = `hex-clip-${hex.id}`;

  return (
    <g
      transform={`translate(${hex.center.x}, ${hex.center.y})`}
      className={isRobberMode && isValidRobberTarget ? 'cursor-pointer' : undefined}
      onClick={
        isRobberMode && isValidRobberTarget && onClick
          ? () => onClick(hex)
          : undefined
      }
      style={{
        opacity: isDimmed ? 0.42 : 1,
        transition: 'opacity 180ms ease-out',
      }}
    >
      <g
        className="hex-enter"
        style={{ animationDelay: `${enterDelayMs}ms` }}
      >
        <defs>
          <clipPath id={clipId}>
            <polygon points={innerPts} />
          </clipPath>
        </defs>

        {/* Warm wooden/stone beveled tile rim */}
        <polygon
          points={outerPts}
          fill="#624631"
          stroke={isHighlighted ? '#F5C451' : '#3C291C'}
          strokeWidth={isHighlighted ? 3.2 : 2.1}
        />

        {/* Procedural terrain art clipped neatly inside inner hex */}
        <g clipPath={`url(#${clipId})`}>
          <polygon points={innerPts} fill={TERRAIN_BASE_GRADIENT_ID[hex.resource]} />
          {hex.resource === 'wood' && <ForestArt delay={hex.animDelaySec} />}
          {hex.resource === 'brick' && <HillsArt delay={hex.animDelaySec} />}
          {hex.resource === 'wheat' && <FieldsArt delay={hex.animDelaySec} />}
          {hex.resource === 'sheep' && <PastureArt delay={hex.animDelaySec} />}
          {hex.resource === 'ore' && <MountainsArt delay={hex.animDelaySec} />}
          {hex.resource === 'desert' && <DesertArt delay={hex.animDelaySec} />}

          {/* Subtle sunlit top-left bevel sheen */}
          <polygon
            points={innerPts}
            fill="none"
            stroke="rgba(255,248,225,0.22)"
            strokeWidth="2.5"
          />
        </g>

        {/* Highlight ring for matching port resource hexes */}
        {isHighlighted && (
          <polygon
            points={innerPts}
            fill="rgba(245,196,81,0.14)"
            stroke="#FDE08A"
            strokeWidth="2.2"
          />
        )}

        {/* Valid target ring when Move Robber mode is active */}
        {isRobberMode && isValidRobberTarget && (
          <polygon
            points={innerPts}
            fill="rgba(28, 22, 18, 0.08)"
            stroke="#F5C451"
            strokeWidth="2"
            strokeDasharray="6 4"
            className="hover:fill-[rgba(245,196,81,0.22)] transition-colors"
          />
        )}

        {/* Subtle blocked shadow ring when Robber sits here */}
        {hasRobber && (
          <polygon
            points={innerPts}
            fill="rgba(20, 14, 12, 0.22)"
            stroke="rgba(185, 28, 28, 0.65)"
            strokeWidth="2.2"
          />
        )}

        {/* Circular Parchment Number Token */}
        {hex.numberToken !== null && (
          <g
            transform={`translate(0, ${tokenOffsetY})`}
            style={{ transition: 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
          >
            {/* Token drop shadow */}
            <circle cx="0" cy="2.2" r={tokenRadius} fill="rgba(22, 14, 9, 0.42)" />
            {/* Parchment base */}
            <circle
              cx="0"
              cy="0"
              r={tokenRadius}
              fill="url(#grad-parchment)"
              stroke="#7A5B3E"
              strokeWidth="1.5"
            />
            <circle
              cx="0"
              cy="0"
              r={tokenRadius - 2.6}
              fill="none"
              stroke="rgba(122, 91, 62, 0.32)"
              strokeWidth="0.9"
            />
            {/* Numeral */}
            <text
              x="0"
              y={hasRobber ? 3.2 : 4.2}
              textAnchor="middle"
              fill={isRed ? '#B91C1C' : '#231A13'}
              fontFamily="Fraunces, Georgia, serif"
              fontWeight="700"
              fontSize={hasRobber ? (isRed ? 16 : 14.5) : isRed ? 19.5 : 17.5}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {hex.numberToken}
            </text>
            {/* Exact probability pips underneath */}
            <g transform={`translate(0, ${hasRobber ? 9.5 : 11.2})`}>
              {Array.from({ length: hex.pips }).map((_, idx) => {
                const spacing = hex.pips >= 5 ? 3.8 : 4.2;
                const x = (idx - (hex.pips - 1) / 2) * spacing;
                return (
                  <circle
                    key={idx}
                    cx={x}
                    cy={0}
                    r={isRed ? 1.4 : 1.25}
                    fill={isRed ? '#B91C1C' : '#3C2B1E'}
                  />
                );
              })}
            </g>
          </g>
        )}

        {/* Tiny subtle coastal coordinate hint unused visually — kept clean */}
        <text
          x="0"
          y={SQRT3 * 0}
          fill="none"
          aria-hidden="true"
        />
      </g>
    </g>
  );
});
