import { useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Crown,
  LogOut,
  Play,
  ShieldAlert,
  User,
  UserMinus,
  Users,
} from 'lucide-react';
import {
  BOT_LEVEL_INFO,
  PLAYER_COLOR_META,
  type BotLevel,
  type PlayerColor,
  type RoomSnapshotPublic,
} from '../types';

const SEAT_COLORS: PlayerColor[] = [
  'crimson',
  'azure',
  'amber',
  'emerald',
  'violet',
  'slate',
];

interface MultiplayerLobbyProps {
  room: RoomSnapshotPublic;
  mySeatIndex: number;
  wsStatus: 'connecting' | 'connected' | 'reconnecting';
  error: string | null;
  onToggleReady: (ready: boolean) => void;
  onSetSeat: (seatIndex: number, kind: 'bot' | 'open', botLevel?: BotLevel) => void;
  onStartMatch: () => void;
  onLeaveLobby: () => void;
  onSendChat: (text: string) => void;
}

export function MultiplayerLobby({
  room,
  mySeatIndex,
  wsStatus,
  error,
  onToggleReady,
  onSetSeat,
  onStartMatch,
  onLeaveLobby,
  onSendChat,
}: MultiplayerLobbyProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [chatInput, setChatInput] = useState('');

  const isHost = room.hostSeatIndex === mySeatIndex;
  const mySeat = room.seats[mySeatIndex];
  const openCount = room.seats.filter((s) => s.kind === 'open').length;
  const unreadyHumans = room.seats.filter(
    (s) => s.kind === 'human' && !s.isHost && !s.ready,
  );
  const humanCount = room.seats.filter((s) => s.kind !== 'bot').length;

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(`${location.origin}/?room=${room.code}`);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    onSendChat(text);
    setChatInput('');
  };

  const connLabel =
    wsStatus === 'connected'
      ? 'Connected'
      : wsStatus === 'reconnecting'
        ? 'Reconnecting'
        : 'Connecting';
  const connDot =
    wsStatus === 'connected'
      ? 'bg-[#4ADE80]'
      : wsStatus === 'reconnecting'
        ? 'bg-[#F59E0B]'
        : 'bg-[#94A3B8]';

  return (
    <div className="fixed inset-0 top-[56px] z-30 flex items-center justify-center p-4 bg-[#0B0805]/74">
      <div className="walnut-panel w-full max-w-[780px] max-h-[calc(100vh-88px)] flex flex-col rounded-2xl border-2 border-[#B48545] text-[#F6EFE1] overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 bg-[#1B120C] border-b border-[#4F3928] shrink-0">
          <div>
            <h2
              className="text-xl font-bold tracking-tight text-[#F6EFE1]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Live Multiplayer Lobby
            </h2>
            <div className="flex items-center gap-2 text-xs text-[#CBBBA3] mt-0.5">
              <span>{room.config.mode === '6p' ? 'Extension 5–6P' : 'Classic 3–4P'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{room.config.targetVP} VP</span>
              <span aria-hidden="true">·</span>
              <span>
                {room.config.mapLayoutMode === 'official-spiral'
                  ? 'Official Spiral'
                  : 'Pro Balanced'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${connDot}`} aria-hidden="true" />
                <span>{connLabel}</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#1A110C] border border-[#6F523A]">
              <span className="text-[11px] text-[#BFA98E]">Room Code</span>
              <span className="text-sm font-mono font-bold tracking-wider text-[#FDE68A] tabular-nums">
                {room.code}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#2C1D15] border border-[#5C4330] text-[11px] font-medium text-[#E5D7BF] hover:bg-[#3A271C] cursor-pointer whitespace-nowrap"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3 h-3 text-[#4ADE80]" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copy invite link</span>
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={onLeaveLobby}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#5C4330] text-xs font-medium text-[#E5D7BF] hover:bg-[#3A271C] cursor-pointer whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Leave</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 grid grid-cols-1 md:grid-cols-[1.25fr_1fr] gap-4 hexhaven-scroll">
          {/* Seats */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-[#E8DAC0]">
              <span className="font-semibold">Seats ({room.seats.length})</span>
              <span className="text-[11px] text-[#BFA98E]">
                {openCount > 0 ? `${openCount} open` : 'All seats filled'}
              </span>
            </div>

            <div className="space-y-2">
              {room.seats.map((s) => {
                const colorMeta = PLAYER_COLOR_META[SEAT_COLORS[s.seatIndex]];
                const isMe = s.seatIndex === mySeatIndex;
                const dotColor =
                  s.connection === 'connected'
                    ? 'bg-[#4ADE80]'
                    : s.connection === 'offline'
                      ? 'bg-[#F59E0B]'
                      : s.connection === 'bot'
                        ? 'bg-[#60A5FA]'
                        : 'bg-[#5C4330]';
                const statusText =
                  s.connection === 'connected'
                    ? 'Connected'
                    : s.connection === 'offline'
                      ? 'Reconnecting'
                      : s.connection === 'bot'
                        ? `AI Lv ${s.botLevel ?? 2}`
                        : 'Open Seat';

                return (
                  <div
                    key={s.seatIndex}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border ${
                      isMe
                        ? 'bg-[#332218] border-[#D99B26]/80'
                        : 'bg-[#1A110C] border-[#523B29]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-sm shrink-0 border border-black/40"
                        style={{ backgroundColor: colorMeta.hex }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F6EFE1] truncate">
                          {s.kind === 'bot' ? (
                            <Bot className="w-3.5 h-3.5 text-[#93C5FD] shrink-0" />
                          ) : s.kind === 'human' ? (
                            <User className="w-3.5 h-3.5 text-[#FDE68A] shrink-0" />
                          ) : (
                            <Users className="w-3.5 h-3.5 text-[#8E7A65] shrink-0" />
                          )}
                          <span className="truncate">{s.name}</span>
                          {s.isHost && (
                            <Crown className="w-3.5 h-3.5 text-[#FDE68A] shrink-0" aria-label="Host" />
                          )}
                          {isMe && (
                            <span className="text-[10px] font-normal text-[#FDE68A]">(You)</span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-[#BFA98E] mt-0.5">
                          <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} aria-hidden="true" />
                          <span>{statusText}</span>
                          {s.kind === 'human' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={s.ready ? 'text-[#86EFAC]' : 'text-[#D6C5A9]'}>
                                {s.ready ? 'Ready' : 'Not Ready'}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {isHost && !s.isHost && (
                      <div className="flex items-center gap-1 shrink-0">
                        {s.kind === 'open' && (
                          <select
                            aria-label={`Assign bot to seat ${s.seatIndex + 1}`}
                            value="open"
                            onChange={(e) => {
                              if (e.target.value.startsWith('bot-')) {
                                const lv = Number(e.target.value.slice(4)) as BotLevel;
                                onSetSeat(s.seatIndex, 'bot', lv);
                              }
                            }}
                            className="px-2 py-1 rounded bg-[#2A1C14] border border-[#6B4F37] text-[11px] text-[#F6EFE1] cursor-pointer"
                          >
                            <option value="open">Open</option>
                            {([1, 2, 3, 4, 5] as BotLevel[]).map((lv) => (
                              <option key={lv} value={`bot-${lv}`}>
                                Bot {BOT_LEVEL_INFO[lv].short}
                              </option>
                            ))}
                          </select>
                        )}
                        {s.kind === 'bot' && (
                          <>
                            <select
                              aria-label={`Bot level seat ${s.seatIndex + 1}`}
                              value={`bot-${s.botLevel ?? 2}`}
                              onChange={(e) => {
                                const lv = Number(e.target.value.slice(4)) as BotLevel;
                                onSetSeat(s.seatIndex, 'bot', lv);
                              }}
                              className="px-2 py-1 rounded bg-[#2A1C14] border border-[#6B4F37] text-[11px] text-[#F6EFE1] cursor-pointer"
                            >
                              {([1, 2, 3, 4, 5] as BotLevel[]).map((lv) => (
                                <option key={lv} value={`bot-${lv}`}>
                                  {BOT_LEVEL_INFO[lv].short} · {BOT_LEVEL_INFO[lv].label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => onSetSeat(s.seatIndex, 'open')}
                              title="Open seat for a friend"
                              className="px-2 py-1 rounded border border-[#5C4330] text-[11px] text-[#E5D7BF] hover:bg-[#3A271C] cursor-pointer"
                            >
                              Open
                            </button>
                          </>
                        )}
                        {s.kind === 'human' && (
                          <button
                            type="button"
                            onClick={() => onSetSeat(s.seatIndex, 'open')}
                            title="Remove player from lobby"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#7F1D1D] text-[11px] text-[#FCA5A5] hover:bg-[#7F1D1D]/40 cursor-pointer"
                          >
                            <UserMinus className="w-3 h-3" />
                            <span>Kick</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {humanCount >= 2 && (
              <div className="flex items-start gap-2 rounded-lg bg-[#1A110C] border border-[#523B29] px-3 py-2 text-[11px] text-[#CBBBA3]">
                <ShieldAlert className="w-3.5 h-3.5 text-[#D99B26] shrink-0 mt-0.5" />
                <span>
                  AI Coach is automatically disabled in multiplayer matches (2+ human players) for fair play. Zero opponent hand data is ever sent over the wire.
                </span>
              </div>
            )}

            {/* Table rules summary */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[#BFA98E] pt-1">
              <span>{room.config.diceMode === 'balanced-deck' ? '36-Card Dice Deck' : 'Pure 2d6'}</span>
              <span aria-hidden="true">·</span>
              <span>{room.config.friendlyRobber ? 'Friendly Robber On' : 'Standard Robber'}</span>
              {room.config.mode === '6p' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {room.config.sixPlayerRuleVariant === 'paired-players'
                      ? 'Paired Players (2022)'
                      : 'Special Building Phase'}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>Bot pace {(room.config.botSpeedMs / 1000).toFixed(2)}s</span>
            </div>
          </div>

          {/* Room Chat */}
          <div className="flex flex-col rounded-lg bg-[#1A110C] border border-[#523B29] overflow-hidden min-h-[260px]">
            <div className="px-3 py-2 border-b border-[#3D2B1F] text-xs font-semibold text-[#E8DAC0]">
              Room Chat
            </div>
            <div className="flex-1 overflow-y-auto px-3 py-2 space-y-1.5 text-[11px] max-h-[260px] hexhaven-scroll">
              {room.chat.map((m) => (
                <div key={m.id} className="leading-snug">
                  {m.kind === 'system' || m.kind === 'event' ? (
                    <span className="text-[#9E8B74] italic">{m.text}</span>
                  ) : (
                    <span>
                      <span className="font-semibold text-[#FDE68A]">{m.senderName}: </span>
                      <span className="text-[#EDE2CE]">{m.text}</span>
                    </span>
                  )}
                </div>
              ))}
            </div>
            <form onSubmit={handleSend} className="flex items-center gap-1.5 p-2 border-t border-[#3D2B1F]">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={220}
                placeholder="Say hi to the table…"
                className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#261912] border border-[#523B29] text-xs text-[#F6EFE1] placeholder-[#8E7A65] focus:border-[#D99B26]"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded bg-[#3A271C] hover:bg-[#4B3325] border border-[#6F523A] text-xs font-medium text-[#F6EFE1] cursor-pointer whitespace-nowrap"
              >
                Send
              </button>
            </form>
          </div>
        </div>

        {error && (
          <div className="mx-5 mb-2 rounded-lg bg-[#7F1D1D]/60 border border-[#EF4444]/60 px-3 py-2 text-xs text-[#FECACA]">
            {error}
          </div>
        )}

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 bg-[#1D130D] border-t border-[#4F3928] shrink-0">
          <div className="text-[11px] text-[#BFA98E]">
            {openCount > 0
              ? 'Share the Room Code or fill open seats with AI Bots to start.'
              : unreadyHumans.length > 0
                ? `Waiting for Ready: ${unreadyHumans.map((s) => s.name).join(', ')}`
                : isHost
                  ? 'Everyone is ready.'
                  : 'Waiting for host to start the match.'}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isHost && mySeat && (
              <button
                type="button"
                onClick={() => onToggleReady(!mySeat.ready)}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap ${
                  mySeat.ready
                    ? 'bg-[#14532D]/70 border-[#4ADE80]/70 text-[#DCFCE7]'
                    : 'bg-[#D99B26] border-[#FDE68A] text-[#1F140F]'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>{mySeat.ready ? 'Ready' : 'Mark Ready'}</span>
              </button>
            )}

            {isHost && (
              <button
                type="button"
                onClick={onStartMatch}
                disabled={openCount > 0 || unreadyHumans.length > 0}
                className="brass-btn inline-flex items-center gap-2 px-5 py-2 rounded-xl disabled:opacity-45 text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Start Match</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
