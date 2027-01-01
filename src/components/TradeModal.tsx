import { useState } from 'react';
import { Anchor, ArrowLeftRight, Minus, Plus, X } from 'lucide-react';
import {
  EMPTY_BAG,
  PLAYER_COLOR_META,
  TRADE_RESOURCES,
  type ClientAction,
  type GameState,
  type LegalActions,
  type Player,
  type ResourceBag,
  type TradeResourceType,
} from '../types';
import { RESOURCE_META, ResourceSwatchIcon } from './ResourceIcons';
import { ResourcePlayingCard } from './ResourceCards';

interface TradeModalProps {
  game: GameState;
  player: Player;
  legal: LegalActions;
  onDispatch: (action: ClientAction) => Promise<boolean>;
  onClose: () => void;
}

function bagTotal(bag: ResourceBag): number {
  return bag.wood + bag.brick + bag.sheep + bag.wheat + bag.ore;
}

export function TradeModal({
  game,
  player,
  legal,
  onDispatch,
  onClose,
}: TradeModalProps) {
  const [tab, setTab] = useState<'maritime' | 'player'>('maritime');
  const [giveRes, setGiveRes] = useState<TradeResourceType>('wood');
  const [receiveRes, setReceiveRes] = useState<TradeResourceType>('ore');

  const [giveBag, setGiveBag] = useState<ResourceBag>({ ...EMPTY_BAG });
  const [receiveBag, setReceiveBag] = useState<ResourceBag>({ ...EMPTY_BAG });
  const [selectedTargetId, setSelectedTargetId] = useState<string>('all');
  const [busy, setBusy] = useState(false);

  const rate = legal.portRates[giveRes];
  const canExecuteMaritime =
    legal.canMaritimeTrade &&
    giveRes !== receiveRes &&
    player.resources[giveRes] >= rate &&
    game.bankResources[receiveRes] >= 1;

  const hasOverlap = TRADE_RESOURCES.some(
    (r) => giveBag[r] > 0 && receiveBag[r] > 0,
  );
  const canAffordGive = TRADE_RESOURCES.every(
    (r) => player.resources[r] >= giveBag[r],
  );
  const canPropose =
    legal.canProposeTrade &&
    bagTotal(giveBag) > 0 &&
    bagTotal(receiveBag) > 0 &&
    !hasOverlap &&
    canAffordGive;

  const adjustBag = (
    side: 'give' | 'receive',
    res: TradeResourceType,
    delta: number,
  ) => {
    const setter = side === 'give' ? setGiveBag : setReceiveBag;
    setter((prev) => {
      const maxVal = side === 'give' ? player.resources[res] : 10;
      const next = Math.max(0, Math.min(maxVal, prev[res] + delta));
      return { ...prev, [res]: next };
    });
  };

  const handleMaritime = async () => {
    setBusy(true);
    const ok = await onDispatch({
      type: 'MARITIME_TRADE',
      playerId: player.id,
      giveResource: giveRes,
      giveAmount: rate,
      receiveResource: receiveRes,
    });
    setBusy(false);
    if (ok) onClose();
  };

  const handlePropose = async () => {
    setBusy(true);
    const ok = await onDispatch({
      type: 'PROPOSE_TRADE',
      playerId: player.id,
      targetPlayerIds: selectedTargetId === 'all' ? undefined : [selectedTargetId],
      give: giveBag,
      receive: receiveBag,
    });
    setBusy(false);
    if (ok) onClose();
  };

  const opponents = game.players.filter((p) => p.id !== player.id);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0B0805]/74">
      <div className="walnut-panel w-full max-w-xl rounded-2xl border-2 border-[#B48545] text-[#F6EFE1] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#1B120C] border-b border-[#523B29]">
          <div className="flex items-center gap-2">
            <ArrowLeftRight className="w-4 h-4 text-[#D99B26]" />
            <h3
              className="text-lg font-bold tracking-tight"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Trade Desk — {player.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close trade modal"
            className="p-1.5 rounded-md border border-[#5C4330] text-[#D7C6AE] hover:bg-[#3A271C] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab switch */}
        <div className="flex gap-1 p-2 bg-[#1B120D] border-b border-[#4F3928]">
          <button
            type="button"
            onClick={() => setTab('maritime')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'maritime'
                ? 'bg-[#F6EFE1] text-[#231A13]'
                : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
            }`}
          >
            <Anchor className="w-3.5 h-3.5" />
            <span>Bank &amp; Ports</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('player')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'player'
                ? 'bg-[#F6EFE1] text-[#231A13]'
                : 'text-[#CBBBA3] hover:text-[#F6EFE1]'
            }`}
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Player Trade</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          {tab === 'maritime' ? (
            <>
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#E8DAC0]">Give Resource</span>
                  <span className="font-mono text-[#FDE68A]">
                    Active rate: {rate}:1 {rate < 4 ? '(Port Discount)' : '(Bank)'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {TRADE_RESOURCES.map((r) => {
                    const rRate = legal.portRates[r];
                    const selected = giveRes === r;
                    const enough = player.resources[r] >= rRate;
                    return (
                      <div key={r} className={`flex flex-col items-center gap-1 ${!enough ? 'opacity-65' : ''}`}>
                        <ResourcePlayingCard
                          resource={r}
                          count={player.resources[r]}
                          selected={selected}
                          onClick={() => setGiveRes(r)}
                          compact
                        />
                        <span className="text-[10px] font-mono tabular-nums text-[#E5D7BF]">
                          {rRate}:1
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-semibold text-[#E8DAC0]">
                  Receive 1 Resource from Bank
                </span>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  {TRADE_RESOURCES.map((r) => {
                    const selected = receiveRes === r;
                    const disabled = r === giveRes || game.bankResources[r] <= 0;
                    return (
                      <ResourcePlayingCard
                        key={r}
                        resource={r}
                        count={game.bankResources[r]}
                        selected={selected}
                        disabled={disabled}
                        onClick={() => setReceiveRes(r)}
                        compact
                      />
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={!canExecuteMaritime || busy}
                onClick={() => void handleMaritime()}
                className="brass-btn w-full py-2.5 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold cursor-pointer"
              >
                Trade {rate} {RESOURCE_META[giveRes].label} for 1{' '}
                {RESOURCE_META[receiveRes].label}
              </button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-[#E8DAC0]">Send to:</span>
                <button
                  type="button"
                  onClick={() => setSelectedTargetId('all')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                    selectedTargetId === 'all'
                      ? 'bg-[#F6EFE1] text-[#231A13] border-[#F6EFE1]'
                      : 'bg-[#1B120D] text-[#D7C6AE] border-[#523B29]'
                  }`}
                >
                  All Opponents
                </button>
                {opponents.map((opp) => (
                  <button
                    key={opp.id}
                    type="button"
                    onClick={() => setSelectedTargetId(opp.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                      selectedTargetId === opp.id
                        ? 'bg-[#F6EFE1] text-[#231A13] border-[#F6EFE1]'
                        : 'bg-[#1B120D] text-[#D7C6AE] border-[#523B29]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-sm"
                      style={{ backgroundColor: PLAYER_COLOR_META[opp.color].hex }}
                    />
                    <span>{opp.name}</span>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-4">
                {(['give', 'receive'] as const).map((side) => {
                  const bag = side === 'give' ? giveBag : receiveBag;
                  return (
                    <div
                      key={side}
                      className="rounded-lg bg-[#1A110C] border border-[#523B29] p-3 space-y-2"
                    >
                      <div className="text-xs font-semibold text-[#E8DAC0]">
                        {side === 'give' ? 'You Give' : 'You Request'}
                      </div>
                      {TRADE_RESOURCES.map((r) => (
                        <div
                          key={r}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <ResourceSwatchIcon resource={r} size={14} />
                            <span className="truncate">{RESOURCE_META[r].label}</span>
                            {side === 'give' && (
                              <span className="text-[10px] font-mono text-[#9E8A74]">
                                /{player.resources[r]}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => adjustBag(side, r, -1)}
                              className="p-1 rounded bg-[#2E1F16] border border-[#5C4330] hover:bg-[#3F2B1F] cursor-pointer"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-5 text-center font-mono font-bold tabular-nums">
                              {bag[r]}
                            </span>
                            <button
                              type="button"
                              onClick={() => adjustBag(side, r, 1)}
                              className="p-1 rounded bg-[#2E1F16] border border-[#5C4330] hover:bg-[#3F2B1F] cursor-pointer"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })}
              </div>

              {hasOverlap && (
                <p className="text-[11px] text-[#FCA5A5]">
                  Cannot trade the same resource on both sides of the offer.
                </p>
              )}

              <button
                type="button"
                disabled={!canPropose || busy}
                onClick={() => void handlePropose()}
                className="brass-btn w-full py-2.5 rounded-xl disabled:opacity-45 disabled:cursor-not-allowed text-xs font-bold cursor-pointer"
              >
                Send Trade Offer
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
