import express from 'express';
import { createServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import * as dotenv from 'dotenv';
import crypto from 'crypto';
import { GoogleGenAI } from '@google/genai';
import { adminAuth } from './src/lib/firebase-admin.ts';
import { requireAuth, AuthRequest, parseGuestToken, createGuestToken } from './src/middleware/auth.ts';
import { initDatabase } from './src/db/index.ts';
import {
  upsertUser,
  getUserByUid,
  incrementUserStats,
  createRoomRecord,
  getRoomByCode,
  listActiveRooms,
  updateRoomState,
  deleteRoomById,
  getPlayersInRoom,
  addOrUpdatePlayerInRoom,
  updatePlayerFields,
  removePlayerFromRoom,
  saveRoleAssignments,
  getRolesForRoom,
  recordNightAction,
  getNightActionsForRound,
  recordDayVote,
  getVotesForRound,
  insertGameMessage,
  getRoomMessages,
  logGameEvent,
  getRoomEvents,
  recordGameHistory,
  listRecentGameHistory,
  resetRoomForRematch,
  getAllInvestigateActionsForRoomAndActor,
} from './src/db/repository.ts';
import type {
  ChatChannel,
  GamePhase,
  GodAnnouncementDTO,
  InvestigationResult,
  InvestigationResultDTO,
  PrivateRoleStateDTO,
  PublicPlayerDTO,
  RoleType,
  RoomStateDTO,
  TeamType,
  WebRTCChannelType,
  WebRTCMediaState,
  WebRTCPeerSignal,
} from './src/types/game.ts';

dotenv.config();

const PORT = 3000;

// Optional Gemini AI Narration enhancer (never controls game outcomes)
const genAI = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

async function enhanceGodNarration(
  enabled: boolean,
  baseDialogue: string,
  contextNote: string
): Promise<string> {
  if (!enabled || !genAI) return contextNote;
  try {
    const timeoutPromise = new Promise<string>((resolve) =>
      setTimeout(() => resolve(contextNote), 2200)
    );
    const aiPromise = (async () => {
      const response = await genAI.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: `You are "God", the solemn, atmospheric medieval village narrator of a classic Mafia social deduction game. Keep it to ONE short sentence (maximum 18 words). Never invent rules or reveal secret roles. Context: "${baseDialogue} - ${contextNote}"`,
      });
      const text = response.text?.trim();
      return text && text.length > 5 && text.length <= 160 ? text : contextNote;
    })();
    return await Promise.race([aiPromise, timeoutPromise]);
  } catch {
    return contextNote;
  }
}

interface ActiveRoomRuntime {
  roomCode: string;
  roomId: number;
  timerHandle: NodeJS.Timeout | null;
  tickHandle: NodeJS.Timeout | null;
  timerRemainingSeconds: number;
  timerTotalSeconds: number;
  godDialogue: string;
  godSubtext: string;
  eliminatedPlayerUid: string | null;
  lastVoteTallies: Record<string, number> | null;
  mediaStates: Map<string, WebRTCMediaState>;
}

const roomRuntimes = new Map<string, ActiveRoomRuntime>();
const socketToUser = new Map<string, { uid: string; displayName: string; roomCode: string | null }>();
const userSockets = new Map<string, Set<string>>();

const BOT_NAMES = [
  'Aldric the Blacksmith',
  'Beatrice of Highgate',
  'Cedric the Watchman',
  'Dorian Thorne',
  'Evelyn the Herbalist',
  'Father Gideon',
  'Helena Crow',
  'Julian Vance',
  'Rowan the Miller',
];

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

function secureShuffle<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function getOrCreateRuntime(roomCode: string, roomId: number): ActiveRoomRuntime {
  const code = roomCode.toUpperCase();
  let rt = roomRuntimes.get(code);
  if (!rt) {
    rt = {
      roomCode: code,
      roomId,
      timerHandle: null,
      tickHandle: null,
      timerRemainingSeconds: 0,
      timerTotalSeconds: 0,
      godDialogue: 'Welcome to the Covenant Table. Gather the villagers and mark yourselves Ready.',
      godSubtext: 'God awaits the village assembly before assigning secret roles.',
      eliminatedPlayerUid: null,
      lastVoteTallies: null,
      mediaStates: new Map(),
    };
    roomRuntimes.set(code, rt);
  }
  return rt;
}

function clearRoomTimers(rt: ActiveRoomRuntime) {
  if (rt.timerHandle) {
    clearTimeout(rt.timerHandle);
    rt.timerHandle = null;
  }
  if (rt.tickHandle) {
    clearInterval(rt.tickHandle);
    rt.tickHandle = null;
  }
}

function computeAllowedWebRTCChannel(
  phase: GamePhase,
  videoChatEnabled: boolean,
  isAlive: boolean,
  isSpectator: boolean,
  role: RoleType | null
): WebRTCChannelType {
  if (!videoChatEnabled || !isAlive || isSpectator) {
    return 'NONE';
  }
  if (
    phase === 'DAYTIME_DISCUSSION' ||
    phase === 'VOTING' ||
    phase === 'TIE_RESOLUTION' ||
    phase === 'WAITING_LOBBY' ||
    phase === 'PLAYER_READY_CHECK'
  ) {
    return 'PUBLIC_DAY';
  }
  if (phase === 'KILLER_TURN' && role === 'KILLER') {
    return 'KILLER_NIGHT';
  }
  return 'NONE';
}

async function startMain() {
  await initDatabase();

  const app = express();
  app.use(express.json());

  const httpServer = createServer(app);
  const io = new SocketIOServer(httpServer, {
    cors: { origin: '*' },
  });

  // Broadcast authoritative state to each connected player in the room with strict role/channel filtering
  async function broadcastRoomState(roomCode: string) {
    const code = roomCode.toUpperCase();
    const room = await getRoomByCode(code);
    if (!room) return;

    const rt = getOrCreateRuntime(code, room.id);
    const players = await getPlayersInRoom(room.id);
    const roles = await getRolesForRoom(room.id);
    const messages = await getRoomMessages(room.id);
    const events = await getRoomEvents(room.id);
    const phase = room.status as GamePhase;
    const nightActions =
      room.roundNumber > 0 ? await getNightActionsForRound(room.id, room.roundNumber) : [];
    const currentVotes =
      room.roundNumber > 0
        ? await getVotesForRound(room.id, room.roundNumber, room.tieVoteRound)
        : [];

    const roleByUid = new Map<string, { role: RoleType; team: TeamType }>();
    for (const r of roles) {
      roleByUid.set(r.userUid, { role: r.role as RoleType, team: r.team as TeamType });
    }

    const votedUids = new Set(currentVotes.map((v) => v.voterUid));

    const publicPlayers: PublicPlayerDTO[] = players
      .sort((a, b) => a.seatIndex - b.seatIndex || a.id - b.id)
      .map((p) => ({
        userUid: p.userUid,
        displayName: p.displayName,
        avatarUrl: p.avatarUrl,
        isBot: p.isBot,
        isHost: p.isHost,
        isReady: p.isReady,
        isAlive: p.isAlive,
        isConnected: p.isConnected,
        isSpectator: p.isSpectator,
        seatIndex: p.seatIndex,
        hasVotedThisRound: votedUids.has(p.userUid),
        // Secret roles are strictly hidden until GAME_FINISHED
        revealedRole: phase === 'GAME_FINISHED' ? roleByUid.get(p.userUid)?.role || null : null,
      }));

    const publicMessages = messages
      .filter((m) => m.channel === 'PUBLIC' || m.channel === 'GOD')
      .map((m) => ({
        id: m.id,
        senderUid: m.senderUid,
        senderName: m.senderName,
        channel: m.channel as ChatChannel,
        content: m.content,
        roundNumber: m.roundNumber,
        createdAt: m.createdAt.toISOString(),
      }));

    const killerMessages = messages
      .filter((m) => m.channel === 'KILLER')
      .map((m) => ({
        id: m.id,
        senderUid: m.senderUid,
        senderName: m.senderName,
        channel: m.channel as ChatChannel,
        content: m.content,
        roundNumber: m.roundNumber,
        createdAt: m.createdAt.toISOString(),
      }));

    const spectatorMessages = messages
      .filter((m) => m.channel === 'SPECTATOR')
      .map((m) => ({
        id: m.id,
        senderUid: m.senderUid,
        senderName: m.senderName,
        channel: m.channel as ChatChannel,
        content: m.content,
        roundNumber: m.roundNumber,
        createdAt: m.createdAt.toISOString(),
      }));

    const eventDtos = events.map((e) => ({
      id: e.id,
      roundNumber: e.roundNumber,
      phase: e.phase as GamePhase,
      eventType: e.eventType,
      publicText: e.publicText,
      createdAt: e.createdAt.toISOString(),
    }));

    const godDto: GodAnnouncementDTO = {
      phase,
      dialogue: rt.godDialogue,
      subtext: rt.godSubtext,
      roundNumber: room.roundNumber,
      timerRemainingSeconds: rt.timerRemainingSeconds,
      timerTotalSeconds: rt.timerTotalSeconds,
      timestamp: new Date().toISOString(),
    };

    // Send customized payload to each connected socket in the room
    const socketsInRoom = await io.in(`room:${code}`).fetchSockets();
    for (const sock of socketsInRoom) {
      const meta = socketToUser.get(sock.id);
      if (!meta) continue;

      const playerRow = players.find((p) => p.userUid === meta.uid);
      const roleInfo = roleByUid.get(meta.uid);
      const myRole = roleInfo?.role || null;
      const myTeam = roleInfo?.team || null;
      const isAlive = playerRow ? playerRow.isAlive : false;
      const isSpectator = playerRow ? playerRow.isSpectator || !playerRow.isAlive : true;

      const canAccessKillerChannel = myRole === 'KILLER' && isAlive && !isSpectator;
      const canAccessSpectatorChannel = isSpectator || phase === 'GAME_FINISHED';

      const fellowKillers =
        myRole === 'KILLER'
          ? players
              .filter((p) => roleByUid.get(p.userUid)?.role === 'KILLER')
              .map((kp) => {
                const action = nightActions.find(
                  (a) => a.actorUid === kp.userUid && a.actionType === 'KILL_VOTE'
                );
                return {
                  userUid: kp.userUid,
                  displayName: kp.displayName,
                  isAlive: kp.isAlive,
                  selectedVictimUid: action ? action.targetUid : null,
                };
              })
          : [];

      const myNightAction = nightActions.find((a) => a.actorUid === meta.uid);
      const myDayVote = currentVotes.find((v) => v.voterUid === meta.uid);

      const allowedWebRTCChannel = computeAllowedWebRTCChannel(
        phase,
        room.videoChatEnabled,
        isAlive,
        isSpectator,
        myRole
      );

      // Enforce WebRTC privacy: if player's allowed channel changed, update or revoke their media state
      const existingMedia = rt.mediaStates.get(meta.uid);
      if (existingMedia && existingMedia.channel !== allowedWebRTCChannel) {
        if (allowedWebRTCChannel === 'NONE') {
          rt.mediaStates.delete(meta.uid);
          sock.emit('webrtc:force-disconnect', { reason: 'Phase or status change revoked media permissions' });
        } else {
          existingMedia.channel = allowedWebRTCChannel;
        }
      }

      const roomStateForClient: RoomStateDTO = {
        roomId: room.id,
        roomCode: room.roomCode,
        name: room.name,
        hostUid: room.hostUid,
        phase,
        roundNumber: room.roundNumber,
        tieVoteRound: room.tieVoteRound,
        winnerTeam: (room.winnerTeam as TeamType) || null,
        settings: {
          maxPlayers: room.maxPlayers,
          killerCount: room.killerCount,
          healerCount: room.healerCount,
          discussionSeconds: room.discussionSeconds,
          nightActionSeconds: room.nightActionSeconds,
          votingSeconds: room.votingSeconds,
          videoChatEnabled: room.videoChatEnabled,
          aiNarrationEnabled: room.aiNarrationEnabled,
          hasPassword: Boolean(room.passwordHash),
        },
        god: godDto,
        players: publicPlayers,
        publicMessages,
        killerMessages: canAccessKillerChannel ? killerMessages : [],
        spectatorMessages: canAccessSpectatorChannel ? spectatorMessages : [],
        events: eventDtos,
        // Keep voting results strictly hidden until voting period ends!
        voteTallies:
          phase === 'ELIMINATION' ||
          phase === 'TIE_RESOLUTION' ||
          phase === 'WINNER_DETECTION' ||
          phase === 'GAME_FINISHED'
            ? rt.lastVoteTallies
            : null,
        eliminatedPlayerUid: rt.eliminatedPlayerUid,
      };

      let myInvestigationHistory: InvestigationResultDTO[] | undefined = undefined;
      let myNightInvestigationTargetUid: string | null = null;
      if (myRole === 'DETECTIVE') {
        const investigateActions = await getAllInvestigateActionsForRoomAndActor(room.id, meta.uid);
        myInvestigationHistory = investigateActions.map((act) => {
          const targetPlayer = players.find((p) => p.userUid === act.targetUid);
          const targetRole = roleByUid.get(act.targetUid)?.role;
          const result: InvestigationResult = targetRole === 'KILLER' ? 'KILLER' : 'NOT_KILLER';
          return {
            targetUid: act.targetUid,
            targetName: targetPlayer?.displayName || 'Unknown Villager',
            result,
            roundNumber: act.roundNumber,
            timestamp: act.createdAt.toISOString(),
          };
        });
        const currentInvestigate = nightActions.find(
          (a) => a.actorUid === meta.uid && a.actionType === 'INVESTIGATE'
        );
        myNightInvestigationTargetUid = currentInvestigate ? currentInvestigate.targetUid : null;
      }

      const privateRoleState: PrivateRoleStateDTO = {
        myRole,
        myTeam,
        fellowKillers,
        myNightTargetUid: myNightAction ? myNightAction.targetUid : null,
        myDayVoteTargetUid: myDayVote ? myDayVote.targetUid : null,
        allowedWebRTCChannel,
        myInvestigationHistory,
        myNightInvestigationTargetUid,
      };

      sock.emit('game:state-sync', {
        roomState: roomStateForClient,
        privateState: privateRoleState,
        mediaStates: Array.from(rt.mediaStates.values()).filter(
          (ms) => ms.channel === allowedWebRTCChannel && ms.channel !== 'NONE'
        ),
      });
    }

    io.to(`room:${code}`).emit('PhaseChanged', {
      phase,
      roundNumber: room.roundNumber,
      godDialogue: rt.godDialogue,
    });
  }

  function schedulePhaseTimer(
    roomCode: string,
    roomId: number,
    seconds: number,
    onComplete: () => Promise<void>
  ) {
    const rt = getOrCreateRuntime(roomCode, roomId);
    clearRoomTimers(rt);
    rt.timerTotalSeconds = seconds;
    rt.timerRemainingSeconds = seconds;

    rt.tickHandle = setInterval(() => {
      rt.timerRemainingSeconds = Math.max(0, rt.timerRemainingSeconds - 1);
      io.to(`room:${roomCode.toUpperCase()}`).emit('god:timer-tick', {
        remainingSeconds: rt.timerRemainingSeconds,
        totalSeconds: rt.timerTotalSeconds,
      });
    }, 1000);

    rt.timerHandle = setTimeout(async () => {
      clearRoomTimers(rt);
      try {
        await onComplete();
      } catch (err) {
        console.error(`Error in phase transition for room ${roomCode}:`, err);
      }
    }, seconds * 1000);
  }

  // Deterministic Winning Condition Evaluator
  async function evaluateWinnerCondition(roomId: number): Promise<TeamType | null> {
    const players = await getPlayersInRoom(roomId);
    const roles = await getRolesForRoom(roomId);
    const roleMap = new Map(roles.map((r) => [r.userUid, r.role as RoleType]));

    const livingPlayers = players.filter((p) => p.isAlive && !p.isSpectator);
    let livingKillers = 0;
    let livingGood = 0;

    for (const p of livingPlayers) {
      const r = roleMap.get(p.userUid);
      if (r === 'KILLER') livingKillers++;
      else livingGood++;
    }

    if (livingKillers === 0) {
      return 'GOOD';
    }
    if (livingKillers >= livingGood) {
      return 'KILLER';
    }
    return null;
  }

  // Automated Bot Decisions for Night & Day so single/small-group players can play complete matches
  async function executeBotActionsForPhase(roomCode: string, phase: GamePhase) {
    const room = await getRoomByCode(roomCode);
    if (!room) return;
    const players = await getPlayersInRoom(room.id);
    const roles = await getRolesForRoom(room.id);
    const roleMap = new Map(roles.map((r) => [r.userUid, r.role as RoleType]));
    const livingPlayers = players.filter((p) => p.isAlive && !p.isSpectator);

    if (phase === 'KILLER_TURN') {
      const botKillers = livingPlayers.filter(
        (p) => p.isBot && roleMap.get(p.userUid) === 'KILLER'
      );
      const nonKillerTargets = livingPlayers.filter(
        (p) => roleMap.get(p.userUid) !== 'KILLER'
      );
      if (botKillers.length > 0 && nonKillerTargets.length > 0) {
        setTimeout(async () => {
          const currentRoom = await getRoomByCode(roomCode);
          if (!currentRoom || currentRoom.status !== 'KILLER_TURN') return;
          const sharedTarget =
            nonKillerTargets[Math.floor(Math.random() * nonKillerTargets.length)];
          for (const bk of botKillers) {
            await recordNightAction({
              roomId: room.id,
              roundNumber: currentRoom.roundNumber,
              actorUid: bk.userUid,
              actorRole: 'KILLER',
              actionType: 'KILL_VOTE',
              targetUid: sharedTarget.userUid,
            });
          }
          await insertGameMessage({
            roomId: room.id,
            senderUid: botKillers[0].userUid,
            senderName: botKillers[0].displayName,
            channel: 'KILLER',
            content: `Shadows align on ${sharedTarget.displayName} tonight.`,
            roundNumber: currentRoom.roundNumber,
          });
          await broadcastRoomState(roomCode);
          await checkEarlyNightTurnCompletion(roomCode);
        }, 2500);
      }
    } else if (phase === 'HEALER_TURN') {
      const botHealers = livingPlayers.filter(
        (p) => p.isBot && roleMap.get(p.userUid) === 'HEALER'
      );
      if (botHealers.length > 0) {
        setTimeout(async () => {
          const currentRoom = await getRoomByCode(roomCode);
          if (!currentRoom || currentRoom.status !== 'HEALER_TURN') return;
          for (const bh of botHealers) {
            // Healer cannot protect themselves!
            const eligibleTargets = livingPlayers.filter((p) => p.userUid !== bh.userUid);
            if (eligibleTargets.length > 0) {
              const target =
                eligibleTargets[Math.floor(Math.random() * eligibleTargets.length)];
              await recordNightAction({
                roomId: room.id,
                roundNumber: currentRoom.roundNumber,
                actorUid: bh.userUid,
                actorRole: 'HEALER',
                actionType: 'PROTECT',
                targetUid: target.userUid,
              });
            }
          }
          await broadcastRoomState(roomCode);
          await checkEarlyNightTurnCompletion(roomCode);
        }, 2500);
      }
    } else if (phase === 'DETECTIVE_TURN') {
      const botDetectives = livingPlayers.filter(
        (p) => p.isBot && roleMap.get(p.userUid) === 'DETECTIVE'
      );
      if (botDetectives.length > 0) {
        setTimeout(async () => {
          const currentRoom = await getRoomByCode(roomCode);
          if (!currentRoom || currentRoom.status !== 'DETECTIVE_TURN') return;
          for (const bd of botDetectives) {
            // Detective cannot investigate themselves or dead players!
            const eligibleTargets = livingPlayers.filter((p) => p.userUid !== bd.userUid);
            if (eligibleTargets.length > 0) {
              const target =
                eligibleTargets[Math.floor(Math.random() * eligibleTargets.length)];
              await recordNightAction({
                roomId: room.id,
                roundNumber: currentRoom.roundNumber,
                actorUid: bd.userUid,
                actorRole: 'DETECTIVE',
                actionType: 'INVESTIGATE',
                targetUid: target.userUid,
              });
            }
          }
          await broadcastRoomState(roomCode);
          await checkEarlyNightTurnCompletion(roomCode);
        }, 2500);
      }
    } else if (phase === 'DAYTIME_DISCUSSION') {
      const botLiving = livingPlayers.filter((p) => p.isBot);
      if (botLiving.length > 0) {
        setTimeout(async () => {
          const currentRoom = await getRoomByCode(roomCode);
          if (!currentRoom || currentRoom.status !== 'DAYTIME_DISCUSSION') return;
          const speaker = botLiving[Math.floor(Math.random() * botLiving.length)];
          const other = livingPlayers.filter((p) => p.userUid !== speaker.userUid);
          const suspect = other[Math.floor(Math.random() * other.length)];
          if (speaker && suspect) {
            const lines = [
              `I heard footsteps near ${suspect.displayName}'s quarters before dawn.`,
              `${suspect.displayName} has been unusually quiet this morning. What say you?`,
              `We must deliberate carefully before the bell tolls. Watch ${suspect.displayName}.`,
              `Let us not condemn an innocent villager in haste—listen closely to everyone's testimony.`,
            ];
            await insertGameMessage({
              roomId: room.id,
              senderUid: speaker.userUid,
              senderName: speaker.displayName,
              channel: 'PUBLIC',
              content: lines[Math.floor(Math.random() * lines.length)],
              roundNumber: currentRoom.roundNumber,
            });
            await broadcastRoomState(roomCode);
          }
        }, 3500);
      }
    } else if (phase === 'VOTING') {
      const botLiving = livingPlayers.filter((p) => p.isBot);
      if (botLiving.length > 0) {
        setTimeout(async () => {
          const currentRoom = await getRoomByCode(roomCode);
          if (!currentRoom || currentRoom.status !== 'VOTING') return;
          for (const bot of botLiving) {
            const botRole = roleMap.get(bot.userUid);
            const candidates = livingPlayers.filter((p) => {
              if (p.userUid === bot.userUid) return false; // Cannot vote self
              if (botRole === 'KILLER' && roleMap.get(p.userUid) === 'KILLER') return false;
              return true;
            });
            if (candidates.length > 0) {
              const chosen = candidates[Math.floor(Math.random() * candidates.length)];
              await recordDayVote({
                roomId: room.id,
                roundNumber: currentRoom.roundNumber,
                tieRound: currentRoom.tieVoteRound,
                voterUid: bot.userUid,
                targetUid: chosen.userUid,
              });
            }
          }
          await broadcastRoomState(roomCode);
          await checkEarlyVotingCompletion(roomCode);
        }, 3000);
      }
    }
  }

  // Authoritative God Lifecycle State Machine
  async function transitionToPhase(roomCode: string, nextPhase: GamePhase) {
    const code = roomCode.toUpperCase();
    const room = await getRoomByCode(code);
    if (!room) return;
    const rt = getOrCreateRuntime(code, room.id);
    clearRoomTimers(rt);

    if (nextPhase === 'PLAYER_READY_CHECK') {
      await updateRoomState(room.id, { status: 'PLAYER_READY_CHECK' });
      rt.godDialogue = 'All seats are accounted for. Prepare your masks.';
      rt.godSubtext = 'God is verifying player readiness across the village.';
      await logGameEvent({
        roomId: room.id,
        roundNumber: 0,
        phase: 'PLAYER_READY_CHECK',
        eventType: 'READY_CHECK',
        publicText: 'Player readiness verified. The Covenant is sealing the chamber.',
      });
      await broadcastRoomState(code);
      schedulePhaseTimer(code, room.id, 3, async () => {
        await transitionToPhase(code, 'GAME_START');
      });
      return;
    }

    if (nextPhase === 'GAME_START') {
      await updateRoomState(room.id, {
        status: 'GAME_START',
        roundNumber: 1,
        tieVoteRound: 0,
        winnerTeam: null,
      });
      rt.eliminatedPlayerUid = null;
      rt.lastVoteTallies = null;
      rt.godDialogue = 'The Covenant of Shadows has begun.';
      rt.godSubtext = await enhanceGodNarration(
        room.aiNarrationEnabled,
        rt.godDialogue,
        'The iron gates of the village lock from within as twilight descends.'
      );
      await logGameEvent({
        roomId: room.id,
        roundNumber: 1,
        phase: 'GAME_START',
        eventType: 'GAME_STARTED',
        publicText: 'The match has officially commenced.',
      });
      await broadcastRoomState(code);
      schedulePhaseTimer(code, room.id, 4, async () => {
        await transitionToPhase(code, 'SECRET_ROLE_ASSIGNMENT');
      });
      return;
    }

    if (nextPhase === 'SECRET_ROLE_ASSIGNMENT') {
      const players = (await getPlayersInRoom(room.id)).filter((p) => !p.isSpectator);
      const shuffled = secureShuffle(players);
      const n = shuffled.length;

      let killerCount = 1;
      let healerCount = 1;
      let detectiveCount = 1;

      // Table configurations:
      // 6 players: 1 Killer, 1 Healer, 1 Detective, 3 Villagers
      // 8 players: 2 Killers, 1 Healer, 1 Detective, 4 Villagers
      // 10 players: 2 Killers, 1 Healer, 1 Detective, 6 Villagers
      // 12 players: 3 Killers, 1 Healer, 1 Detective, 7 Villagers
      // 15 players: 3 Killers, 1 Healer, 1 Detective, 10 Villagers
      if (n < 4) {
        killerCount = 1;
        healerCount = 0;
        detectiveCount = 0;
      } else if (n < 6) {
        killerCount = 1;
        healerCount = 1;
        detectiveCount = 1;
      } else if (n >= 12) {
        killerCount = 3;
        healerCount = 1;
        detectiveCount = 1;
      } else if (n >= 8) {
        killerCount = 2;
        healerCount = 1;
        detectiveCount = 1;
      } else {
        // 6 - 7 players
        killerCount = 1;
        healerCount = 1;
        detectiveCount = 1;
      }

      // Respect host-configured killerCount if safe (killers < n / 2)
      if (room.killerCount && room.killerCount > 0) {
        const maxSafeKillers = Math.max(1, Math.floor((n - 2) / 2));
        killerCount = Math.min(maxSafeKillers, room.killerCount);
      }

      const assignments: Array<{ userUid: string; role: RoleType; team: TeamType }> = [];
      shuffled.forEach((p, idx) => {
        if (idx < killerCount) {
          assignments.push({ userUid: p.userUid, role: 'KILLER', team: 'KILLER' });
        } else if (idx < killerCount + healerCount) {
          assignments.push({ userUid: p.userUid, role: 'HEALER', team: 'GOOD' });
        } else if (idx < killerCount + healerCount + detectiveCount) {
          assignments.push({ userUid: p.userUid, role: 'DETECTIVE', team: 'GOOD' });
        } else {
          assignments.push({ userUid: p.userUid, role: 'VILLAGER', team: 'GOOD' });
        }
      });

      await saveRoleAssignments(room.id, assignments);
      await updateRoomState(room.id, { status: 'SECRET_ROLE_ASSIGNMENT' });

      rt.godDialogue = 'Your secret destinies have been inscribed.';
      rt.godSubtext =
        'Inspect your private parchment. Reveal your true allegiance to no one.';
      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'SECRET_ROLE_ASSIGNMENT',
        eventType: 'ROLES_ASSIGNED',
        publicText: `God assigned secret roles to ${shuffled.length} villagers (${killerCount} Killer${killerCount > 1 ? 's' : ''}, ${healerCount} Healer, ${detectiveCount} Detective).`,
      });
      await broadcastRoomState(code);
      schedulePhaseTimer(code, room.id, 6, async () => {
        await transitionToPhase(code, 'NIGHT_ANNOUNCEMENT');
      });
      return;
    }

    if (nextPhase === 'NIGHT_ANNOUNCEMENT') {
      await updateRoomState(room.id, { status: 'NIGHT_ANNOUNCEMENT', tieVoteRound: 0 });
      rt.eliminatedPlayerUid = null;
      rt.lastVoteTallies = null;
      rt.godDialogue = 'Everyone, close your eyes.';
      rt.godSubtext = await enhanceGodNarration(
        room.aiNarrationEnabled,
        rt.godDialogue,
        `Night ${room.roundNumber} falls over the silent cobblestones. Public cameras and microphones are now sealed.`
      );
      await insertGameMessage({
        roomId: room.id,
        senderUid: 'GOD',
        senderName: 'God (Moderator)',
        channel: 'GOD',
        content: `Night ${room.roundNumber}: "Everyone, close your eyes."`,
        roundNumber: room.roundNumber,
      });
      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'NIGHT_ANNOUNCEMENT',
        eventType: 'NIGHT_FALLS',
        publicText: `Night ${room.roundNumber} has begun. Public communication is suspended.`,
      });
      await broadcastRoomState(code);
      schedulePhaseTimer(code, room.id, 4, async () => {
        await transitionToPhase(code, 'KILLER_TURN');
      });
      return;
    }

    if (nextPhase === 'KILLER_TURN') {
      await updateRoomState(room.id, { status: 'KILLER_TURN' });
      rt.godDialogue = 'Killers, wake up. Killers, choose your victim.';
      rt.godSubtext =
        'Living Killers may now coordinate in their private channel and select one victim.';
      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'KILLER_TURN',
        eventType: 'KILLER_WAKE',
        publicText: 'God called the Killers to awaken in the shadows.',
      });
      await broadcastRoomState(code);
      await executeBotActionsForPhase(code, 'KILLER_TURN');
      schedulePhaseTimer(code, room.id, room.nightActionSeconds, async () => {
        await transitionToPhase(code, 'HEALER_TURN');
      });
      return;
    }

    if (nextPhase === 'HEALER_TURN') {
      await updateRoomState(room.id, { status: 'HEALER_TURN' });
      rt.godDialogue = 'Killers, go to sleep. Healer, wake up. Choose someone to protect.';
      rt.godSubtext =
        'The Healer may now safeguard one living villager from harm tonight (cannot self-protect).';
      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'HEALER_TURN',
        eventType: 'HEALER_WAKE',
        publicText: 'Killers returned to sleep. God called the Healer to awaken.',
      });
      await broadcastRoomState(code);

      // If no living Healer exists, still keep a realistic pause so villagers cannot deduce Healer is dead!
      const players = await getPlayersInRoom(room.id);
      const roles = await getRolesForRoom(room.id);
      const livingHealer = players.find(
        (p) =>
          p.isAlive &&
          !p.isSpectator &&
          roles.find((r) => r.userUid === p.userUid)?.role === 'HEALER'
      );

      if (!livingHealer) {
        schedulePhaseTimer(code, room.id, 6, async () => {
          await transitionToPhase(code, 'DETECTIVE_TURN');
        });
      } else {
        await executeBotActionsForPhase(code, 'HEALER_TURN');
        schedulePhaseTimer(code, room.id, room.nightActionSeconds, async () => {
          await transitionToPhase(code, 'DETECTIVE_TURN');
        });
      }
      return;
    }

    if (nextPhase === 'DETECTIVE_TURN') {
      await updateRoomState(room.id, { status: 'DETECTIVE_TURN' });
      rt.godDialogue = 'Healer, go to sleep. Detective, wake up. Choose someone to investigate.';
      rt.godSubtext =
        'The Detective may now investigate one living villager to discover if they belong to the Killer team.';
      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'DETECTIVE_TURN',
        eventType: 'DETECTIVE_WAKE',
        publicText: 'Healer returned to sleep. God summoned the Detective to investigate.',
      });
      await broadcastRoomState(code);

      // Notify Detective socket(s) directly
      const roles = await getRolesForRoom(room.id);
      const detectiveRole = roles.find((r) => r.role === 'DETECTIVE');
      if (detectiveRole) {
        const detectiveSocks = userSockets.get(detectiveRole.userUid);
        if (detectiveSocks) {
          for (const sId of detectiveSocks) {
            io.to(sId).emit('DetectiveTurnStarted');
            io.to(sId).emit('detective:turn-started');
          }
        }
      }

      // Check if living Detective exists
      const players = await getPlayersInRoom(room.id);
      const livingDetective = players.find(
        (p) =>
          p.isAlive &&
          !p.isSpectator &&
          roles.find((r) => r.userUid === p.userUid)?.role === 'DETECTIVE'
      );

      if (!livingDetective) {
        // Realistic pause so villagers cannot deduce Detective is eliminated
        schedulePhaseTimer(code, room.id, 6, async () => {
          io.to(`room:${code}`).emit('DetectiveTurnEnded');
          io.to(`room:${code}`).emit('detective:turn-ended');
          await transitionToPhase(code, 'NIGHT_ACTION_RESOLUTION');
        });
      } else {
        await executeBotActionsForPhase(code, 'DETECTIVE_TURN');
        schedulePhaseTimer(code, room.id, room.nightActionSeconds, async () => {
          io.to(`room:${code}`).emit('DetectiveTurnEnded');
          io.to(`room:${code}`).emit('detective:turn-ended');
          await transitionToPhase(code, 'NIGHT_ACTION_RESOLUTION');
        });
      }
      return;
    }

    if (nextPhase === 'NIGHT_ACTION_RESOLUTION') {
      await updateRoomState(room.id, { status: 'NIGHT_ACTION_RESOLUTION' });
      rt.godDialogue = 'Detective, go to sleep.';
      rt.godSubtext = 'God is resolving the secret actions of the night...';
      await broadcastRoomState(code);

      // Resolve Killer collective target vs Healer protection
      const actions = await getNightActionsForRound(room.id, room.roundNumber);
      const players = await getPlayersInRoom(room.id);
      const killVotes = actions.filter((a) => a.actionType === 'KILL_VOTE');
      const protectAction = actions.find((a) => a.actionType === 'PROTECT');

      let victimUid: string | null = null;
      if (killVotes.length > 0) {
        const counts = new Map<string, number>();
        for (const kv of killVotes) {
          counts.set(kv.targetUid, (counts.get(kv.targetUid) || 0) + 1);
        }
        let maxCount = 0;
        for (const [target, count] of counts.entries()) {
          if (count > maxCount) {
            maxCount = count;
            victimUid = target;
          }
        }
      }

      const protectedUid = protectAction ? protectAction.targetUid : null;
      if (victimUid && victimUid !== protectedUid) {
        const victimPlayer = players.find((p) => p.userUid === victimUid);
        if (victimPlayer && victimPlayer.isAlive) {
          await updatePlayerFields(room.id, victimUid, {
            isAlive: false,
            isSpectator: true,
          });
          rt.eliminatedPlayerUid = victimUid;
        }
      } else {
        rt.eliminatedPlayerUid = null;
      }

      schedulePhaseTimer(code, room.id, 3, async () => {
        await transitionToPhase(code, 'MORNING_ANNOUNCEMENT');
      });
      return;
    }

    if (nextPhase === 'MORNING_ANNOUNCEMENT') {
      await updateRoomState(room.id, { status: 'MORNING_ANNOUNCEMENT' });
      const players = await getPlayersInRoom(room.id);
      const victim = rt.eliminatedPlayerUid
        ? players.find((p) => p.userUid === rt.eliminatedPlayerUid)
        : null;

      if (victim) {
        rt.godDialogue = `Everyone, wake up. Last night, ${victim.displayName} was claimed by the shadows.`;
        rt.godSubtext = await enhanceGodNarration(
          room.aiNarrationEnabled,
          rt.godDialogue,
          `${victim.displayName} has been moved to Spectator mode. Their true role remains sealed.`
        );
        await insertGameMessage({
          roomId: room.id,
          senderUid: 'GOD',
          senderName: 'God (Moderator)',
          channel: 'GOD',
          content: `Morning ${room.roundNumber}: ${victim.displayName} was eliminated during the night. Their role remains secret.`,
          roundNumber: room.roundNumber,
        });
        await logGameEvent({
          roomId: room.id,
          roundNumber: room.roundNumber,
          phase: 'MORNING_ANNOUNCEMENT',
          eventType: 'NIGHT_DEATH',
          publicText: `${victim.displayName} did not survive the night.`,
        });
      } else {
        rt.godDialogue = 'Everyone, wake up. Dawn breaks—no one perished in the night.';
        rt.godSubtext = await enhanceGodNarration(
          room.aiNarrationEnabled,
          rt.godDialogue,
          'Either the Healer intervened in time or the shadows missed their mark.'
        );
        await insertGameMessage({
          roomId: room.id,
          senderUid: 'GOD',
          senderName: 'God (Moderator)',
          channel: 'GOD',
          content: `Morning ${room.roundNumber}: Miraculously, every villager survived the night.`,
          roundNumber: room.roundNumber,
        });
        await logGameEvent({
          roomId: room.id,
          roundNumber: room.roundNumber,
          phase: 'MORNING_ANNOUNCEMENT',
          eventType: 'NIGHT_SURVIVED',
          publicText: 'Dawn broke with zero casualties.',
        });
      }

      await broadcastRoomState(code);

      // Check winning conditions immediately after night resolution!
      const winnerAfterNight = await evaluateWinnerCondition(room.id);
      schedulePhaseTimer(code, room.id, 6, async () => {
        if (winnerAfterNight) {
          await transitionToPhase(code, 'WINNER_DETECTION');
        } else {
          await transitionToPhase(code, 'DAYTIME_DISCUSSION');
        }
      });
      return;
    }

    if (nextPhase === 'DAYTIME_DISCUSSION') {
      await updateRoomState(room.id, { status: 'DAYTIME_DISCUSSION' });
      rt.godDialogue = 'Villagers, deliberate. Who among you hides a bloodstained blade?';
      rt.godSubtext =
        'Public chat and the Daytime Video Chamber are now open to all living players.';
      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'DAYTIME_DISCUSSION',
        eventType: 'DISCUSSION_STARTED',
        publicText: `Day ${room.roundNumber} open deliberation started.`,
      });
      await broadcastRoomState(code);
      await executeBotActionsForPhase(code, 'DAYTIME_DISCUSSION');
      schedulePhaseTimer(code, room.id, room.discussionSeconds, async () => {
        await transitionToPhase(code, 'VOTING');
      });
      return;
    }

    if (nextPhase === 'VOTING') {
      await updateRoomState(room.id, { status: 'VOTING' });
      rt.godDialogue =
        room.tieVoteRound > 0
          ? 'The revote begins now. Cast your final judgment.'
          : 'The voting begins now.';
      rt.godSubtext =
        'Each living player may cast one secret ballot. Tallies remain hidden until voting concludes.';
      await insertGameMessage({
        roomId: room.id,
        senderUid: 'GOD',
        senderName: 'God (Moderator)',
        channel: 'GOD',
        content:
          room.tieVoteRound > 0
            ? `Tie-breaker voting round has begun.`
            : `Day ${room.roundNumber} voting has begun. Select a suspect to eliminate.`,
        roundNumber: room.roundNumber,
      });
      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'VOTING',
        eventType: 'VOTING_STARTED',
        publicText:
          room.tieVoteRound > 0
            ? 'Revote initiated after tied ballot.'
            : 'Daytime trial ballot opened.',
      });
      await broadcastRoomState(code);
      await executeBotActionsForPhase(code, 'VOTING');
      schedulePhaseTimer(code, room.id, room.votingSeconds, async () => {
        await resolveDayVoting(code);
      });
      return;
    }

    if (nextPhase === 'TIE_RESOLUTION') {
      await updateRoomState(room.id, { status: 'TIE_RESOLUTION' });
      await broadcastRoomState(code);
      schedulePhaseTimer(code, room.id, 5, async () => {
        const refreshed = await getRoomByCode(code);
        if (!refreshed) return;
        if (refreshed.tieVoteRound === 1) {
          await transitionToPhase(code, 'VOTING');
        } else {
          // Second voting round also tied -> nobody is eliminated, proceed to next night
          await updateRoomState(room.id, {
            roundNumber: refreshed.roundNumber + 1,
            tieVoteRound: 0,
          });
          await transitionToPhase(code, 'NIGHT_ANNOUNCEMENT');
        }
      });
      return;
    }

    if (nextPhase === 'ELIMINATION') {
      await updateRoomState(room.id, { status: 'ELIMINATION' });
      const players = await getPlayersInRoom(room.id);
      const eliminated = rt.eliminatedPlayerUid
        ? players.find((p) => p.userUid === rt.eliminatedPlayerUid)
        : null;

      if (eliminated) {
        rt.godDialogue = `The village has made its decision. ${eliminated.displayName} is cast out.`;
        rt.godSubtext = await enhanceGodNarration(
          room.aiNarrationEnabled,
          rt.godDialogue,
          `${eliminated.displayName} is now a Spectator. Their true identity remains sealed until the game concludes.`
        );
      } else {
        rt.godDialogue = 'No judgment was reached today.';
        rt.godSubtext = 'The village spares everyone as shadows lengthen once more.';
      }

      await broadcastRoomState(code);
      schedulePhaseTimer(code, room.id, 6, async () => {
        await transitionToPhase(code, 'WINNER_DETECTION');
      });
      return;
    }

    if (nextPhase === 'WINNER_DETECTION') {
      await updateRoomState(room.id, { status: 'WINNER_DETECTION' });
      const winner = await evaluateWinnerCondition(room.id);
      if (winner) {
        await updateRoomState(room.id, { winnerTeam: winner });
        await transitionToPhase(code, 'GAME_FINISHED');
      } else {
        await updateRoomState(room.id, {
          roundNumber: room.roundNumber + 1,
          tieVoteRound: 0,
        });
        await transitionToPhase(code, 'NIGHT_ANNOUNCEMENT');
      }
      return;
    }

    if (nextPhase === 'GAME_FINISHED') {
      const latestRoom = await getRoomByCode(code);
      if (!latestRoom) return;
      const winner = (latestRoom.winnerTeam as TeamType) || 'GOOD';
      await updateRoomState(room.id, { status: 'GAME_FINISHED', winnerTeam: winner });

      const players = await getPlayersInRoom(room.id);
      const roles = await getRolesForRoom(room.id);
      const roleMap = new Map(roles.map((r) => [r.userUid, r]));

      rt.godDialogue =
        winner === 'GOOD'
          ? 'The Good Team triumphs! Every Killer has been unmasked.'
          : 'The Killers have seized the village! Darkness reigns supreme.';
      rt.godSubtext =
        'All secret roles are now revealed on the table. The Host may initiate a Rematch at any time.';

      const summaryText =
        winner === 'GOOD'
          ? `The Village defeated the Killers in ${latestRoom.roundNumber} rounds.`
          : `The Killers overwhelmed the Village in ${latestRoom.roundNumber} rounds.`;

      await recordGameHistory({
        roomId: room.id,
        roomCode: room.roomCode,
        roomName: room.name,
        winnerTeam: winner,
        totalRounds: latestRoom.roundNumber,
        playerCount: players.filter((p) => !p.isSpectator || roleMap.has(p.userUid)).length,
        summaryText,
      });

      await insertGameMessage({
        roomId: room.id,
        senderUid: 'GOD',
        senderName: 'God (Moderator)',
        channel: 'GOD',
        content: `${rt.godDialogue} (${summaryText})`,
        roundNumber: latestRoom.roundNumber,
      });

      await logGameEvent({
        roomId: room.id,
        roundNumber: latestRoom.roundNumber,
        phase: 'GAME_FINISHED',
        eventType: 'GAME_OVER',
        publicText: summaryText,
      });

      for (const p of players) {
        if (!p.isBot) {
          const r = roleMap.get(p.userUid);
          if (r) {
            await incrementUserStats(p.userUid, r.team === winner);
          }
        }
      }

      await broadcastRoomState(code);
      return;
    }
  }

  async function resolveDayVoting(roomCode: string) {
    const code = roomCode.toUpperCase();
    const room = await getRoomByCode(code);
    if (!room || room.status !== 'VOTING') return;

    const rt = getOrCreateRuntime(code, room.id);
    const votes = await getVotesForRound(room.id, room.roundNumber, room.tieVoteRound);
    const players = await getPlayersInRoom(room.id);

    const tallies: Record<string, number> = {};
    for (const v of votes) {
      tallies[v.targetUid] = (tallies[v.targetUid] || 0) + 1;
    }
    rt.lastVoteTallies = tallies;

    let highestCount = 0;
    let topCandidates: string[] = [];

    for (const [uid, count] of Object.entries(tallies)) {
      if (count > highestCount) {
        highestCount = count;
        topCandidates = [uid];
      } else if (count === highestCount && count > 0) {
        topCandidates.push(uid);
      }
    }

    if (highestCount === 0 || topCandidates.length > 1) {
      // Tie or zero votes
      rt.eliminatedPlayerUid = null;
      if (room.tieVoteRound === 0 && highestCount > 0) {
        await updateRoomState(room.id, { tieVoteRound: 1 });
        rt.godDialogue = 'The ballot is tied! God decrees a single revote.';
        rt.godSubtext =
          'If the second ballot also ends in a tie, no villager will be eliminated today.';
        await insertGameMessage({
          roomId: room.id,
          senderUid: 'GOD',
          senderName: 'God (Moderator)',
          channel: 'GOD',
          content: 'Voting resulted in a tie! A revote will now take place.',
          roundNumber: room.roundNumber,
        });
        await logGameEvent({
          roomId: room.id,
          roundNumber: room.roundNumber,
          phase: 'TIE_RESOLUTION',
          eventType: 'VOTE_TIED_REVOTE',
          publicText: 'Ballot tied. God called a tie-breaker revote.',
        });
        await transitionToPhase(code, 'TIE_RESOLUTION');
      } else {
        await updateRoomState(room.id, { tieVoteRound: 2 });
        rt.godDialogue =
          highestCount === 0
            ? 'No ballots were cast. Nobody is eliminated today.'
            : 'The second ballot is also tied! Nobody is eliminated today.';
        rt.godSubtext = 'The village remains deadlocked as night approaches.';
        await insertGameMessage({
          roomId: room.id,
          senderUid: 'GOD',
          senderName: 'God (Moderator)',
          channel: 'GOD',
          content: rt.godDialogue,
          roundNumber: room.roundNumber,
        });
        await logGameEvent({
          roomId: room.id,
          roundNumber: room.roundNumber,
          phase: 'TIE_RESOLUTION',
          eventType: 'VOTE_TIED_NO_ELIMINATION',
          publicText: rt.godDialogue,
        });
        await transitionToPhase(code, 'TIE_RESOLUTION');
      }
      return;
    }

    // Unique highest candidate -> Eliminate!
    const targetUid = topCandidates[0];
    rt.eliminatedPlayerUid = targetUid;
    await updatePlayerFields(room.id, targetUid, {
      isAlive: false,
      isSpectator: true,
    });

    const targetPlayer = players.find((p) => p.userUid === targetUid);
    await insertGameMessage({
      roomId: room.id,
      senderUid: 'GOD',
      senderName: 'God (Moderator)',
      channel: 'GOD',
      content: `The village has spoken. ${targetPlayer?.displayName || 'A player'} was eliminated with ${highestCount} vote${highestCount > 1 ? 's' : ''}. Their role remains secret.`,
      roundNumber: room.roundNumber,
    });
    await logGameEvent({
      roomId: room.id,
      roundNumber: room.roundNumber,
      phase: 'ELIMINATION',
      eventType: 'PLAYER_ELIMINATED',
      publicText: `${targetPlayer?.displayName || 'Player'} was eliminated by village vote (${highestCount} votes).`,
    });

    await transitionToPhase(code, 'ELIMINATION');
  }

  async function checkEarlyNightTurnCompletion(roomCode: string) {
    const room = await getRoomByCode(roomCode);
    if (!room) return;
    const players = await getPlayersInRoom(room.id);
    const roles = await getRolesForRoom(room.id);
    const actions = await getNightActionsForRound(room.id, room.roundNumber);
    const livingPlayers = players.filter((p) => p.isAlive && !p.isSpectator);

    if (room.status === 'KILLER_TURN') {
      const livingKillers = livingPlayers.filter(
        (p) => roles.find((r) => r.userUid === p.userUid)?.role === 'KILLER'
      );
      const killerVotedUids = new Set(
        actions.filter((a) => a.actionType === 'KILL_VOTE').map((a) => a.actorUid)
      );
      if (
        livingKillers.length > 0 &&
        livingKillers.every((k) => killerVotedUids.has(k.userUid))
      ) {
        await transitionToPhase(roomCode, 'HEALER_TURN');
      }
    } else if (room.status === 'HEALER_TURN') {
      const livingHealers = livingPlayers.filter(
        (p) => roles.find((r) => r.userUid === p.userUid)?.role === 'HEALER'
      );
      const healerActedUids = new Set(
        actions.filter((a) => a.actionType === 'PROTECT').map((a) => a.actorUid)
      );
      if (
        livingHealers.length > 0 &&
        livingHealers.every((h) => healerActedUids.has(h.userUid))
      ) {
        await transitionToPhase(roomCode, 'DETECTIVE_TURN');
      }
    } else if (room.status === 'DETECTIVE_TURN') {
      const livingDetectives = livingPlayers.filter(
        (p) => roles.find((r) => r.userUid === p.userUid)?.role === 'DETECTIVE'
      );
      const detectiveActedUids = new Set(
        actions.filter((a) => a.actionType === 'INVESTIGATE').map((a) => a.actorUid)
      );
      if (
        livingDetectives.length > 0 &&
        livingDetectives.every((d) => detectiveActedUids.has(d.userUid))
      ) {
        // Wait 2.2 seconds so the Detective client sees their investigation result animation before the room advances
        setTimeout(async () => {
          const currentRoom = await getRoomByCode(roomCode);
          if (currentRoom && currentRoom.status === 'DETECTIVE_TURN') {
            io.to(`room:${roomCode.toUpperCase()}`).emit('DetectiveTurnEnded');
            io.to(`room:${roomCode.toUpperCase()}`).emit('detective:turn-ended');
            await transitionToPhase(roomCode, 'NIGHT_ACTION_RESOLUTION');
          }
        }, 2200);
      }
    }
  }

  async function checkEarlyVotingCompletion(roomCode: string) {
    const room = await getRoomByCode(roomCode);
    if (!room || room.status !== 'VOTING') return;
    const players = await getPlayersInRoom(room.id);
    const votes = await getVotesForRound(room.id, room.roundNumber, room.tieVoteRound);
    const livingPlayers = players.filter((p) => p.isAlive && !p.isSpectator);
    const votedUids = new Set(votes.map((v) => v.voterUid));

    if (livingPlayers.length > 0 && livingPlayers.every((p) => votedUids.has(p.userUid))) {
      await resolveDayVoting(roomCode);
    }
  }

  // ==================== REST API ROUTES ====================

  app.post('/api/auth/guest', async (req, res) => {
    try {
      const rawName = String(req.body?.displayName || '').trim();
      const displayName = rawName || `Villager_${Math.floor(1000 + Math.random() * 9000)}`;
      const guestUid = `guest_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
      const email = `${guestUid}@guest.local`;
      const avatarUrl = req.body?.avatarUrl || null;

      const userRecord = await upsertUser(guestUid, email, displayName, avatarUrl);
      const token = createGuestToken({ uid: guestUid, displayName, email, avatarUrl });

      res.json({ user: userRecord, token });
    } catch (error: any) {
      console.error('Error creating guest session:', error);
      res.status(500).json({ error: error.message || 'Failed to create guest session' });
    }
  });

  app.post('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const u = req.user!;
      const displayName =
        req.body?.displayName || u.name || u.email?.split('@')[0] || 'Villager';
      const userRecord = await upsertUser(
        u.uid,
        u.email || `${u.uid}@covenant.local`,
        displayName,
        u.picture || null
      );
      res.json({ user: userRecord });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to sync user profile' });
    }
  });

  app.get('/api/rooms', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const rooms = await listActiveRooms();
      const history = await listRecentGameHistory();
      res.json({ rooms, history });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to fetch rooms' });
    }
  });

  app.post('/api/rooms', requireAuth, async (req: AuthRequest, res) => {
    try {
      const u = req.user!;
      const userProfile = await upsertUser(
        u.uid,
        u.email || `${u.uid}@covenant.local`,
        req.body?.displayName || u.name || u.email?.split('@')[0] || 'Villager',
        u.picture || null
      );

      const roomCode = generateRoomCode();
      const room = await createRoomRecord({
        roomCode,
        name: (req.body?.name || `${userProfile.displayName}'s Village`).slice(0, 48),
        hostUid: u.uid,
        passwordHash: req.body?.password ? String(req.body.password).trim() : null,
        maxPlayers: Math.min(12, Math.max(4, Number(req.body?.maxPlayers) || 8)),
        killerCount: Math.min(3, Math.max(1, Number(req.body?.killerCount) || 2)),
        healerCount: 1,
        discussionSeconds: Math.min(120, Math.max(20, Number(req.body?.discussionSeconds) || 45)),
        nightActionSeconds: Math.min(60, Math.max(15, Number(req.body?.nightActionSeconds) || 25)),
        votingSeconds: Math.min(60, Math.max(15, Number(req.body?.votingSeconds) || 30)),
        videoChatEnabled: req.body?.videoChatEnabled !== false,
        aiNarrationEnabled: req.body?.aiNarrationEnabled !== false,
      });

      await addOrUpdatePlayerInRoom({
        roomId: room.id,
        userUid: u.uid,
        displayName: userProfile.displayName,
        avatarUrl: userProfile.avatarUrl,
        isHost: true,
        isReady: true,
        seatIndex: 0,
      });

      getOrCreateRuntime(room.roomCode, room.id);
      await logGameEvent({
        roomId: room.id,
        roundNumber: 0,
        phase: 'WAITING_LOBBY',
        eventType: 'ROOM_CREATED',
        publicText: `${userProfile.displayName} founded room ${room.roomCode}.`,
      });

      res.json({ roomCode: room.roomCode });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to create room' });
    }
  });

  app.post('/api/rooms/join', requireAuth, async (req: AuthRequest, res) => {
    try {
      const u = req.user!;
      const roomCode = String(req.body?.roomCode || '').trim().toUpperCase();
      const password = String(req.body?.password || '').trim();

      const room = await getRoomByCode(roomCode);
      if (!room) {
        return res.status(404).json({ error: 'Room code not found.' });
      }

      if (room.passwordHash && room.passwordHash !== password) {
        return res.status(403).json({ error: 'Incorrect room password.' });
      }

      const userProfile = await upsertUser(
        u.uid,
        u.email || `${u.uid}@covenant.local`,
        req.body?.displayName || u.name || u.email?.split('@')[0] || 'Villager',
        u.picture || null
      );

      const players = await getPlayersInRoom(room.id);
      const existing = players.find((p) => p.userUid === u.uid);

      if (!existing) {
        const activePlayers = players.filter((p) => !p.isSpectator);
        const joinAsSpectator =
          room.status !== 'WAITING_LOBBY' || activePlayers.length >= room.maxPlayers;

        await addOrUpdatePlayerInRoom({
          roomId: room.id,
          userUid: u.uid,
          displayName: userProfile.displayName,
          avatarUrl: userProfile.avatarUrl,
          isHost: false,
          isReady: false,
          isSpectator: joinAsSpectator,
          seatIndex: players.length,
        });
      } else {
        await updatePlayerFields(room.id, u.uid, { isConnected: true });
      }

      res.json({ roomCode: room.roomCode });
    } catch (error: any) {
      res.status(500).json({ error: error.message || 'Failed to join room' });
    }
  });

  // ==================== REAL-TIME SIGNALR-STYLE HUB OVER SOCKET.IO ====================

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) {
        return next(new Error('Unauthorized: Missing auth token'));
      }

      if (typeof token === 'string' && token.startsWith('guest_token_')) {
        const guestData = parseGuestToken(token);
        if (guestData) {
          socket.data.uid = guestData.uid;
          socket.data.displayName =
            socket.handshake.auth?.displayName || guestData.name || 'Guest Villager';
          return next();
        }
        return next(new Error('Unauthorized: Invalid guest token'));
      }

      const decoded = await adminAuth.verifyIdToken(token);
      socket.data.uid = decoded.uid;
      socket.data.displayName =
        socket.handshake.auth?.displayName ||
        decoded.name ||
        decoded.email?.split('@')[0] ||
        'Villager';
      next();
    } catch (err) {
      next(new Error('Unauthorized: Invalid authentication token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const uid: string = socket.data.uid;
    const displayName: string = socket.data.displayName;

    socketToUser.set(socket.id, { uid, displayName, roomCode: null });
    if (!userSockets.has(uid)) {
      userSockets.set(uid, new Set());
    }
    userSockets.get(uid)!.add(socket.id);

    // 1. Join Room Hub
    socket.on('room:join', async ({ roomCode }: { roomCode: string }) => {
      try {
        const code = String(roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        if (!room) {
          socket.emit('game:error', { message: 'Room no longer exists.' });
          return;
        }

        const prev = socketToUser.get(socket.id);
        if (prev?.roomCode && prev.roomCode !== code) {
          socket.leave(`room:${prev.roomCode}`);
        }

        socketToUser.set(socket.id, { uid, displayName, roomCode: code });
        socket.join(`room:${code}`);

        await updatePlayerFields(room.id, uid, { isConnected: true });
        await broadcastRoomState(code);
      } catch (err: any) {
        socket.emit('game:error', { message: err.message || 'Failed to join room channel.' });
      }
    });

    // 2. Leave Room
    socket.on('room:leave', async ({ roomCode }: { roomCode: string }) => {
      try {
        const code = String(roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        socket.leave(`room:${code}`);
        socketToUser.set(socket.id, { uid, displayName, roomCode: null });

        if (!room) return;
        const rt = getOrCreateRuntime(code, room.id);
        rt.mediaStates.delete(uid);

        if (room.status === 'WAITING_LOBBY') {
          await removePlayerFromRoom(room.id, uid);
          const remaining = await getPlayersInRoom(room.id);
          const humanRemaining = remaining.filter((p) => !p.isBot);
          if (humanRemaining.length === 0) {
            clearRoomTimers(rt);
            roomRuntimes.delete(code);
            await deleteRoomById(room.id);
            return;
          }
          if (room.hostUid === uid) {
            const nextHost = humanRemaining[0];
            await updateRoomState(room.id, { hostUid: nextHost.userUid });
            await updatePlayerFields(room.id, nextHost.userUid, { isHost: true, isReady: true });
          }
        } else {
          await updatePlayerFields(room.id, uid, { isConnected: false });
        }

        await broadcastRoomState(code);
      } catch (err) {
        console.error('Error in room:leave:', err);
      }
    });

    // 3. Toggle Ready Status
    socket.on('player:toggle-ready', async ({ roomCode }: { roomCode: string }) => {
      try {
        const code = String(roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        if (!room || room.status !== 'WAITING_LOBBY') return;

        const players = await getPlayersInRoom(room.id);
        const me = players.find((p) => p.userUid === uid);
        if (!me) return;

        await updatePlayerFields(room.id, uid, { isReady: !me.isReady });
        await broadcastRoomState(code);
      } catch (err: any) {
        socket.emit('game:error', { message: err.message || 'Could not update ready state.' });
      }
    });

    // 4. Host Add/Remove AI Bot Players (for instant full-village testing & play)
    socket.on('host:add-bots', async ({ roomCode, count }: { roomCode: string; count: number }) => {
      try {
        const code = String(roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        if (!room || room.hostUid !== uid || room.status !== 'WAITING_LOBBY') return;

        const players = await getPlayersInRoom(room.id);
        const activeCount = players.filter((p) => !p.isSpectator).length;
        const slotsAvailable = Math.max(0, room.maxPlayers - activeCount);
        const toAdd = Math.min(slotsAvailable, Math.max(1, count || 1));

        const existingNames = new Set(players.map((p) => p.displayName));
        let added = 0;

        for (const candidateName of BOT_NAMES) {
          if (added >= toAdd) break;
          if (existingNames.has(candidateName)) continue;
          const botUid = `bot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
          await addOrUpdatePlayerInRoom({
            roomId: room.id,
            userUid: botUid,
            displayName: candidateName,
            isBot: true,
            isHost: false,
            isReady: true,
            seatIndex: players.length + added,
          });
          existingNames.add(candidateName);
          added++;
        }

        await broadcastRoomState(code);
      } catch (err: any) {
        socket.emit('game:error', { message: err.message || 'Could not add village bots.' });
      }
    });

    socket.on('host:clear-bots', async ({ roomCode }: { roomCode: string }) => {
      try {
        const code = String(roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        if (!room || room.hostUid !== uid || room.status !== 'WAITING_LOBBY') return;

        const players = await getPlayersInRoom(room.id);
        for (const p of players.filter((pl) => pl.isBot)) {
          await removePlayerFromRoom(room.id, p.userUid);
        }
        await broadcastRoomState(code);
      } catch (err: any) {
        socket.emit('game:error', { message: err.message || 'Could not remove bots.' });
      }
    });

    // 5. Host Update Room Settings
    socket.on(
      'host:update-settings',
      async ({
        roomCode,
        settings,
      }: {
        roomCode: string;
        settings: Partial<{
          maxPlayers: number;
          killerCount: number;
          discussionSeconds: number;
          nightActionSeconds: number;
          votingSeconds: number;
          videoChatEnabled: boolean;
          aiNarrationEnabled: boolean;
        }>;
      }) => {
        try {
          const code = String(roomCode || '').toUpperCase();
          const room = await getRoomByCode(code);
          if (!room || room.hostUid !== uid || room.status !== 'WAITING_LOBBY') return;

          await updateRoomState(room.id, {
            maxPlayers: settings.maxPlayers
              ? Math.min(12, Math.max(4, Number(settings.maxPlayers)))
              : room.maxPlayers,
            killerCount: settings.killerCount
              ? Math.min(3, Math.max(1, Number(settings.killerCount)))
              : room.killerCount,
            discussionSeconds: settings.discussionSeconds
              ? Math.min(120, Math.max(20, Number(settings.discussionSeconds)))
              : room.discussionSeconds,
            nightActionSeconds: settings.nightActionSeconds
              ? Math.min(60, Math.max(15, Number(settings.nightActionSeconds)))
              : room.nightActionSeconds,
            votingSeconds: settings.votingSeconds
              ? Math.min(60, Math.max(15, Number(settings.votingSeconds)))
              : room.votingSeconds,
            videoChatEnabled:
              typeof settings.videoChatEnabled === 'boolean'
                ? settings.videoChatEnabled
                : room.videoChatEnabled,
            aiNarrationEnabled:
              typeof settings.aiNarrationEnabled === 'boolean'
                ? settings.aiNarrationEnabled
                : room.aiNarrationEnabled,
          });
          await broadcastRoomState(code);
        } catch (err: any) {
          socket.emit('game:error', { message: err.message || 'Failed to update settings.' });
        }
      }
    );

    // 6. Host Start Game
    socket.on('host:start-game', async ({ roomCode }: { roomCode: string }) => {
      try {
        const code = String(roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        if (!room || room.hostUid !== uid || room.status !== 'WAITING_LOBBY') return;

        const players = (await getPlayersInRoom(room.id)).filter((p) => !p.isSpectator);
        if (players.length < 4) {
          socket.emit('game:error', {
            message: 'At least 4 players are required to start Mafia (use "Add Village Bots" to fill seats!).',
          });
          return;
        }

        const unready = players.filter((p) => !p.isReady && p.userUid !== room.hostUid);
        if (unready.length > 0) {
          socket.emit('game:error', {
            message: `Waiting for ${unready.map((u) => u.displayName).join(', ')} to mark Ready.`,
          });
          return;
        }

        await transitionToPhase(code, 'PLAYER_READY_CHECK');
      } catch (err: any) {
        socket.emit('game:error', { message: err.message || 'Failed to start game.' });
      }
    });

    // Dedicated investigation logic for Detective (Confidential, strictly server-authoritative)
    async function handleInvestigationSubmission(roomCode: string, targetUid: string) {
      const code = String(roomCode || '').toUpperCase();
      const room = await getRoomByCode(code);
      if (!room) return;

      if (room.status !== 'DETECTIVE_TURN') {
        socket.emit('game:error', {
          message: 'Investigation is only permitted during the Detective turn.',
        });
        return;
      }

      const players = await getPlayersInRoom(room.id);
      const roles = await getRolesForRoom(room.id);
      const actor = players.find((p) => p.userUid === uid);
      const target = players.find((p) => p.userUid === targetUid);
      const actorRole = roles.find((r) => r.userUid === uid)?.role as RoleType | undefined;

      if (!actor || !actor.isAlive || actor.isSpectator) {
        socket.emit('game:error', {
          message: 'Eliminated players cannot perform investigations.',
        });
        return;
      }

      if (actorRole !== 'DETECTIVE') {
        socket.emit('game:error', {
          message: 'Only the living Detective can investigate players.',
        });
        return;
      }

      if (!target || !target.isAlive || target.isSpectator) {
        socket.emit('game:error', {
          message: 'Selected target must be a living player in this room.',
        });
        return;
      }

      if (targetUid === uid) {
        socket.emit('game:error', {
          message: 'The Detective cannot investigate themselves! Choose another living villager.',
        });
        return;
      }

      // Prevent duplicate submission in current round
      const currentNightActions = await getNightActionsForRound(room.id, room.roundNumber);
      const existingInvestigation = currentNightActions.find(
        (a) => a.actorUid === uid && a.actionType === 'INVESTIGATE'
      );
      if (existingInvestigation) {
        socket.emit('game:error', {
          message: 'You have already submitted an investigation for this night.',
        });
        return;
      }

      const targetRole = roles.find((r) => r.userUid === targetUid)?.role as RoleType | undefined;
      const result: InvestigationResult = targetRole === 'KILLER' ? 'KILLER' : 'NOT_KILLER';

      await recordNightAction({
        roomId: room.id,
        roundNumber: room.roundNumber,
        actorUid: uid,
        actorRole: 'DETECTIVE',
        actionType: 'INVESTIGATE',
        targetUid,
      });

      const resultPayload: InvestigationResultDTO = {
        targetUid,
        targetName: target.displayName,
        result,
        roundNumber: room.roundNumber,
        timestamp: new Date().toISOString(),
      };

      // Exclusively send result to authenticated Detective connection(s) — NEVER to room!
      const detectiveSockets = userSockets.get(uid);
      if (detectiveSockets) {
        for (const sId of detectiveSockets) {
          io.to(sId).emit('InvestigationResult', resultPayload);
          io.to(sId).emit('detective:investigation-result', resultPayload);
          io.to(sId).emit('DetectiveTurnCompleted', { targetUid, roundNumber: room.roundNumber });
          io.to(sId).emit('detective:turn-completed', { targetUid, roundNumber: room.roundNumber });
        }
      }

      await logGameEvent({
        roomId: room.id,
        roundNumber: room.roundNumber,
        phase: 'DETECTIVE_TURN',
        eventType: 'DETECTIVE_INVESTIGATION_SUBMITTED',
        publicText: 'The Detective conducted their secret night investigation.',
      });

      await broadcastRoomState(code);
      await checkEarlyNightTurnCompletion(code);
    }

    // 7. Night Action Submission (Strictly validated server-side for Killer, Healer, Detective)
    socket.on(
      'night:submit-action',
      async ({ roomCode, targetUid }: { roomCode: string; targetUid: string }) => {
        try {
          const code = String(roomCode || '').toUpperCase();
          const room = await getRoomByCode(code);
          if (!room) return;

          const players = await getPlayersInRoom(room.id);
          const roles = await getRolesForRoom(room.id);
          const actor = players.find((p) => p.userUid === uid);
          const target = players.find((p) => p.userUid === targetUid);
          const actorRole = roles.find((r) => r.userUid === uid)?.role as RoleType | undefined;

          if (!actor || !actor.isAlive || actor.isSpectator) {
            socket.emit('game:error', { message: 'Eliminated players cannot perform night actions.' });
            return;
          }
          if (!target || !target.isAlive || target.isSpectator) {
            socket.emit('game:error', { message: 'Selected target must be a living player.' });
            return;
          }

          if (room.status === 'KILLER_TURN') {
            if (actorRole !== 'KILLER') {
              socket.emit('game:error', { message: 'Only living Killers can act during the Killer turn.' });
              return;
            }
            await recordNightAction({
              roomId: room.id,
              roundNumber: room.roundNumber,
              actorUid: uid,
              actorRole: 'KILLER',
              actionType: 'KILL_VOTE',
              targetUid,
            });
            await broadcastRoomState(code);
            await checkEarlyNightTurnCompletion(code);
          } else if (room.status === 'HEALER_TURN') {
            if (actorRole !== 'HEALER') {
              socket.emit('game:error', { message: 'Only the Healer can protect a player during the Healer turn.' });
              return;
            }
            // Rule: Healer cannot protect themselves!
            if (targetUid === uid) {
              socket.emit('game:error', {
                message: 'The Healer cannot protect themselves! Choose another living player.',
              });
              return;
            }
            await recordNightAction({
              roomId: room.id,
              roundNumber: room.roundNumber,
              actorUid: uid,
              actorRole: 'HEALER',
              actionType: 'PROTECT',
              targetUid,
            });
            await broadcastRoomState(code);
            await checkEarlyNightTurnCompletion(code);
          } else if (room.status === 'DETECTIVE_TURN') {
            await handleInvestigationSubmission(code, targetUid);
          } else {
            socket.emit('game:error', { message: 'Night actions are not permitted in the current phase.' });
          }
        } catch (err: any) {
          socket.emit('game:error', { message: err.message || 'Failed to submit night action.' });
        }
      }
    );

    // 7b. Player to Server InvestigatePlayer Event
    socket.on(
      'InvestigatePlayer',
      async ({ roomCode, targetUid }: { roomCode: string; targetUid: string }) => {
        try {
          await handleInvestigationSubmission(roomCode, targetUid);
        } catch (err: any) {
          socket.emit('game:error', { message: err.message || 'Failed to submit investigation.' });
        }
      }
    );

    // 8. Daytime Voting Submission (Server-side validated)
    socket.on(
      'day:submit-vote',
      async ({ roomCode, targetUid }: { roomCode: string; targetUid: string }) => {
        try {
          const code = String(roomCode || '').toUpperCase();
          const room = await getRoomByCode(code);
          if (!room || room.status !== 'VOTING') {
            socket.emit('game:error', { message: 'Voting is not currently active.' });
            return;
          }

          if (targetUid === uid) {
            socket.emit('game:error', { message: 'You cannot vote for yourself.' });
            return;
          }

          const players = await getPlayersInRoom(room.id);
          const voter = players.find((p) => p.userUid === uid);
          const target = players.find((p) => p.userUid === targetUid);

          if (!voter || !voter.isAlive || voter.isSpectator) {
            socket.emit('game:error', { message: 'Eliminated players cannot vote.' });
            return;
          }
          if (!target || !target.isAlive || target.isSpectator) {
            socket.emit('game:error', { message: 'You can only vote for living players.' });
            return;
          }

          await recordDayVote({
            roomId: room.id,
            roundNumber: room.roundNumber,
            tieRound: room.tieVoteRound,
            voterUid: uid,
            targetUid,
          });

          await broadcastRoomState(code);
          await checkEarlyVotingCompletion(code);
        } catch (err: any) {
          socket.emit('game:error', { message: err.message || 'Failed to cast vote.' });
        }
      }
    );

    // 9. Multi-Channel Text Chat (Public, Killer Private, Spectator)
    socket.on(
      'chat:send',
      async ({
        roomCode,
        channel,
        content,
      }: {
        roomCode: string;
        channel: ChatChannel;
        content: string;
      }) => {
        try {
          const code = String(roomCode || '').toUpperCase();
          const trimmed = String(content || '').trim().slice(0, 400);
          if (!trimmed) return;

          const room = await getRoomByCode(code);
          if (!room) return;

          const players = await getPlayersInRoom(room.id);
          const roles = await getRolesForRoom(room.id);
          const sender = players.find((p) => p.userUid === uid);
          if (!sender) return;

          const senderRole = roles.find((r) => r.userUid === uid)?.role as RoleType | undefined;
          const phase = room.status as GamePhase;

          if (channel === 'KILLER') {
            // Strictly living Killers only
            if (senderRole !== 'KILLER' || !sender.isAlive || sender.isSpectator) {
              socket.emit('game:error', {
                message: 'Access denied: Only living Killers can use the Killer Private Channel.',
              });
              return;
            }
          } else if (channel === 'PUBLIC') {
            if (!sender.isAlive || sender.isSpectator) {
              socket.emit('game:error', {
                message: 'Eliminated players cannot speak in Public Chat. Use the Spectator Channel.',
              });
              return;
            }
            const allowedPublicPhases: GamePhase[] = [
              'WAITING_LOBBY',
              'PLAYER_READY_CHECK',
              'MORNING_ANNOUNCEMENT',
              'DAYTIME_DISCUSSION',
              'VOTING',
              'TIE_RESOLUTION',
              'GAME_FINISHED',
            ];
            if (!allowedPublicPhases.includes(phase)) {
              socket.emit('game:error', {
                message: 'Public chat is silent while the village sleeps at night.',
              });
              return;
            }
          } else if (channel === 'SPECTATOR') {
            if (sender.isAlive && !sender.isSpectator && phase !== 'GAME_FINISHED') {
              socket.emit('game:error', {
                message: 'Living players cannot access the Spectator Channel.',
              });
              return;
            }
          } else {
            return;
          }

          await insertGameMessage({
            roomId: room.id,
            senderUid: uid,
            senderName: sender.displayName,
            channel,
            content: trimmed,
            roundNumber: room.roundNumber,
          });

          await broadcastRoomState(code);
        } catch (err: any) {
          socket.emit('game:error', { message: err.message || 'Failed to send message.' });
        }
      }
    );

    // 10. Rematch Functionality
    socket.on('host:rematch', async ({ roomCode }: { roomCode: string }) => {
      try {
        const code = String(roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        if (!room || room.hostUid !== uid) return;

        const rt = getOrCreateRuntime(code, room.id);
        clearRoomTimers(rt);
        rt.eliminatedPlayerUid = null;
        rt.lastVoteTallies = null;
        rt.godDialogue = 'The table has been reset for a new Covenant. Mark yourselves Ready!';
        rt.godSubtext = 'All roles and fates will be freshly shuffled once the Host begins.';

        await resetRoomForRematch(room.id);
        await updatePlayerFields(room.id, uid, { isReady: true });
        const players = await getPlayersInRoom(room.id);
        for (const p of players.filter((pl) => pl.isBot)) {
          await updatePlayerFields(room.id, p.userUid, { isReady: true });
        }

        await broadcastRoomState(code);
      } catch (err: any) {
        socket.emit('game:error', { message: err.message || 'Failed to start rematch.' });
      }
    });

    // 11. WebRTC Signaling via Real-Time Hub (Strictly authorized per channel & phase)
    socket.on(
      'webrtc:update-media',
      async ({
        roomCode,
        cameraEnabled,
        micEnabled,
      }: {
        roomCode: string;
        cameraEnabled: boolean;
        micEnabled: boolean;
      }) => {
        try {
          const code = String(roomCode || '').toUpperCase();
          const room = await getRoomByCode(code);
          if (!room || !room.videoChatEnabled) return;

          const players = await getPlayersInRoom(room.id);
          const roles = await getRolesForRoom(room.id);
          const me = players.find((p) => p.userUid === uid);
          if (!me || !me.isAlive || me.isSpectator) {
            socket.emit('webrtc:force-disconnect', {
              reason: 'Spectators and eliminated players cannot transmit audio or video.',
            });
            return;
          }

          const myRole = (roles.find((r) => r.userUid === uid)?.role as RoleType) || null;
          const allowedChannel = computeAllowedWebRTCChannel(
            room.status as GamePhase,
            room.videoChatEnabled,
            me.isAlive,
            me.isSpectator,
            myRole
          );

          if (allowedChannel === 'NONE') {
            socket.emit('webrtc:force-disconnect', {
              reason: 'Video and voice transmission are disabled during this phase.',
            });
            return;
          }

          const rt = getOrCreateRuntime(code, room.id);
          if (!cameraEnabled && !micEnabled) {
            rt.mediaStates.delete(uid);
          } else {
            rt.mediaStates.set(uid, {
              userUid: uid,
              displayName: me.displayName,
              channel: allowedChannel,
              cameraEnabled,
              micEnabled,
              connectionQuality: 'excellent',
            });
          }

          await broadcastRoomState(code);
        } catch (err) {
          console.error('Error in webrtc:update-media:', err);
        }
      }
    );

    socket.on('webrtc:signal', async (payload: WebRTCPeerSignal) => {
      try {
        const code = String(payload.roomCode || '').toUpperCase();
        const room = await getRoomByCode(code);
        if (!room || !room.videoChatEnabled) return;

        const players = await getPlayersInRoom(room.id);
        const roles = await getRolesForRoom(room.id);
        const sender = players.find((p) => p.userUid === uid);
        const recipient = players.find((p) => p.userUid === payload.toUid);
        if (!sender || !recipient || !sender.isAlive || !recipient.isAlive) return;

        const senderRole = (roles.find((r) => r.userUid === uid)?.role as RoleType) || null;
        const recipientRole =
          (roles.find((r) => r.userUid === payload.toUid)?.role as RoleType) || null;

        const senderChannel = computeAllowedWebRTCChannel(
          room.status as GamePhase,
          room.videoChatEnabled,
          sender.isAlive,
          sender.isSpectator,
          senderRole
        );
        const recipientChannel = computeAllowedWebRTCChannel(
          room.status as GamePhase,
          room.videoChatEnabled,
          recipient.isAlive,
          recipient.isSpectator,
          recipientRole
        );

        // Both peers must be authorized for the exact same active WebRTC channel
        if (senderChannel === 'NONE' || senderChannel !== recipientChannel) {
          return;
        }

        const targetSocketIds = userSockets.get(payload.toUid);
        if (targetSocketIds) {
          for (const targetSid of targetSocketIds) {
            io.to(targetSid).emit('webrtc:signal', {
              ...payload,
              fromUid: uid,
              fromName: sender.displayName,
              channel: senderChannel,
            });
          }
        }
      } catch (err) {
        console.error('Error forwarding WebRTC signal:', err);
      }
    });

    socket.on('disconnect', async () => {
      const meta = socketToUser.get(socket.id);
      socketToUser.delete(socket.id);
      const set = userSockets.get(uid);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) userSockets.delete(uid);
      }

      if (meta?.roomCode) {
        const room = await getRoomByCode(meta.roomCode);
        if (room) {
          const rt = getOrCreateRuntime(meta.roomCode, room.id);
          rt.mediaStates.delete(uid);
          await updatePlayerFields(room.id, uid, { isConnected: false });
          await broadcastRoomState(meta.roomCode);
        }
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Covenant of Shadows — Online Mafia server running on http://localhost:${PORT}`);
  });
}

startMain().catch((err) => {
  console.error('Fatal server startup error:', err);
});
