-- Puzzle boxes. `def` is what the DM wrote, answers included, and never leaves the
-- server whole; `state` is how far its holder has got. `holder` is a character's id,
-- 'stash' for the party's shared stash, or empty while the DM has not handed it out.
CREATE TABLE puzzle_boxes (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	description TEXT NOT NULL DEFAULT '',
	inside TEXT NOT NULL DEFAULT '',
	dm_notes TEXT NOT NULL DEFAULT '',
	def TEXT NOT NULL,
	holder TEXT,
	layer INTEGER NOT NULL DEFAULT 0,
	state TEXT NOT NULL DEFAULT '{}',
	solved_at INTEGER,
	version INTEGER NOT NULL DEFAULT 1,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX puzzle_boxes_campaign ON puzzle_boxes(campaign_id)
