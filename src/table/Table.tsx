import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { PLAYER_COLOR_META, type GameState, type RoomSnapshotPublic } from '../types';
import { api } from './roomClient';
import Scene from './Scene';
import './table.css';

interface Host { code: string; token: string }
const KEY = 'hexhaven.table';

function Qr({ url, label }: { url: string; label: string }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    void QRCode.toDataURL(url, { margin: 1, width: 440, color: { dark: '#1b120c', light: '#f6ecd6' } }).then(setSrc);
  }, [url]);
  return (
    <figure>
      {src && <img src={src} alt={`QR code: ${label}`} />}
      <figcaption>{label}<br /><a href={url} target="_blank" rel="noreferrer">{url}</a></figcaption>
    </figure>
  );
}

/** The laptop in the middle of the table: island, scores and what just happened. Never anyone's cards. */
export default function Table() {
  const [host, setHost] = useState<Host | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Host | null;
    } catch {
      return null;
    }
  });
  const [players, setPlayers] = useState(4);
  const [room, setRoom] = useState<RoomSnapshotPublic | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = async () => {
    try {
      const d = await api<{ seatToken: string; room: RoomSnapshotPublic }>('/api/rooms/create', {
        hostName: 'Player 1',
        playerCount: players,
        mode: players > 4 ? '6p' : '4p',
        seats: Array.from({ length: players }, () => ({ type: 'open' })),
      });
      const next = { code: d.room.code, token: d.seatToken };
      sessionStorage.setItem(KEY, JSON.stringify(next));
      setError(null);
      setRoom(d.room);
      setHost(next);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const reset = () => {
    sessionStorage.removeItem(KEY);
    setHost(null);
    setRoom(null);
    setGame(null);
  };

  useEffect(() => {
    if (!host) return;
    let stop = false;
    let timer = 0;
    const tick = async () => {
      try {
        const { room: r } = await api<{ room: RoomSnapshotPublic }>(`/api/rooms/${host.code}`);
        if (stop) return;
        setRoom(r);
        if (r.gameId) {
          // "table" matches no seat, so the server strips every hand
          const d = await api<{ state: GameState }>(`/api/game/${r.gameId}?viewerId=table`);
          if (!stop) setGame((g) => (g && JSON.stringify(g) === JSON.stringify(d.state) ? g : d.state));
        }
      } catch (e) {
        if ((e as Error).message.includes('not found')) return reset();
      }
      if (!stop) timer = window.setTimeout(tick, 700);
    };
    void tick();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [host]);

  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  const link = (extra: string) => `${location.origin}/?hand=1&room=${host?.code}${extra}`;

  if (!host || !room) {
    return (
      <main className="hp hp-center">
        <div>
          <h1>Play around one table</h1>
          <p>This screen shows the island. Everyone keeps their cards on their own phone.</p>
          <label htmlFor="hp-count">Players</label>
          <select id="hp-count" value={players} onChange={(e) => setPlayers(Number(e.target.value))}>
            {[3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <button type="button" className="hp-primary" onClick={() => void open()}>Open the table</button>
          <a href="/">Back to the game</a>
          {error && <p className="hp-error">{error}</p>}
        </div>
      </main>
    );
  }

  if (!game) {
    const seated = room.seats.filter((s) => s.kind !== 'open');
    return (
      <main className="hp hp-center hp-lobby">
        <div>
          <h1>Room {room.code}</h1>
          {local && <p className="hp-error">Phones cannot reach “localhost”. Open this page with the laptop's network address (run npm run host and use the address it prints).</p>}
          <div className="hp-qrs">
            <Qr url={link(`&token=${host.token}`)} label="First player scans this (they press Start)" />
            <Qr url={link('')} label="Everyone else scans this" />
          </div>
          <ul className="hp-seats">
            {room.seats.map((s) => (
              <li key={s.seatIndex}><span>{s.name}</span><em>{s.kind === 'open' ? 'Empty' : s.kind === 'bot' ? 'Bot' : s.connection === 'connected' ? (s.isHost ? 'Host' : s.ready ? 'Ready' : 'Seated') : 'Not connected'}</em></li>
            ))}
          </ul>
          <p>{seated.length} of {room.seats.length} seats filled. The first player can add bots to empty seats.</p>
          <button type="button" onClick={reset}>Close this room</button>
        </div>
      </main>
    );
  }

  const winner = game.players.find((p) => p.id === game.winnerId);
  return (
    <main className="hp-board">
      <Scene game={game} />
      <aside>
        <h2>{winner ? `${winner.name} wins!` : `${game.players.find((p) => p.id === game.currentActorPlayerId)?.name ?? ''} to play`}</h2>
        <p className="hp-dice">{game.lastDiceRoll ? `Rolled ${game.lastDiceRoll[0] + game.lastDiceRoll[1]}` : 'Setting up'}</p>
        <ul className="hp-scores">
          {game.players.map((p) => (
            <li key={p.id} aria-current={p.id === game.currentActorPlayerId}>
              <i style={{ background: PLAYER_COLOR_META[p.color].hex }} />{p.name}
              <em>{p.publicVictoryPoints} pts · {p.cardCount ?? 0} {p.cardCount === 1 ? 'card' : 'cards'}{game.longestRoadHolder === p.id ? ' · longest road' : ''}{game.largestArmyHolder === p.id ? ' · largest army' : ''}</em>
            </li>
          ))}
        </ul>
        <ol>{game.eventLog.slice(-5).reverse().map((e) => <li key={e.id}>{e.message}</li>)}</ol>
        <footer>Room {room.code} <button type="button" onClick={reset}>End</button></footer>
      </aside>
    </main>
  );
}
