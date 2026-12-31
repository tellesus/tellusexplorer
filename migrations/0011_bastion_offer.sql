-- A bastion changing hands. Its owner offers it to someone else in the campaign, who
-- becomes the owner on accepting; `offer_want` names a bastion of theirs asked for in
-- return, so the two swap. One offer at a time: a new one replaces the last.
ALTER TABLE bastions ADD COLUMN offer_to TEXT;
ALTER TABLE bastions ADD COLUMN offer_want TEXT;
ALTER TABLE bastions ADD COLUMN offer_note TEXT NOT NULL DEFAULT '';
ALTER TABLE bastions ADD COLUMN offer_at INTEGER;
