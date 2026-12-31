-- Characters: a light sheet (just what downtime rolls need), what each one carries, the
-- party's shared stash, and the campaign's calendar.

CREATE TABLE characters (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	owner_id TEXT NOT NULL REFERENCES users(id),
	name TEXT NOT NULL,
	class TEXT NOT NULL DEFAULT '',
	level INTEGER NOT NULL DEFAULT 1,
	portrait_file_id TEXT,
	-- Skill and tool bonuses and languages, as JSON.
	sheet TEXT NOT NULL DEFAULT '{}',
	notes TEXT NOT NULL DEFAULT '',
	-- Changes a player has asked for that the DM has not yet approved, as JSON.
	pending TEXT,
	gold INTEGER NOT NULL DEFAULT 0,
	days INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX characters_campaign ON characters(campaign_id);

-- Things that can be carried: what the DM wrote.
CREATE TABLE items (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	kind TEXT NOT NULL DEFAULT 'Gear',
	description TEXT NOT NULL DEFAULT '',
	dm_notes TEXT NOT NULL DEFAULT '',
	value INTEGER NOT NULL DEFAULT 0,
	created_at INTEGER NOT NULL
);
CREATE INDEX items_campaign ON items(campaign_id);

-- Who holds how many of what. `holder` is a character's id, or 'stash' for the party's shared stash.
CREATE TABLE inventory (
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	holder TEXT NOT NULL,
	item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
	qty INTEGER NOT NULL,
	PRIMARY KEY (campaign_id, holder, item_id)
);

ALTER TABLE campaigns ADD COLUMN stash_gold INTEGER NOT NULL DEFAULT 0;
-- The campaign's own calendar (months, week, seasons) as JSON, and how many days have passed.
ALTER TABLE campaigns ADD COLUMN calendar TEXT NOT NULL DEFAULT '{}';
ALTER TABLE campaigns ADD COLUMN day INTEGER NOT NULL DEFAULT 0;

-- What a settlement offers (a library, a market): a comma-separated list of facility ids.
ALTER TABLE places ADD COLUMN facilities TEXT NOT NULL DEFAULT ''
