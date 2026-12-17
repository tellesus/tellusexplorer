-- Core: people, campaigns, who belongs to what, and the log of everything that happens.

CREATE TABLE users (
	id TEXT PRIMARY KEY,
	discord_id TEXT NOT NULL UNIQUE,
	name TEXT NOT NULL,
	avatar_url TEXT,
	created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
	token_hash TEXT PRIMARY KEY,
	user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
	expires_at INTEGER NOT NULL,
	created_at INTEGER NOT NULL
);

CREATE TABLE campaigns (
	id TEXT PRIMARY KEY,
	name TEXT NOT NULL,
	tagline TEXT NOT NULL DEFAULT '',
	owner_id TEXT NOT NULL REFERENCES users(id),
	ruleset TEXT NOT NULL DEFAULT 'dnd-2024',
	ruleset_overrides TEXT NOT NULL DEFAULT '{}',
	current_session_id TEXT,
	created_at INTEGER NOT NULL
);

CREATE TABLE members (
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	user_id TEXT NOT NULL REFERENCES users(id),
	role TEXT NOT NULL CHECK (role IN ('owner', 'dm', 'player', 'spectator')),
	display_name TEXT NOT NULL,
	lore_seen_at INTEGER NOT NULL DEFAULT 0,
	joined_at INTEGER NOT NULL,
	PRIMARY KEY (campaign_id, user_id)
);
CREATE INDEX members_user ON members(user_id);

CREATE TABLE invites (
	code TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	role TEXT NOT NULL CHECK (role IN ('dm', 'player', 'spectator')),
	created_by TEXT NOT NULL REFERENCES users(id),
	max_uses INTEGER,
	uses INTEGER NOT NULL DEFAULT 0,
	expires_at INTEGER,
	revoked INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE INDEX invites_campaign ON invites(campaign_id);

-- A night at the table. Everything the DM does while one is open is grouped under it.
CREATE TABLE game_sessions (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	number INTEGER NOT NULL,
	title TEXT NOT NULL DEFAULT '',
	recap TEXT NOT NULL DEFAULT '',
	started_at INTEGER NOT NULL,
	ended_at INTEGER
);
CREATE INDEX game_sessions_campaign ON game_sessions(campaign_id, number);

-- The event log. `audience` is 'dm', 'party', or one user's id; `summary` is written
-- to be safe for that audience to read.
CREATE TABLE events (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	session_id TEXT,
	actor_id TEXT,
	kind TEXT NOT NULL,
	summary TEXT NOT NULL,
	data TEXT NOT NULL DEFAULT '{}',
	audience TEXT NOT NULL DEFAULT 'dm',
	created_at INTEGER NOT NULL
);
CREATE INDEX events_campaign ON events(campaign_id, id);

-- Uploaded pictures. The bytes live in R2 under c/<campaign>/f/<id>.
CREATE TABLE files (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	uploader_id TEXT NOT NULL REFERENCES users(id),
	purpose TEXT NOT NULL,
	content_type TEXT NOT NULL,
	size INTEGER NOT NULL,
	created_at INTEGER NOT NULL
);
