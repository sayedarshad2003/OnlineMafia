-- =========================================================================
-- Covenant of Shadows - Online Multiplayer Mafia
-- Database Schema for Microsoft SQL Server (2014, 2016, 2017, 2018, 2019, 2022 Express Edition)
-- =========================================================================

IF NOT EXISTS (SELECT name FROM sys.databases WHERE name = 'OnlineMafia')
BEGIN
    CREATE DATABASE OnlineMafia;
END
GO

USE OnlineMafia;
GO

-- 1. Users Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'users')
BEGIN
    CREATE TABLE users (
        id INT IDENTITY(1,1) PRIMARY KEY,
        uid NVARCHAR(128) NOT NULL UNIQUE,
        email NVARCHAR(256) NOT NULL,
        display_name NVARCHAR(128) NOT NULL,
        avatar_url NVARCHAR(512) NULL,
        games_played INT NOT NULL DEFAULT 0,
        games_won INT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_users_uid ON users(uid);
END
GO

-- 2. GameRooms Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'game_rooms')
BEGIN
    CREATE TABLE game_rooms (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_code NVARCHAR(16) NOT NULL UNIQUE,
        name NVARCHAR(128) NOT NULL,
        host_uid NVARCHAR(128) NOT NULL,
        password_hash NVARCHAR(256) NULL,
        status NVARCHAR(64) NOT NULL DEFAULT 'WAITING_LOBBY',
        round_number INT NOT NULL DEFAULT 0,
        tie_vote_round INT NOT NULL DEFAULT 0,
        max_players INT NOT NULL DEFAULT 10,
        killer_count INT NOT NULL DEFAULT 2,
        healer_count INT NOT NULL DEFAULT 1,
        discussion_seconds INT NOT NULL DEFAULT 45,
        night_action_seconds INT NOT NULL DEFAULT 25,
        voting_seconds INT NOT NULL DEFAULT 30,
        video_chat_enabled BIT NOT NULL DEFAULT 1,
        ai_narration_enabled BIT NOT NULL DEFAULT 1,
        winner_team NVARCHAR(32) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_game_rooms_code ON game_rooms(room_code);
    CREATE INDEX IX_game_rooms_created ON game_rooms(created_at DESC);
END
GO

-- 3. GamePlayers Table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'game_players')
BEGIN
    CREATE TABLE game_players (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_id INT NOT NULL FOREIGN KEY REFERENCES game_rooms(id) ON DELETE CASCADE,
        user_uid NVARCHAR(128) NOT NULL,
        display_name NVARCHAR(128) NOT NULL,
        avatar_url NVARCHAR(512) NULL,
        is_bot BIT NOT NULL DEFAULT 0,
        is_host BIT NOT NULL DEFAULT 0,
        is_ready BIT NOT NULL DEFAULT 0,
        is_alive BIT NOT NULL DEFAULT 1,
        is_connected BIT NOT NULL DEFAULT 1,
        is_spectator BIT NOT NULL DEFAULT 0,
        seat_index INT NOT NULL DEFAULT 0,
        joined_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_game_players_room ON game_players(room_id);
    CREATE INDEX IX_game_players_user ON game_players(room_id, user_uid);
END
GO

-- 4. PlayerRoles Table (Secret role assignments, never exposed to client until game finishes)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'player_roles')
BEGIN
    CREATE TABLE player_roles (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_id INT NOT NULL FOREIGN KEY REFERENCES game_rooms(id) ON DELETE CASCADE,
        user_uid NVARCHAR(128) NOT NULL,
        role NVARCHAR(32) NOT NULL,
        team NVARCHAR(32) NOT NULL,
        assigned_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_player_roles_room ON player_roles(room_id);
END
GO

-- 5. GameActions Table (Secret night actions by Killers and Healer)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'game_actions')
BEGIN
    CREATE TABLE game_actions (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_id INT NOT NULL FOREIGN KEY REFERENCES game_rooms(id) ON DELETE CASCADE,
        round_number INT NOT NULL,
        actor_uid NVARCHAR(128) NOT NULL,
        actor_role NVARCHAR(32) NOT NULL,
        action_type NVARCHAR(32) NOT NULL,
        target_uid NVARCHAR(128) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_game_actions_room_round ON game_actions(room_id, round_number);
END
GO

-- 6. GameVotes Table (Daytime trial votes)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'game_votes')
BEGIN
    CREATE TABLE game_votes (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_id INT NOT NULL FOREIGN KEY REFERENCES game_rooms(id) ON DELETE CASCADE,
        round_number INT NOT NULL,
        tie_round INT NOT NULL DEFAULT 0,
        voter_uid NVARCHAR(128) NOT NULL,
        target_uid NVARCHAR(128) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_game_votes_room_round ON game_votes(room_id, round_number, tie_round);
END
GO

-- 7. GameMessages Table (Public, Killer private, and Spectator chat channels)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'game_messages')
BEGIN
    CREATE TABLE game_messages (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_id INT NOT NULL FOREIGN KEY REFERENCES game_rooms(id) ON DELETE CASCADE,
        sender_uid NVARCHAR(128) NOT NULL,
        sender_name NVARCHAR(128) NOT NULL,
        channel NVARCHAR(32) NOT NULL,
        content NVARCHAR(MAX) NOT NULL,
        round_number INT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_game_messages_room ON game_messages(room_id, created_at);
END
GO

-- 8. GameHistory Table (Completed match records)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'game_history')
BEGIN
    CREATE TABLE game_history (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_id INT NOT NULL,
        room_code NVARCHAR(16) NOT NULL,
        room_name NVARCHAR(128) NOT NULL,
        winner_team NVARCHAR(32) NOT NULL,
        total_rounds INT NOT NULL,
        player_count INT NOT NULL,
        summary_text NVARCHAR(MAX) NOT NULL,
        finished_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_game_history_finished ON game_history(finished_at DESC);
END
GO

-- 9. GameEvents Table (Audit log & God lifecycle events)
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'game_events')
BEGIN
    CREATE TABLE game_events (
        id INT IDENTITY(1,1) PRIMARY KEY,
        room_id INT NOT NULL FOREIGN KEY REFERENCES game_rooms(id) ON DELETE CASCADE,
        round_number INT NOT NULL DEFAULT 0,
        phase NVARCHAR(64) NOT NULL,
        event_type NVARCHAR(64) NOT NULL,
        public_text NVARCHAR(MAX) NOT NULL,
        secret_metadata NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETDATE()
    );
    CREATE INDEX IX_game_events_room ON game_events(room_id, created_at DESC);
END
GO

