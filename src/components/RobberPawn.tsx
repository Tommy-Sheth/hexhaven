import { useEffect, useRef, useState } from 'react';
import type { Point2D } from '../types';

interface RobberPawnProps {
  targetPosition: Point2D;
  isOnNumberedHex: boolean;
  animationsEnabled: boolean;
}

/**
 * Sculpted layered SVG wooden/obsidian bandit pawn.
 * - Sits centered on Desert hexes, neatly offset upward on numbered hexes so
 *   the parchment number token and probability pips remain completely legible.
 * - Subtle continuous idle hover/aura animation.
 * - Smooth parabolic arc-hop with scaling drop shadow when moving between hexes.
 */
export function RobberPawn({
  targetPosition,
  isOnNumberedHex,
  animationsEnabled,
}: RobberPawnProps) {
  const computedTarget: Point2D = {
    x: targetPosition.x,
    y: isOnNumberedHex ? targetPosition.y - 18 : targetPosition.y,
  };

  const [renderPos, setRenderPos] = useState<Point2D>(computedTarget);
  const [arcHeight, setArcHeight] = useState(0);
  const prevRef = useRef<Point2D>(computedTarget);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const start = prevRef.current;
    const end = computedTarget;
    const dist = Math.hypot(end.x - start.x, end.y - start.y);

    if (dist < 1 || !animationsEnabled) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      prevRef.current = end;
      setRenderPos(end);
      setArcHeight(0);
      return;
    }

    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);

    const durationMs = Math.min(540, Math.max(360, dist * 1.1));
    const peakHeight = Math.min(62, Math.max(26, dist * 0.24));
    const t0 = performance.now();

    const step = (now: number) => {
      const elapsed = now - t0;
      const p = Math.min(1, elapsed / durationMs);
      // Smooth ease-out-cubic horizontally
      const ease = 1 - Math.pow(1 - p, 3);
      // Parabolic vertical arc
      const lift = 4 * peakHeight * p * (1 - p);

      setRenderPos({
        x: start.x + (end.x - start.x) * ease,
        y: start.y + (end.y - start.y) * ease,
      });
      setArcHeight(lift);

      if (p < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        prevRef.current = end;
        setArcHeight(0);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [computedTarget.x, computedTarget.y, animationsEnabled]);

  const shadowScale = Math.max(0.45, 1 - arcHeight / 95);
  const shadowOpacity = Math.max(0.18, 0.52 - arcHeight / 140);
  const pawnScale = isOnNumberedHex ? 0.88 : 1.04;

  return (
    <g
      transform={`translate(${renderPos.x}, ${renderPos.y})`}
      style={{ pointerEvents: 'none' }}
      aria-label="Robber pawn"
    >
      {/* Grounded scaling drop shadow */}
      <ellipse
        cx="0"
        cy={10 * pawnScale}
        rx={12.5 * pawnScale * shadowScale}
        ry={5.5 * pawnScale * shadowScale}
        fill="#0E0907"
        opacity={shadowOpacity}
      />

      {/* Subtle dark mist/ring aura */}
      <ellipse
        className="anim-robber-aura"
        cx="0"
        cy={9 * pawnScale}
        rx={17 * pawnScale}
        ry={8.2 * pawnScale}
        fill="none"
        stroke="#2C1B19"
        strokeWidth="2.2"
      />

      {/* Pawn lifted along parabolic arc + subtle idle float */}
      <g transform={`translate(0, ${-arcHeight}) scale(${pawnScale})`}>
        <g className="anim-robber-float">
          {/* Base pedestal */}
          <ellipse cx="0" cy="8.5" rx="9.5" ry="4" fill="#171414" stroke="#3F3733" strokeWidth="1" />
          {/* Sculpted cloaked obsidian body */}
          <path
            d="M-8.5,8 C-7.5,-3 -4.8,-9 0,-11.5 C4.8,-9 7.5,-3 8.5,8 Z"
            fill="url(#grad-robber)"
            stroke="#0C0A09"
            strokeWidth="1.2"
          />
          {/* Left warm specular rim light */}
          <path
            d="M-6.4,5.5 C-5.4,-2.5 -3.4,-7.5 -0.8,-9.8"
            fill="none"
            stroke="rgba(220, 210, 198, 0.38)"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          {/* Subtle brass cloak clasp */}
          <circle cx="0" cy="-4.5" r="1.7" fill="#9A7231" stroke="#2D1E16" strokeWidth="0.6" />
          {/* Hooded head */}
          <circle cx="0" cy="-14.5" r="5.6" fill="#232020" stroke="#0C0A09" strokeWidth="1.2" />
          {/* Hood highlight */}
          <path
            d="M-3.4,-16.5 A4.5,4.5 0 0,1 1.5,-18.8"
            fill="none"
            stroke="rgba(235, 224, 210, 0.34)"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </g>
      </g>
    </g>
  );
}
