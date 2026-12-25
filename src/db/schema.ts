import { relations } from 'drizzle-orm';
import { boolean, integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

// 1. Users Table
export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(), // Firebase Auth UID
  email: text('email').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  gamesPlayed: integer('games_played').default(0).notNull(),
  gamesWon: integer('games_won').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. GameRooms Table
export const gameRooms = pgTable('game_rooms', {
  id: serial('id').primaryKey(),
  roomCode: text('room_code').notNull().unique(),
  name: text('name').notNull(),
  hostUid: text('host_uid').notNull(),
  passwordHash: text('password_hash'),
  status: text('status').default('WAITING_LOBBY').notNull(), // GamePhase enum string
  roundNumber: integer('round_number').default(0).notNull(),
  tieVoteRound: integer('tie_vote_round').default(0).notNull(),
  maxPlayers: integer('max_players').default(10).notNull(),
  killerCount: integer('killer_count').default(2).notNull(),
  healerCount: integer('healer_count').default(1).notNull(),
  discussionSeconds: integer('discussion_seconds').default(45).notNull(),
  nightActionSeconds: integer('night_action_seconds').default(25).notNull(),
  votingSeconds: integer('voting_seconds').default(30).notNull(),
  videoChatEnabled: boolean('video_chat_enabled').default(true).notNull(),
  aiNarrationEnabled: boolean('ai_narration_enabled').default(true).notNull(),
  winnerTeam: text('winner_team'), // 'GOOD' | 'KILLER' | null
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. GamePlayers Table
export const gamePlayers = pgTable('game_players', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => gameRooms.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid').notNull(),
  displayName: text('display_name').notNull(),
  avatarUrl: text('avatar_url'),
  isBot: boolean('is_bot').default(false).notNull(),
  isHost: boolean('is_host').default(false).notNull(),
  isReady: boolean('is_ready').default(false).notNull(),
  isAlive: boolean('is_alive').default(true).notNull(),
  isConnected: boolean('is_connected').default(true).notNull(),
  isSpectator: boolean('is_spectator').default(false).notNull(),
  seatIndex: integer('seat_index').default(0).notNull(),
  joinedAt: timestamp('joined_at').defaultNow().notNull(),
});

// 4. PlayerRoles Table (Strictly server-side secret role assignment; never exposed publicly)
export const playerRoles = pgTable('player_roles', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => gameRooms.id, { onDelete: 'cascade' })
    .notNull(),
  userUid: text('user_uid').notNull(),
  role: text('role').notNull(), // 'KILLER' | 'HEALER' | 'VILLAGER'
  team: text('team').notNull(), // 'KILLER' | 'GOOD'
  assignedAt: timestamp('assigned_at').defaultNow().notNull(),
});

// 5. GameActions Table (Secret night actions by Killers and Healer)
export const gameActions = pgTable('game_actions', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => gameRooms.id, { onDelete: 'cascade' })
    .notNull(),
  roundNumber: integer('round_number').notNull(),
  actorUid: text('actor_uid').notNull(),
  actorRole: text('actor_role').notNull(), // 'KILLER' | 'HEALER'
  actionType: text('action_type').notNull(), // 'KILL_VOTE' | 'PROTECT'
  targetUid: text('target_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 6. GameVotes Table (Daytime trial votes)
export const gameVotes = pgTable('game_votes', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => gameRooms.id, { onDelete: 'cascade' })
    .notNull(),
  roundNumber: integer('round_number').notNull(),
  tieRound: integer('tie_round').default(0).notNull(),
  voterUid: text('voter_uid').notNull(),
  targetUid: text('target_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 7. GameMessages Table (Public, Killer private, and Spectator chat channels)
export const gameMessages = pgTable('game_messages', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => gameRooms.id, { onDelete: 'cascade' })
    .notNull(),
  senderUid: text('sender_uid').notNull(),
  senderName: text('sender_name').notNull(),
  channel: text('channel').notNull(), // 'PUBLIC' | 'KILLER' | 'SPECTATOR' | 'GOD'
  content: text('content').notNull(),
  roundNumber: integer('round_number').default(0).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. GameHistory Table (Completed match records)
export const gameHistory = pgTable('game_history', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id').notNull(),
  roomCode: text('room_code').notNull(),
  roomName: text('room_name').notNull(),
  winnerTeam: text('winner_team').notNull(), // 'GOOD' | 'KILLER'
  totalRounds: integer('total_rounds').notNull(),
  playerCount: integer('player_count').notNull(),
  summaryText: text('summary_text').notNull(),
  finishedAt: timestamp('finished_at').defaultNow().notNull(),
});

// 9. GameEvents Table (Audit log & God lifecycle events)
export const gameEvents = pgTable('game_events', {
  id: serial('id').primaryKey(),
  roomId: integer('room_id')
    .references(() => gameRooms.id, { onDelete: 'cascade' })
    .notNull(),
  roundNumber: integer('round_number').default(0).notNull(),
  phase: text('phase').notNull(),
  eventType: text('event_type').notNull(),
  publicText: text('public_text').notNull(),
  secretMetadata: text('secret_metadata'), // Stored only for server audit/post-game reveal
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// Relations
export const gameRoomsRelations = relations(gameRooms, ({ many }) => ({
  players: many(gamePlayers),
  roles: many(playerRoles),
  actions: many(gameActions),
  votes: many(gameVotes),
  messages: many(gameMessages),
  events: many(gameEvents),
}));

export const gamePlayersRelations = relations(gamePlayers, ({ one }) => ({
  room: one(gameRooms, {
    fields: [gamePlayers.roomId],
    references: [gameRooms.id],
  }),
}));
