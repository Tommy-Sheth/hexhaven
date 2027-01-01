import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientAction, GameState, LegalActions, RoomSnapshotPublic } from '../types';

export interface Seat { code: string; token: string; playerId: string }
const KEY = 'hexhaven.phone.seat';

export const loadSeat = (): Seat | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Seat | null;
  } catch {
    return null;
  }
};
export const saveSeat = (s: Seat | null) => {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    // private browsing: the seat lives until the tab closes
  }
};

export async function api<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = (await res.json()) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export async function joinRoom(code: string, name: string, token?: string): Promise<Seat> {
  const d = await api<{ seatToken: string; playerId: string; room: RoomSnapshotPublic }>(`/api/rooms/${encodeURIComponent(code)}/join`, { displayName: name, seatToken: token });
  const seat = { code: d.room.code, token: d.seatToken, playerId: d.playerId };
  saveSeat(seat);
  return seat;
}

/** Live socket for one seat; reconnects on its own when a phone sleeps. */
export function useRoom(seat: Seat | null, onGone: () => void) {
  const [room, setRoom] = useState<RoomSnapshotPublic | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [legal, setLegal] = useState<LegalActions | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const ws = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!seat) return;
    let closed = false;
    let timer = 0;
    let tries = 0;
    const open = () => {
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const sock = new WebSocket(`${proto}//${location.host}/ws?room=${encodeURIComponent(seat.code)}&token=${encodeURIComponent(seat.token)}`);
      ws.current = sock;
      sock.onopen = () => {
        tries = 0;
        setOnline(true);
      };
      sock.onmessage = (ev) => {
        const m = JSON.parse(String(ev.data));
        if (m.type === 'room:update') setRoom(m.room);
        else if (m.type === 'game:update') {
          setGame(m.state);
          setLegal(m.legalActionsByPlayer[seat.playerId] ?? null);
          if (m.events?.length) setNotice(m.events[m.events.length - 1].message);
        } else if (m.error || m.message) setNotice(m.error || m.message);
      };
      sock.onclose = (ev) => {
        setOnline(false);
        if (closed) return;
        if (ev.code === 1008 || (ev.code >= 4001 && ev.code <= 4003)) return onGone();
        timer = window.setTimeout(open, Math.min(8000, 800 * 2 ** tries++));
      };
    };
    open();
    return () => {
      closed = true;
      window.clearTimeout(timer);
      ws.current?.close(1000);
    };
  }, [seat, onGone]);

  const send = useCallback((payload: Record<string, unknown>) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(payload));
    else setNotice('Reconnecting, try again in a moment.');
  }, []);
  const act = useCallback((action: ClientAction) => send({ type: 'game:action', action }), [send]);

  return { room, game, legal, notice, setNotice, online, send, act };
}
