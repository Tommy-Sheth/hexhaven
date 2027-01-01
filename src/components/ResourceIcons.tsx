import type { PortType, ResourceType } from '../types';

export const RESOURCE_META: Record<
  ResourceType,
  {
    label: string;
    terrain: string;
    swatch: string;
    accent: string;
  }
> = {
  wood: {
    label: 'Wood',
    terrain: 'Forest',
    swatch: '#2E6235',
    accent: '#4F8F4A',
  },
  brick: {
    label: 'Brick',
    terrain: 'Hills',
    swatch: '#B45334',
    accent: '#D97B4F',
  },
  sheep: {
    label: 'Sheep',
    terrain: 'Pasture',
    swatch: '#7BB649',
    accent: '#A9DA6F',
  },
  wheat: {
    label: 'Wheat',
    terrain: 'Fields',
    swatch: '#D8A327',
    accent: '#F5CE58',
  },
  ore: {
    label: 'Ore',
    terrain: 'Mountains',
    swatch: '#636D7A',
    accent: '#98A3B0',
  },
  desert: {
    label: 'Desert',
    terrain: 'Desert',
    swatch: '#D6B982',
    accent: '#E9D3A6',
  },
};

export function PortEmblemSvg({
  type,
  size = 18,
}: {
  type: PortType;
  size?: number;
}) {
  const half = size / 2;
  return (
    <svg
      width={size}
      height={size}
      viewBox="-12 -12 24 24"
      aria-hidden="true"
      className="shrink-0"
    >
      <PortIconPaths type={type} />
      <title>{type === 'generic' ? 'Any Resource' : RESOURCE_META[type].label}</title>
      <circle cx="0" cy="0" r={half * 0} fill="none" />
    </svg>
  );
}

/**
 * Pure SVG paths centered at (0, 0) inside roughly a 20x20 box,
 * suitable for both inline port badges inside the board SVG and tooltips.
 */
export function PortIconPaths({ type }: { type: PortType }) {
  switch (type) {
    case 'wood':
      return (
        <g>
          <rect x="-1.6" y="3.5" width="3.2" height="5.5" rx="0.8" fill="#633D22" />
          <polygon points="0,-9.5 -7.5,0 7.5,0" fill="#2A5E31" />
          <polygon points="0,-5 -8.5,4.2 8.5,4.2" fill="#3B7A41" />
          <polygon points="0,-9.5 -3,-2 1.2,-2" fill="#529C53" opacity="0.65" />
        </g>
      );
    case 'brick':
      return (
        <g>
          <rect x="-8" y="1" width="7.2" height="4.8" rx="0.9" fill="#B54D2F" stroke="#7A2F1B" strokeWidth="0.7" />
          <rect x="0.8" y="1" width="7.2" height="4.8" rx="0.9" fill="#C45C3A" stroke="#7A2F1B" strokeWidth="0.7" />
          <rect x="-3.8" y="-5.2" width="7.6" height="5" rx="0.9" fill="#D46F47" stroke="#7A2F1B" strokeWidth="0.7" />
        </g>
      );
    case 'sheep':
      return (
        <g>
          <circle cx="-3.8" cy="-0.5" r="4" fill="#FBF8F1" stroke="#B7AD9B" strokeWidth="0.7" />
          <circle cx="0.2" cy="-3.2" r="4.2" fill="#FFFFFF" stroke="#B7AD9B" strokeWidth="0.7" />
          <circle cx="4" cy="-0.4" r="3.9" fill="#F7F2E6" stroke="#B7AD9B" strokeWidth="0.7" />
          <circle cx="0" cy="1.8" r="3.8" fill="#FBF8F1" stroke="#B7AD9B" strokeWidth="0.6" />
          <ellipse cx="-6.6" cy="-1.6" rx="2.4" ry="2.2" fill="#3D3129" />
          <line x1="-2.5" y1="5" x2="-2.5" y2="8.2" stroke="#3D3129" strokeWidth="1.6" strokeLinecap="round" />
          <line x1="2.8" y1="5" x2="2.8" y2="8.2" stroke="#3D3129" strokeWidth="1.6" strokeLinecap="round" />
        </g>
      );
    case 'wheat':
      return (
        <g>
          <path d="M0,8.5 C0,2 -0.5,-3 0,-8.5" stroke="#9B6E14" strokeWidth="1.6" fill="none" strokeLinecap="round" />
          <ellipse cx="-3.4" cy="2.8" rx="3.2" ry="1.5" transform="rotate(-32 -3.4 2.8)" fill="#E6B22F" />
          <ellipse cx="3.4" cy="2.8" rx="3.2" ry="1.5" transform="rotate(32 3.4 2.8)" fill="#D99E1F" />
          <ellipse cx="-3.2" cy="-1.5" rx="3" ry="1.4" transform="rotate(-30 -3.2 -1.5)" fill="#F3C94D" />
          <ellipse cx="3.2" cy="-1.5" rx="3" ry="1.4" transform="rotate(30 3.2 -1.5)" fill="#E4AE2C" />
          <ellipse cx="-2.2" cy="-5.4" rx="2.4" ry="1.2" transform="rotate(-26 -2.2 -5.4)" fill="#F7D86C" />
          <ellipse cx="2.2" cy="-5.4" rx="2.4" ry="1.2" transform="rotate(26 2.2 -5.4)" fill="#EAB83A" />
        </g>
      );
    case 'ore':
      return (
        <g>
          <polygon points="0,-8.5 -8.5,6.2 8.5,6.2" fill="#5D6774" stroke="#374151" strokeWidth="0.7" />
          <polygon points="0,-8.5 8.5,6.2 1.8,6.2" fill="#46505D" />
          <polygon points="0,-8.5 -3.6,-2.2 -0.8,-3.5 1,-1.8 3.6,-2.2" fill="#EBF2F7" />
          <polygon points="-4,3 -2.2,1.6 -0.8,3.6" fill="#A9BCD0" />
          <polygon points="2.5,2 4.8,3.8 2,4.4" fill="#CBD5E1" />
        </g>
      );
    case 'generic':
    default:
      return (
        <g>
          <text
            x="0"
            y="5.5"
            textAnchor="middle"
            fill="#2B1C14"
            fontFamily="Fraunces, Georgia, serif"
            fontWeight="700"
            fontSize="16"
          >
            ?
          </text>
        </g>
      );
  }
}

export function ResourceSwatchIcon({
  resource,
  size = 14,
}: {
  resource: ResourceType;
  size?: number;
}) {
  if (resource === 'desert') {
    return (
      <svg width={size} height={size} viewBox="-12 -12 24 24" aria-hidden="true">
        <path d="M-10,5 Q-2,-4 6,4 Q9,7 10,6 L10,9 L-10,9 Z" fill="#D5B274" />
        <path d="M-6,4 Q0,-1 6,4" stroke="#B68B49" strokeWidth="1.2" fill="none" />
        <circle cx="5.5" cy="-5" r="2.8" fill="#EFC35E" />
      </svg>
    );
  }
  return <PortEmblemSvg type={resource} size={size} />;
}
