import type { BoardState, Player, ResourceType } from '../types';
import { PLAYER_COLOR_META } from '../types';

const LAND: Record<ResourceType, string> = { wood: '#2f5d34', brick: '#b1573a', sheep: '#86ab45', wheat: '#d8a534', ore: '#87898f', desert: '#d9c08b' };

export type Pick = 'settlement' | 'city' | 'road' | 'robber';

/** Flat, thumb-sized copy of the island used for choosing spots. */
export function MiniMap({ board, players, pick, legal, onPick }: {
  board: BoardState;
  players: Player[];
  pick: Pick | null;
  legal: readonly string[];
  onPick: (id: string) => void;
}) {
  const vs = new Map(board.vertices.map((v) => [v.id, v]));
  const color = (id: string | null) => PLAYER_COLOR_META[players.find((p) => p.id === id)?.color ?? 'slate'].hex;
  const R = board.stats.hexSize;
  const xs = board.vertices.map((v) => v.position.x);
  const ys = board.vertices.map((v) => v.position.y);
  const pad = R * 0.55;
  const box = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2];
  const ok = new Set(legal);

  return (
    <svg className="hp-map" viewBox={box.join(' ')} role="img" aria-label="Island map">
      {board.hexes.map((h) => (
        <g key={h.id} onClick={pick === 'robber' && ok.has(h.id) ? () => onPick(h.id) : undefined}>
          <polygon points={h.vertexIds.map((i) => `${vs.get(i)!.position.x},${vs.get(i)!.position.y}`).join(' ')} fill={LAND[h.resource]} stroke="#e9d6a8" strokeWidth={R * 0.07} opacity={pick === 'robber' && !ok.has(h.id) ? 0.4 : 1} />
          {h.numberToken !== null && (
            <g transform={`translate(${h.center.x} ${h.center.y})`}>
              <circle r={R * 0.34} fill="#f6ecd6" />
              <text textAnchor="middle" dominantBaseline="central" fontSize={R * 0.38} fontWeight={700} fill={h.numberToken === 6 || h.numberToken === 8 ? '#a8201a' : '#2a1d12'}>{h.numberToken}</text>
            </g>
          )}
          {board.robberHexId === h.id && <circle cx={h.center.x} cy={h.center.y - R * 0.46} r={R * 0.2} fill="#17110d" stroke="#f6ecd6" strokeWidth={R * 0.04} />}
        </g>
      ))}
      {board.ports.map((p) => (
        <text key={p.id} x={p.midpoint.x + p.outwardNormal.x * R * 0.34} y={p.midpoint.y + p.outwardNormal.y * R * 0.34} textAnchor="middle" dominantBaseline="central" fontSize={R * 0.22} fontWeight={700} fill="#f6ecd6">
          {p.type === 'generic' ? '3:1' : `2:1 ${p.type}`}
        </text>
      ))}
      {board.edges.map((e) => {
        const a = vs.get(e.v1)!.position;
        const b = vs.get(e.v2)!.position;
        const can = pick === 'road' && ok.has(e.id);
        if (!e.hasRoad && !can) return null;
        return (
          <g key={e.id} onClick={can ? () => onPick(e.id) : undefined}>
            <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={can ? '#fff3b0' : color(e.ownerId)} strokeWidth={R * 0.16} strokeLinecap="round" strokeDasharray={can ? `${R * 0.14} ${R * 0.16}` : undefined} />
            {can && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="transparent" strokeWidth={R * 0.5} />}
          </g>
        );
      })}
      {board.vertices.map((v) => {
        const can = (pick === 'settlement' || pick === 'city') && ok.has(v.id);
        if (v.building === 'none' && !can) return null;
        const s = R * (v.building === 'city' ? 0.24 : 0.17);
        return (
          <g key={v.id} transform={`translate(${v.position.x} ${v.position.y})`} onClick={can ? () => onPick(v.id) : undefined}>
            {v.building !== 'none' && <path d={`M${-s} ${s}V${-s * 0.2}L0 ${-s * 1.2}L${s} ${-s * 0.2}V${s}Z`} fill={color(v.ownerId)} stroke="#fff8e6" strokeWidth={R * 0.04} />}
            {can && <circle r={R * 0.19} fill="rgba(255,243,176,.45)" stroke="#fff3b0" strokeWidth={R * 0.06} />}
            {can && <circle r={R * 0.34} fill="transparent" />}
          </g>
        );
      })}
    </svg>
  );
}
