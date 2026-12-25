import React, { useState } from 'react';
import {
  Eye,
  EyeOff,
  Sword,
  HeartPulse,
  Flame,
  Gavel,
  Users,
  UserPlus,
  Trash2,
  Play,
  RotateCcw,
  Check,
  Crown,
  Skull,
  Copy,
  Settings,
  Search,
  Shield,
} from 'lucide-react';
import { useGameStore } from '../store/useGameStore.ts';
import type { RoleType } from '../types/game.ts';

const ROLE_CARD_IMAGES: Record<RoleType, string> = {
  KILLER: '/src/assets/images/role_killer_card_1794477974052.jpg',
  HEALER: '/src/assets/images/role_healer_card_1794477974851.jpg',
  DETECTIVE: '/src/assets/images/role_detective_card.jpg',
  VILLAGER: '/src/assets/images/role_villager_card_1794477975774.jpg',
};

const ROLE_DESCRIPTIONS: Record<
  RoleType,
  { title: string; allegiance: string; ability: string }
> = {
  KILLER: {
    title: 'Shadow Killer',
    allegiance: 'Killer Covenant',
    ability:
      'Awaken each night with your fellow Killers to privately coordinate and eliminate one villager. Blend in during daytime discussions.',
  },
  HEALER: {
    title: 'Village Healer',
    allegiance: 'Good Team',
    ability:
      'Awaken after the Killers each night to protect one living player from death. You cannot protect yourself, but may protect the same player on consecutive nights.',
  },
  DETECTIVE: {
    title: 'Imperial Detective',
    allegiance: 'Good Team',
    ability:
      'Awaken after the Healer each night to investigate one living villager. God privately reveals if the suspect belongs to the Killer team (KILLER or NOT_KILLER). Results are strictly confidential.',
  },
  VILLAGER: {
    title: 'Vigilant Villager',
    allegiance: 'Good Team',
    ability:
      'Deliberate during the day, scrutinize testimonies, and cast your ballot to unmask and eliminate all Killers.',
  },
};

export const VillageTable: React.FC = () => {
  const {
    user,
    roomState,
    privateState,
    latestInvestigationResult,
    toggleReady,
    addBots,
    clearBots,
    updateSettings,
    startGame,
    submitNightAction,
    investigatePlayer,
    submitDayVote,
    rematch,
  } = useGameStore();

  const [roleCardVisible, setRoleCardVisible] = useState(true);
  const [roleImgFailed, setRoleImgFailed] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showSettingsPanel, setShowSettingsPanel] = useState(false);

  if (!roomState || !user) return null;

  const { phase, players, settings, voteTallies, eliminatedPlayerUid, winnerTeam } = roomState;
  const myPlayer = players.find((p) => p.userUid === user.uid);
  const isHost = roomState.hostUid === user.uid;
  const isAlive = myPlayer?.isAlive ?? false;
  const isSpectator = myPlayer?.isSpectator || !isAlive;
  const myRole = privateState?.myRole || null;

  const canActAsKiller = phase === 'KILLER_TURN' && myRole === 'KILLER' && isAlive && !isSpectator;
  const canActAsHealer = phase === 'HEALER_TURN' && myRole === 'HEALER' && isAlive && !isSpectator;
  const canActAsDetective = phase === 'DETECTIVE_TURN' && myRole === 'DETECTIVE' && isAlive && !isSpectator;
  const canVoteByDay = phase === 'VOTING' && isAlive && !isSpectator;

  const handleCopyCode = () => {
    navigator.clipboard.writeText(roomState.roomCode).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Room Header Strip & Host Controls */}
      <div className="bg-[#12141C] border border-[#262936] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#9A968C]">
            <span className="font-semibold text-[#ECE8DF]">{roomState.name}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular text-[#C8A45D]">
              Room Code: {roomState.roomCode}
            </span>
            <button
              type="button"
              onClick={handleCopyCode}
              className="text-xs text-[#9A968C] hover:text-[#ECE8DF] inline-flex items-center gap-1 transition-colors"
            >
              <Copy className="w-3 h-3" />
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">
              {players.filter((p) => !p.isSpectator || phase !== 'WAITING_LOBBY').length} /{' '}
              {settings.maxPlayers} Seated
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {settings.killerCount} Killer{settings.killerCount > 1 ? 's' : ''} / 1 Healer / 1 Detective
            </span>
          </div>
          <p className="text-xs text-[#9A968C]">
            {isSpectator && phase !== 'WAITING_LOBBY'
              ? 'Spectator Mode Active · Your microphone, camera, public chat, and voting are disabled while you watch.'
              : 'Authoritative server rules active · All secret roles and night actions are validated server-side.'}
          </p>
        </div>

        {/* Lobby & Match Action Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {phase === 'WAITING_LOBBY' && (
            <>
              <button
                type="button"
                onClick={toggleReady}
                className={`px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  myPlayer?.isReady
                    ? 'bg-[#203329] text-[#8CE0B0] border border-[#2E4D3D]'
                    : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B]'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
                <span>{myPlayer?.isReady ? 'Ready Confirmed' : 'Mark Ready'}</span>
              </button>

              {isHost && (
                <>
                  <button
                    type="button"
                    onClick={() => addBots(Math.max(1, 6 - players.length))}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-[#C8A45D]" />
                    <span>Fill Village Bots</span>
                  </button>

                  {players.some((p) => p.isBot) && (
                    <button
                      type="button"
                      onClick={clearBots}
                      className="px-3 py-2 rounded-lg text-xs font-medium bg-[#1D202B] text-[#9A968C] hover:text-[#ECE8DF] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear Bots</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setShowSettingsPanel((prev) => !prev)}
                    className="px-3 py-2 rounded-lg text-xs font-medium bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#C8A45D]" />
                    <span>Room Settings</span>
                  </button>

                  <button
                    type="button"
                    onClick={startGame}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#C8A45D] text-[#0B0C10] hover:bg-[#D6B570] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Start Game</span>
                  </button>
                </>
              )}
            </>
          )}

          {phase === 'GAME_FINISHED' && isHost && (
            <button
              type="button"
              onClick={rematch}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#C8A45D] text-[#0B0C10] hover:bg-[#D6B570] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Play Again (Rematch)</span>
            </button>
          )}
        </div>
      </div>

      {/* Host Configurable Settings Drawer (Waiting Lobby) */}
      {phase === 'WAITING_LOBBY' && isHost && showSettingsPanel && (
        <div className="bg-[#12141C] border border-[#262936] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div>
            <label className="block text-xs text-[#9A968C] mb-1">Max Players</label>
            <select
              value={settings.maxPlayers}
              onChange={(e) => updateSettings({ maxPlayers: Number(e.target.value) })}
              className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF]"
            >
              {[4, 6, 8, 10, 12].map((n) => (
                <option key={n} value={n}>
                  {n} Players
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#9A968C] mb-1">Killer Count</label>
            <select
              value={settings.killerCount}
              onChange={(e) => updateSettings({ killerCount: Number(e.target.value) })}
              className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF]"
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n} Killer{n > 1 ? 's' : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#9A968C] mb-1">Day Discussion Timer</label>
            <select
              value={settings.discussionSeconds}
              onChange={(e) => updateSettings({ discussionSeconds: Number(e.target.value) })}
              className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF]"
            >
              {[25, 45, 60, 90].map((s) => (
                <option key={s} value={s}>
                  {s} Seconds
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#9A968C] mb-1">Night Turn Timer</label>
            <select
              value={settings.nightActionSeconds}
              onChange={(e) => updateSettings({ nightActionSeconds: Number(e.target.value) })}
              className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF]"
            >
              {[15, 25, 35, 45].map((s) => (
                <option key={s} value={s}>
                  {s} Seconds
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-[#9A968C] mb-1">WebRTC Video Chat</label>
            <button
              type="button"
              onClick={() => updateSettings({ videoChatEnabled: !settings.videoChatEnabled })}
              className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-left text-[#ECE8DF]"
            >
              {settings.videoChatEnabled ? 'Enabled in Room' : 'Disabled in Room'}
            </button>
          </div>
        </div>
      )}

      {/* Secret Role Parchment & Active Phase Action Banner */}
      {myRole && (
        <div className="bg-[#12141C] border border-[#2A2D3C] rounded-xl p-4 flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg overflow-hidden border border-[#C8A45D]/40 bg-[#0B0C10] shrink-0 flex items-center justify-center">
              {roleCardVisible && !roleImgFailed ? (
                <img
                  src={ROLE_CARD_IMAGES[myRole]}
                  alt={ROLE_DESCRIPTIONS[myRole].title}
                  referrerPolicy="no-referrer"
                  onError={() => setRoleImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="text-center p-2 text-[#C8A45D]">
                  {myRole === 'KILLER' && roleCardVisible ? (
                    <Sword className="w-6 h-6 mx-auto text-[#D96B6B]" />
                  ) : myRole === 'HEALER' && roleCardVisible ? (
                    <HeartPulse className="w-6 h-6 mx-auto text-[#7CC992]" />
                  ) : myRole === 'DETECTIVE' && roleCardVisible ? (
                    <Search className="w-6 h-6 mx-auto text-[#64B5F6]" />
                  ) : (
                    <Flame className="w-6 h-6 mx-auto text-[#C8A45D]" />
                  )}
                </div>
              )}
            </div>

            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#9A968C]">
                <span>Your Secret Role</span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-[#C8A45D]">
                  {roleCardVisible ? ROLE_DESCRIPTIONS[myRole].title : 'Hidden Parchment'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {roleCardVisible ? ROLE_DESCRIPTIONS[myRole].allegiance : 'Allegiance Concealed'}
                </span>
              </div>

              <p className="text-xs sm:text-sm text-[#ECE8DF] max-w-2xl">
                {roleCardVisible
                  ? ROLE_DESCRIPTIONS[myRole].ability
                  : 'Click "Reveal Secret Role" to inspect your character assignment.'}
              </p>

              {/* Fellow Killers Coordination Readout (Strictly visible to Killers only) */}
              {roleCardVisible &&
                myRole === 'KILLER' &&
                privateState &&
                privateState.fellowKillers.length > 0 && (
                  <div className="text-xs text-[#E5989B] pt-1">
                    <span>Killer Team Roster: </span>
                    {privateState.fellowKillers.map((fk, i) => {
                      const targetPlayer = players.find(
                        (pl) => pl.userUid === fk.selectedVictimUid
                      );
                      return (
                        <React.Fragment key={fk.userUid}>
                          {i > 0 && <span aria-hidden="true"> · </span>}
                          <span>
                            {fk.displayName} ({fk.isAlive ? 'Living' : 'Eliminated'}
                            {targetPlayer ? ` → Targeting ${targetPlayer.displayName}` : ''})
                          </span>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setRoleCardVisible((v) => !v)}
            className="px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            {roleCardVisible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>{roleCardVisible ? 'Hide Secret Role' : 'Reveal Secret Role'}</span>
          </button>
        </div>
      )}

      {/* Detective Live Investigation Chamber & Confidential Result */}
      {myRole === 'DETECTIVE' && (phase === 'DETECTIVE_TURN' || latestInvestigationResult) && (
        <div className="bg-[#0B132B] border border-[#3B82F6]/50 rounded-xl p-5 space-y-3 shadow-lg shadow-blue-950/20">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#60A5FA]">
              <Search className="w-4 h-4 text-[#60A5FA]" />
              <span>Imperial Investigation Chamber · Private to Detective</span>
            </div>
            <span className="text-[11px] font-mono-tabular bg-[#1E293B] text-[#93C5FD] px-2 py-0.5 rounded border border-[#3B82F6]/30">
              Confidential
            </span>
          </div>

          {latestInvestigationResult ? (
            <div
              className={`p-4 rounded-lg border transition-all duration-300 ${
                latestInvestigationResult.result === 'KILLER'
                  ? 'bg-[#2A1215] border-[#E11D48] text-[#FFE4E6]'
                  : 'bg-[#062419] border-[#059669] text-[#ECFDF5]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                {latestInvestigationResult.result === 'KILLER' ? (
                  <>
                    <Sword className="w-4 h-4 text-[#F43F5E]" />
                    <span className="text-[#FDA4AF]">ALERT: SUSPECT IS A KILLER</span>
                  </>
                ) : (
                  <>
                    <Shield className="w-4 h-4 text-[#34D399]" />
                    <span className="text-[#6EE7B7]">CLEARED: NOT A KILLER</span>
                  </>
                )}
              </div>
              <p className="text-sm font-medium mt-1">
                Target:{' '}
                <span className="font-semibold text-white">
                  {latestInvestigationResult.targetName}
                </span>{' '}
                —{' '}
                {latestInvestigationResult.result === 'KILLER'
                  ? 'Your investigation suggests this player belongs to the Killer team.'
                  : 'Your investigation suggests this player does NOT belong to the Killer team.'}
              </p>
              <p className="text-[11px] text-[#94A3B8] mt-1.5">
                Exact character role remains concealed. Only allegiance is disclosed. This finding is
                strictly private and never broadcast to the room.
              </p>
            </div>
          ) : (
            <div className="space-y-1 text-xs text-[#94A3B8]">
              <p className="text-sm font-medium text-[#ECE8DF]">
                {privateState?.myNightInvestigationTargetUid
                  ? 'Investigation recorded by God. Awaiting private scroll...'
                  : 'Select any living villager below to conduct your night investigation.'}
              </p>
              <p>
                Self-investigation is forbidden. Dead villagers cannot be investigated.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Detective Investigation Archive Dossier (Past nights) */}
      {myRole === 'DETECTIVE' &&
        privateState?.myInvestigationHistory &&
        privateState.myInvestigationHistory.length > 0 && (
          <div className="bg-[#101422] border border-[#1E293B] rounded-xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs text-[#94A3B8]">
              <span className="font-semibold text-[#93C5FD]">
                Detective Dossier · Past Investigations ({privateState.myInvestigationHistory.length})
              </span>
              <span className="text-[10px] text-[#64748B]">Confidential Server Record</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {privateState.myInvestigationHistory.map((item, idx) => (
                <div
                  key={`${item.targetUid}_${idx}`}
                  className="bg-[#0B0F1C] border border-[#242D45] rounded-lg p-2.5 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px] text-[#64748B]">
                    <span>Night {item.roundNumber}</span>
                    <span
                      className={`font-semibold ${
                        item.result === 'KILLER' ? 'text-[#F43F5E]' : 'text-[#34D399]'
                      }`}
                    >
                      {item.result}
                    </span>
                  </div>
                  <div className="font-semibold text-[#E2E8F0] truncate">{item.targetName}</div>
                </div>
              ))}
            </div>
          </div>
        )}

      {/* Victory Banner when Game Finished */}
      {phase === 'GAME_FINISHED' && winnerTeam && (
        <div className="bg-[#181611] border border-[#C8A45D] rounded-xl p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs text-[#C8A45D] font-semibold">
              Match Complete · Final Verdict
            </div>
            <h3 className="text-xl font-display font-semibold text-[#F4E7C5]">
              {winnerTeam === 'GOOD'
                ? 'Victory for the Good Team (Villagers & Healer)'
                : 'Victory for the Killer Team'}
            </h3>
            <p className="text-xs text-[#B5B0A4]">
              All character roles have now been unsealed across the village roster below.
            </p>
          </div>
          {isHost && (
            <button
              type="button"
              onClick={rematch}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#C8A45D] text-[#0B0C10] hover:bg-[#D6B570] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Start Rematch</span>
            </button>
          )}
        </div>
      )}

      {/* Village Seated Players Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {players.map((player) => {
          const isMe = player.userUid === user.uid;
          const isNightSelected = privateState?.myNightTargetUid === player.userUid;
          const isDayVoteSelected = privateState?.myDayVoteTargetUid === player.userUid;
          const isInvestigationSelected =
            privateState?.myNightInvestigationTargetUid === player.userUid ||
            latestInvestigationResult?.targetUid === player.userUid;
          const fellowKillerTargetingCount =
            myRole === 'KILLER' && privateState
              ? privateState.fellowKillers.filter(
                  (fk) => fk.selectedVictimUid === player.userUid
                ).length
              : 0;
          const revealedVoteCount =
            voteTallies && typeof voteTallies[player.userUid] === 'number'
              ? voteTallies[player.userUid]
              : null;
          const wasJustEliminated = eliminatedPlayerUid === player.userUid;

          return (
            <div
              key={player.userUid}
              className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                !player.isAlive
                  ? 'bg-[#0E0F14] border-[#1F212B] opacity-75'
                  : wasJustEliminated
                  ? 'bg-[#211316] border-[#6E2D36]'
                  : isInvestigationSelected
                  ? 'bg-[#0F172A] border-[#3B82F6]'
                  : isNightSelected || isDayVoteSelected
                  ? 'bg-[#191B26] border-[#C8A45D]'
                  : 'bg-[#12141C] border-[#262936]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-lg flex items-center justify-center font-display font-semibold text-sm shrink-0 border ${
                      !player.isAlive
                        ? 'bg-[#171820] border-[#292C3A] text-[#6E6C66]'
                        : 'bg-[#1B1E2B] border-[#34384B] text-[#C8A45D]'
                    }`}
                  >
                    {!player.isAlive ? (
                      <Skull className="w-5 h-5 text-[#9A968C]" />
                    ) : (
                      player.displayName.charAt(0).toUpperCase()
                    )}
                  </div>

                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#ECE8DF] truncate">
                        {player.displayName}
                      </span>
                      {isMe && <span className="text-xs text-[#C8A45D] shrink-0">(You)</span>}
                      {player.isHost && (
                        <span title="Room Host" className="shrink-0">
                          <Crown className="w-3.5 h-3.5 text-[#C8A45D]" />
                        </span>
                      )}
                    </div>

                    {/* Zero-Pill Metadata line */}
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#9A968C] mt-0.5">
                      <span>{player.isAlive ? 'Living' : 'Eliminated · Spectator'}</span>
                      {phase === 'WAITING_LOBBY' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              player.isReady ? 'text-[#8CE0B0]' : 'text-[#9A968C]'
                            }
                          >
                            {player.isReady ? 'Ready' : 'Not Ready'}
                          </span>
                        </>
                      )}
                      {phase === 'VOTING' && player.isAlive && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              player.hasVotedThisRound ? 'text-[#C8A45D]' : 'text-[#9A968C]'
                            }
                          >
                            {player.hasVotedThisRound ? 'Ballot Cast' : 'Deliberating'}
                          </span>
                        </>
                      )}
                      {player.revealedRole && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-[#F4E7C5]">
                            Role: {player.revealedRole}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Revealed Vote Count (Hidden until voting ends) */}
                {revealedVoteCount !== null && (
                  <div className="text-right shrink-0">
                    <span className="text-xs text-[#9A968C] block">Votes</span>
                    <span className="text-sm font-mono-tabular font-semibold text-[#C8A45D]">
                      {revealedVoteCount}
                    </span>
                  </div>
                )}
              </div>

              {/* Action Controls for Night Killer Turn, Night Healer Turn, and Daytime Voting */}
              <div className="pt-1 flex items-center justify-between gap-2">
                {canActAsKiller && player.isAlive && !player.isSpectator && (
                  <button
                    type="button"
                    onClick={() => submitNightAction(player.userUid)}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      isNightSelected
                        ? 'bg-[#9E2A3A] text-white'
                        : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#2E1D24]'
                    }`}
                  >
                    <Sword className="w-3.5 h-3.5" />
                    <span>
                      {isNightSelected ? 'Selected Victim' : 'Select as Night Victim'}
                      {fellowKillerTargetingCount > 0
                        ? ` (${fellowKillerTargetingCount} Killer Vote)`
                        : ''}
                    </span>
                  </button>
                )}

                {canActAsHealer && player.isAlive && !player.isSpectator && (
                  <button
                    type="button"
                    disabled={isMe}
                    onClick={() => submitNightAction(player.userUid)}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      isMe
                        ? 'bg-[#171922] text-[#6E6C66] cursor-not-allowed'
                        : isNightSelected
                        ? 'bg-[#255941] text-white'
                        : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#1E332B]'
                    }`}
                  >
                    <HeartPulse className="w-3.5 h-3.5" />
                    <span>
                      {isMe
                        ? 'Cannot Protect Yourself'
                        : isNightSelected
                        ? 'Protecting Tonight'
                        : 'Protect This Villager'}
                    </span>
                  </button>
                )}

                {canActAsDetective && player.isAlive && !player.isSpectator && (
                  <button
                    type="button"
                    disabled={isMe || Boolean(privateState?.myNightInvestigationTargetUid)}
                    onClick={() => investigatePlayer(player.userUid)}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      isMe
                        ? 'bg-[#171922] text-[#6E6C66] cursor-not-allowed'
                        : isInvestigationSelected
                        ? 'bg-[#1E3A8A] text-[#93C5FD] border border-[#3B82F6]'
                        : Boolean(privateState?.myNightInvestigationTargetUid)
                        ? 'bg-[#171922] text-[#6E6C66] cursor-not-allowed'
                        : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#1E293B] border border-[#2D3748]'
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>
                      {isMe
                        ? 'Cannot Investigate Yourself'
                        : isInvestigationSelected
                        ? 'Suspect Under Investigation'
                        : Boolean(privateState?.myNightInvestigationTargetUid)
                        ? 'Investigation Concluded'
                        : 'Investigate This Villager'}
                    </span>
                  </button>
                )}

                {canVoteByDay && player.isAlive && !player.isSpectator && (
                  <button
                    type="button"
                    disabled={isMe}
                    onClick={() => submitDayVote(player.userUid)}
                    className={`w-full py-2 px-3 rounded-lg text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      isMe
                        ? 'bg-[#171922] text-[#6E6C66] cursor-not-allowed'
                        : isDayVoteSelected
                        ? 'bg-[#C8A45D] text-[#0B0C10] font-semibold'
                        : 'bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B]'
                    }`}
                  >
                    <Gavel className="w-3.5 h-3.5" />
                    <span>
                      {isMe
                        ? 'Cannot Vote for Yourself'
                        : isDayVoteSelected
                        ? 'Ballot Cast Against Player'
                        : 'Vote to Eliminate'}
                    </span>
                  </button>
                )}

                {!canActAsKiller && !canActAsHealer && !canActAsDetective && !canVoteByDay && (
                  <div className="text-xs text-[#6E6C66] flex items-center justify-between w-full">
                    <span>Seat #{player.seatIndex + 1}</span>
                    <span>
                      {player.isBot ? 'Automated Villager' : player.isConnected ? 'Online' : 'Reconnecting'}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
