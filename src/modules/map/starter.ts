// Bringing a ready-made region into a campaign: its map, places, what the party knows
// at the start, and its library. Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { STARTERS } from "../../content/starters.ts";
import { type Orientation, defaultGrid } from "../../shared/hex.ts";
import { newId } from "../../shared/ids.ts";
import { z } from "zod";
import { type App, badRequest, cid, readBody, requireDm } from "../../worker/app.ts";
import { batch, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { importPack } from "../lore/api.ts";
import { hexStageForPlace } from "./rules.ts";

export const starterApi = new Hono<App>();

starterApi.get("/starters", (c) => {
	requireDm(c);
	return c.json({ starters: Object.values(STARTERS).map((s) => ({ id: s.id, name: s.name, description: s.description, hexes: s.map.cols * s.map.rows })) });
});

// Hexes go in a few hundred at a time, each lot as one piece of JSON, so thousands of
// hexes cost a handful of statements.
const LOT = 600;
const lots = <T>(rows: T[]): T[][] => Array.from({ length: Math.ceil(rows.length / LOT) }, (_, i) => rows.slice(i * LOT, (i + 1) * LOT));

starterApi.post("/starters/:sid", async (c) => {
	requireDm(c);
	const s = STARTERS[c.req.param("sid")];
	if (!s) throw badRequest("No such region.");
	const db = c.env.DB;
	const campaignId = cid(c);
	if (await first(db, "SELECT 1 AS n FROM maps WHERE campaign_id = ? AND name = ?", campaignId, s.map.name)) throw badRequest(`This campaign already has a map called "${s.map.name}".`);

	const mapId = newId();
	const now = Date.now();
	const orientation = s.map.orientation as Orientation;
	const hexes = new Map<string, [number, number, string, number, string, string, string]>();
	for (let row = 0; row < s.map.rows; row++) {
		for (let col = 0; col < s.map.cols; col++) {
			hexes.set(`${col},${row}`, [col, row, s.legend[s.terrain[row]![col]!] ?? "unknown", Number(s.level[row]![col]) - 2, "", "", ""]);
		}
	}
	for (const [col, row, letters] of s.paths) hexes.get(`${col},${row}`)![4] = letters;
	for (const [col, row, name] of s.named) hexes.get(`${col},${row}`)![5] = name;
	for (const [col, row, text] of s.notes) hexes.get(`${col},${row}`)![6] = text;

	// A found place means someone has been there; a rumoured one marks its hex.
	const known = new Map(s.known.map(([col, row, stage]) => [`${col},${row}`, stage]));
	for (const p of s.places) known.set(`${p.col},${p.row}`, Math.max(known.get(`${p.col},${p.row}`) ?? 0, hexStageForPlace(p.stage)));
	const states = [...known].map(([k, stage]) => [...k.split(",").map(Number), stage]);

	const statements = [
		db
			.prepare("INSERT INTO maps (id, campaign_id, name, kind, cols, rows, orientation, grid, party_col, party_row, created_at) VALUES (?, ?, ?, 'hex', ?, ?, ?, ?, ?, ?, ?)")
			.bind(mapId, campaignId, s.map.name, s.map.cols, s.map.rows, orientation, JSON.stringify(defaultGrid(orientation)), s.party?.[0] ?? null, s.party?.[1] ?? null, now),
		...lots([...hexes.values()]).map((lot) =>
			db
				.prepare(
					"INSERT INTO hexes (map_id, col, row, terrain, level, paths, name, dm_notes) SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]'), json_extract(value, '$[3]'), json_extract(value, '$[4]'), json_extract(value, '$[5]'), json_extract(value, '$[6]') FROM json_each(?2)",
				)
				.bind(mapId, JSON.stringify(lot)),
		),
		...lots(states).map((lot) =>
			db.prepare("INSERT INTO hex_state (map_id, col, row, stage) SELECT ?1, json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]') FROM json_each(?2)").bind(mapId, JSON.stringify(lot)),
		),
	];
	// Pictures and music that ship with the site: the browser copies each into the campaign and hangs it here.
	const attach: Array<{ kind: "place" | "lore" | "ambience"; id: string; file: string }> = [];
	if (s.map.ambience) attach.push({ kind: "ambience", id: mapId, file: s.map.ambience });
	for (const p of s.places) {
		const id = newId();
		if (p.art) attach.push({ kind: "place", id, file: p.art });
		statements.push(
			db
				.prepare("INSERT INTO places (id, campaign_id, map_id, col, row, kind, name, icon, summary, rumour_text, dm_notes, facilities, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
				.bind(id, campaignId, mapId, p.col, p.row, p.kind, p.name, p.icon, p.summary, p.rumour, p.dmNotes, (p.facilities ?? []).join(","), now),
		);
		if (p.stage > 0) statements.push(db.prepare("INSERT INTO place_state (place_id, stage) VALUES (?, ?)").bind(id, p.stage));
	}
	await batch(db, statements);

	// The library comes from the DM's own handouts to the players, so it arrives already shown to them.
	const { added, ids } = await importPack(c, s.lore, { revealToParty: true });
	for (const e of s.lore.entries) {
		if (!e.art) continue;
		// An entry that was already in the library gets the picture only if it has none.
		const id = ids.get(e.title) ?? (await first<{ id: string }>(c.env.DB, "SELECT id FROM lore_entries WHERE campaign_id = ? AND lower(title) = lower(?) AND art_file_id IS NULL", campaignId, e.title))?.id;
		if (id) attach.push({ kind: "lore", id, file: e.art });
	}
	await logEvent(c, { campaignId, kind: "starter.imported", summary: `Brought in "${s.name}": a map of ${hexes.size} hexes, ${s.places.length} places and ${added} library entries.`, data: { mapId } });
	return c.json({ mapId, hexes: hexes.size, places: s.places.length, lore: added, attach });
});

starterApi.post("/starters/:sid/attach", async (c) => {
	requireDm(c);
	const body = await readBody(c, z.object({ kind: z.enum(["place", "lore", "ambience"]), id: z.string(), fileId: z.string() }));
	const db = c.env.DB;
	const purpose = { place: "place-art", lore: "lore-art", ambience: "map-ambience" }[body.kind];
	if (!(await first(db, "SELECT 1 AS n FROM files WHERE id = ? AND campaign_id = ? AND purpose = ?", body.fileId, cid(c), purpose))) throw badRequest("That file was not found.");
	const sql = {
		place: "UPDATE places SET art_file_id = ?1 WHERE id = ?2 AND campaign_id = ?3",
		lore: "UPDATE lore_entries SET art_file_id = ?1 WHERE id = ?2 AND campaign_id = ?3",
		ambience: "UPDATE maps SET ambience_file_id = ?1 WHERE id = ?2 AND campaign_id = ?3",
	}[body.kind];
	if ((await run(db, sql, body.fileId, body.id, cid(c))) === 0) throw badRequest("There is nothing here to hang that on.");
	return c.json({ ok: true });
});
