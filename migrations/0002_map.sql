-- Maps. What the DM wrote (maps, hexes, places) is kept apart from what the party
-- has found (hex_state, place_state), so a campaign can be copied without its history.

CREATE TABLE maps (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	kind TEXT NOT NULL CHECK (kind IN ('hex', 'pin')),
	cols INTEGER NOT NULL DEFAULT 0,
	rows INTEGER NOT NULL DEFAULT 0,
	orientation TEXT NOT NULL DEFAULT 'pointy' CHECK (orientation IN ('pointy', 'flat')),
	grid TEXT NOT NULL DEFAULT '{}',
	image_file_id TEXT,
	image_w INTEGER,
	image_h INTEGER,
	tiles_version INTEGER NOT NULL DEFAULT 0,
	party_col INTEGER,
	party_row INTEGER,
	party_place_id TEXT,
	created_at INTEGER NOT NULL
);
CREATE INDEX maps_campaign ON maps(campaign_id);

CREATE TABLE hexes (
	map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
	col INTEGER NOT NULL,
	row INTEGER NOT NULL,
	terrain TEXT NOT NULL DEFAULT 'unknown',
	name TEXT NOT NULL DEFAULT '',
	player_text TEXT NOT NULL DEFAULT '',
	dm_notes TEXT NOT NULL DEFAULT '',
	PRIMARY KEY (map_id, col, row)
);

CREATE TABLE hex_state (
	map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
	col INTEGER NOT NULL,
	row INTEGER NOT NULL,
	stage INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (map_id, col, row)
);

-- Which hexes have a slice of the map picture, for the current tiles_version.
CREATE TABLE map_tiles (
	map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
	col INTEGER NOT NULL,
	row INTEGER NOT NULL,
	PRIMARY KEY (map_id, col, row)
);

-- A place sits in a hex (col,row) or at a point of a picture map (x,y as fractions).
CREATE TABLE places (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
	col INTEGER,
	row INTEGER,
	x REAL,
	y REAL,
	kind TEXT NOT NULL CHECK (kind IN ('feature', 'site', 'location')),
	name TEXT NOT NULL,
	icon TEXT NOT NULL DEFAULT '',
	summary TEXT NOT NULL DEFAULT '',
	rumour_text TEXT NOT NULL DEFAULT '',
	dm_notes TEXT NOT NULL DEFAULT '',
	child_map_id TEXT,
	art_file_id TEXT,
	created_at INTEGER NOT NULL
);
CREATE INDEX places_map ON places(map_id);

CREATE TABLE place_state (
	place_id TEXT PRIMARY KEY REFERENCES places(id) ON DELETE CASCADE,
	stage INTEGER NOT NULL DEFAULT 0
);

-- Players' own notes on a map.
CREATE TABLE map_notes (
	id TEXT PRIMARY KEY,
	map_id TEXT NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
	col INTEGER,
	row INTEGER,
	author_id TEXT NOT NULL REFERENCES users(id),
	text TEXT NOT NULL,
	shared INTEGER NOT NULL DEFAULT 1,
	created_at INTEGER NOT NULL
);
CREATE INDEX map_notes_map ON map_notes(map_id);
