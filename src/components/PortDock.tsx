import { memo } from 'react';
import type { Point2D, Port } from '../types';
import { PortIconPaths } from './ResourceIcons';

interface PortDockProps {
  port: Port;
  v1Pos: Point2D;
  v2Pos: Point2D;
  isHighlighted: boolean;
  onHoverStart: (port: Port) => void;
  onHoverEnd: () => void;
}

/**
 * Renders a classic Catan-style Port out on the Aegean sea:
 * - Twin wooden plank dock piers linking the port to its exact two coastal vertices
 * - Miniature wooden sailboat with cream sail and gentle staggered wave-bobbing
 * - Circular parchment trade badge ("3:1 ?" or "2:1" + resource emblem)
 */
export const PortDock = memo(function PortDock({
  port,
  v1Pos,
  v2Pos,
  isHighlighted,
  onHoverStart,
  onHoverEnd,
}: PortDockProps) {
  const { dockPosition, outwardNormal } = port;

  // Offset boat slightly beside/above badge along outward normal so badge stays legible
  const badgeX = dockPosition.x;
  const badgeY = dockPosition.y;
  const boatX = dockPosition.x + outwardNormal.x * 26;
  const boatY = dockPosition.y + outwardNormal.y * 20;

  // Compute wooden pier cross-planks helper
  const renderPier = (target: Point2D, key: string) => {
    const startX = badgeX + (target.x - badgeX) * 0.28;
    const startY = badgeY + (target.y - badgeY) * 0.28;
    const dx = target.x - startX;
    const dy = target.y - startY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    const plankCount = 4;
    return (
      <g key={key}>
        {/* Water shadow beneath pier */}
        <line
          x1={startX + 1.5}
          y1={startY + 3.5}
          x2={target.x + 1.5}
          y2={target.y + 3.5}
          stroke="rgba(4, 24, 36, 0.42)"
          strokeWidth="9"
          strokeLinecap="round"
        />
        {/* Pier support beams */}
        <line
          x1={startX + nx * 2.4}
          y1={startY + ny * 2.4}
          x2={target.x + nx * 2.4}
          y2={target.y + ny * 2.4}
          stroke="#593B24"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <line
          x1={startX - nx * 2.4}
          y1={startY - ny * 2.4}
          x2={target.x - nx * 2.4}
          y2={target.y - ny * 2.4}
          stroke="#593B24"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        {/* Individual cross planks */}
        {Array.from({ length: plankCount }).map((_, idx) => {
          const t = (idx + 0.5) / plankCount;
          const px = startX + dx * t;
          const py = startY + dy * t;
          return (
            <line
              key={idx}
              x1={px - nx * 4.8}
              y1={py - ny * 4.8}
              x2={px + nx * 4.8}
              y2={py + ny * 4.8}
              stroke={isHighlighted ? '#E8B86A' : '#9B6C43'}
              strokeWidth="3.2"
              strokeLinecap="round"
            />
          );
        })}
        {/* Warm glow outline when port highlighted */}
        {isHighlighted && (
          <line
            x1={startX}
            y1={startY}
            x2={target.x}
            y2={target.y}
            stroke="#FDE08A"
            strokeWidth="2"
            strokeOpacity="0.85"
            strokeDasharray="4 3"
          />
        )}
      </g>
    );
  };

  return (
    <g
      className="cursor-pointer"
      onMouseEnter={() => onHoverStart(port)}
      onMouseLeave={onHoverEnd}
      role="img"
      aria-label={port.label}
    >
      {/* Twin wooden plank piers connected to exact coastal vertices */}
      {renderPier(v1Pos, 'pier-1')}
      {renderPier(v2Pos, 'pier-2')}

      {/* Dock mooring rings at exact coastal vertices when highlighted */}
      {isHighlighted && (
        <g>
          <circle
            cx={v1Pos.x}
            cy={v1Pos.y}
            r="8.5"
            fill="rgba(245,196,81,0.32)"
            stroke="#FDE08A"
            strokeWidth="2.2"
          />
          <circle
            cx={v2Pos.x}
            cy={v2Pos.y}
            r="8.5"
            fill="rgba(245,196,81,0.32)"
            stroke="#FDE08A"
            strokeWidth="2.2"
          />
        </g>
      )}

      {/* Miniature wooden sailboat with gentle wave bobbing */}
      <g transform={`translate(${boatX}, ${boatY})`}>
        <ellipse
          className="anim-wake"
          cx="0"
          cy="7"
          rx="13"
          ry="4.2"
          fill="none"
          stroke="#B9E9F7"
          strokeWidth="1.2"
          style={{ animationDelay: `${port.animDelaySec}s` }}
        />
        <g
          className="anim-boat-bob"
          style={{ animationDelay: `${port.animDelaySec}s` }}
        >
          {/* Boat hull */}
          <path
            d="M-11,2 Q0,10 11,2 L8.5,-1 L-8.5,-1 Z"
            fill="#6E4427"
            stroke="#3B2212"
            strokeWidth="1"
          />
          <path d="M-8,1.5 Q0,4.5 8,1.5" stroke="#A67246" strokeWidth="1" fill="none" />
          {/* Mast */}
          <line x1="0" y1="-1" x2="0" y2="-15" stroke="#4D2E1A" strokeWidth="1.7" />
          {/* Cream triangular main sail */}
          <path
            d="M0.8,-14 Q10,-8 8,-2 L0.8,-2 Z"
            fill="#F9F3E4"
            stroke="#B6A382"
            strokeWidth="0.7"
          />
          {/* Small jib sail */}
          <path
            d="M-0.8,-12 Q-7,-7 -6.5,-2 L-0.8,-2 Z"
            fill="#EFE5CE"
            stroke="#B6A382"
            strokeWidth="0.6"
          />
          {/* Tiny brass/terracotta pennant */}
          <polygon
            points="0,-15 -5,-13.5 0,-12"
            fill={port.ratio === 2 ? '#D99B26' : '#B94635'}
          />
        </g>
      </g>

      {/* Circular Parchment Port Trade Badge */}
      <g transform={`translate(${badgeX}, ${badgeY})`}>
        {/* Soft foam halo */}
        <circle
          cx="0"
          cy="1"
          r={isHighlighted ? 23 : 20.5}
          fill={isHighlighted ? 'rgba(245,196,81,0.34)' : 'rgba(186, 232, 245, 0.24)'}
          style={{ transition: 'r 180ms ease-out' }}
        />
        {/* Water drop shadow */}
        <circle cx="0" cy="2.6" r="18.2" fill="rgba(5, 24, 36, 0.45)" />
        {/* Badge rim */}
        <circle
          cx="0"
          cy="0"
          r="18"
          fill="url(#grad-parchment)"
          stroke={isHighlighted ? '#D99B26' : '#6F4E35'}
          strokeWidth={isHighlighted ? 2.6 : 1.9}
        />
        {/* Resource / ? emblem */}
        <g transform="translate(0, -4.5) scale(0.72)">
          <PortIconPaths type={port.type} />
        </g>
        {/* Trade ratio */}
        <text
          x="0"
          y="11.2"
          textAnchor="middle"
          fill="#2B1C14"
          fontFamily="JetBrains Mono, monospace"
          fontWeight="600"
          fontSize="8.8"
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {port.ratio}:1
        </text>
      </g>
    </g>
  );
});
