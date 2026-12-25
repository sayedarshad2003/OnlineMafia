import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { LogIn, LogOut, AlertCircle, X, UserCheck, Sparkles, ShieldAlert } from 'lucide-react';
import { auth, googleAuthProvider } from './lib/firebase.ts';
import { useGameStore } from './store/useGameStore.ts';
import { LobbyView } from './components/LobbyView.tsx';
import { GodModeratorPanel } from './components/GodModeratorPanel.tsx';
import { VideoChatGrid } from './components/VideoChatGrid.tsx';
import { VillageTable } from './components/VillageTable.tsx';
import { CommunicationPanel } from './components/CommunicationPanel.tsx';
import { ChroniclesView } from './components/ChroniclesView.tsx';
import { CodexAndRulesView } from './components/CodexAndRulesView.tsx';

const GOD_HERO_PORTRAIT = '/src/assets/images/god_moderator_portrait_1794477973858.jpg';
const VILLAGE_HERO_BANNER = '/src/assets/images/village_backdrop_banner_1794477975847.jpg';

const QUICK_NAMES = ['Aldric', 'Beatrice', 'Cedric', 'Evelyn', 'Gideon', 'Rowan', 'Helena', 'Dorian'];

export default function App() {
  const {
    user,
    authLoading,
    errorBanner,
    activeView,
    roomState,
    setAuthSession,
    setAuthLoading,
    setErrorBanner,
    setActiveView,
    leaveRoom,
    playAsGuest,
    logout,
  } = useGameStore();

  const [signingIn, setSigningIn] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [godImgFailed, setGodImgFailed] = useState(false);

  // Guest modal state
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [enteringGuest, setEnteringGuest] = useState(false);

  useEffect(() => {
    // 1. Check if user previously logged in as guest
    const savedGuest = localStorage.getItem('covenant_guest_session');
    if (savedGuest) {
      try {
        const { user: savedUser, token: savedToken } = JSON.parse(savedGuest);
        if (savedUser && savedToken) {
          setAuthSession(savedUser, savedToken);
          fetch('/api/me', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${savedToken}`,
            },
            body: JSON.stringify({ displayName: savedUser.displayName }),
          })
            .then((r) => r.json())
            .then((data) => {
              if (data?.user) setAuthSession(data.user, savedToken);
            })
            .catch(() => {});
          return;
        }
      } catch (e) {
        localStorage.removeItem('covenant_guest_session');
      }
    }

    // 2. Firebase Auth Listener
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        if (!localStorage.getItem('covenant_guest_session')) {
          setAuthSession(null, null);
        }
        return;
      }
      try {
        const token = await fbUser.getIdToken();
        const res = await fetch('/api/me', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            displayName: fbUser.displayName || fbUser.email?.split('@')[0] || 'Villager',
          }),
        });
        if (!res.ok) {
          throw new Error('Failed to synchronize profile with server');
        }
        const data = await res.json();
        localStorage.removeItem('covenant_guest_session');
        setAuthSession(data.user, token);
      } catch (err: any) {
        console.error('Auth sync error:', err);
        setErrorBanner(err.message || 'Authentication error');
        setAuthLoading(false);
      }
    });

    return () => unsubscribe();
  }, [setAuthSession, setAuthLoading, setErrorBanner]);

  const handleGoogleSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    setErrorBanner(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err: any) {
      setErrorBanner(err.message || 'Google Sign-In was cancelled or failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleGuestSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (enteringGuest) return;
    setEnteringGuest(true);
    const chosenName = guestName.trim() || QUICK_NAMES[Math.floor(Math.random() * QUICK_NAMES.length)];
    const success = await playAsGuest(chosenName);
    setEnteringGuest(false);
    if (success) {
      setShowGuestModal(false);
      setGuestName('');
    }
  };

  const handlePrimaryHeaderAction = async () => {
    if (!user) {
      setShowGuestModal(true);
      return;
    }
    if (roomState) {
      leaveRoom();
      return;
    }
    logout();
    try {
      await signOut(auth);
    } catch {}
  };

  return (
    <div className="min-h-screen bg-[#0B0C10] text-[#ECE8DF] flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="flex items-center justify-between gap-4 sm:gap-8 px-4 sm:px-6 py-4 border-b border-[#222532] bg-[#0E1017]">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setActiveView(roomState ? 'GAME_ROOM' : 'LOBBY')}
          className="text-lg font-display font-bold tracking-wide text-[#F4E7C5] whitespace-nowrap shrink-0 text-left"
        >
          Covenant of Shadows
        </button>

        {/* Zone 2: Navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#9A968C]">
          <button
            type="button"
            onClick={() => setActiveView('LOBBY')}
            className={`hover:text-[#F4E7C5] transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'LOBBY' ? 'text-[#C8A45D] underline underline-offset-8' : ''
            }`}
          >
            Lobby
          </button>
          <button
            type="button"
            onClick={() => setActiveView(roomState ? 'GAME_ROOM' : 'LOBBY')}
            className={`hover:text-[#F4E7C5] transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'GAME_ROOM' ? 'text-[#C8A45D] underline underline-offset-8' : ''
            }`}
          >
            Game Table
          </button>
          <button
            type="button"
            onClick={() => setActiveView('CHRONICLES')}
            className={`hover:text-[#F4E7C5] transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'CHRONICLES' ? 'text-[#C8A45D] underline underline-offset-8' : ''
            }`}
          >
            Chronicles
          </button>
          <button
            type="button"
            onClick={() => setActiveView('CODEX')}
            className={`hover:text-[#F4E7C5] transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'CODEX' ? 'text-[#C8A45D] underline underline-offset-8' : ''
            }`}
          >
            Codex & Rules
          </button>
        </nav>

        {/* Zone 3: Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          {!user ? (
            <>
              <button
                type="button"
                onClick={() => setShowGuestModal(true)}
                className="px-3.5 py-2 text-xs font-semibold text-[#F4E7C5] bg-[#1A1D27] border border-[#2D3244] rounded-lg hover:bg-[#252937] hover:border-[#424962] transition-colors whitespace-nowrap flex items-center gap-1.5 shadow-sm"
              >
                <UserCheck className="w-3.5 h-3.5 text-[#C8A45D]" />
                <span>Play as Guest</span>
              </button>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={signingIn}
                className="px-3.5 py-2 text-xs font-semibold text-[#0B0C10] bg-[#C8A45D] rounded-lg hover:bg-[#D6B570] transition-colors whitespace-nowrap flex items-center gap-1.5"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{signingIn ? 'Signing In...' : 'Sign In with Google'}</span>
                <span className="sm:hidden">Google</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-[#ECE8DF]">{user.displayName}</span>
                {user.uid.startsWith('guest_') && (
                  <span className="text-[10px] tracking-wider uppercase font-mono px-1.5 py-0.5 rounded bg-[#C8A45D]/15 text-[#C8A45D] border border-[#C8A45D]/30">
                    Guest
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={handlePrimaryHeaderAction}
                className="px-3.5 py-2 text-xs font-semibold text-[#ECE8DF] bg-[#1E212D] border border-[#2B2F40] rounded-lg hover:bg-[#2A2E3E] transition-colors whitespace-nowrap flex items-center gap-1.5"
              >
                {roomState ? (
                  <>
                    <LogOut className="w-3.5 h-3.5 text-[#E06C75]" />
                    <span>Leave Room ({roomState.roomCode})</span>
                  </>
                ) : (
                  <>
                    <LogOut className="w-3.5 h-3.5 text-[#9A968C]" />
                    <span>Sign Out</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Error / Alert Banner */}
      {errorBanner && (
        <div className="max-w-[1360px] w-full mx-auto px-6 pt-4">
          <div className="bg-[#2B1418] border border-[#6E2D36] text-[#F7C6C7] rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-[#F7C6C7] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {authLoading ? (
          <div className="py-24 text-center space-y-2">
            <div className="text-lg font-display font-semibold text-[#C8A45D]">
              Summoning the Village Arbiter...
            </div>
            <p className="text-xs text-[#9A968C]">
              Establishing secure connection to the Covenant Chamber.
            </p>
          </div>
        ) : !user ? (
          /* Unauthenticated Welcome & Rules Showcase */
          <div className="space-y-10">
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 relative rounded-2xl overflow-hidden border border-[#282B3A] bg-[#12141C] min-h-[360px] flex items-end p-6 sm:p-8">
                {!heroImgFailed && (
                  <img
                    src={VILLAGE_HERO_BANNER}
                    alt="Dark Medieval Village Square"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C10] via-[#0B0C10]/75 to-black/25" />

                <div className="relative z-10 space-y-4 max-w-xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#C8A45D]">
                    <span>Real-Time Multiplayer Mafia</span>
                    <span aria-hidden="true">·</span>
                    <span>Automated God Moderator</span>
                    <span aria-hidden="true">·</span>
                    <span>WebRTC Video & Voice</span>
                  </div>
                  <h1 className="text-3xl sm:text-5xl font-display font-bold text-[#F4E7C5] leading-tight">
                    Deception at Night. Judgment at Dawn.
                  </h1>
                  <p className="text-sm sm:text-base text-[#D0CBC0] leading-relaxed">
                    Sit together remotely in a dark medieval village. When night falls, God seals
                    public cameras and awakens the Killers in their private channel, followed by the
                    Healer. At dawn, the village deliberates and votes.
                  </p>
                  <div className="pt-2 flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setShowGuestModal(true)}
                      className="px-6 py-3 rounded-xl text-sm font-semibold bg-[#C8A45D] text-[#0B0C10] hover:bg-[#D6B570] transition-colors inline-flex items-center gap-2 whitespace-nowrap shadow-lg shadow-[#C8A45D]/15"
                    >
                      <UserCheck className="w-4 h-4" />
                      <span>Play as Guest (Local Play)</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={signingIn}
                      className="px-5 py-3 rounded-xl text-sm font-semibold bg-[#171A24] border border-[#2F3447] text-[#ECE8DF] hover:bg-[#202433] hover:border-[#434A64] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <LogIn className="w-4 h-4 text-[#C8A45D]" />
                      <span>
                        {signingIn ? 'Opening Google Sign-In...' : 'Sign In with Google'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 bg-[#12141C] border border-[#262936] rounded-2xl p-6 flex flex-col justify-between gap-6">
                <div className="flex items-center gap-4">
                  <div className="w-20 h-20 rounded-xl overflow-hidden border border-[#C8A45D]/40 bg-[#0B0C10] shrink-0">
                    {!godImgFailed && (
                      <img
                        src={GOD_HERO_PORTRAIT}
                        alt="God Moderator"
                        referrerPolicy="no-referrer"
                        onError={() => setGodImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div>
                    <div className="text-xs text-[#C8A45D] font-semibold">
                      Automated Computer Arbiter
                    </div>
                    <h2 className="text-xl font-display font-semibold text-[#F4E7C5] mt-0.5">
                      God Moderates Every Turn
                    </h2>
                    <p className="text-xs text-[#9A968C] mt-1">
                      Deterministic server-side rule enforcement with voice narration and MSSQL persistence.
                    </p>
                  </div>
                </div>

                <div className="space-y-3 text-xs text-[#B5B0A4] border-t border-[#1F222E] pt-4">
                  <div>
                    <strong className="text-[#ECE8DF]">01. Secret Role Assignment:</strong> Server
                    assigns Killers, Healer, and Villagers without exposing identities in public
                    APIs.
                  </div>
                  <div>
                    <strong className="text-[#ECE8DF]">02. Private Team Channels:</strong> Living
                    Killers coordinate via private text and encrypted WebRTC during the Killer Turn.
                  </div>
                  <div>
                    <strong className="text-[#ECE8DF]">03. Healer Protection:</strong> The Healer
                    wakes after the Killers to safeguard one living player (cannot self-protect).
                  </div>
                  <div>
                    <strong className="text-[#ECE8DF]">04. Tie-Breaker Tribunal:</strong> Hidden
                    ballot tallies until voting ends, automatic revote on first tie, and Spectator
                    mode upon elimination.
                  </div>
                </div>
              </div>
            </section>

            <CodexAndRulesView />
          </div>
        ) : activeView === 'CODEX' ? (
          <CodexAndRulesView />
        ) : activeView === 'CHRONICLES' ? (
          <ChroniclesView />
        ) : activeView === 'GAME_ROOM' && roomState ? (
          /* Active Game Room Layout */
          <div className="space-y-6">
            <GodModeratorPanel />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 space-y-6">
                <VideoChatGrid />
                <VillageTable />
              </div>

              <div className="lg:col-span-4">
                <CommunicationPanel />
              </div>
            </div>
          </div>
        ) : (
          <LobbyView />
        )}
      </main>

      {/* Play as Guest Modal */}
      {showGuestModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
          <div className="bg-[#12141C] border border-[#2D3244] rounded-2xl w-full max-w-md p-6 space-y-5 shadow-2xl relative">
            <button
              type="button"
              onClick={() => setShowGuestModal(false)}
              className="absolute top-4 right-4 text-[#8C887E] hover:text-[#ECE8DF] p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs text-[#C8A45D] font-semibold">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Instant Local Play</span>
              </div>
              <h3 className="text-xl font-display font-bold text-[#F4E7C5]">
                Enter the Village as Guest
              </h3>
              <p className="text-xs text-[#9A968C] leading-relaxed">
                Choose your villager alias to start creating rooms, joining matches with room codes, or playing with bots.
              </p>
            </div>

            <form onSubmit={handleGuestSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#ECE8DF] mb-1.5">
                  Your Villager Name
                </label>
                <input
                  type="text"
                  maxLength={24}
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="e.g. Aldric the Brave"
                  autoFocus
                  className="w-full px-4 py-2.5 rounded-xl bg-[#0B0C10] border border-[#2E3244] text-sm text-[#ECE8DF] placeholder-[#666B7D] focus:outline-none focus:border-[#C8A45D]"
                />
              </div>

              {/* Quick suggestion pills */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-[#8C887E]">Or pick a medieval name:</div>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_NAMES.map((qName) => (
                    <button
                      key={qName}
                      type="button"
                      onClick={() => setGuestName(qName)}
                      className={`text-xs px-2.5 py-1 rounded-lg border transition-colors ${
                        guestName === qName
                          ? 'bg-[#C8A45D]/20 border-[#C8A45D] text-[#F4E7C5]'
                          : 'bg-[#181B24] border-[#292D3E] text-[#B5B0A4] hover:bg-[#202432]'
                      }`}
                    >
                      {qName}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setShowGuestModal(false)}
                  className="px-4 py-2.5 text-xs font-semibold text-[#9A968C] hover:text-[#ECE8DF] transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={enteringGuest}
                  className="px-5 py-2.5 rounded-xl text-xs font-semibold bg-[#C8A45D] text-[#0B0C10] hover:bg-[#D6B570] transition-colors inline-flex items-center gap-1.5 shadow-md"
                >
                  <UserCheck className="w-4 h-4" />
                  <span>{enteringGuest ? 'Entering...' : 'Enter the Village Table'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Quiet Footer */}
      <footer className="border-t border-[#1C1F2B] py-4 px-6 text-xs text-[#6E6C66] flex flex-wrap items-center justify-between gap-4">
        <span>Covenant of Shadows — Online Multiplayer Mafia</span>
        <span>MSSQL Express 2018/2022 Persistence · Server-Authoritative God Engine · Encrypted WebRTC</span>
      </footer>
    </div>
  );
}
