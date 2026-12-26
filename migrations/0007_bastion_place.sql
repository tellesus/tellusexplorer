-- Where a bastion stands: a hex on one of the campaign's hex maps. Empty until someone marks it.
ALTER TABLE bastions ADD COLUMN map_id TEXT;
ALTER TABLE bastions ADD COLUMN col INTEGER;
ALTER TABLE bastions ADD COLUMN row INTEGER;
CREATE INDEX bastions_map ON bastions (map_id);
