-- The lie of the land beyond terrain: how high a hex sits (a fissure floor is below 0,
-- a mesa top above), and what runs through it (r road, t trail, w river).
ALTER TABLE hexes ADD COLUMN level INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hexes ADD COLUMN paths TEXT NOT NULL DEFAULT '';
