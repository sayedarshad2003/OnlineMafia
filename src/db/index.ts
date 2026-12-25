import sql from 'mssql/msnodesqlv8.js';
import * as dotenv from 'dotenv';

dotenv.config();

declare global {
  var _mssqlPool: sql.ConnectionPool | undefined;
}

export function normalizeConnectionString(raw: string): string {
  const compName = (process.env.COMPUTERNAME || '').trim();

  // If already an ODBC connection string (starts with Driver=)
  if (/^\s*Driver\s*=/i.test(raw)) {
    let s = raw.replaceAll('\\\\', '\\');
    if (compName) {
      s = s.replace(new RegExp(`Server=${compName}\\\\`, 'i'), 'Server=.\\');
      s = s.replace(new RegExp(`Server=${compName};`, 'i'), 'Server=.;');
    }
    return s;
  }

  // Parse key-value pairs (supports ADO.NET Data Source=...; Initial Catalog=...; User Id=...; Password=...;)
  const parts = raw.split(';').map((p) => p.trim()).filter(Boolean);
  let server = '.\\SQLEXPRESS22';
  let database = 'OnlineMafia';
  let user = '';
  let password = '';
  let driver = process.env.MSSQL_DRIVER || 'SQL Server';

  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();

    if (['data source', 'server', 'addr', 'address'].includes(key)) {
      server = val;
    } else if (['initial catalog', 'database'].includes(key)) {
      database = val;
    } else if (['user id', 'uid', 'user'].includes(key)) {
      user = val;
    } else if (['password', 'pwd'].includes(key)) {
      password = val;
    } else if (key === 'driver') {
      driver = val;
    }
  }

  server = server.replaceAll('\\\\', '\\');
  if (compName) {
    server = server.replace(new RegExp(`^${compName}\\\\`, 'i'), '.\\');
    if (server.toLowerCase() === compName.toLowerCase()) {
      server = '.';
    }
  }

  if (user && password) {
    return `Driver={${driver}};Server=${server};Database=${database};Uid=${user};Pwd=${password};`;
  }
  return `Driver={${driver}};Server=${server};Database=${database};Trusted_Connection=yes;`;
}

export function getConnectionString(): string {
  const rawConn = process.env.MSSQL_CONNECTION_STRING || process.env.SQL_CONNECTION_STRING;
  if (rawConn) {
    return normalizeConnectionString(rawConn);
  }

  const rawServer = process.env.MSSQL_SERVER || process.env.SQL_HOST || '.\\SQLEXPRESS22';
  const database = process.env.MSSQL_DATABASE || process.env.SQL_DB_NAME || 'OnlineMafia';
  const user = process.env.MSSQL_USER || process.env.SQL_USER || '';
  const password = process.env.MSSQL_PASSWORD || process.env.SQL_PASSWORD || '';
  const driver = process.env.MSSQL_DRIVER || 'SQL Server';

  return normalizeConnectionString(
    user && password
      ? `Driver={${driver}};Server=${rawServer};Database=${database};Uid=${user};Pwd=${password};`
      : `Driver={${driver}};Server=${rawServer};Database=${database};Trusted_Connection=yes;`
  );
}

export async function getPool(): Promise<sql.ConnectionPool> {
  if (global._mssqlPool && global._mssqlPool.connected) {
    return global._mssqlPool;
  }

  const connectionString = getConnectionString();
  try {
    const pool = new (sql.ConnectionPool as any)({
      connectionString,
      pool: {
        max: 15,
        min: 0,
        idleTimeoutMillis: 30000,
      },
    });

    const connectedPool = await pool.connect();
    global._mssqlPool = connectedPool;
    console.log(`Connected to MSSQL Database using: ${connectionString.replace(/Pwd=[^;]+;/, 'Pwd=***;')}`);

    connectedPool.on('error', (err: any) => {
      console.error('Unexpected error on idle MSSQL pool client:', err);
    });

    return connectedPool;
  } catch (error) {
    console.error('Failed to connect to Microsoft SQL Server:', error);
    throw error;
  }
}

export { sql };

export async function initDatabase(): Promise<void> {
  try {
    const pool = await getPool();
    const ddl = `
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
      END;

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
      END;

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
      END;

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
      END;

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
      END;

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
      END;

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
      END;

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
      END;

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
      END;
    `;

    await pool.request().batch(ddl);
    console.log('MSSQL database schema verified and initialized successfully.');
  } catch (error) {
    console.error('Error during MSSQL database initialization:', error);
  }
}
