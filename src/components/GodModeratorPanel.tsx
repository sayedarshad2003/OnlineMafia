import React, { useState } from 'react';
import { Volume2, VolumeX, Speech, Moon, Sun, Shield, Skull, Gavel, Trophy } from 'lucide-react';
import { useGameStore } from '../store/useGameStore.ts';
import type { GamePhase } from '../types/game.ts';

const GOD_PORTRAIT_URL = '/src/assets/images/god_moderator_portrait_1794477973858.jpg';

const PHASE_LABELS: Record<GamePhase, string> = {
  WAITING_LOBBY: '01 · Waiting Lobby',
  PLAYER_READY_CHECK: '02 · Player Ready Check',
  GAME_START: '03 · Game Start',
  SECRET_ROLE_ASSIGNMENT: '04 · Secret Role Assignment',
  NIGHT_ANNOUNCEMENT: '05 · Night Announcement',
  KILLER_TURN: '06 · Killer Turn',
  HEALER_TURN: '07 · Healer Turn',
  DETECTIVE_TURN: '08 · Detective Turn',
  NIGHT_ACTION_RESOLUTION: '09 · Night Action Resolution',
  MORNING_ANNOUNCEMENT: '10 · Morning Announcement',
  DAYTIME_DISCUSSION: '11 · Daytime Discussion',
  VOTING: '12 · Village Voting',
  TIE_RESOLUTION: '13 · Tie Resolution',
  ELIMINATION: '14 · Elimination Judgment',
  WINNER_DETECTION: '15 · Winner Detection',
  GAME_FINISHED: '16 · Game Finished',
};

export const GodModeratorPanel: React.FC = () => {
  const {
    roomState,
    timerRemaining,
    timerTotal,
    soundEnabled,
    voiceNarrationEnabled,
    toggleSound,
    toggleVoiceNarration,
  } = useGameStore();
  const [imgError, setImgError] = useState(false);

  if (!roomState) return null;

  const { phase, roundNumber, god } = roomState;
  const isNight =
    phase === 'NIGHT_ANNOUNCEMENT' ||
    phase === 'KILLER_TURN' ||
    phase === 'HEALER_TURN' ||
    phase === 'DETECTIVE_TURN' ||
    phase === 'NIGHT_ACTION_RESOLUTION';

  const progressPct =
    timerTotal > 0 ? Math.min(100, Math.max(0, (timerRemaining / timerTotal) * 100)) : 0;

  return (
    <section
      className={`relative rounded-xl border transition-colors duration-200 p-5 overflow-hidden ${
        isNight
          ? 'bg-[#0E1018] border-[#292E42]'
          : phase === 'GAME_FINISHED'
          ? 'bg-[#171510] border-[#614E28]'
          : 'bg-[#14161F] border-[#2A2D3C]'
      }`}
    >
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
        {/* God Portrait & Identity */}
        <div className="flex items-start sm:items-center gap-4">
          <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-lg overflow-hidden border border-[#C8A45D]/40 bg-[#1B1E2A] shrink-0">
            {!imgError ? (
              <img
                src={GOD_PORTRAIT_URL}
                alt="God — Computer Moderator"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#25293A] to-[#12141D] text-[#C8A45D]">
                <Shield className="w-8 h-8" />
                <span className="text-[10px] mt-1 font-medium">ARBITER</span>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#9A968C]">
              <span className="font-semibold text-[#C8A45D]">God (Computer Moderator)</span>
              <span aria-hidden="true">·</span>
              <span>{PHASE_LABELS[phase] || phase}</span>
              {roundNumber > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">Cycle {roundNumber}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-[#ECE8DF]">
                {isNight ? (
                  <>
                    <Moon className="w-3.5 h-3.5 text-[#8DA2FB]" />
                    <span>Nightfall</span>
                  </>
                ) : phase === 'VOTING' || phase === 'ELIMINATION' ? (
                  <>
                    <Gavel className="w-3.5 h-3.5 text-[#D96B6B]" />
                    <span>Tribunal</span>
                  </>
                ) : phase === 'GAME_FINISHED' ? (
                  <>
                    <Trophy className="w-3.5 h-3.5 text-[#C8A45D]" />
                    <span>Decree Finalized</span>
                  </>
                ) : (
                  <>
                    <Sun className="w-3.5 h-3.5 text-[#C8A45D]" />
                    <span>Daylight</span>
                  </>
                )}
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-display font-semibold text-[#F4E7C5] tracking-wide">
              “{god.dialogue}”
            </h2>

            <p className="text-sm text-[#B5B0A4] max-w-2xl leading-relaxed">{god.subtext}</p>
          </div>
        </div>

        {/* Countdown Timer & Audio Controls */}
        <div className="flex sm:flex-col items-center sm:items-end justify-between w-full md:w-auto gap-3 shrink-0">
          {timerTotal > 0 ? (
            <div className="text-left sm:text-right">
              <div className="text-xs text-[#9A968C]">Phase Timer</div>
              <div className="text-2xl sm:text-3xl font-mono-tabular font-semibold text-[#C8A45D]">
                00:{String(timerRemaining).padStart(2, '0')}
              </div>
            </div>
          ) : (
            <div className="text-left sm:text-right">
              <div className="text-xs text-[#9A968C]">Moderator State</div>
              <div className="text-sm font-medium text-[#ECE8DF]">Awaiting Host / Players</div>
            </div>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              title="Toggle game sound effects"
            >
              {soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5 text-[#C8A45D]" />
              ) : (
                <VolumeX className="w-3.5 h-3.5 text-[#9A968C]" />
              )}
              <span>{soundEnabled ? 'SFX On' : 'SFX Muted'}</span>
            </button>

            <button
              type="button"
              onClick={toggleVoiceNarration}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                voiceNarrationEnabled
                  ? 'bg-[#C8A45D] text-[#0B0C10]'
                  : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B]'
              }`}
              title="Toggle God text-to-speech voice narration"
            >
              <Speech className="w-3.5 h-3.5" />
              <span>{voiceNarrationEnabled ? 'God Voice On' : 'God Voice Off'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Subtle Phase Countdown Bar */}
      {timerTotal > 0 && (
        <div className="mt-4 w-full h-1 bg-[#1E2230] rounded-full overflow-hidden">
          <div
            className="h-full bg-[#C8A45D] transition-all duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}
    </section>
  );
};
