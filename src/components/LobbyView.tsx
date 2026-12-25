import React, { useState } from 'react';
import { PlusCircle, LogIn, RefreshCw, Lock, Video, Users, ArrowRight } from 'lucide-react';
import { useGameStore } from '../store/useGameStore.ts';

const HERO_BACKDROP_URL = '/src/assets/images/village_backdrop_banner_1794477975847.jpg';

export const LobbyView: React.FC = () => {
  const { user, rooms, isLoadingRooms, fetchLobbyData, createRoom, joinRoom } = useGameStore();

  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  // Create room form state
  const [roomName, setRoomName] = useState('');
  const [roomPassword, setRoomPassword] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(8);
  const [killerCount, setKillerCount] = useState(2);
  const [discussionSeconds, setDiscussionSeconds] = useState(45);
  const [nightActionSeconds, setNightActionSeconds] = useState(25);
  const [votingSeconds, setVotingSeconds] = useState(30);
  const [videoChatEnabled, setVideoChatEnabled] = useState(true);
  const [aiNarrationEnabled, setAiNarrationEnabled] = useState(true);
  const [creating, setCreating] = useState(false);

  // Join by code state
  const [joinCode, setJoinCode] = useState('');
  const [joinPassword, setJoinPassword] = useState('');
  const [joining, setJoining] = useState(false);

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    setCreating(true);
    await createRoom({
      name: roomName.trim() || `${user?.displayName || 'Aldric'}'s Covenant`,
      password: roomPassword.trim() || undefined,
      maxPlayers,
      killerCount,
      discussionSeconds,
      nightActionSeconds,
      votingSeconds,
      videoChatEnabled,
      aiNarrationEnabled,
    });
    setCreating(false);
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim() || joining) return;
    setJoining(true);
    await joinRoom(joinCode.trim().toUpperCase(), joinPassword.trim() || undefined);
    setJoining(false);
  };

  return (
    <div className="space-y-8">
      {/* Hero Banner with Measured Scrim */}
      <section className="relative rounded-2xl overflow-hidden border border-[#282B3A] bg-[#12141C] min-h-[260px] flex items-end">
        {!bannerImgFailed && (
          <img
            src={HERO_BACKDROP_URL}
            alt="Medieval Village Square at Twilight"
            referrerPolicy="no-referrer"
            onError={() => setBannerImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/70 to-black/30" />

        <div className="relative z-10 p-6 sm:p-8 w-full flex flex-col lg:flex-row items-start lg:items-end justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#C8A45D]">
              <span>Online Multiplayer Social Deduction</span>
              <span aria-hidden="true">·</span>
              <span>Authoritative God Moderator</span>
              <span aria-hidden="true">·</span>
              <span>Encrypted WebRTC Chambers</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-display font-bold text-[#F4E7C5] tracking-tight">
              Gather Around the Village Table
            </h1>
            <p className="text-sm sm:text-base text-[#D0CBC0] leading-relaxed">
              Create a private room, invite friends by room code or populate seats with automated
              villagers, and survive the night as God orchestrates the Killers, the Healer, and the
              Village Tribunal.
            </p>
          </div>

          {user && (
            <div className="text-xs text-[#B5B0A4] bg-[#12141C]/90 border border-[#2C3040] rounded-xl px-4 py-3 shrink-0">
              <div className="font-semibold text-[#ECE8DF]">{user.displayName}</div>
              <div className="mt-1 font-mono-tabular">
                Matches Played: {user.gamesPlayed} · Victories: {user.gamesWon}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Main 2-Column Split: Create / Join Room vs Active Village Directory */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Column: Create Private Room + Join by Code */}
        <div className="lg:col-span-5 space-y-6">
          {/* Join by Room Code Card */}
          <form
            onSubmit={handleJoinByCode}
            className="bg-[#12141C] border border-[#262936] rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-lg font-display font-semibold text-[#F4E7C5]">
                Join Private Village by Code
              </h2>
              <p className="text-xs text-[#9A968C] mt-0.5">
                Enter a 6-character room code shared by your host.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#9A968C] mb-1">Room Code</label>
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="E.G. K7M9QX"
                  maxLength={8}
                  className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs font-mono-tabular uppercase text-[#ECE8DF] placeholder-[#6E6C66] focus:outline-none focus:border-[#C8A45D]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#9A968C] mb-1">
                  Password (If Protected)
                </label>
                <input
                  type="password"
                  value={joinPassword}
                  onChange={(e) => setJoinPassword(e.target.value)}
                  placeholder="Optional"
                  className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF] placeholder-[#6E6C66] focus:outline-none focus:border-[#C8A45D]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={!joinCode.trim() || joining}
              className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] disabled:opacity-50 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <LogIn className="w-4 h-4 text-[#C8A45D]" />
              <span>{joining ? 'Joining Village...' : 'Join with Room Code'}</span>
            </button>
          </form>

          {/* Create Private Room Card */}
          <form
            onSubmit={handleCreateRoom}
            className="bg-[#12141C] border border-[#262936] rounded-xl p-5 space-y-4"
          >
            <div>
              <h2 className="text-lg font-display font-semibold text-[#F4E7C5]">
                Found a New Village Room
              </h2>
              <p className="text-xs text-[#9A968C] mt-0.5">
                Configure role counts, night/day timers, and WebRTC video preferences.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-[#9A968C] mb-1">Village Room Name</label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={`${user?.displayName || 'Aldric'}'s Covenant`}
                  maxLength={45}
                  className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF] placeholder-[#6E6C66] focus:outline-none focus:border-[#C8A45D]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-[#9A968C] mb-1">Player Limit</label>
                  <select
                    value={maxPlayers}
                    onChange={(e) => setMaxPlayers(Number(e.target.value))}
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
                  <label className="block text-xs text-[#9A968C] mb-1">Killers Assigned</label>
                  <select
                    value={killerCount}
                    onChange={(e) => setKillerCount(Number(e.target.value))}
                    className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF]"
                  >
                    {[1, 2, 3].map((n) => (
                      <option key={n} value={n}>
                        {n} Killer{n > 1 ? 's' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs text-[#9A968C] mb-1">Discussion (s)</label>
                  <select
                    value={discussionSeconds}
                    onChange={(e) => setDiscussionSeconds(Number(e.target.value))}
                    className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-[#ECE8DF]"
                  >
                    {[25, 45, 60, 90].map((s) => (
                      <option key={s} value={s}>
                        {s}s
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#9A968C] mb-1">Night Turn (s)</label>
                  <select
                    value={nightActionSeconds}
                    onChange={(e) => setNightActionSeconds(Number(e.target.value))}
                    className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-[#ECE8DF]"
                  >
                    {[15, 25, 35, 45].map((s) => (
                      <option key={s} value={s}>
                        {s}s
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#9A968C] mb-1">Voting (s)</label>
                  <select
                    value={votingSeconds}
                    onChange={(e) => setVotingSeconds(Number(e.target.value))}
                    className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-2.5 py-2 text-xs font-mono-tabular text-[#ECE8DF]"
                  >
                    {[20, 30, 45, 60].map((s) => (
                      <option key={s} value={s}>
                        {s}s
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs text-[#9A968C] mb-1">
                  Optional Room Password
                </label>
                <input
                  type="password"
                  value={roomPassword}
                  onChange={(e) => setRoomPassword(e.target.value)}
                  placeholder="Leave blank for open code entry"
                  className="w-full bg-[#0B0C10] border border-[#2A2D3C] rounded-lg px-3 py-2 text-xs text-[#ECE8DF] placeholder-[#6E6C66] focus:outline-none focus:border-[#C8A45D]"
                />
              </div>

              <div className="flex items-center justify-between pt-1 text-xs text-[#ECE8DF]">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={videoChatEnabled}
                    onChange={(e) => setVideoChatEnabled(e.target.checked)}
                    className="accent-[#C8A45D]"
                  />
                  <span>Enable WebRTC Video & Voice</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={aiNarrationEnabled}
                    onChange={(e) => setAiNarrationEnabled(e.target.checked)}
                    className="accent-[#C8A45D]"
                  />
                  <span>Dramatic God Narration</span>
                </label>
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full py-2.5 px-4 rounded-lg text-xs font-semibold bg-[#C8A45D] text-[#0B0C10] hover:bg-[#D6B570] disabled:opacity-50 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              <PlusCircle className="w-4 h-4" />
              <span>{creating ? 'Creating Village...' : 'Create Private Room'}</span>
            </button>
          </form>
        </div>

        {/* Right Column: Active Game Rooms Directory */}
        <div className="lg:col-span-7 bg-[#12141C] border border-[#262936] rounded-xl p-5 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#222530] pb-3">
              <div>
                <h2 className="text-lg font-display font-semibold text-[#F4E7C5]">
                  Active Village Chambers
                </h2>
                <p className="text-xs text-[#9A968C] mt-0.5">
                  Join an open lobby or spectate an ongoing trial in real time.
                </p>
              </div>

              <button
                type="button"
                onClick={fetchLobbyData}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1D202B] text-[#ECE8DF] hover:bg-[#282C3B] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingRooms ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
            </div>

            {rooms.length === 0 ? (
              <div className="py-16 text-center space-y-2">
                <Users className="w-8 h-8 text-[#C8A45D] mx-auto opacity-80" />
                <div className="text-sm font-medium text-[#ECE8DF]">
                  No active village rooms yet
                </div>
                <p className="text-xs text-[#9A968C] max-w-sm mx-auto">
                  Use the panel on the left to create a private room. Once inside, you can invite
                  friends by code or click “Fill Village Bots” to play immediately!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {rooms.map((rm) => (
                  <div
                    key={rm.id}
                    className="bg-[#0E1017] border border-[#232634] rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 hover:border-[#3A3F54] transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-[#ECE8DF]">{rm.name}</span>
                        {rm.hasPassword && (
                          <span title="Password Protected">
                            <Lock className="w-3.5 h-3.5 text-[#C8A45D]" />
                          </span>
                        )}
                      </div>

                      {/* Zero-Pill Metadata */}
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#9A968C]">
                        <span className="font-mono-tabular text-[#C8A45D]">
                          Code: {rm.roomCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-tabular">
                          {rm.playerCount} / {rm.maxPlayers} Players
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {rm.status === 'WAITING_LOBBY'
                            ? 'Open Lobby'
                            : rm.status === 'GAME_FINISHED'
                            ? 'Finished'
                            : `In Progress (${rm.status})`}
                        </span>
                        {rm.videoChatEnabled && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="inline-flex items-center gap-1">
                              <Video className="w-3 h-3 text-[#C8A45D]" />
                              <span>WebRTC Video</span>
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (rm.hasPassword) {
                          setJoinCode(rm.roomCode);
                        } else {
                          joinRoom(rm.roomCode);
                        }
                      }}
                      className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#1D202B] text-[#ECE8DF] hover:bg-[#C8A45D] hover:text-[#0B0C10] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>
                        {rm.status === 'WAITING_LOBBY' ? 'Enter Chamber' : 'Spectate / Rejoin'}
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="pt-4 mt-4 border-t border-[#1F222E] text-xs text-[#9A968C] flex flex-wrap items-center justify-between gap-2">
            <span>Each room runs an isolated God state machine, timer, and WebRTC signaling room.</span>
            <span className="font-mono-tabular">Minimum 4 Players to Start</span>
          </div>
        </div>
      </div>
    </div>
  );
};
