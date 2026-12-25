import { create } from 'zustand';
import { io, Socket } from 'socket.io-client';
import confetti from 'canvas-confetti';
import type {
  ChatChannel,
  GameHistoryDTO,
  InvestigationResultDTO,
  PrivateRoleStateDTO,
  RoomSettingsDTO,
  RoomStateDTO,
  RoomSummaryDTO,
  WebRTCMediaState,
} from '../types/game.ts';
import { soundManager } from '../utils/sound.ts';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  gamesPlayed: number;
  gamesWon: number;
}

interface GameStoreState {
  // Auth state (Token strictly stored in memory, never in localStorage)
  user: UserProfile | null;
  idToken: string | null;
  authLoading: boolean;
  errorBanner: string | null;

  // Navigation tab
  activeView: 'LOBBY' | 'GAME_ROOM' | 'CHRONICLES' | 'CODEX';

  // Lobby data
  rooms: RoomSummaryDTO[];
  history: GameHistoryDTO[];
  isLoadingRooms: boolean;

  // Active game room & private state
  socket: Socket | null;
  roomState: RoomStateDTO | null;
  privateState: PrivateRoleStateDTO | null;
  latestInvestigationResult: InvestigationResultDTO | null;
  mediaStates: WebRTCMediaState[];
  timerRemaining: number;
  timerTotal: number;

  // Audio / Voice prefs
  soundEnabled: boolean;
  voiceNarrationEnabled: boolean;

  // Actions
  setAuthSession: (user: UserProfile | null, idToken: string | null) => void;
  playAsGuest: (displayName: string) => Promise<boolean>;
  logout: () => void;
  setAuthLoading: (loading: boolean) => void;
  setErrorBanner: (msg: string | null) => void;
  setActiveView: (view: 'LOBBY' | 'GAME_ROOM' | 'CHRONICLES' | 'CODEX') => void;
  toggleSound: () => void;
  toggleVoiceNarration: () => void;

  fetchLobbyData: () => Promise<void>;
  createRoom: (params: {
    name: string;
    password?: string;
    maxPlayers: number;
    killerCount: number;
    discussionSeconds: number;
    nightActionSeconds: number;
    votingSeconds: number;
    videoChatEnabled: boolean;
    aiNarrationEnabled: boolean;
  }) => Promise<string | null>;
  joinRoom: (roomCode: string, password?: string) => Promise<boolean>;
  leaveRoom: () => void;

  // Real-time Hub commands
  toggleReady: () => void;
  addBots: (count: number) => void;
  clearBots: () => void;
  updateSettings: (settings: Partial<RoomSettingsDTO>) => void;
  startGame: () => void;
  submitNightAction: (targetUid: string) => void;
  investigatePlayer: (targetUid: string) => void;
  submitDayVote: (targetUid: string) => void;
  sendChatMessage: (channel: ChatChannel, content: string) => void;
  rematch: () => void;
}

export const useGameStore = create<GameStoreState>((set, get) => ({
  user: null,
  idToken: null,
  authLoading: true,
  errorBanner: null,

  activeView: 'LOBBY',

  rooms: [],
  history: [],
  isLoadingRooms: false,

  socket: null,
  roomState: null,
  privateState: null,
  latestInvestigationResult: null,
  mediaStates: [],
  timerRemaining: 0,
  timerTotal: 0,

  soundEnabled: true,
  voiceNarrationEnabled: false,

  setAuthSession: (user, idToken) => {
    set({ user, idToken, authLoading: false });
    if (user && idToken) {
      // Connect socket if not connected
      const existingSocket = get().socket;
      if (existingSocket) {
        existingSocket.disconnect();
      }

      const sock = io(window.location.origin, {
        auth: {
          token: idToken,
          displayName: user.displayName,
        },
        transports: ['websocket', 'polling'],
      });

      sock.on(
        'game:state-sync',
        (payload: {
          roomState: RoomStateDTO;
          privateState: PrivateRoleStateDTO;
          mediaStates: WebRTCMediaState[];
        }) => {
          const prevPhase = get().roomState?.phase;
          const prevDialogue = get().roomState?.god.dialogue;
          const nextPhase = payload.roomState.phase;
          const nextDialogue = payload.roomState.god.dialogue;

          set({
            roomState: payload.roomState,
            privateState: payload.privateState,
            mediaStates: payload.mediaStates,
            timerRemaining: payload.roomState.god.timerRemainingSeconds,
            timerTotal: payload.roomState.god.timerTotalSeconds,
            activeView: 'GAME_ROOM',
          });

          if (prevPhase !== nextPhase) {
            if (
              nextPhase === 'NIGHT_ANNOUNCEMENT' ||
              nextPhase === 'KILLER_TURN' ||
              nextPhase === 'HEALER_TURN' ||
              nextPhase === 'DETECTIVE_TURN'
            ) {
              soundManager.playNightBell();
            } else if (
              nextPhase === 'MORNING_ANNOUNCEMENT' ||
              nextPhase === 'DAYTIME_DISCUSSION'
            ) {
              soundManager.playMorningChime();
            } else if (nextPhase === 'GAME_FINISHED') {
              soundManager.playMorningChime();
              try {
                confetti({
                  particleCount: 80,
                  spread: 70,
                  origin: { y: 0.6 },
                });
              } catch {}
            }
          }

          if (
            nextPhase === 'MORNING_ANNOUNCEMENT' ||
            nextPhase === 'DAYTIME_DISCUSSION' ||
            nextPhase === 'WAITING_LOBBY' ||
            nextPhase === 'PLAYER_READY_CHECK'
          ) {
            set({ latestInvestigationResult: null });
          }

          if (prevDialogue !== nextDialogue && nextDialogue) {
            soundManager.speakGodDialogue(nextDialogue);
          }
        }
      );

      sock.on('InvestigationResult', (result: InvestigationResultDTO) => {
        set({ latestInvestigationResult: result });
        soundManager.playInvestigationResult(result.result === 'KILLER');
      });

      sock.on('detective:investigation-result', (result: InvestigationResultDTO) => {
        set({ latestInvestigationResult: result });
      });

      sock.on('DetectiveTurnStarted', () => {
        soundManager.playDetectiveCue();
      });

      sock.on('detective:turn-started', () => {
        soundManager.playDetectiveCue();
      });

      sock.on('DetectiveTurnCompleted', () => {
        soundManager.playActionClick();
      });

      sock.on('detective:turn-completed', () => {
        soundManager.playActionClick();
      });

      sock.on('DetectiveTurnEnded', () => {
        // Detective turn concluded
      });

      sock.on('detective:turn-ended', () => {
        // Detective turn concluded
      });

      sock.on('PhaseChanged', ({ phase }: { phase: string }) => {
        if (
          phase === 'MORNING_ANNOUNCEMENT' ||
          phase === 'DAYTIME_DISCUSSION' ||
          phase === 'WAITING_LOBBY' ||
          phase === 'PLAYER_READY_CHECK'
        ) {
          set({ latestInvestigationResult: null });
        }
      });

      sock.on(
        'god:timer-tick',
        ({
          remainingSeconds,
          totalSeconds,
        }: {
          remainingSeconds: number;
          totalSeconds: number;
        }) => {
          set({ timerRemaining: remainingSeconds, timerTotal: totalSeconds });
        }
      );

      sock.on('game:error', ({ message }: { message: string }) => {
        set({ errorBanner: message });
        setTimeout(() => {
          if (get().errorBanner === message) {
            set({ errorBanner: null });
          }
        }, 5000);
      });

      set({ socket: sock });
      get().fetchLobbyData();
    } else {
      const existingSocket = get().socket;
      if (existingSocket) {
        existingSocket.disconnect();
      }
      set({
        socket: null,
        roomState: null,
        privateState: null,
        mediaStates: [],
        activeView: 'LOBBY',
      });
    }
  },

  setAuthLoading: (authLoading) => set({ authLoading }),
  setErrorBanner: (errorBanner) => set({ errorBanner }),
  setActiveView: (activeView) => set({ activeView }),

  toggleSound: () => {
    const next = !get().soundEnabled;
    soundManager.soundEnabled = next;
    set({ soundEnabled: next });
  },

  toggleVoiceNarration: () => {
    const next = !get().voiceNarrationEnabled;
    soundManager.voiceNarrationEnabled = next;
    set({ voiceNarrationEnabled: next });
    if (next && get().roomState?.god.dialogue) {
      soundManager.speakGodDialogue(get().roomState!.god.dialogue);
    }
  },

  playAsGuest: async (displayName: string) => {
    set({ authLoading: true, errorBanner: null });
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to start guest session');
      }
      const data = await res.json();
      localStorage.setItem('covenant_guest_session', JSON.stringify({ user: data.user, token: data.token }));
      get().setAuthSession(data.user, data.token);
      return true;
    } catch (err: any) {
      set({ authLoading: false, errorBanner: err.message || 'Guest login failed' });
      return false;
    }
  },

  logout: () => {
    localStorage.removeItem('covenant_guest_session');
    get().leaveRoom();
    const sock = get().socket;
    if (sock) {
      sock.disconnect();
    }
    set({ user: null, idToken: null, socket: null, roomState: null, privateState: null, mediaStates: [] });
  },

  fetchLobbyData: async () => {
    const { idToken } = get();
    if (!idToken) return;
    set({ isLoadingRooms: true });
    try {
      const res = await fetch('/api/rooms', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (!res.ok) throw new Error('Failed to load rooms');
      const data = await res.json();
      set({
        rooms: data.rooms || [],
        history: data.history || [],
        isLoadingRooms: false,
      });
    } catch (err: any) {
      set({ isLoadingRooms: false, errorBanner: err.message || 'Could not load rooms' });
    }
  },

  createRoom: async (params) => {
    const { idToken, user, socket } = get();
    if (!idToken || !user) return null;
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          ...params,
          displayName: user.displayName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to create room');
      }
      const code = data.roomCode as string;
      socket?.emit('room:join', { roomCode: code });
      await get().fetchLobbyData();
      return code;
    } catch (err: any) {
      set({ errorBanner: err.message || 'Failed to create room' });
      return null;
    }
  },

  joinRoom: async (roomCode, password) => {
    const { idToken, user, socket } = get();
    if (!idToken || !user) return false;
    try {
      const res = await fetch('/api/rooms/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          roomCode: roomCode.trim().toUpperCase(),
          password: password || '',
          displayName: user.displayName,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to join room');
      }
      socket?.emit('room:join', { roomCode: data.roomCode });
      return true;
    } catch (err: any) {
      set({ errorBanner: err.message || 'Failed to join room' });
      return false;
    }
  },

  leaveRoom: () => {
    const { socket, roomState } = get();
    if (socket && roomState) {
      socket.emit('room:leave', { roomCode: roomState.roomCode });
    }
    set({
      roomState: null,
      privateState: null,
      latestInvestigationResult: null,
      mediaStates: [],
      activeView: 'LOBBY',
    });
    get().fetchLobbyData();
  },

  toggleReady: () => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    soundManager.playActionClick();
    socket.emit('player:toggle-ready', { roomCode: roomState.roomCode });
  },

  addBots: (count) => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    soundManager.playActionClick();
    socket.emit('host:add-bots', { roomCode: roomState.roomCode, count });
  },

  clearBots: () => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    soundManager.playActionClick();
    socket.emit('host:clear-bots', { roomCode: roomState.roomCode });
  },

  updateSettings: (settings) => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    socket.emit('host:update-settings', { roomCode: roomState.roomCode, settings });
  },

  startGame: () => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    soundManager.playActionClick();
    socket.emit('host:start-game', { roomCode: roomState.roomCode });
  },

  submitNightAction: (targetUid) => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    soundManager.playActionClick();
    socket.emit('night:submit-action', { roomCode: roomState.roomCode, targetUid });
  },

  investigatePlayer: (targetUid) => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    soundManager.playActionClick();
    socket.emit('InvestigatePlayer', { roomCode: roomState.roomCode, targetUid });
    socket.emit('night:submit-action', { roomCode: roomState.roomCode, targetUid });
  },

  submitDayVote: (targetUid) => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    soundManager.playActionClick();
    socket.emit('day:submit-vote', { roomCode: roomState.roomCode, targetUid });
  },

  sendChatMessage: (channel, content) => {
    const { socket, roomState } = get();
    if (!socket || !roomState || !content.trim()) return;
    socket.emit('chat:send', {
      roomCode: roomState.roomCode,
      channel,
      content,
    });
  },

  rematch: () => {
    const { socket, roomState } = get();
    if (!socket || !roomState) return;
    set({ latestInvestigationResult: null });
    soundManager.playActionClick();
    socket.emit('host:rematch', { roomCode: roomState.roomCode });
  },
}));
