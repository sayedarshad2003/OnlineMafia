import React from 'react';
import { Trophy, RefreshCw, ScrollText } from 'lucide-react';
import { useGameStore } from '../store/useGameStore.ts';

export const ChroniclesView: React.FC = () => {
  const { history, isLoadingRooms, fetchLobbyData } = useGameStore();

  return (
    <div className="space-y-6">
      <div className="bg-[#12141C] border border-[#262936] rounded-xl p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs text-[#C8A45D] font-semibold">
            Village Hall of Records
          </div>
          <h2 className="text-2xl font-display font-semibold text-[#F4E7C5] mt-0.5">
            Completed Match Chronicles
          </h2>
          <p className="text-xs sm:text-sm text-[#9A968C] mt-1">
            Persistent match history stored in Cloud SQL across all completed village covenants.
          </p>
        </div>

        <button
          type="button"
          onClick={fetchLobbyData}
          className="px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRooms ? 'animate-spin' : ''}`} />
          <span>Refresh Records</span>
        </button>
      </div>

      {history.length === 0 ? (
        <div className="bg-[#12141C] border border-[#262936] rounded-xl py-16 px-4 text-center space-y-2">
          <ScrollText className="w-8 h-8 text-[#C8A45D] mx-auto opacity-80" />
          <div className="text-sm font-semibold text-[#ECE8DF]">
            No completed match chronicles yet
          </div>
          <p className="text-xs text-[#9A968C] max-w-md mx-auto">
            Complete a match in any Village Chamber to inscribe its verdict and round count into the
            permanent Hall of Records.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {history.map((item) => (
            <div
              key={item.id}
              className="bg-[#12141C] border border-[#262936] rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#9A968C]">
                  <span className="font-semibold text-[#ECE8DF]">{item.roomName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[#C8A45D]">
                    Room {item.roomCode}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {item.totalRounds} Rounds
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {item.playerCount} Players
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    {new Date(item.finishedAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-sm text-[#ECE8DF]">{item.summaryText}</p>
              </div>

              <div className="flex items-center gap-2 text-xs font-semibold shrink-0">
                <Trophy className="w-4 h-4 text-[#C8A45D]" />
                <span
                  className={
                    item.winnerTeam === 'GOOD' ? 'text-[#8CE0B0]' : 'text-[#E5989B]'
                  }
                >
                  {item.winnerTeam === 'GOOD' ? 'Good Team Victory' : 'Killer Team Victory'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
