export type RoleType = 'KILLER' | 'HEALER' | 'DETECTIVE' | 'VILLAGER';
export type TeamType = 'KILLER' | 'GOOD';

export type GamePhase =
  | 'WAITING_LOBBY'
  | 'PLAYER_READY_CHECK'
  | 'GAME_START'
  | 'SECRET_ROLE_ASSIGNMENT'
  | 'NIGHT_ANNOUNCEMENT'
  | 'KILLER_TURN'
  | 'HEALER_TURN'
  | 'DETECTIVE_TURN'
  | 'NIGHT_ACTION_RESOLUTION'
  | 'MORNING_ANNOUNCEMENT'
  | 'DAYTIME_DISCUSSION'
  | 'VOTING'
  | 'TIE_RESOLUTION'
  | 'ELIMINATION'
  | 'WINNER_DETECTION'
  | 'GAME_FINISHED';

export type ChatChannel = 'PUBLIC' | 'KILLER' | 'SPECTATOR' | 'GOD';
export type WebRTCChannelType = 'PUBLIC_DAY' | 'KILLER_NIGHT' | 'NONE';

export type InvestigationResult = 'KILLER' | 'NOT_KILLER';

export interface InvestigationResultDTO {
  targetUid: string;
  targetName: string;
  result: InvestigationResult;
  roundNumber: number;
  timestamp?: string;
}

export interface PublicPlayerDTO {
  userUid: string;
  displayName: string;
  avatarUrl: string | null;
  isBot: boolean;
  isHost: boolean;
  isReady: boolean;
  isAlive: boolean;
  isConnected: boolean;
  isSpectator: boolean;
  seatIndex: number;
  hasVotedThisRound: boolean;
  revealedRole?: RoleType | null; // Strictly null until GAME_FINISHED
}

export interface RoomSettingsDTO {
  maxPlayers: number;
  killerCount: number;
  healerCount: number;
  detectiveCount?: number;
  discussionSeconds: number;
  nightActionSeconds: number;
  votingSeconds: number;
  videoChatEnabled: boolean;
  aiNarrationEnabled: boolean;
  hasPassword: boolean;
}

export interface GodAnnouncementDTO {
  phase: GamePhase;
  dialogue: string;
  subtext: string;
  roundNumber: number;
  timerRemainingSeconds: number;
  timerTotalSeconds: number;
  timestamp: string;
}

export interface ChatMessageDTO {
  id: number | string;
  senderUid: string;
  senderName: string;
  channel: ChatChannel;
  content: string;
  roundNumber: number;
  createdAt: string;
}

export interface GameEventLogDTO {
  id: number | string;
  roundNumber: number;
  phase: GamePhase;
  eventType: string;
  publicText: string;
  createdAt: string;
}

export interface PrivateRoleStateDTO {
  myRole: RoleType | null;
  myTeam: TeamType | null;
  fellowKillers: Array<{
    userUid: string;
    displayName: string;
    isAlive: boolean;
    selectedVictimUid: string | null;
  }>;
  myNightTargetUid: string | null;
  myDayVoteTargetUid: string | null;
  allowedWebRTCChannel: WebRTCChannelType;
  // Detective exclusive confidential fields
  myInvestigationHistory?: InvestigationResultDTO[];
  myNightInvestigationTargetUid?: string | null;
}

export interface RoomStateDTO {
  roomId: number;
  roomCode: string;
  name: string;
  hostUid: string;
  phase: GamePhase;
  roundNumber: number;
  tieVoteRound: number;
  winnerTeam: TeamType | null;
  settings: RoomSettingsDTO;
  god: GodAnnouncementDTO;
  players: PublicPlayerDTO[];
  publicMessages: ChatMessageDTO[];
  killerMessages: ChatMessageDTO[]; // Populated ONLY for living Killers
  spectatorMessages: ChatMessageDTO[]; // Populated ONLY for Spectators / Dead players
  events: GameEventLogDTO[];
  voteTallies: Record<string, number> | null; // Hidden until voting ends!
  eliminatedPlayerUid: string | null;
}

export interface RoomSummaryDTO {
  id: number;
  roomCode: string;
  name: string;
  hostUid: string;
  status: GamePhase;
  playerCount: number;
  maxPlayers: number;
  hasPassword: boolean;
  videoChatEnabled: boolean;
  createdAt: string;
}

export interface GameHistoryDTO {
  id: number;
  roomCode: string;
  roomName: string;
  winnerTeam: TeamType;
  totalRounds: number;
  playerCount: number;
  summaryText: string;
  finishedAt: string;
}

export interface WebRTCPeerSignal {
  roomCode: string;
  channel: WebRTCChannelType;
  fromUid: string;
  fromName: string;
  toUid: string;
  type: 'offer' | 'answer' | 'ice-candidate';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
}

export interface WebRTCMediaState {
  userUid: string;
  displayName: string;
  channel: WebRTCChannelType;
  cameraEnabled: boolean;
  micEnabled: boolean;
  connectionQuality: 'excellent' | 'good' | 'fair';
}
