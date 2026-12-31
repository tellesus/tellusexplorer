// Database helpers, and the migrations. The Worker brings its own database up to date
// the first time it is used after a deploy, so there is no separate step to forget.

import core from "../../migrations/0001_core.sql?raw";
import map from "../../migrations/0002_map.sql?raw";
import lore from "../../migrations/0003_lore.sql?raw";
import ground from "../../migrations/0004_ground.sql?raw";
import ambience from "../../migrations/0005_ambience.sql?raw";
import bastions from "../../migrations/0006_bastions.sql?raw";
import bastionPlace from "../../migrations/0007_bastion_place.sql?raw";
import characters from "../../migrations/0008_characters.sql?raw";
import downtime from "../../migrations/0009_downtime.sql?raw";
import puzzles from "../../migrations/0010_puzzles.sql?raw";
import bastionOffer from "../../migrations/0011_bastion_offer.sql?raw";
import world from "../../migrations/0012_world.sql?raw";

/** Add new files to the end. Never edit one that has been deployed. */
const MIGRATIONS: Array<{ name: string; sql: string }> = [
	{ name: "0001_core", sql: core },
	{ name: "0002_map", sql: map },
	{ name: "0003_lore", sql: lore },
	{ name: "0004_ground", sql: ground },
	{ name: "0005_ambience", sql: ambience },
	{ name: "0006_bastions", sql: bastions },
	{ name: "0007_bastion_place", sql: bastionPlace },
	{ name: "0008_characters", sql: characters },
	{ name: "0009_downtime", sql: downtime },
	{ name: "0010_puzzles", sql: puzzles },
	{ name: "0011_bastion_offer", sql: bastionOffer },
	{ name: "0012_world", sql: world },
];

type Param = string | number | null;

export async function all<T>(db: D1Database, sql: string, ...params: Param[]): Promise<T[]> {
	const res = await db
		.prepare(sql)
		.bind(...params)
		.all<T>();
	return res.results;
}

export async function first<T>(db: D1Database, sql: string, ...params: Param[]): Promise<T | null> {
	return await db
		.prepare(sql)
		.bind(...params)
		.first<T>();
}

export async function run(db: D1Database, sql: string, ...params: Param[]): Promise<number> {
	const res = await db
		.prepare(sql)
		.bind(...params)
		.run();
	return res.meta.changes ?? 0;
}

/** Many statements as one transaction. Split into chunks so a big paint job stays within limits. */
export async function batch(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
	for (let i = 0; i < statements.length; i += 80) await db.batch(statements.slice(i, i + 80));
}

/** Split a migration file into statements. Comments start a line with --; no statement contains a semicolon. */
export function splitSql(sql: string): string[] {
	return sql
		.split("\n")
		.filter((line) => !line.trim().startsWith("--"))
		.join("\n")
		.split(";")
		.map((s) => s.trim())
		.filter(Boolean);
}

let ready: Promise<void> | null = null;

export function ensureSchema(db: D1Database): Promise<void> {
	ready ??= migrate(db).catch((err) => {
		ready = null;
		throw err;
	});
	return ready;
}

async function migrate(db: D1Database): Promise<void> {
	await db.prepare("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)").run();
	const done = new Set((await all<{ name: string }>(db, "SELECT name FROM _migrations")).map((r) => r.name));
	for (const m of MIGRATIONS) {
		if (done.has(m.name)) continue;
		const statements = splitSql(m.sql).map((s) => db.prepare(s));
		statements.push(db.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").bind(m.name, Date.now()));
		await db.batch(statements);
	}
}
