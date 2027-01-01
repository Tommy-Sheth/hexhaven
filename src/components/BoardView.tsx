import { useMemo, useRef, useState } from 'react';
import { Anchor, ShieldAlert } from 'lucide-react';
import type { BoardState, Hex, Port, Vertex } from '../types';
import { getHexPolygonPoints, HexTile } from './HexTile';
import { PortDock } from './PortDock';
import { RESOURCE_META, ResourceSwatchIcon } from './ResourceIcons';
import { RobberPawn } from './RobberPawn';

interface BoardViewProps {
  board: BoardState | null;
  loading: boolean;
  showPorts: boolean;
  showTopPips: boolean;
  showDebug: boolean;
  robberMode: boolean;
  animationsEnabled: boolean;
  onHexClick: (hex: Hex) => void;
  onVertexHover: () => void;
  onPortHover: () => void;
}

interface TooltipAnchor {
  x: number;
  y: number;
}

export function BoardView({
  board,
  loading,
  showPorts,
  showTopPips,
  showDebug,
  robberMode,
  animationsEnabled,
  onHexClick,
  onVertexHover,
  onPortHover,
}: BoardViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredVertexId, setHoveredVertexId] = useState<string | null>(null);
  const [hoveredPortId, setHoveredPortId] = useState<string | null>(null);
  const [tooltipPos, setTooltipPos] = useState<TooltipAnchor>({ x: 0, y: 0 });

  const maps = useMemo(() => {
    if (!board) return null;
    const hexById = new Map<string, Hex>(board.hexes.map((h) => [h.id, h]));
    const vertexById = new Map<string, Vertex>(
      board.vertices.map((v) => [v.id, v]),
    );
    const portById = new Map<string, Port>(board.ports.map((p) => [p.id, p]));
    const topPipSet = new Set<string>(board.stats.topPipVertexIds);
    return { hexById, vertexById, portById, topPipSet };
  }, [board]);

  const hoveredVertex = hoveredVertexId ? maps?.vertexById.get(hoveredVertexId) ?? null : null;
  const hoveredPort = hoveredPortId ? maps?.portById.get(hoveredPortId) ?? null : null;

  const updatePointerAnchor = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltipPos({
      x: clientX - rect.left,
      y: clientY - rect.top,
    });
  };

  // Highlight matching resource hexes when hovering a specialty 2:1 port
  const highlightedResource =
    hoveredPort && hoveredPort.type !== 'generic' ? hoveredPort.type : null;

  const robberHex = board && maps ? maps.hexById.get(board.robberHexId) ?? null : null;

  // Clamp tooltip cleanly inside viewport bounds
  const getClampedTooltipStyle = (width: number, estHeight: number) => {
    const rect = containerRef.current?.getBoundingClientRect();
    const maxW = rect?.width ?? 1200;
    const maxH = rect?.height ?? 720;
    let left = tooltipPos.x + 18;
    let top = tooltipPos.y - estHeight / 2;

    if (left + width > maxW - 14) {
      left = tooltipPos.x - width - 18;
    }
    if (left < 14) left = 14;
    if (top < 14) top = 14;
    if (top + estHeight > maxH - 14) top = maxH - estHeight - 14;

    return { left, top, width };
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 w-full h-full overflow-hidden select-none ${
        !animationsEnabled ? 'animations-paused' : ''
      }`}
      style={{
        background:
          'radial-gradient(circle at 46% 42%, #1C88A8 0%, #0E5E7B 46%, #07394F 88%, #042536 100%)',
        boxShadow: 'inset 0 0 90px rgba(3, 18, 28, 0.72)',
      }}
      onMouseMove={(e) => {
        if (hoveredVertexId || hoveredPortId) {
          updatePointerAnchor(e.clientX, e.clientY);
        }
      }}
      onMouseLeave={() => {
        setHoveredVertexId(null);
        setHoveredPortId(null);
      }}
    >
      {/* Ambient sunlit Aegean water sheen (GPU-only drift) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        <div
          className="anim-ocean-drift absolute -inset-12"
          style={{
            background:
              'radial-gradient(ellipse 46% 34% at 32% 28%, rgba(168,236,248,0.28), transparent 70%), radial-gradient(ellipse 40% 28% at 72% 68%, rgba(125,220,242,0.22), transparent 68%)',
          }}
        />
      </div>

      {/* Subtle warm walnut outer tabletop bezel */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 border-[10px] border-[#2C1C14]/90 shadow-[inset_0_0_0_2px_rgba(143,104,68,0.55),inset_0_0_32px_rgba(12,8,5,0.65)] z-10"
      />

      {/* Mode Banner when Move Robber test mode is armed */}
      {robberMode && (
        <div className="absolute top-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2A1B14]/92 border border-[#D99B26]/70 text-[#F6EFE1] text-xs font-medium shadow-lg pointer-events-none">
          <ShieldAlert className="w-4 h-4 text-[#F0C259] shrink-0" />
          <span>Move Robber active — click any hex other than the Robber&apos;s current tile</span>
        </div>
      )}

      {/* Subtle loading veil when fetching a fresh balanced map */}
      {loading && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#062E41]/38 backdrop-blur-[1px]">
          <div className="px-5 py-3 rounded-lg bg-[#2B1C14]/95 border border-[#6F523A] text-[#F6EFE1] text-sm font-medium shadow-xl">
            Generating balanced island…
          </div>
        </div>
      )}

      {board && maps && (
        <svg
          className="w-full h-full block"
          viewBox={`${board.bounds.minX} ${board.bounds.minY} ${board.bounds.width} ${board.bounds.height}`}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={`Hexhaven ${board.mode === '4p' ? 'Standard 4-Player' : 'Extension 5–6 Player'} game board`}
        >
          <defs>
            {/* Terrain base gradients */}
            <linearGradient id="grad-wood" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#3B7137" />
              <stop offset="100%" stopColor="#214624" />
            </linearGradient>
            <linearGradient id="grad-brick" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#D37B4E" />
              <stop offset="100%" stopColor="#9C4528" />
            </linearGradient>
            <linearGradient id="grad-wheat" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F0C74E" />
              <stop offset="100%" stopColor="#BA8818" />
            </linearGradient>
            <linearGradient id="grad-sheep" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#93CA58" />
              <stop offset="100%" stopColor="#5D9A36" />
            </linearGradient>
            <linearGradient id="grad-ore" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#7C8794" />
              <stop offset="100%" stopColor="#46505C" />
            </linearGradient>
            <linearGradient id="grad-desert" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#EAD29E" />
              <stop offset="100%" stopColor="#C19A58" />
            </linearGradient>
            <radialGradient id="grad-parchment" cx="38%" cy="32%" r="72%">
              <stop offset="0%" stopColor="#FDF9F0" />
              <stop offset="72%" stopColor="#F1E6D0" />
              <stop offset="100%" stopColor="#DFCFAF" />
            </radialGradient>
            <linearGradient id="grad-robber" x1="0" y1="0" x2="1" y2="0.4">
              <stop offset="0%" stopColor="#3B3532" />
              <stop offset="48%" stopColor="#1E1B1A" />
              <stop offset="100%" stopColor="#0E0C0B" />
            </linearGradient>

            {/* Static SVG canvas/paper grain filter — NEVER animated for 60fps */}
            <filter id="static-paper-grain" x="0%" y="0%" width="100%" height="100%">
              <feTurbulence
                type="fractalNoise"
                baseFrequency="0.72"
                numOctaves="2"
                stitchTiles="stitch"
                result="noise"
              />
              <feColorMatrix
                type="matrix"
                values="0 0 0 0 0.96  0 0 0 0 0.92  0 0 0 0 0.84  0 0 0 0.055 0"
                in="noise"
                result="tint"
              />
            </filter>
          </defs>

          {/* Subtle nautical compass rose tucked in the bottom-right sea corner */}
          <g
            transform={`translate(${board.bounds.maxX - 66}, ${board.bounds.maxY - 62})`}
            opacity="0.22"
            pointerEvents="none"
          >
            <circle cx="0" cy="0" r="28" fill="none" stroke="#CBEFF8" strokeWidth="1.2" />
            <circle cx="0" cy="0" r="22" fill="none" stroke="#CBEFF8" strokeWidth="0.7" strokeDasharray="3 3" />
            <polygon points="0,-32 4.5,-5 0,0 -4.5,-5" fill="#F0E6CC" />
            <polygon points="0,32 4.5,5 0,0 -4.5,5" fill="#CBEFF8" />
            <polygon points="32,0 5,4.5 0,0 5,-4.5" fill="#CBEFF8" />
            <polygon points="-32,0 -5,4.5 0,0 -5,-4.5" fill="#CBEFF8" />
            <text
              x="0"
              y="-36"
              textAnchor="middle"
              fill="#F0E6CC"
              fontFamily="Fraunces, serif"
              fontSize="10"
              fontWeight="600"
            >
              N
            </text>
          </g>

          {/* Shallow turquoise shoreline & foam halo beneath the entire island */}
          <g pointerEvents="none">
            {board.hexes.map((hex) => (
              <polygon
                key={`shallows-${hex.id}`}
                transform={`translate(${hex.center.x}, ${hex.center.y})`}
                points={getHexPolygonPoints(board.stats.hexSize + 24)}
                fill="#249CB8"
                opacity="0.26"
              />
            ))}
            {board.hexes.map((hex) => (
              <polygon
                key={`foam-${hex.id}`}
                transform={`translate(${hex.center.x}, ${hex.center.y})`}
                points={getHexPolygonPoints(board.stats.hexSize + 6.5)}
                fill="rgba(220, 247, 252, 0.28)"
              />
            ))}
          </g>

          {/* Warm wooden table island shadow */}
          <g pointerEvents="none" transform="translate(0, 7)">
            {board.hexes.map((hex) => (
              <polygon
                key={`shadow-${hex.id}`}
                transform={`translate(${hex.center.x}, ${hex.center.y})`}
                points={getHexPolygonPoints(board.stats.hexSize + 1)}
                fill="rgba(4, 22, 34, 0.52)"
              />
            ))}
          </g>

          {/* Layer 1: Procedural Animated Hex Tiles */}
          <g key={`hex-layer-${board.mode}-${board.seed}`}>
            {board.hexes.map((hex, idx) => {
              const isHighlighted =
                highlightedResource !== null &&
                hex.resource === highlightedResource;
              const isDimmed =
                highlightedResource !== null &&
                hex.resource !== highlightedResource;
              return (
                <HexTile
                  key={hex.id}
                  hex={hex}
                  hexSize={board.stats.hexSize}
                  hasRobber={hex.id === board.robberHexId}
                  isHighlighted={isHighlighted}
                  isDimmed={isDimmed}
                  isRobberMode={robberMode}
                  isValidRobberTarget={hex.id !== board.robberHexId}
                  enterDelayMs={Math.min(260, idx * 11)}
                  onClick={onHexClick}
                />
              );
            })}
          </g>

          {/* Layer 2: Static SVG paper/canvas texture overlay (never animated) */}
          <rect
            x={board.bounds.minX}
            y={board.bounds.minY}
            width={board.bounds.width}
            height={board.bounds.height}
            filter="url(#static-paper-grain)"
            pointerEvents="none"
          />

          {/* Layer 3: Classic Sailboat Ports & Twin Wooden Piers */}
          <g>
            {board.ports.map((port) => {
              const v1 = maps.vertexById.get(port.vertexIds[0]);
              const v2 = maps.vertexById.get(port.vertexIds[1]);
              if (!v1 || !v2) return null;
              const isHighlighted =
                showPorts ||
                hoveredPortId === port.id ||
                (hoveredVertex !== null && hoveredVertex.portId === port.id);
              return (
                <PortDock
                  key={port.id}
                  port={port}
                  v1Pos={v1.position}
                  v2Pos={v2.position}
                  isHighlighted={isHighlighted}
                  onHoverStart={(p) => {
                    if (hoveredPortId !== p.id) {
                      onPortHover();
                    }
                    setHoveredPortId(p.id);
                  }}
                  onHoverEnd={() => setHoveredPortId(null)}
                />
              );
            })}
          </g>

          {/* Layer 4: Debug Edge & Vertex ID Overlay */}
          {showDebug && (
            <g pointerEvents="none">
              {board.edges.map((edge) => {
                const v1 = maps.vertexById.get(edge.v1);
                const v2 = maps.vertexById.get(edge.v2);
                if (!v1 || !v2) return null;
                const mx = (v1.position.x + v2.position.x) / 2;
                const my = (v1.position.y + v2.position.y) / 2;
                return (
                  <g key={`dbg-e-${edge.id}`}>
                    <line
                      x1={v1.position.x}
                      y1={v1.position.y}
                      x2={v2.position.x}
                      y2={v2.position.y}
                      stroke={edge.isCoastal ? '#7DD3FC' : '#FDE68A'}
                      strokeWidth={edge.portId ? 2.4 : 1.1}
                      strokeOpacity="0.55"
                    />
                    <text
                      x={mx}
                      y={my + 2.5}
                      textAnchor="middle"
                      fill="#FFFBEB"
                      stroke="#1F140F"
                      strokeWidth="2.2"
                      paintOrder="stroke"
                      fontFamily="JetBrains Mono, monospace"
                      fontSize="5.4"
                    >
                      {edge.id.replace('e_', '')}
                    </text>
                  </g>
                );
              })}
              {board.vertices.map((v) => (
                <g key={`dbg-v-${v.id}`} transform={`translate(${v.position.x}, ${v.position.y})`}>
                  <rect
                    x="-11"
                    y="-6.5"
                    width="22"
                    height="12"
                    rx="3"
                    fill="#1F140F"
                    fillOpacity="0.88"
                    stroke={v.portId ? '#F5C451' : '#8A6A4C'}
                    strokeWidth="0.9"
                  />
                  <text
                    x="0"
                    y="2.4"
                    textAnchor="middle"
                    fill={v.portId ? '#FDE08A' : '#F6EFE1'}
                    fontFamily="JetBrains Mono, monospace"
                    fontSize="6.6"
                    fontWeight="600"
                  >
                    {v.id}
                  </text>
                </g>
              ))}
            </g>
          )}

          {/* Layer 5: Top-Pip Intersection Brass Highlights */}
          {showTopPips && (
            <g pointerEvents="none">
              {board.vertices
                .filter((v) => maps.topPipSet.has(v.id))
                .map((v) => (
                  <g
                    key={`top-pip-${v.id}`}
                    transform={`translate(${v.position.x}, ${v.position.y})`}
                  >
                    <circle
                      cx="0"
                      cy="0"
                      r="13.5"
                      fill="rgba(217, 155, 38, 0.24)"
                      stroke="#FDE08A"
                      strokeWidth="2.1"
                    />
                    <circle
                      cx="0"
                      cy="0"
                      r="9.2"
                      fill="#2B1C14"
                      stroke="#F0C259"
                      strokeWidth="1.5"
                    />
                    <text
                      x="0"
                      y="3.2"
                      textAnchor="middle"
                      fill="#FDE68A"
                      fontFamily="JetBrains Mono, monospace"
                      fontSize="8.8"
                      fontWeight="600"
                      style={{ fontVariantNumeric: 'tabular-nums' }}
                    >
                      {v.totalPips}
                    </text>
                  </g>
                ))}
            </g>
          )}

          {/* Layer 6: Sculpted Animated Robber Pawn */}
          {robberHex && (
            <RobberPawn
              targetPosition={robberHex.center}
              isOnNumberedHex={robberHex.numberToken !== null}
              animationsEnabled={animationsEnabled}
            />
          )}

          {/* Layer 7: Generous Invisible Vertex Hit Targets (Zero Flicker!) */}
          {!robberMode && (
            <g>
              {board.vertices.map((v) => {
                const isHovered = hoveredVertexId === v.id;
                const isPortVert = v.portId !== null;
                return (
                  <g
                    key={`hit-${v.id}`}
                    transform={`translate(${v.position.x}, ${v.position.y})`}
                    className="cursor-pointer"
                    onMouseEnter={(e) => {
                      updatePointerAnchor(e.clientX, e.clientY);
                      if (hoveredVertexId !== v.id) {
                        onVertexHover();
                      }
                      setHoveredVertexId(v.id);
                    }}
                    onMouseLeave={() => setHoveredVertexId(null)}
                  >
                    {/* Generous invisible hit circle for smooth 30-hex hovering */}
                    <circle cx="0" cy="0" r="17" fill="transparent" />
                    {/* Crisp visual ring on hover */}
                    {isHovered && (
                      <>
                        <circle
                          cx="0"
                          cy="0"
                          r="11.5"
                          fill="rgba(246, 239, 225, 0.25)"
                          stroke="#FDF9F0"
                          strokeWidth="2.4"
                        />
                        <circle
                          cx="0"
                          cy="0"
                          r="5"
                          fill={isPortVert ? '#D99B26' : '#F6EFE1'}
                          stroke="#2B1C14"
                          strokeWidth="1.5"
                        />
                      </>
                    )}
                    {/* Subtle tiny brass dot on coastal port vertices when Show Ports is ON */}
                    {!isHovered && showPorts && isPortVert && (
                      <circle
                        cx="0"
                        cy="0"
                        r="4.2"
                        fill="#FDE08A"
                        stroke="#2B1C14"
                        strokeWidth="1.2"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          )}
        </svg>
      )}

      {/* Floating Parchment Tooltip — Hovered Vertex */}
      {hoveredVertex && board && maps && !robberMode && (
        <div
          className="pointer-events-none absolute z-40 rounded-lg bg-[#F6EFE1] text-[#231A13] border border-[#8E6F4E] shadow-[0_14px_32px_rgba(6,18,28,0.48)] px-3.5 py-2.5"
          style={getClampedTooltipStyle(242, 168)}
        >
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#D9C7A8]">
            <span className="font-mono text-xs font-semibold text-[#5C3F28] tabular-nums">
              {hoveredVertex.id}
            </span>
            <span className="text-xs font-semibold text-[#231A13] tabular-nums">
              {hoveredVertex.totalPips} {hoveredVertex.totalPips === 1 ? 'pip' : 'pips'}
            </span>
          </div>

          <div className="mt-2 space-y-1.5">
            {hoveredVertex.adjacentHexIds.map((hid) => {
              const h = maps.hexById.get(hid);
              if (!h) return null;
              const meta = RESOURCE_META[h.resource];
              const isBlocked = h.id === board.robberHexId;
              const isRed = h.numberToken === 6 || h.numberToken === 8;
              return (
                <div
                  key={hid}
                  className="flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ResourceSwatchIcon resource={h.resource} size={14} />
                    <span className="font-medium truncate">
                      {meta.label}
                    </span>
                    {isBlocked && (
                      <span className="text-[10px] font-semibold text-[#B91C1C] whitespace-nowrap">
                        · Blocked by Robber
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono tabular-nums">
                    <span
                      className={`font-semibold ${
                        isRed ? 'text-[#B91C1C]' : 'text-[#3C291C]'
                      }`}
                    >
                      {h.numberToken ?? '—'}
                    </span>
                    <span className="text-[11px] text-[#735B44]">
                      ({h.pips})
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {hoveredVertex.portId && (() => {
            const p = maps.portById.get(hoveredVertex.portId);
            if (!p) return null;
            return (
              <div className="mt-2 pt-1.5 border-t border-[#D9C7A8] flex items-center gap-1.5 text-xs font-semibold text-[#155E75]">
                <Anchor className="w-3.5 h-3.5 shrink-0" />
                <span>{p.label}</span>
              </div>
            );
          })()}

          {maps.topPipSet.has(hoveredVertex.id) && (
            <div className="mt-1.5 text-[11px] font-semibold text-[#9A650B]">
              Highest-pip intersection on this board
            </div>
          )}
        </div>
      )}

      {/* Floating Parchment Tooltip — Hovered Port */}
      {hoveredPort && !hoveredVertex && board && (
        <div
          className="pointer-events-none absolute z-40 rounded-lg bg-[#F6EFE1] text-[#231A13] border border-[#8E6F4E] shadow-[0_14px_32px_rgba(6,18,28,0.48)] px-3.5 py-2.5"
          style={getClampedTooltipStyle(228, 108)}
        >
          <div className="flex items-center gap-2 pb-1.5 border-b border-[#D9C7A8]">
            <Anchor className="w-3.5 h-3.5 text-[#155E75] shrink-0" />
            <span className="font-semibold text-xs">{hoveredPort.label}</span>
          </div>
          <div className="mt-1.5 space-y-1 text-[11px] text-[#523F2E]">
            <div className="flex justify-between gap-2">
              <span>Dock vertices</span>
              <span className="font-mono font-semibold tabular-nums">
                {hoveredPort.vertexIds[0]}, {hoveredPort.vertexIds[1]}
              </span>
            </div>
            {hoveredPort.type !== 'generic' ? (
              <div className="flex justify-between gap-2">
                <span>Matching tiles</span>
                <span className="font-mono font-semibold tabular-nums">
                  {board.stats.resourceCounts[hoveredPort.type]}{' '}
                  {RESOURCE_META[hoveredPort.type].label}
                </span>
              </div>
            ) : (
              <div>Trade any 3 identical resources for 1.</div>
            )}
          </div>
        </div>
      )}

      {/* Quiet bottom-left board summary line (unboxed metadata) */}
      {board && (
        <div className="pointer-events-none absolute bottom-4 left-5 z-20 flex flex-wrap items-center gap-2 text-[11px] text-[#D8EEF5]/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
          <span className="font-mono tabular-nums">{board.stats.hexCount} hexes</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{board.stats.vertexCount} vertices</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">{board.stats.edgeCount} edges</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            {board.stats.portCount} ports ({board.stats.distinctPortVertexCount} vertices)
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Peak {board.stats.topPipValue} pips
          </span>
        </div>
      )}
    </div>
  );
}
