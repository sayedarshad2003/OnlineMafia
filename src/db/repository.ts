import { getPool, sql } from './index.ts';
import type { ChatChannel, GamePhase, RoleType, TeamType } from '../types/game.ts';

function toDate(val: any): Date {
  if (val instanceof Date) return val;
  if (!val) return new Date();
  return new Date(val);
}

export interface DbUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  gamesPlayed: number;
  gamesWon: number;
  createdAt: Date;
}

export interface DbRoom {
  id: number;
  roomCode: string;
  name: string;
  hostUid: string;
  passwordHash: string | null;
  status: GamePhase;
  roundNumber: number;
  tieVoteRound: number;
  maxPlayers: number;
  killerCount: number;
  healerCount: number;
  discussionSeconds: number;
  nightActionSeconds: number;
  votingSeconds: number;
  videoChatEnabled: boolean;
  aiNarrationEnabled: boolean;
  winnerTeam: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface DbPlayer {
  id: number;
  roomId: number;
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
  joinedAt: Date;
}

export interface DbRole {
  id: number;
  roomId: number;
  userUid: string;
  role: RoleType;
  team: TeamType;
  assignedAt: Date;
}

export interface DbAction {
  id: number;
  roomId: number;
  roundNumber: number;
  actorUid: string;
  actorRole: RoleType;
  actionType: 'KILL_VOTE' | 'PROTECT' | 'INVESTIGATE';
  targetUid: string;
  createdAt: Date;
}

export interface DbVote {
  id: number;
  roomId: number;
  roundNumber: number;
  tieRound: number;
  voterUid: string;
  targetUid: string;
  createdAt: Date;
}

export interface DbMessage {
  id: number;
  roomId: number;
  senderUid: string;
  senderName: string;
  channel: ChatChannel;
  content: string;
  roundNumber: number;
  createdAt: Date;
}

export interface DbEvent {
  id: number;
  roomId: number;
  roundNumber: number;
  phase: GamePhase;
  eventType: string;
  publicText: string;
  secretMetadata: string | null;
  createdAt: Date;
}

function mapUser(row: any): DbUser {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url || null,
    gamesPlayed: Number(row.games_played || 0),
    gamesWon: Number(row.games_won || 0),
    createdAt: toDate(row.created_at),
  };
}

function mapRoom(row: any): DbRoom {
  return {
    id: row.id,
    roomCode: row.room_code,
    name: row.name,
    hostUid: row.host_uid,
    passwordHash: row.password_hash || null,
    status: row.status as GamePhase,
    roundNumber: Number(row.round_number || 0),
    tieVoteRound: Number(row.tie_vote_round || 0),
    maxPlayers: Number(row.max_players || 10),
    killerCount: Number(row.killer_count || 2),
    healerCount: Number(row.healer_count || 1),
    discussionSeconds: Number(row.discussion_seconds || 45),
    nightActionSeconds: Number(row.night_action_seconds || 25),
    votingSeconds: Number(row.voting_seconds || 30),
    videoChatEnabled: Boolean(row.video_chat_enabled),
    aiNarrationEnabled: Boolean(row.ai_narration_enabled),
    winnerTeam: row.winner_team || null,
    createdAt: toDate(row.created_at),
    updatedAt: toDate(row.updated_at),
  };
}

function mapPlayer(row: any): DbPlayer {
  return {
    id: row.id,
    roomId: row.room_id,
    userUid: row.user_uid,
    displayName: row.display_name,
    avatarUrl: row.avatar_url || null,
    isBot: Boolean(row.is_bot),
    isHost: Boolean(row.is_host),
    isReady: Boolean(row.is_ready),
    isAlive: Boolean(row.is_alive),
    isConnected: Boolean(row.is_connected),
    isSpectator: Boolean(row.is_spectator),
    seatIndex: Number(row.seat_index || 0),
    joinedAt: toDate(row.joined_at),
  };
}

export async function upsertUser(
  uid: string,
  email: string,
  displayName: string,
  avatarUrl?: string | null
): Promise<DbUser> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('uid', sql.NVarChar(128), uid);
    req.input('email', sql.NVarChar(256), email);
    req.input('displayName', sql.NVarChar(128), displayName || email.split('@')[0] || 'Villager');
    req.input('avatarUrl', sql.NVarChar(512), avatarUrl || null);

    const result = await req.query(`
      MERGE users AS target
      USING (SELECT @uid AS uid) AS source
      ON (target.uid = source.uid)
      WHEN MATCHED THEN
          UPDATE SET 
              email = @email,
              display_name = @displayName,
              avatar_url = COALESCE(@avatarUrl, target.avatar_url)
      WHEN NOT MATCHED THEN
          INSERT (uid, email, display_name, avatar_url, games_played, games_won, created_at)
          VALUES (@uid, @email, @displayName, @avatarUrl, 0, 0, GETDATE())
      OUTPUT INSERTED.id, INSERTED.uid, INSERTED.email, INSERTED.display_name, INSERTED.avatar_url, INSERTED.games_played, INSERTED.games_won, INSERTED.created_at;
    `);

    return mapUser(result.recordset[0]);
  } catch (error) {
    console.error('Database query failed in upsertUser:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}

export async function getUserByUid(uid: string): Promise<DbUser | null> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('uid', sql.NVarChar(128), uid);
    const result = await req.query(`
      SELECT TOP 1 id, uid, email, display_name, avatar_url, games_played, games_won, created_at
      FROM users
      WHERE uid = @uid;
    `);
    if (!result.recordset.length) return null;
    return mapUser(result.recordset[0]);
  } catch (error) {
    console.error('Database query failed in getUserByUid:', error);
    throw new Error('Failed to load user profile.', { cause: error });
  }
}

export async function incrementUserStats(uid: string, won: boolean): Promise<void> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('uid', sql.NVarChar(128), uid);
    req.input('won', sql.Bit, won ? 1 : 0);
    await req.query(`
      UPDATE users
      SET games_played = games_played + 1,
          games_won = games_won + CASE WHEN @won = 1 THEN 1 ELSE 0 END
      WHERE uid = @uid;
    `);
  } catch (error) {
    console.error('Database query failed in incrementUserStats:', error);
  }
}

export async function createRoomRecord(params: {
  roomCode: string;
  name: string;
  hostUid: string;
  passwordHash?: string | null;
  maxPlayers: number;
  killerCount: number;
  healerCount: number;
  discussionSeconds: number;
  nightActionSeconds: number;
  votingSeconds: number;
  videoChatEnabled: boolean;
  aiNarrationEnabled: boolean;
}): Promise<DbRoom> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomCode', sql.NVarChar(16), params.roomCode.toUpperCase());
    req.input('name', sql.NVarChar(128), params.name);
    req.input('hostUid', sql.NVarChar(128), params.hostUid);
    req.input('passwordHash', sql.NVarChar(256), params.passwordHash || null);
    req.input('maxPlayers', sql.Int, params.maxPlayers);
    req.input('killerCount', sql.Int, params.killerCount);
    req.input('healerCount', sql.Int, params.healerCount);
    req.input('discussionSeconds', sql.Int, params.discussionSeconds);
    req.input('nightActionSeconds', sql.Int, params.nightActionSeconds);
    req.input('votingSeconds', sql.Int, params.votingSeconds);
    req.input('videoChatEnabled', sql.Bit, params.videoChatEnabled ? 1 : 0);
    req.input('aiNarrationEnabled', sql.Bit, params.aiNarrationEnabled ? 1 : 0);

    const result = await req.query(`
      INSERT INTO game_rooms (
          room_code, name, host_uid, password_hash, status, round_number, tie_vote_round,
          max_players, killer_count, healer_count, discussion_seconds, night_action_seconds,
          voting_seconds, video_chat_enabled, ai_narration_enabled, winner_team, created_at, updated_at
      )
      OUTPUT INSERTED.*
      VALUES (
          @roomCode, @name, @hostUid, @passwordHash, 'WAITING_LOBBY', 0, 0,
          @maxPlayers, @killerCount, @healerCount, @discussionSeconds, @nightActionSeconds,
          @votingSeconds, @videoChatEnabled, @aiNarrationEnabled, NULL, GETDATE(), GETDATE()
      );
    `);

    return mapRoom(result.recordset[0]);
  } catch (error) {
    console.error('Database query failed in createRoomRecord:', error);
    throw new Error('Failed to create game room.', { cause: error });
  }
}

export async function getRoomByCode(roomCode: string): Promise<DbRoom | null> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomCode', sql.NVarChar(16), roomCode.toUpperCase());
    const result = await req.query(`
      SELECT TOP 1 * FROM game_rooms WHERE room_code = @roomCode;
    `);
    if (!result.recordset.length) return null;
    return mapRoom(result.recordset[0]);
  } catch (error) {
    console.error('Database query failed in getRoomByCode:', error);
    throw new Error('Failed to find game room.', { cause: error });
  }
}

export async function listActiveRooms() {
  try {
    const pool = await getPool();
    const result = await pool.request().query(`
      SELECT TOP 25 r.*,
          (SELECT COUNT(*) FROM game_players p WHERE p.room_id = r.id AND p.is_spectator = 0) AS player_count
      FROM game_rooms r
      ORDER BY r.created_at DESC;
    `);

    return result.recordset.map((r: any) => ({
      id: r.id,
      roomCode: r.room_code,
      name: r.name,
      hostUid: r.host_uid,
      status: r.status as GamePhase,
      playerCount: Number(r.player_count || 0),
      maxPlayers: Number(r.max_players || 10),
      hasPassword: Boolean(r.password_hash),
      videoChatEnabled: Boolean(r.video_chat_enabled),
      createdAt: toDate(r.created_at).toISOString(),
    }));
  } catch (error) {
    console.error('Database query failed in listActiveRooms:', error);
    throw new Error('Failed to list active rooms.', { cause: error });
  }
}

export async function updateRoomState(
  roomId: number,
  updates: Partial<{
    hostUid: string;
    status: string;
    roundNumber: number;
    tieVoteRound: number;
    winnerTeam: string | null;
    maxPlayers: number;
    killerCount: number;
    healerCount: number;
    discussionSeconds: number;
    nightActionSeconds: number;
    votingSeconds: number;
    videoChatEnabled: boolean;
    aiNarrationEnabled: boolean;
  }>
): Promise<DbRoom | null> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);

    const setClauses: string[] = ['updated_at = GETDATE()'];

    if (updates.hostUid !== undefined) {
      req.input('hostUid', sql.NVarChar(128), updates.hostUid);
      setClauses.push('host_uid = @hostUid');
    }
    if (updates.status !== undefined) {
      req.input('status', sql.NVarChar(64), updates.status);
      setClauses.push('status = @status');
    }
    if (updates.roundNumber !== undefined) {
      req.input('roundNumber', sql.Int, updates.roundNumber);
      setClauses.push('round_number = @roundNumber');
    }
    if (updates.tieVoteRound !== undefined) {
      req.input('tieVoteRound', sql.Int, updates.tieVoteRound);
      setClauses.push('tie_vote_round = @tieVoteRound');
    }
    if (updates.winnerTeam !== undefined) {
      req.input('winnerTeam', sql.NVarChar(32), updates.winnerTeam || null);
      setClauses.push('winner_team = @winnerTeam');
    }
    if (updates.maxPlayers !== undefined) {
      req.input('maxPlayers', sql.Int, updates.maxPlayers);
      setClauses.push('max_players = @maxPlayers');
    }
    if (updates.killerCount !== undefined) {
      req.input('killerCount', sql.Int, updates.killerCount);
      setClauses.push('killer_count = @killerCount');
    }
    if (updates.healerCount !== undefined) {
      req.input('healerCount', sql.Int, updates.healerCount);
      setClauses.push('healer_count = @healerCount');
    }
    if (updates.discussionSeconds !== undefined) {
      req.input('discussionSeconds', sql.Int, updates.discussionSeconds);
      setClauses.push('discussion_seconds = @discussionSeconds');
    }
    if (updates.nightActionSeconds !== undefined) {
      req.input('nightActionSeconds', sql.Int, updates.nightActionSeconds);
      setClauses.push('night_action_seconds = @nightActionSeconds');
    }
    if (updates.votingSeconds !== undefined) {
      req.input('votingSeconds', sql.Int, updates.votingSeconds);
      setClauses.push('voting_seconds = @votingSeconds');
    }
    if (updates.videoChatEnabled !== undefined) {
      req.input('videoChatEnabled', sql.Bit, updates.videoChatEnabled ? 1 : 0);
      setClauses.push('video_chat_enabled = @videoChatEnabled');
    }
    if (updates.aiNarrationEnabled !== undefined) {
      req.input('aiNarrationEnabled', sql.Bit, updates.aiNarrationEnabled ? 1 : 0);
      setClauses.push('ai_narration_enabled = @aiNarrationEnabled');
    }

    const query = `
      UPDATE game_rooms
      SET ${setClauses.join(', ')}
      OUTPUT INSERTED.*
      WHERE id = @roomId;
    `;

    const result = await req.query(query);
    if (!result.recordset.length) return null;
    return mapRoom(result.recordset[0]);
  } catch (error) {
    console.error('Database query failed in updateRoomState:', error);
    throw new Error('Failed to update room state.', { cause: error });
  }
}

export async function deleteRoomById(roomId: number): Promise<void> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    await req.query('DELETE FROM game_rooms WHERE id = @roomId;');
  } catch (error) {
    console.error('Database query failed in deleteRoomById:', error);
  }
}

export async function getPlayersInRoom(roomId: number): Promise<DbPlayer[]> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    const result = await req.query(`
      SELECT * FROM game_players
      WHERE room_id = @roomId
      ORDER BY seat_index ASC, id ASC;
    `);
    return result.recordset.map(mapPlayer);
  } catch (error) {
    console.error('Database query failed in getPlayersInRoom:', error);
    throw new Error('Failed to fetch room players.', { cause: error });
  }
}

export async function addOrUpdatePlayerInRoom(params: {
  roomId: number;
  userUid: string;
  displayName: string;
  avatarUrl?: string | null;
  isBot?: boolean;
  isHost?: boolean;
  isReady?: boolean;
  isSpectator?: boolean;
  seatIndex?: number;
}): Promise<DbPlayer> {
  try {
    const pool = await getPool();
    const checkReq = pool.request();
    checkReq.input('roomId', sql.Int, params.roomId);
    checkReq.input('userUid', sql.NVarChar(128), params.userUid);

    const existingResult = await checkReq.query(`
      SELECT TOP 1 * FROM game_players WHERE room_id = @roomId AND user_uid = @userUid;
    `);

    if (existingResult.recordset.length > 0) {
      const existing = existingResult.recordset[0];
      const updateReq = pool.request();
      updateReq.input('id', sql.Int, existing.id);
      updateReq.input('displayName', sql.NVarChar(128), params.displayName);
      updateReq.input('avatarUrl', sql.NVarChar(512), params.avatarUrl !== undefined ? params.avatarUrl : existing.avatar_url);
      updateReq.input('isHost', sql.Bit, params.isHost !== undefined ? (params.isHost ? 1 : 0) : existing.is_host);

      const updateResult = await updateReq.query(`
        UPDATE game_players
        SET display_name = @displayName,
            avatar_url = @avatarUrl,
            is_connected = 1,
            is_host = @isHost
        OUTPUT INSERTED.*
        WHERE id = @id;
      `);
      return mapPlayer(updateResult.recordset[0]);
    }

    const insertReq = pool.request();
    insertReq.input('roomId', sql.Int, params.roomId);
    insertReq.input('userUid', sql.NVarChar(128), params.userUid);
    insertReq.input('displayName', sql.NVarChar(128), params.displayName);
    insertReq.input('avatarUrl', sql.NVarChar(512), params.avatarUrl || null);
    insertReq.input('isBot', sql.Bit, params.isBot ? 1 : 0);
    insertReq.input('isHost', sql.Bit, params.isHost ? 1 : 0);
    insertReq.input('isReady', sql.Bit, params.isReady ? 1 : 0);
    insertReq.input('isSpectator', sql.Bit, params.isSpectator ? 1 : 0);
    insertReq.input('seatIndex', sql.Int, params.seatIndex ?? 0);

    const insertResult = await insertReq.query(`
      INSERT INTO game_players (
          room_id, user_uid, display_name, avatar_url, is_bot, is_host, is_ready,
          is_alive, is_connected, is_spectator, seat_index, joined_at
      )
      OUTPUT INSERTED.*
      VALUES (
          @roomId, @userUid, @displayName, @avatarUrl, @isBot, @isHost, @isReady,
          1, 1, @isSpectator, @seatIndex, GETDATE()
      );
    `);
    return mapPlayer(insertResult.recordset[0]);
  } catch (error) {
    console.error('Database query failed in addOrUpdatePlayerInRoom:', error);
    throw new Error('Failed to join game room.', { cause: error });
  }
}

export async function updatePlayerFields(
  roomId: number,
  userUid: string,
  updates: Partial<{
    isHost: boolean;
    isReady: boolean;
    isAlive: boolean;
    isConnected: boolean;
    isSpectator: boolean;
  }>
): Promise<void> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    req.input('userUid', sql.NVarChar(128), userUid);

    const setClauses: string[] = [];

    if (updates.isHost !== undefined) {
      req.input('isHost', sql.Bit, updates.isHost ? 1 : 0);
      setClauses.push('is_host = @isHost');
    }
    if (updates.isReady !== undefined) {
      req.input('isReady', sql.Bit, updates.isReady ? 1 : 0);
      setClauses.push('is_ready = @isReady');
    }
    if (updates.isAlive !== undefined) {
      req.input('isAlive', sql.Bit, updates.isAlive ? 1 : 0);
      setClauses.push('is_alive = @isAlive');
    }
    if (updates.isConnected !== undefined) {
      req.input('isConnected', sql.Bit, updates.isConnected ? 1 : 0);
      setClauses.push('is_connected = @isConnected');
    }
    if (updates.isSpectator !== undefined) {
      req.input('isSpectator', sql.Bit, updates.isSpectator ? 1 : 0);
      setClauses.push('is_spectator = @isSpectator');
    }

    if (setClauses.length === 0) return;

    await req.query(`
      UPDATE game_players
      SET ${setClauses.join(', ')}
      WHERE room_id = @roomId AND user_uid = @userUid;
    `);
  } catch (error) {
    console.error('Database query failed in updatePlayerFields:', error);
    throw new Error('Failed to update player status.', { cause: error });
  }
}

export async function removePlayerFromRoom(roomId: number, userUid: string): Promise<void> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    req.input('userUid', sql.NVarChar(128), userUid);
    await req.query('DELETE FROM game_players WHERE room_id = @roomId AND user_uid = @userUid;');
  } catch (error) {
    console.error('Database query failed in removePlayerFromRoom:', error);
  }
}

export async function saveRoleAssignments(
  roomId: number,
  assignments: Array<{ userUid: string; role: RoleType; team: TeamType }>
): Promise<void> {
  try {
    const pool = await getPool();
    const delReq = pool.request();
    delReq.input('roomId', sql.Int, roomId);
    await delReq.query('DELETE FROM player_roles WHERE room_id = @roomId;');

    if (assignments.length === 0) return;

    for (const a of assignments) {
      const insReq = pool.request();
      insReq.input('roomId', sql.Int, roomId);
      insReq.input('userUid', sql.NVarChar(128), a.userUid);
      insReq.input('role', sql.NVarChar(32), a.role);
      insReq.input('team', sql.NVarChar(32), a.team);
      await insReq.query(`
        INSERT INTO player_roles (room_id, user_uid, role, team, assigned_at)
        VALUES (@roomId, @userUid, @role, @team, GETDATE());
      `);
    }
  } catch (error) {
    console.error('Database query failed in saveRoleAssignments:', error);
    throw new Error('Failed to assign secret roles.', { cause: error });
  }
}

export async function getRolesForRoom(roomId: number): Promise<DbRole[]> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    const result = await req.query(`
      SELECT id, room_id, user_uid, role, team, assigned_at
      FROM player_roles
      WHERE room_id = @roomId;
    `);
    return result.recordset.map((r: any) => ({
      id: r.id,
      roomId: r.room_id,
      userUid: r.user_uid,
      role: r.role as RoleType,
      team: r.team as TeamType,
      assignedAt: toDate(r.assigned_at),
    }));
  } catch (error) {
    console.error('Database query failed in getRolesForRoom:', error);
    throw new Error('Failed to read room roles.', { cause: error });
  }
}

export async function recordNightAction(params: {
  roomId: number;
  roundNumber: number;
  actorUid: string;
  actorRole: RoleType;
  actionType: 'KILL_VOTE' | 'PROTECT' | 'INVESTIGATE';
  targetUid: string;
}): Promise<DbAction> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, params.roomId);
    req.input('roundNumber', sql.Int, params.roundNumber);
    req.input('actorUid', sql.NVarChar(128), params.actorUid);
    req.input('actorRole', sql.NVarChar(32), params.actorRole);
    req.input('actionType', sql.NVarChar(32), params.actionType);
    req.input('targetUid', sql.NVarChar(128), params.targetUid);

    const result = await req.query(`
      DELETE FROM game_actions
      WHERE room_id = @roomId AND round_number = @roundNumber AND actor_uid = @actorUid;

      INSERT INTO game_actions (room_id, round_number, actor_uid, actor_role, action_type, target_uid, created_at)
      OUTPUT INSERTED.*
      VALUES (@roomId, @roundNumber, @actorUid, @actorRole, @actionType, @targetUid, GETDATE());
    `);

    const row = result.recordset[0];
    return {
      id: row.id,
      roomId: row.room_id,
      roundNumber: row.round_number,
      actorUid: row.actor_uid,
      actorRole: row.actor_role,
      actionType: row.action_type,
      targetUid: row.target_uid,
      createdAt: toDate(row.created_at),
    };
  } catch (error) {
    console.error('Database query failed in recordNightAction:', error);
    throw new Error('Failed to submit night action.', { cause: error });
  }
}

export async function getAllInvestigateActionsForRoomAndActor(
  roomId: number,
  actorUid: string
): Promise<DbAction[]> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    req.input('actorUid', sql.NVarChar(128), actorUid);

    const result = await req.query(`
      SELECT * FROM game_actions
      WHERE room_id = @roomId AND actor_uid = @actorUid AND action_type = 'INVESTIGATE'
      ORDER BY round_number ASC;
    `);

    return result.recordset.map((row: any) => ({
      id: row.id,
      roomId: row.room_id,
      roundNumber: row.round_number,
      actorUid: row.actor_uid,
      actorRole: row.actor_role,
      actionType: row.action_type,
      targetUid: row.target_uid,
      createdAt: toDate(row.created_at),
    }));
  } catch (error) {
    console.error('Database query failed in getAllInvestigateActionsForRoomAndActor:', error);
    return [];
  }
}

export async function getNightActionsForRound(roomId: number, roundNumber: number): Promise<DbAction[]> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    req.input('roundNumber', sql.Int, roundNumber);

    const result = await req.query(`
      SELECT * FROM game_actions
      WHERE room_id = @roomId AND round_number = @roundNumber;
    `);

    return result.recordset.map((row: any) => ({
      id: row.id,
      roomId: row.room_id,
      roundNumber: row.round_number,
      actorUid: row.actor_uid,
      actorRole: row.actor_role,
      actionType: row.action_type,
      targetUid: row.target_uid,
      createdAt: toDate(row.created_at),
    }));
  } catch (error) {
    console.error('Database query failed in getNightActionsForRound:', error);
    throw new Error('Failed to get night actions.', { cause: error });
  }
}

export async function recordDayVote(params: {
  roomId: number;
  roundNumber: number;
  tieRound: number;
  voterUid: string;
  targetUid: string;
}): Promise<DbVote> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, params.roomId);
    req.input('roundNumber', sql.Int, params.roundNumber);
    req.input('tieRound', sql.Int, params.tieRound);
    req.input('voterUid', sql.NVarChar(128), params.voterUid);
    req.input('targetUid', sql.NVarChar(128), params.targetUid);

    const result = await req.query(`
      DELETE FROM game_votes
      WHERE room_id = @roomId AND round_number = @roundNumber AND tie_round = @tieRound AND voter_uid = @voterUid;

      INSERT INTO game_votes (room_id, round_number, tie_round, voter_uid, target_uid, created_at)
      OUTPUT INSERTED.*
      VALUES (@roomId, @roundNumber, @tieRound, @voterUid, @targetUid, GETDATE());
    `);

    const row = result.recordset[0];
    return {
      id: row.id,
      roomId: row.room_id,
      roundNumber: row.round_number,
      tieRound: row.tie_round,
      voterUid: row.voter_uid,
      targetUid: row.target_uid,
      createdAt: toDate(row.created_at),
    };
  } catch (error) {
    console.error('Database query failed in recordDayVote:', error);
    throw new Error('Failed to record vote.', { cause: error });
  }
}

export async function getVotesForRound(roomId: number, roundNumber: number, tieRound: number): Promise<DbVote[]> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);
    req.input('roundNumber', sql.Int, roundNumber);
    req.input('tieRound', sql.Int, tieRound);

    const result = await req.query(`
      SELECT * FROM game_votes
      WHERE room_id = @roomId AND round_number = @roundNumber AND tie_round = @tieRound;
    `);

    return result.recordset.map((row: any) => ({
      id: row.id,
      roomId: row.room_id,
      roundNumber: row.round_number,
      tieRound: row.tie_round,
      voterUid: row.voter_uid,
      targetUid: row.target_uid,
      createdAt: toDate(row.created_at),
    }));
  } catch (error) {
    console.error('Database query failed in getVotesForRound:', error);
    throw new Error('Failed to get votes.', { cause: error });
  }
}

export async function insertGameMessage(params: {
  roomId: number;
  senderUid: string;
  senderName: string;
  channel: ChatChannel;
  content: string;
  roundNumber: number;
}): Promise<DbMessage> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, params.roomId);
    req.input('senderUid', sql.NVarChar(128), params.senderUid);
    req.input('senderName', sql.NVarChar(128), params.senderName);
    req.input('channel', sql.NVarChar(32), params.channel);
    req.input('content', sql.NVarChar(sql.MAX), params.content);
    req.input('roundNumber', sql.Int, params.roundNumber);

    const result = await req.query(`
      INSERT INTO game_messages (room_id, sender_uid, sender_name, channel, content, round_number, created_at)
      OUTPUT INSERTED.*
      VALUES (@roomId, @senderUid, @senderName, @channel, @content, @roundNumber, GETDATE());
    `);

    const row = result.recordset[0];
    return {
      id: row.id,
      roomId: row.room_id,
      senderUid: row.sender_uid,
      senderName: row.sender_name,
      channel: row.channel,
      content: row.content,
      roundNumber: row.round_number,
      createdAt: toDate(row.created_at),
    };
  } catch (error) {
    console.error('Database query failed in insertGameMessage:', error);
    throw new Error('Failed to store message.', { cause: error });
  }
}

export async function getRoomMessages(roomId: number): Promise<DbMessage[]> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);

    const result = await req.query(`
      SELECT * FROM game_messages
      WHERE room_id = @roomId
      ORDER BY created_at ASC;
    `);

    return result.recordset.map((row: any) => ({
      id: row.id,
      roomId: row.room_id,
      senderUid: row.sender_uid,
      senderName: row.sender_name,
      channel: row.channel,
      content: row.content,
      roundNumber: row.round_number,
      createdAt: toDate(row.created_at),
    }));
  } catch (error) {
    console.error('Database query failed in getRoomMessages:', error);
    throw new Error('Failed to load messages.', { cause: error });
  }
}

export async function logGameEvent(params: {
  roomId: number;
  roundNumber: number;
  phase: GamePhase;
  eventType: string;
  publicText: string;
  secretMetadata?: string | null;
}): Promise<DbEvent | null> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, params.roomId);
    req.input('roundNumber', sql.Int, params.roundNumber);
    req.input('phase', sql.NVarChar(64), params.phase);
    req.input('eventType', sql.NVarChar(64), params.eventType);
    req.input('publicText', sql.NVarChar(sql.MAX), params.publicText);
    req.input('secretMetadata', sql.NVarChar(sql.MAX), params.secretMetadata || null);

    const result = await req.query(`
      INSERT INTO game_events (room_id, round_number, phase, event_type, public_text, secret_metadata, created_at)
      OUTPUT INSERTED.*
      VALUES (@roomId, @roundNumber, @phase, @eventType, @publicText, @secretMetadata, GETDATE());
    `);

    const row = result.recordset[0];
    return {
      id: row.id,
      roomId: row.room_id,
      roundNumber: row.round_number,
      phase: row.phase,
      eventType: row.event_type,
      publicText: row.public_text,
      secretMetadata: row.secret_metadata,
      createdAt: toDate(row.created_at),
    };
  } catch (error) {
    console.error('Database query failed in logGameEvent:', error);
    return null;
  }
}

export async function getRoomEvents(roomId: number): Promise<DbEvent[]> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);

    const result = await req.query(`
      SELECT TOP 50 * FROM game_events
      WHERE room_id = @roomId
      ORDER BY created_at DESC;
    `);

    return result.recordset.map((row: any) => ({
      id: row.id,
      roomId: row.room_id,
      roundNumber: row.round_number,
      phase: row.phase,
      eventType: row.event_type,
      publicText: row.public_text,
      secretMetadata: row.secret_metadata,
      createdAt: toDate(row.created_at),
    }));
  } catch (error) {
    console.error('Database query failed in getRoomEvents:', error);
    return [];
  }
}

export async function recordGameHistory(params: {
  roomId: number;
  roomCode: string;
  roomName: string;
  winnerTeam: TeamType;
  totalRounds: number;
  playerCount: number;
  summaryText: string;
}) {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, params.roomId);
    req.input('roomCode', sql.NVarChar(16), params.roomCode);
    req.input('roomName', sql.NVarChar(128), params.roomName);
    req.input('winnerTeam', sql.NVarChar(32), params.winnerTeam);
    req.input('totalRounds', sql.Int, params.totalRounds);
    req.input('playerCount', sql.Int, params.playerCount);
    req.input('summaryText', sql.NVarChar(sql.MAX), params.summaryText);

    const result = await req.query(`
      INSERT INTO game_history (room_id, room_code, room_name, winner_team, total_rounds, player_count, summary_text, finished_at)
      OUTPUT INSERTED.*
      VALUES (@roomId, @roomCode, @roomName, @winnerTeam, @totalRounds, @playerCount, @summaryText, GETDATE());
    `);

    return result.recordset[0];
  } catch (error) {
    console.error('Database query failed in recordGameHistory:', error);
    return null;
  }
}

export async function listRecentGameHistory() {
  try {
    const pool = await getPool();
    const result = await pool.request().query(`
      SELECT TOP 20 * FROM game_history
      ORDER BY finished_at DESC;
    `);

    return result.recordset.map((r: any) => ({
      id: r.id,
      roomCode: r.room_code,
      roomName: r.room_name,
      winnerTeam: r.winner_team as TeamType,
      totalRounds: Number(r.total_rounds || 0),
      playerCount: Number(r.player_count || 0),
      summaryText: r.summary_text,
      finishedAt: toDate(r.finished_at).toISOString(),
    }));
  } catch (error) {
    console.error('Database query failed in listRecentGameHistory:', error);
    throw new Error('Failed to load game history.', { cause: error });
  }
}

export async function resetRoomForRematch(roomId: number): Promise<void> {
  try {
    const pool = await getPool();
    const req = pool.request();
    req.input('roomId', sql.Int, roomId);

    await req.query(`
      DELETE FROM player_roles WHERE room_id = @roomId;
      DELETE FROM game_actions WHERE room_id = @roomId;
      DELETE FROM game_votes WHERE room_id = @roomId;
      DELETE FROM game_events WHERE room_id = @roomId;
      DELETE FROM game_messages WHERE room_id = @roomId;

      UPDATE game_players
      SET is_alive = 1, is_ready = 0, is_spectator = 0
      WHERE room_id = @roomId;

      UPDATE game_rooms
      SET status = 'WAITING_LOBBY',
          round_number = 0,
          tie_vote_round = 0,
          winner_team = NULL,
          updated_at = GETDATE()
      WHERE id = @roomId;
    `);
  } catch (error) {
    console.error('Database query failed in resetRoomForRematch:', error);
    throw new Error('Failed to reset room for rematch.', { cause: error });
  }
}
