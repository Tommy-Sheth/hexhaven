import { useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronUp,
  Crown,
  MessageSquare,
  Send,
} from 'lucide-react';
import type { BotLevel, RoomSnapshotPublic } from '../types';

interface RoomFeedProps {
  room: RoomSnapshotPublic;
  mySeatIndex: number;
  wsStatus: 'connecting' | 'connected' | 'reconnecting';
  onSendChat: (text: string) => void;
  onSwapSeatToBot: (seatIndex: number, botLevel: BotLevel) => void;
  onClaimHost: () => void;
}

export function RoomFeed({
  room,
  mySeatIndex,
  wsStatus,
  onSendChat,
  onSwapSeatToBot,
  onClaimHost,
}: RoomFeedProps) {
  const [open, setOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');

  const isHost = room.hostSeatIndex === mySeatIndex;
  const offlineHumans = room.seats.filter(
    (s) => s.kind === 'human' && s.connection === 'offline',
  );
  const lastEvent = room.chat[room.chat.length - 1];

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    onSendChat(text);
    setChatInput('');
  };

  const connDot =
    wsStatus === 'connected'
      ? 'bg-[#4ADE80]'
      : wsStatus === 'reconnecting'
        ? 'bg-[#F59E0B]'
        : 'bg-[#94A3B8]';
  const connText =
    wsStatus === 'connected'
      ? 'Connected'
      : wsStatus === 'reconnecting'
        ? 'Reconnecting'
        : 'Connecting';

  return (
    <div className="walnut-panel fixed bottom-[134px] right-3 z-20 w-[276px] rounded-xl text-[#F6EFE1] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-[#1D130D] border-b border-[#4F3928] text-xs cursor-pointer"
      >
        <span className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-3.5 h-3.5 text-[#FDE68A] shrink-0" />
          <span className="font-mono font-bold text-[#FDE68A] shrink-0">{room.code}</span>
          <span className="inline-flex items-center gap-1 text-[10px] text-[#CBBBA3] shrink-0">
            <span className={`w-1.5 h-1.5 rounded-full ${connDot}`} aria-hidden="true" />
            <span>{connText}</span>
          </span>
        </span>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#CBBBA3] shrink-0" />
        ) : (
          <ChevronUp className="w-3.5 h-3.5 text-[#CBBBA3] shrink-0" />
        )}
      </button>

      {!open && lastEvent && (
        <div className="px-3 py-1.5 text-[11px] text-[#D7C6AE] truncate">
          {lastEvent.kind === 'chat' ? `${lastEvent.senderName}: ${lastEvent.text}` : lastEvent.text}
        </div>
      )}

      {open && (
        <div className="flex flex-col">
          {/* Disconnected player recovery & host failover */}
          {offlineHumans.length > 0 && (
            <div className="px-3 py-2 bg-[#3A2213] border-b border-[#6F523A] space-y-1.5 text-[11px]">
              {offlineHumans.map((s) => (
                <div key={s.seatIndex} className="flex items-center justify-between gap-2">
                  <span className="text-[#FDE68A] truncate">
                    {s.name} offline (waiting)
                  </span>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => onSwapSeatToBot(s.seatIndex, 3)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#261912] border border-[#D99B26]/70 text-[10px] font-semibold text-[#FDE68A] hover:bg-[#3A271C] cursor-pointer whitespace-nowrap"
                    >
                      <Bot className="w-3 h-3" />
                      <span>Swap to Bot</span>
                    </button>
                  )}
                </div>
              ))}
              {!isHost && room.canClaimHost && (
                <button
                  type="button"
                  onClick={onClaimHost}
                  className="w-full inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-[#D99B26] text-[#1F140F] text-[10px] font-bold cursor-pointer"
                >
                  <Crown className="w-3 h-3" />
                  <span>Claim Host Controls</span>
                </button>
              )}
            </div>
          )}

          {/* Live seat presence strip */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-1.5 bg-[#1A110C] border-b border-[#3D2B1F] text-[10px] text-[#CBBBA3]">
            {room.seats.map((s) => {
              const dot =
                s.connection === 'connected'
                  ? 'bg-[#4ADE80]'
                  : s.connection === 'offline'
                    ? 'bg-[#F59E0B]'
                    : 'bg-[#60A5FA]';
              return (
                <span key={s.seatIndex} className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span className={`w-1.5 h-1.5 rounded-full ${dot}`} aria-hidden="true" />
                  <span>{s.name.split(' ')[0]}</span>
                </span>
              );
            })}
          </div>

          {/* Chat & event feed */}
          <div className="max-h-[155px] overflow-y-auto px-3 py-2 space-y-1 text-[11px] hexhaven-scroll">
            {room.chat.slice(-24).map((m) => (
              <div key={m.id} className="leading-snug">
                {m.kind === 'chat' ? (
                  <>
                    <span className="font-semibold text-[#FDE68A]">{m.senderName}: </span>
                    <span className="text-[#EDE2CE]">{m.text}</span>
                  </>
                ) : (
                  <span className={m.kind === 'event' ? 'text-[#D6C5A9]' : 'text-[#9E8B74] italic'}>
                    {m.text}
                  </span>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-1 p-2 border-t border-[#3D2B1F]">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={220}
              placeholder="Chat with room…"
              className="flex-1 min-w-0 px-2 py-1 rounded bg-[#1A110C] border border-[#523B29] text-[11px] text-[#F6EFE1] placeholder-[#8E7A65] focus:border-[#D99B26]"
            />
            <button
              type="submit"
              aria-label="Send chat message"
              className="p-1.5 rounded bg-[#3A271C] hover:bg-[#4B3325] border border-[#6F523A] text-[#FDE68A] cursor-pointer"
            >
              <Send className="w-3 h-3" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
