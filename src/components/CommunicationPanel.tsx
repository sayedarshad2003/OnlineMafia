import React, { useState, useRef, useEffect } from 'react';
import { MessageSquare, Sword, Eye, ScrollText, Send, Lock } from 'lucide-react';
import { useGameStore } from '../store/useGameStore.ts';
import type { ChatChannel, GamePhase } from '../types/game.ts';

type TabMode = 'PUBLIC' | 'KILLER' | 'SPECTATOR' | 'CHRONICLE';

export const CommunicationPanel: React.FC = () => {
  const { user, roomState, privateState, sendChatMessage } = useGameStore();
  const [activeTab, setActiveTab] = useState<TabMode>('PUBLIC');
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  if (!roomState || !user) return null;

  const { phase, players, publicMessages, killerMessages, spectatorMessages, events } = roomState;
  const myPlayer = players.find((p) => p.userUid === user.uid);
  const isAlive = myPlayer?.isAlive ?? false;
  const isSpectator = myPlayer?.isSpectator || !isAlive;
  const myRole = privateState?.myRole || null;

  const canAccessKillerChat = myRole === 'KILLER' && isAlive && !isSpectator;
  const canAccessSpectatorChat = isSpectator || phase === 'GAME_FINISHED';

  // Auto-switch to Killer Private Chat during KILLER_TURN for living Killers
  useEffect(() => {
    if (phase === 'KILLER_TURN' && canAccessKillerChat) {
      setActiveTab('KILLER');
    } else if (activeTab === 'KILLER' && !canAccessKillerChat) {
      setActiveTab('PUBLIC');
    }
  }, [phase, canAccessKillerChat, activeTab]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [publicMessages.length, killerMessages.length, spectatorMessages.length, events.length, activeTab]);

  const allowedPublicPhases: GamePhase[] = [
    'WAITING_LOBBY',
    'PLAYER_READY_CHECK',
    'MORNING_ANNOUNCEMENT',
    'DAYTIME_DISCUSSION',
    'VOTING',
    'TIE_RESOLUTION',
    'GAME_FINISHED',
  ];

  const canSendInCurrentTab =
    activeTab === 'KILLER'
      ? canAccessKillerChat
      : activeTab === 'SPECTATOR'
      ? canAccessSpectatorChat
      : activeTab === 'PUBLIC'
      ? isAlive && !isSpectator && allowedPublicPhases.includes(phase)
      : false;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || !canSendInCurrentTab || activeTab === 'CHRONICLE') return;
    sendChatMessage(activeTab as ChatChannel, draft.trim());
    setDraft('');
  };

  const displayedMessages =
    activeTab === 'KILLER'
      ? killerMessages
      : activeTab === 'SPECTATOR'
      ? spectatorMessages
      : publicMessages;

  return (
    <aside className="bg-[#12141C] border border-[#262936] rounded-xl flex flex-col h-[580px] overflow-hidden">
      {/* Interactive Filter Tabs (Functional Buttons) */}
      <div className="p-2 border-b border-[#222530] bg-[#0E1017] flex items-center gap-1 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('PUBLIC')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'PUBLIC'
              ? 'bg-[#1F2330] text-[#ECE8DF]'
              : 'text-[#9A968C] hover:text-[#ECE8DF]'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#C8A45D]" />
          <span>Public Chat</span>
        </button>

        {canAccessKillerChat && (
          <button
            type="button"
            onClick={() => setActiveTab('KILLER')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'KILLER'
                ? 'bg-[#3A1920] text-[#F7C6C7]'
                : 'text-[#E5989B] hover:text-[#F7C6C7]'
            }`}
          >
            <Sword className="w-3.5 h-3.5" />
            <span>Killer Covenant</span>
          </button>
        )}

        {canAccessSpectatorChat && (
          <button
            type="button"
            onClick={() => setActiveTab('SPECTATOR')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'SPECTATOR'
                ? 'bg-[#1F2330] text-[#ECE8DF]'
                : 'text-[#9A968C] hover:text-[#ECE8DF]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Spectators</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('CHRONICLE')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'CHRONICLE'
              ? 'bg-[#1F2330] text-[#ECE8DF]'
              : 'text-[#9A968C] hover:text-[#ECE8DF]'
          }`}
        >
          <ScrollText className="w-3.5 h-3.5 text-[#C8A45D]" />
          <span>Chronicle</span>
        </button>
      </div>

      {/* Channel Header Info */}
      <div className="px-4 py-2.5 border-b border-[#1E212B] text-xs text-[#9A968C] flex items-center justify-between">
        <span>
          {activeTab === 'KILLER'
            ? 'Secret Killer Channel · Hidden from Villagers & Healer'
            : activeTab === 'SPECTATOR'
            ? 'Spectator Gallery · Invisible to Living Players'
            : activeTab === 'CHRONICLE'
            ? 'God Lifecycle Event Log'
            : 'Village Square Public Deliberation'}
        </span>
      </div>

      {/* Messages / Event Feed */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
        {activeTab === 'CHRONICLE' ? (
          events.length === 0 ? (
            <p className="text-xs text-[#6E6C66] text-center py-8">
              No chronicle events recorded yet.
            </p>
          ) : (
            events.map((ev) => (
              <div
                key={ev.id}
                className="text-xs border-b border-[#1C1F29] pb-2.5 last:border-none"
              >
                <div className="flex items-center gap-1.5 text-[#9A968C]">
                  <span className="text-[#C8A45D] font-medium">{ev.eventType}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Cycle {ev.roundNumber}</span>
                </div>
                <p className="text-[#ECE8DF] mt-1 leading-relaxed">{ev.publicText}</p>
              </div>
            ))
          )
        ) : displayedMessages.length === 0 ? (
          <p className="text-xs text-[#6E6C66] text-center py-8">
            {activeTab === 'KILLER'
              ? 'Coordinate quietly with your fellow Killers here.'
              : activeTab === 'SPECTATOR'
              ? 'Spectator messages appear here.'
              : 'No messages in the village square yet.'}
          </p>
        ) : (
          displayedMessages.map((msg) => {
            const isGod = msg.channel === 'GOD' || msg.senderUid === 'GOD';
            const isMine = msg.senderUid === user.uid;

            if (isGod) {
              return (
                <div
                  key={msg.id}
                  className="bg-[#181A24] border border-[#2E3244] rounded-lg p-3 text-xs"
                >
                  <div className="text-[#C8A45D] font-semibold mb-0.5">God (Moderator)</div>
                  <p className="text-[#ECE8DF] leading-relaxed">{msg.content}</p>
                </div>
              );
            }

            return (
              <div key={msg.id} className="space-y-1">
                <div className="flex items-center gap-1.5 text-[11px] text-[#9A968C]">
                  <span
                    className={`font-semibold ${
                      msg.channel === 'KILLER'
                        ? 'text-[#E5989B]'
                        : isMine
                        ? 'text-[#C8A45D]'
                        : 'text-[#ECE8DF]'
                    }`}
                  >
                    {msg.senderName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <div
                  className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                    msg.channel === 'KILLER'
                      ? 'bg-[#291419] text-[#F7C6C7] border border-[#4A222B]'
                      : isMine
                      ? 'bg-[#1D202C] text-[#ECE8DF] border border-[#32374A]'
                      : 'bg-[#161822] text-[#ECE8DF] border border-[#222532]'
                  }`}
                >
                  {msg.content}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      {activeTab !== 'CHRONICLE' && (
        <form onSubmit={handleSubmit} className="p-3 border-t border-[#222530] bg-[#0E1017]">
          {canSendInCurrentTab ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={
                  activeTab === 'KILLER'
                    ? 'Whisper to fellow Killers...'
                    : activeTab === 'SPECTATOR'
                    ? 'Message fellow spectators...'
                    : 'Address the village...'
                }
                maxLength={350}
                className="flex-1 bg-[#141722] border border-[#2A2E3F] rounded-lg px-3 py-2 text-xs text-[#ECE8DF] placeholder-[#6E6C66] focus:outline-none focus:border-[#C8A45D]"
              />
              <button
                type="submit"
                className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#C8A45D] text-[#0B0C10] hover:bg-[#D6B570] flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </div>
          ) : (
            <div className="text-xs text-[#9A968C] flex items-center gap-1.5 py-1">
              <Lock className="w-3.5 h-3.5 text-[#C8A45D]" />
              <span>
                {!isAlive || isSpectator
                  ? 'Eliminated players cannot speak in Public Chat. Switch to Spectators tab.'
                  : 'Public chat is locked while the village sleeps at night.'}
              </span>
            </div>
          )}
        </form>
      )}
    </aside>
  );
};
