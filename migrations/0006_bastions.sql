-- Bastions: a character's stronghold. The whole bastion is one piece of data (`data`),
-- changed only through the rules in src/modules/bastion; `version` stops two people
-- overwriting each other. A player's bastion waits as 'proposed' until the DM approves it.
CREATE TABLE bastions (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	owner_id TEXT NOT NULL REFERENCES users(id),
	name TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'returned')),
	pitch TEXT NOT NULL DEFAULT '',
	dm_note TEXT NOT NULL DEFAULT '',
	art_file_id TEXT,
	-- The campaign's bastion-turn count when this one was approved, less one, so a new
	-- bastion has exactly one turn waiting: the one where its first orders are given.
	turn_base INTEGER NOT NULL DEFAULT 0,
	summary TEXT NOT NULL DEFAULT '{}',
	data TEXT NOT NULL,
	version INTEGER NOT NULL DEFAULT 1,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX bastions_campaign ON bastions(campaign_id);

-- How many bastion turns the DM has called for the whole campaign.
ALTER TABLE campaigns ADD COLUMN bastion_turn INTEGER NOT NULL DEFAULT 0;
