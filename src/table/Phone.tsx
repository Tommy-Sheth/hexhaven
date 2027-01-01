import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ResourcePlayingCard } from '../components/ResourceCards';
import { PLAYER_COLOR_META, TRADE_RESOURCES, type DevCardType, type GameState, type LegalActions, type ResourceBag, type TradeResourceType } from '../types';
import { MiniMap, type Pick } from './MiniMap';
import { joinRoom, loadSeat, saveSeat, useRoom, type Seat } from './roomClient';
import './table.css';

const Scene = lazy(() => import('./Scene'));
const DEV: Record<DevCardType, string> = { knight: 'Knight', 'victory-point': 'Victory point', 'road-building': 'Road building', 'year-of-plenty': 'Year of plenty', monopoly: 'Monopoly' };
const empty = (): ResourceBag => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });
const total = (b: ResourceBag) => TRADE_RESOURCES.reduce((n, r) => n + b[r], 0);
const words = (b: ResourceBag) => TRADE_RESOURCES.filter((r) => b[r]).map((r) => `${b[r]} ${r}`).join(', ') || 'nothing';

function Stepper({ value, max, onChange }: { value: ResourceBag; max?: ResourceBag; onChange: (b: ResourceBag) => void }) {
  return (
    <div className="hp-steps">
      {TRADE_RESOURCES.map((r) => (
        <div key={r}>
          <button type="button" aria-label={`More ${r}`} disabled={max !== undefined && value[r] >= max[r]} onClick={() => onChange({ ...value, [r]: value[r] + 1 })}>+</button>
          <ResourcePlayingCard resource={r} count={value[r]} compact />
          <button type="button" aria-label={`Fewer ${r}`} disabled={!value[r]} onClick={() => onChange({ ...value, [r]: value[r] - 1 })}>−</button>
        </div>
      ))}
    </div>
  );
}

/** One player's screen. `table` = a shared screen shows the island, so the map only appears when it is needed. */
export default function Phone({ table }: { table: boolean }) {
  const params = new URLSearchParams(location.search);
  const code = (params.get('room') ?? '').toUpperCase();
  const linkToken = params.get('token') ?? undefined;
  const [seat, setSeat] = useState<Seat | null>(() => {
    const s = loadSeat();
    return s && s.code === code && (!linkToken || s.token === linkToken) ? s : null;
  });
  const [name, setName] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);
  const gone = useCallback(() => {
    saveSeat(null);
    setSeat(null);
  }, []);

  const join = useCallback(async (displayName: string) => {
    try {
      setJoinError(null);
      setSeat(await joinRoom(code, displayName, linkToken));
    } catch (e) {
      setJoinError((e as Error).message);
    }
  }, [code, linkToken]);

  const live = useRoom(seat, gone);

  if (!seat) {
    return (
      <main className="hp hp-center">
        <form onSubmit={(e) => { e.preventDefault(); void join(name.trim()); }}>
          <h1>Room {code}</h1>
          <label htmlFor="hp-name">Your name at the table</label>
          <input id="hp-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="nickname" />
          <button type="submit" className="hp-primary" disabled={!name.trim()}>Take a seat</button>
          {joinError && <p className="hp-error">{joinError}</p>}
        </form>
      </main>
    );
  }

  const { room, game, legal } = live;
  if (!room) return <main className="hp hp-center"><p>Connecting to room {seat.code}…</p></main>;

  if (!game) {
    const mine = room.seats.find((s) => s.playerId === seat.playerId);
    const waiting = room.seats.filter((s) => s.kind === 'open' || (s.kind === 'human' && !s.isHost && !s.ready)).length;
    return (
      <main className="hp hp-center">
        <div>
          <h1>Room {room.code}</h1>
          <ul className="hp-seats">
            {room.seats.map((s) => (
              <li key={s.seatIndex}>
                <span>{s.name}{s.playerId === seat.playerId ? ' (you)' : ''}</span>
                <em>{s.kind === 'bot' ? 'Bot' : s.kind === 'open' ? 'Empty' : s.isHost ? 'Host' : s.ready ? 'Ready' : 'Not ready'}</em>
                {mine?.isHost && s.playerId !== seat.playerId && s.kind !== 'human' && (
                  <button type="button" onClick={() => live.send({ type: 'host:setSeat', seatIndex: s.seatIndex, kind: s.kind === 'bot' ? 'open' : 'bot', botLevel: 3 })}>
                    {s.kind === 'bot' ? 'Open seat' : 'Add bot'}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {mine?.isHost ? (
            <button type="button" className="hp-primary" disabled={waiting > 0} onClick={() => live.send({ type: 'host:start' })}>
              {waiting ? `Waiting for ${waiting}` : 'Start the game'}
            </button>
          ) : (
            <button type="button" className="hp-primary" onClick={() => live.send({ type: 'ready', ready: !mine?.ready })}>
              {mine?.ready ? 'Not ready after all' : "I'm ready"}
            </button>
          )}
          {live.notice && <p className="hp-note">{live.notice}</p>}
        </div>
      </main>
    );
  }

  return <Match table={table} game={game} legal={legal} me={seat.playerId} notice={live.notice} online={live.online} act={live.act} />;
}

type Sheet = null | 'trade' | 'dev';

function Match({ table, game, legal, me, notice, online, act }: {
  table: boolean;
  game: GameState;
  legal: LegalActions | null;
  me: string;
  notice: string | null;
  online: boolean;
  act: ReturnType<typeof useRoom>['act'];
}) {
  const self = game.players.find((p) => p.id === me)!;
  const actor = game.players.find((p) => p.id === game.currentActorPlayerId);
  const [tool, setTool] = useState<Pick | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [give, setGive] = useState(empty);
  const [get, setGet] = useState(empty);
  const [drop, setDrop] = useState(empty);
  const [picked, setPicked] = useState<[TradeResourceType, TradeResourceType]>(['wood', 'brick']);
  const [threeD, setThreeD] = useState(false);

  const setup = game.turnPhase.startsWith('SETUP');
  // the rules leave only one thing to do: open the map for it
  const forced: Pick | null = legal?.canMoveRobber ? 'robber'
    : setup && legal?.canPlaceSettlement ? 'settlement'
    : (setup || game.turnPhase === 'ROAD_BUILDING_FREE') && legal?.canPlaceRoad ? 'road' : null;
  const pick = forced ?? tool;
  const spots = !legal || !pick ? [] : pick === 'robber' ? legal.legalRobberHexIds : pick === 'settlement' ? legal.legalSettlementVertexIds : pick === 'city' ? legal.legalCityVertexIds : legal.legalRoadEdgeIds;

  useEffect(() => {
    setTool(null);
    setSheet(null);
    setDrop(empty());
  }, [game.turnPhase, game.currentActorPlayerId]);

  useEffect(() => {
    if (forced || legal?.canRollDice || legal?.canDiscard) navigator.vibrate?.(120);
  }, [forced, legal?.canRollDice, legal?.canDiscard]);

  const onPick = (id: string) => {
    if (pick === 'robber') act({ type: 'MOVE_ROBBER', playerId: me, targetHexId: id });
    else if (pick === 'road') act({ type: 'PLACE_ROAD', playerId: me, edgeId: id });
    else if (pick === 'city') act({ type: 'UPGRADE_CITY', playerId: me, vertexId: id });
    else act({ type: 'PLACE_SETTLEMENT', playerId: me, vertexId: id });
    setTool(null);
  };

  const offer = game.activeTradeOffer?.status === 'open' ? game.activeTradeOffer : null;
  const offerFrom = game.players.find((p) => p.id === offer?.fromPlayerId);
  const winner = game.players.find((p) => p.id === game.winnerId);
  const mapShown = !table || pick !== null;
  const prompt = winner ? `${winner.name} wins the island!`
    : forced === 'robber' ? 'Tap a hex to move the robber'
    : pick ? `Tap a glowing spot for your ${pick}`
    : legal?.canRespondTrade ? 'Answer the trade offer'
    : legal?.canDiscard ? `Discard ${legal.discardCountRequired} cards`
    : legal?.canSteal ? 'Choose who to rob'
    : legal?.canRollDice ? 'Your turn — roll the dice'
    : actor?.id === me ? 'Your turn' : `Waiting for ${actor?.name ?? 'the table'}`;

  const build = (p: Pick, label: string, cost: string, can: boolean) => (
    <button type="button" aria-pressed={tool === p} disabled={!can} onClick={() => setTool(tool === p ? null : p)}>
      <b>{label}</b><small>{cost}</small>
    </button>
  );

  return (
    <main className={`hp hp-match${table ? ' hp-table' : ''}`}>
      <header style={{ borderColor: PLAYER_COLOR_META[self.color].hex }}>
        <div><b>{self.name}</b><small>{self.totalVictoryPoints} of {game.targetVP ?? 10} points{online ? '' : ' · reconnecting'}</small></div>
        <div className="hp-dice">{game.lastDiceRoll ? `${game.lastDiceRoll[0]} + ${game.lastDiceRoll[1]} = ${game.lastDiceRoll[0] + game.lastDiceRoll[1]}` : 'No roll yet'}</div>
      </header>

      <p className="hp-prompt" aria-live="polite">{prompt}</p>
      {notice && <p className="hp-note">{notice}</p>}

      <section className="hp-stage">
        {!table && threeD && !pick ? (
          <Suspense fallback={<p>Loading the island…</p>}><Scene game={game} /></Suspense>
        ) : mapShown ? (
          <MiniMap board={game.board} players={game.players} pick={pick} legal={spots} onPick={onPick} />
        ) : (
          <ul className="hp-scores">
            {game.players.map((p) => (
              <li key={p.id}><i style={{ background: PLAYER_COLOR_META[p.color].hex }} />{p.name}<em>{p.publicVictoryPoints} pts · {p.cardCount ?? 0} {p.cardCount === 1 ? 'card' : 'cards'}</em></li>
            ))}
          </ul>
        )}
        {!table && <button type="button" className="hp-view" onClick={() => setThreeD((v) => !v)}>{threeD ? 'Flat map' : '3D view'}</button>}
      </section>

      {offer && offer.fromPlayerId !== me && legal?.canRespondTrade && offer.responses[me] === 'pending' && (
        <section className="hp-card">
          <p><b>{offerFrom?.name}</b> gives {words(offer.give)} for your {words(offer.receive)}.</p>
          <div className="hp-row">
            <button type="button" className="hp-primary" disabled={TRADE_RESOURCES.some((r) => self.resources[r] < offer.receive[r])} onClick={() => act({ type: 'RESPOND_TRADE', playerId: me, offerId: offer.id, response: 'accept' })}>Accept</button>
            <button type="button" onClick={() => act({ type: 'RESPOND_TRADE', playerId: me, offerId: offer.id, response: 'reject' })}>Decline</button>
          </div>
        </section>
      )}
      {offer && offer.fromPlayerId === me && (
        <section className="hp-card">
          <p>You offered {words(offer.give)} for {words(offer.receive)}.</p>
          <div className="hp-row">
            {game.players.filter((p) => offer.responses[p.id] === 'accepted').map((p) => (
              <button type="button" className="hp-primary" key={p.id} onClick={() => act({ type: 'FINALIZE_TRADE', playerId: me, offerId: offer.id, partnerPlayerId: p.id })}>Trade with {p.name}</button>
            ))}
            <button type="button" onClick={() => act({ type: 'CANCEL_TRADE', playerId: me, offerId: offer.id })}>Cancel offer</button>
          </div>
        </section>
      )}

      {legal?.canDiscard && (
        <section className="hp-card">
          <Stepper value={drop} max={self.resources} onChange={setDrop} />
          <button type="button" className="hp-primary" disabled={total(drop) !== legal.discardCountRequired} onClick={() => act({ type: 'DISCARD_RESOURCES', playerId: me, resources: drop })}>
            Discard {total(drop)} of {legal.discardCountRequired}
          </button>
        </section>
      )}
      {legal?.canSteal && (
        <section className="hp-card hp-row">
          {game.players.filter((p) => legal.stealCandidateIds.includes(p.id)).map((p) => (
            <button type="button" className="hp-primary" key={p.id} onClick={() => act({ type: 'STEAL_RESOURCE', playerId: me, victimPlayerId: p.id })}>Rob {p.name} ({p.cardCount ?? 0})</button>
          ))}
        </section>
      )}

      {sheet === 'trade' && legal && (
        <section className="hp-card">
          <p>You give</p>
          <Stepper value={give} max={self.resources} onChange={setGive} />
          <p>You get</p>
          <Stepper value={get} onChange={setGet} />
          <div className="hp-row">
            {legal.canProposeTrade && (
              <button type="button" className="hp-primary" disabled={!total(give) || !total(get)} onClick={() => { act({ type: 'PROPOSE_TRADE', playerId: me, give, receive: get }); setSheet(null); }}>Offer to players</button>
            )}
            {(() => {
              const g = TRADE_RESOURCES.filter((r) => give[r]);
              const t = TRADE_RESOURCES.filter((r) => get[r]);
              const ok = legal.canMaritimeTrade && g.length === 1 && t.length === 1 && get[t[0]] === 1 && give[g[0]] === legal.portRates[g[0]];
              return (
                <button type="button" disabled={!ok} onClick={() => { act({ type: 'MARITIME_TRADE', playerId: me, giveResource: g[0], giveAmount: give[g[0]], receiveResource: t[0] }); setSheet(null); }}>Trade with bank</button>
              );
            })()}
          </div>
          <small>Bank rates: {TRADE_RESOURCES.map((r) => `${r} ${legal.portRates[r]}:1`).join(' · ')}</small>
        </section>
      )}

      {sheet === 'dev' && legal && (
        <section className="hp-card">
          <div className="hp-row">
            {(['0', '1'] as const).map((_, i) => (
              <select key={i} aria-label={`Resource ${i + 1}`} value={picked[i]} onChange={(e) => setPicked(i ? [picked[0], e.target.value as TradeResourceType] : [e.target.value as TradeResourceType, picked[1]])}>
                {TRADE_RESOURCES.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>
            ))}
            <small>Used by Year of plenty (both) and Monopoly (first).</small>
          </div>
          {self.devCards.length === 0 && <p>No development cards yet.</p>}
          {self.devCards.map((c) => (
            <button type="button" key={c.id} disabled={!legal.playableDevCardIds.includes(c.id)} onClick={() => {
              const base = { playerId: me, cardId: c.id };
              if (c.type === 'knight') act({ type: 'PLAY_KNIGHT', ...base });
              else if (c.type === 'road-building') act({ type: 'PLAY_ROAD_BUILDING', ...base });
              else if (c.type === 'monopoly') act({ type: 'PLAY_MONOPOLY', ...base, resource: picked[0] });
              else if (c.type === 'year-of-plenty') act({ type: 'PLAY_YEAR_OF_PLENTY', ...base, resource1: picked[0], resource2: picked[1] });
              setSheet(null);
            }}>{DEV[c.type]}</button>
          ))}
        </section>
      )}

      <footer>
        <div className="hp-hand">
          {TRADE_RESOURCES.map((r) => <ResourcePlayingCard key={r} resource={r} count={self.resources[r]} compact />)}
        </div>
        <nav>
          {build('road', 'Road', 'wood brick', !!legal?.canPlaceRoad)}
          {build('settlement', 'House', 'wood brick sheep wheat', !!legal?.canPlaceSettlement)}
          {build('city', 'City', '2 wheat 3 ore', !!legal?.canUpgradeCity)}
          <button type="button" disabled={!legal?.canBuyDevCard} onClick={() => act({ type: 'BUY_DEV_CARD', playerId: me })}><b>Buy card</b><small>sheep wheat ore</small></button>
          <button type="button" aria-pressed={sheet === 'dev'} onClick={() => setSheet(sheet === 'dev' ? null : 'dev')}><b>My cards</b><small>{self.devCards.length} development</small></button>
          <button type="button" aria-pressed={sheet === 'trade'} disabled={!legal?.canProposeTrade && !legal?.canMaritimeTrade} onClick={() => { setGive(empty()); setGet(empty()); setSheet(sheet === 'trade' ? null : 'trade'); }}><b>Trade</b><small>bank or players</small></button>
          {legal?.canRollDice ? (
            <button type="button" className="hp-primary hp-go" onClick={() => act({ type: 'ROLL_DICE', playerId: me })}>Roll dice</button>
          ) : legal?.canPassSpecialBuild ? (
            <button type="button" className="hp-primary hp-go" onClick={() => act({ type: 'PASS_SPECIAL_BUILD', playerId: me })}>Done building</button>
          ) : legal?.canPassPairedTurn ? (
            <button type="button" className="hp-primary hp-go" onClick={() => act({ type: 'PASS_PAIRED_TURN', playerId: me })}>Pass paired turn</button>
          ) : (
            <button type="button" className="hp-primary hp-go" disabled={!legal?.canEndTurn} onClick={() => act({ type: 'END_TURN', playerId: me })}>End turn</button>
          )}
        </nav>
      </footer>
    </main>
  );
}
