-- The living world: factions and where each character stands with them, the people
-- the party knows, heat, clocks, the "Where next?" board and Discord announcements.

-- A guild, temple, court or crew. `ranks` is JSON: [{ "name": "Trusted", "at": 5 }],
-- the reputation each rank is reached at. `known` is 1 once the party has heard of it.
CREATE TABLE factions (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'Guild',
	summary TEXT NOT NULL DEFAULT '',
	dm_notes TEXT NOT NULL DEFAULT '',
	ranks TEXT NOT NULL DEFAULT '[]',
	known INTEGER NOT NULL DEFAULT 0,
	ord INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE INDEX factions_campaign ON factions(campaign_id);

-- One character's reputation with one faction.
CREATE TABLE standing (
	faction_id TEXT NOT NULL REFERENCES factions(id) ON DELETE CASCADE,
	character_id TEXT NOT NULL,
	rep INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (faction_id, character_id)
);

-- A named person the party may come to know, inside a faction or on their own.
CREATE TABLE contacts (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	faction_id TEXT,
	name TEXT NOT NULL,
	role TEXT NOT NULL DEFAULT '',
	note TEXT NOT NULL DEFAULT '',
	dm_notes TEXT NOT NULL DEFAULT '',
	known INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE INDEX contacts_campaign ON contacts(campaign_id);

-- How much unwelcome attention a character has drawn.
ALTER TABLE characters ADD COLUMN heat INTEGER NOT NULL DEFAULT 0;

-- A named counter. `every_days` above nothing makes it tick by itself as the calendar
-- moves on, `carry` holding the days not yet counted. `seen` is 0 from the moment it
-- fills until the DM has dealt with it.
CREATE TABLE clocks (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	dm_notes TEXT NOT NULL DEFAULT '',
	size INTEGER NOT NULL DEFAULT 6,
	filled INTEGER NOT NULL DEFAULT 0,
	every_days INTEGER NOT NULL DEFAULT 0,
	carry INTEGER NOT NULL DEFAULT 0,
	visible INTEGER NOT NULL DEFAULT 0,
	seen INTEGER NOT NULL DEFAULT 1,
	ord INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE INDEX clocks_campaign ON clocks(campaign_id);

-- A lead someone wrote on the board by hand. Rumours and unfinished places are added to
-- the board from the library and the map as they stand, and are not stored here.
CREATE TABLE leads (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	title TEXT NOT NULL,
	note TEXT NOT NULL DEFAULT '',
	author_id TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
	created_at INTEGER NOT NULL,
	closed_at INTEGER
);
CREATE INDEX leads_campaign ON leads(campaign_id);

-- Who wants to follow what. `lead_key` is 'lead:ID', 'lore:ENTRY' or 'place:ID'.
CREATE TABLE lead_votes (
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	lead_key TEXT NOT NULL,
	user_id TEXT NOT NULL,
	created_at INTEGER NOT NULL,
	PRIMARY KEY (campaign_id, lead_key, user_id)
);

-- Where the campaign's news is posted in Discord, and the kinds of news left out.
ALTER TABLE campaigns ADD COLUMN discord_webhook TEXT NOT NULL DEFAULT '';
ALTER TABLE campaigns ADD COLUMN discord_quiet TEXT NOT NULL DEFAULT ''
