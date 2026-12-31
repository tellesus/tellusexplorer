-- Downtime: activities and recipes are what the DM wrote (each one is a piece of JSON,
-- read by src/modules/downtime/rules.ts); projects and the log are what happened.

CREATE TABLE activities (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	ord INTEGER NOT NULL DEFAULT 0,
	enabled INTEGER NOT NULL DEFAULT 1,
	def TEXT NOT NULL,
	created_at INTEGER NOT NULL
);
CREATE INDEX activities_campaign ON activities(campaign_id);

CREATE TABLE recipes (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	name TEXT NOT NULL,
	-- 1 when the party knows how to make it.
	known INTEGER NOT NULL DEFAULT 1,
	def TEXT NOT NULL,
	created_at INTEGER NOT NULL
);
CREATE INDEX recipes_campaign ON recipes(campaign_id);

-- Something being made over several days. Anyone in the party may put days into it.
CREATE TABLE projects (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	recipe_id TEXT NOT NULL,
	character_id TEXT NOT NULL,
	name TEXT NOT NULL,
	days_done INTEGER NOT NULL DEFAULT 0,
	days_needed INTEGER NOT NULL,
	status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'done', 'dropped')),
	created_at INTEGER NOT NULL,
	updated_at INTEGER NOT NULL
);
CREATE INDEX projects_campaign ON projects(campaign_id);

-- Every use of downtime. `detail` holds the dice, the story and exactly what changed,
-- which is what lets the DM undo it. 'waiting' rows are the ones the DM must rule on.
CREATE TABLE downtime_log (
	id TEXT PRIMARY KEY,
	campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
	character_id TEXT NOT NULL,
	user_id TEXT NOT NULL,
	activity_id TEXT,
	title TEXT NOT NULL,
	status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'waiting', 'undone', 'refused')),
	intent TEXT NOT NULL DEFAULT '',
	detail TEXT NOT NULL DEFAULT '{}',
	created_at INTEGER NOT NULL,
	settled_at INTEGER
);
CREATE INDEX downtime_log_campaign ON downtime_log(campaign_id, created_at);

-- A stage of lore that research can turn up, and how hard it is to find. Empty: only the DM reveals it.
ALTER TABLE lore_stages ADD COLUMN research_dc INTEGER
