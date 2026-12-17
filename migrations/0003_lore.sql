-- The lore library. An entry has stages (a rumour, what is commonly known, the truth);
-- each stage is revealed separately, to the whole party or to one person.

CREATE TABLE lore_entries (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	title TEXT NOT NULL,
	category TEXT NOT NULL DEFAULT 'Other',
	tags TEXT NOT NULL DEFAULT '',
	is_rumour INTEGER NOT NULL DEFAULT 0,
	rumour_state TEXT NOT NULL DEFAULT 'unconfirmed' CHECK (rumour_state IN ('unconfirmed', 'confirmed', 'debunked')),
	art_file_id TEXT,
	dm_notes TEXT NOT NULL DEFAULT '',
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX lore_entries_campaign ON lore_entries(campaign_id);

CREATE TABLE lore_stages (
	id TEXT PRIMARY KEY,
	entry_id TEXT NOT NULL REFERENCES lore_entries(id) ON DELETE CASCADE,
	ord INTEGER NOT NULL,
	label TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL DEFAULT ''
);
CREATE INDEX lore_stages_entry ON lore_stages(entry_id, ord);

-- `audience` is 'party' or one user's id.
CREATE TABLE lore_reveals (
	stage_id TEXT NOT NULL REFERENCES lore_stages(id) ON DELETE CASCADE,
	audience TEXT NOT NULL,
	revealed_by TEXT,
	revealed_at INTEGER NOT NULL,
	PRIMARY KEY (stage_id, audience)
);

-- Session recaps (written by the DM, read by all) and each person's own notes.
CREATE TABLE journal (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	kind TEXT NOT NULL CHECK (kind IN ('recap', 'note')),
	session_id TEXT,
	title TEXT NOT NULL DEFAULT '',
	body TEXT NOT NULL DEFAULT '',
	author_id TEXT NOT NULL REFERENCES users(id),
	shared INTEGER NOT NULL DEFAULT 1,
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX journal_campaign ON journal(campaign_id, created_at);
