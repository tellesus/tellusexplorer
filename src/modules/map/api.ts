// Maps: hex maps and picture maps, their hexes and places, what the party has found,
// the sliced map pictures, and players' notes. Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { type Grid, type Orientation, defaultGrid, neighbors } from "../../shared/hex.ts";
import { newId } from "../../shared/ids.ts";
import { HEX, HEX_STAGES, type HexView, MAX_LEVEL, MIN_LEVEL, type MapSummary, type MapView, type NoteView, PLACE, PLACE_STAGES } from "../../shared/types.ts";
import { type App, type Ctx, badRequest, cid, forbidden, notFound, readBody, requireDm, requireWriter } from "../../worker/app.ts";
import { all, batch, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { marksOn } from "../bastion/api.ts";
import { linkerFor } from "../lore/links.ts";
import { type HexRow, type PlaceRow, dmHexView, dmPlaceView, hexStageForPlace, placeOpensMap, playerHexView, playerPlaceView } from "./rules.ts";

export const mapApi = new Hono<App>();

interface MapRow {
	id: string;
	campaign_id: string;
	name: string;
	kind: "hex" | "pin";
	cols: number;
	rows: number;
	orientation: Orientation;
	grid: string;
	image_file_id: string | null;
	image_w: number | null;
	image_h: number | null;
	tiles_version: number;
	party_col: number | null;
	party_row: number | null;
	party_place_id: string | null;
	ambience_file_id: string | null;
}
interface ParentRow {
	place_id: string;
	place_name: string;
	map_id: string;
	stage: number | null;
}

const MAX_SIDE = 120;
const cell = z.object({ col: z.number().int().min(0).max(MAX_SIDE), row: z.number().int().min(0).max(MAX_SIDE) });
const tileKey = (campaignId: string, mapId: string, version: number, col: number, row: number): string => `c/${campaignId}/t/${mapId}/${version}/${col}_${row}`;

async function loadMap(c: Ctx, mapId = c.req.param("mid") ?? ""): Promise<MapRow> {
	const m = await first<MapRow>(c.env.DB, "SELECT * FROM maps WHERE id = ? AND campaign_id = ?", mapId, cid(c));
	if (!m) throw notFound("No such map.");
	return m;
}

const parentOf = (c: Ctx, mapId: string): Promise<ParentRow | null> =>
	first<ParentRow>(
		c.env.DB,
		"SELECT p.id AS place_id, p.name AS place_name, p.map_id, s.stage FROM places p LEFT JOIN place_state s ON s.place_id = p.id WHERE p.child_map_id = ? AND p.campaign_id = ?",
		mapId,
		cid(c),
	);

/** Loads a map the viewer is allowed to open. To a player, a map behind an unfound place does not exist. */
async function openMap(c: Ctx): Promise<{ map: MapRow; parent: ParentRow | null }> {
	const map = await loadMap(c);
	const parent = await parentOf(c, map.id);
	if (!c.get("viewer").isDm && parent && !placeOpensMap(parent.stage)) throw notFound("No such map.");
	return { map, parent };
}

/**
 * Who a timeline line about this map is for. News from a map the party cannot open yet
 * (it lies behind a place they have not found) is the DM's alone, or its name would leak.
 */
async function newsAudience(c: Ctx, mapId: string): Promise<"party" | "dm"> {
	const parent = await parentOf(c, mapId);
	return !parent || placeOpensMap(parent.stage) ? "party" : "dm";
}

const gridOf = (m: MapRow): Grid => {
	const g = JSON.parse(m.grid || "{}") as Partial<Grid>;
	return typeof g.size === "number" && typeof g.originX === "number" && typeof g.originY === "number" ? (g as Grid) : defaultGrid(m.orientation);
};

function inBounds(m: MapRow, col: number, row: number): boolean {
	return m.kind === "hex" && col >= 0 && row >= 0 && col < m.cols && row < m.rows;
}

// ---------- list and read ----------

mapApi.get("/maps", async (c) => {
	const v = c.get("viewer");
	const rows = await all<{ id: string; name: string; kind: "hex" | "pin"; place_id: string | null; place_name: string | null; parent_map_id: string | null; stage: number | null }>(
		c.env.DB,
		"SELECT m.id, m.name, m.kind, p.id AS place_id, p.name AS place_name, p.map_id AS parent_map_id, s.stage FROM maps m LEFT JOIN places p ON p.child_map_id = m.id LEFT JOIN place_state s ON s.place_id = p.id WHERE m.campaign_id = ? ORDER BY m.created_at",
		cid(c),
	);
	const maps: MapSummary[] = rows
		.filter((r) => v.isDm || !r.place_id || placeOpensMap(r.stage))
		.map((r) => ({ id: r.id, name: r.name, kind: r.kind, parent: r.place_id ? { mapId: r.parent_map_id!, placeId: r.place_id, placeName: r.place_name! } : null }));
	return c.json({ maps });
});

async function hexRows(c: Ctx, mapId: string): Promise<HexRow[]> {
	const db = c.env.DB;
	// A player's copy starts from what the party has found, so a big map costs them only the part they know.
	if (!c.get("viewer").isDm) {
		return await all<HexRow>(
			db,
			"SELECT s.col, s.row, s.stage, h.terrain, h.level, h.paths, h.name, h.player_text, NULL AS dm_notes, (SELECT 1 FROM map_tiles t WHERE t.map_id = s.map_id AND t.col = s.col AND t.row = s.row) AS has_tile FROM hex_state s LEFT JOIN hexes h ON h.map_id = s.map_id AND h.col = s.col AND h.row = s.row WHERE s.map_id = ? AND s.stage > 0",
			mapId,
		);
	}
	const [content, state, tiles] = await Promise.all([
		all<{ col: number; row: number; terrain: string; level: number; paths: string; name: string; player_text: string; dm_notes: string }>(db, "SELECT col, row, terrain, level, paths, name, player_text, dm_notes FROM hexes WHERE map_id = ?", mapId),
		all<{ col: number; row: number; stage: number }>(db, "SELECT col, row, stage FROM hex_state WHERE map_id = ?", mapId),
		all<{ col: number; row: number }>(db, "SELECT col, row FROM map_tiles WHERE map_id = ?", mapId),
	]);
	const byKey = new Map<string, HexRow>();
	const at = (col: number, row: number): HexRow => {
		const k = `${col},${row}`;
		let h = byKey.get(k);
		if (!h) {
			h = { col, row, terrain: null, name: null, player_text: null, dm_notes: null, stage: null, has_tile: null };
			byKey.set(k, h);
		}
		return h;
	};
	for (const r of content) Object.assign(at(r.col, r.row), r);
	for (const r of state) at(r.col, r.row).stage = r.stage;
	for (const r of tiles) at(r.col, r.row).has_tile = 1;
	return [...byKey.values()];
}

const placeRows = (c: Ctx, mapId: string): Promise<PlaceRow[]> =>
	all<PlaceRow>(c.env.DB, "SELECT p.*, s.stage FROM places p LEFT JOIN place_state s ON s.place_id = p.id WHERE p.map_id = ? ORDER BY p.created_at", mapId);

mapApi.get("/maps/:mid", async (c) => {
	const v = c.get("viewer");
	const { map, parent } = await openMap(c);
	const [hexes, places, bastions, noteRows] = await Promise.all([
		hexRows(c, map.id),
		placeRows(c, map.id),
		map.kind === "hex" ? marksOn(c, map.id) : [],
		all<{ id: string; col: number | null; row: number | null; text: string; shared: number; author_id: string; author: string | null }>(
			c.env.DB,
			"SELECT n.id, n.col, n.row, n.text, n.shared, n.author_id, m.display_name AS author FROM map_notes n LEFT JOIN members m ON m.campaign_id = ? AND m.user_id = n.author_id WHERE n.map_id = ? ORDER BY n.created_at",
			cid(c),
			map.id,
		),
	]);

	const hexViews = v.isDm ? hexes.map(dmHexView) : hexes.map(playerHexView).filter((h): h is HexView => h !== null);
	const placeViews = v.isDm ? places.map(dmPlaceView) : places.map(playerPlaceView).filter((p) => p !== null);

	// Library links in what was just built: resolved for this reader, with the text as typed kept for the DM's editors.
	const link = await linkerFor(c, [...hexViews.map((h) => h.text), ...placeViews.flatMap((p) => [p.summary, p.rumour])]);
	for (const h of hexViews) {
		if (!h.text) continue;
		if (v.isDm) h.rawText = h.text;
		h.text = link(h.text);
	}
	for (const p of placeViews) {
		if (v.isDm) {
			p.rawSummary = p.summary;
			p.rawRumour = p.rumour;
		}
		if (p.summary) p.summary = link(p.summary);
		if (p.rumour) p.rumour = link(p.rumour);
	}
	const notes: NoteView[] = noteRows
		.filter((n) => n.shared || n.author_id === v.userId)
		.map((n) => ({ id: n.id, col: n.col, row: n.row, text: n.text, shared: !!n.shared, author: n.author ?? "Someone", mine: n.author_id === v.userId }));

	// The party marker is only shown where the viewer can see the ground it stands on.
	let party: MapView["party"] = null;
	if (map.party_col !== null && map.party_row !== null) {
		if (v.isDm || hexViews.some((h) => h.col === map.party_col && h.row === map.party_row)) party = { col: map.party_col, row: map.party_row, placeId: null };
	} else if (map.party_place_id) {
		if (v.isDm || placeViews.some((p) => p.id === map.party_place_id)) party = { col: null, row: null, placeId: map.party_place_id };
	}

	const view: MapView = {
		id: map.id,
		name: map.name,
		kind: map.kind,
		parent: parent ? { mapId: parent.map_id, placeId: parent.place_id, placeName: parent.place_name } : null,
		orientation: map.orientation,
		grid: gridOf(map),
		image: map.image_w && map.image_h ? { w: map.image_w, h: map.image_h } : null,
		tilesVersion: map.tiles_version,
		party,
		hexes: hexViews,
		places: placeViews,
		notes,
		bastions,
	};
	if (v.isDm) {
		view.cols = map.cols;
		view.rows = map.rows;
	}
	if (map.ambience_file_id) view.ambienceFileId = map.ambience_file_id;
	// The whole picture of a hex map goes only to the DM: players get it hex by hex.
	if (view.image && map.image_file_id && (v.isDm || map.kind === "pin")) view.image.fileId = map.image_file_id;
	return c.json(view);
});

// ---------- create and edit maps ----------

mapApi.post("/maps", async (c) => {
	requireDm(c);
	const body = await readBody(
		c,
		z.object({
			name: z.string().trim().min(1).max(80),
			kind: z.enum(["hex", "pin"]),
			cols: z.number().int().min(1).max(MAX_SIDE).default(20),
			rows: z.number().int().min(1).max(MAX_SIDE).default(14),
			orientation: z.enum(["pointy", "flat"]).default("pointy"),
			parentPlaceId: z.string().optional(),
		}),
	);
	const id = newId();
	const statements = [
		c.env.DB.prepare("INSERT INTO maps (id, campaign_id, name, kind, cols, rows, orientation, grid, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(
			id,
			cid(c),
			body.name,
			body.kind,
			body.kind === "hex" ? body.cols : 0,
			body.kind === "hex" ? body.rows : 0,
			body.orientation,
			JSON.stringify(defaultGrid(body.orientation)),
			Date.now(),
		),
	];
	if (body.parentPlaceId) {
		const place = await first<{ child_map_id: string | null }>(c.env.DB, "SELECT child_map_id FROM places WHERE id = ? AND campaign_id = ?", body.parentPlaceId, cid(c));
		if (!place) throw badRequest("That place does not exist.");
		if (place.child_map_id) throw badRequest("That place already has a map of its own.");
		statements.push(c.env.DB.prepare("UPDATE places SET child_map_id = ? WHERE id = ?").bind(id, body.parentPlaceId));
	}
	await c.env.DB.batch(statements);
	await logEvent(c, { campaignId: cid(c), kind: "map.created", summary: `Map made: ${body.name}.`, data: { mapId: id } });
	return c.json({ id });
});

mapApi.patch("/maps/:mid", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const body = await readBody(
		c,
		z.object({
			name: z.string().trim().min(1).max(80).optional(),
			cols: z.number().int().min(1).max(MAX_SIDE).optional(),
			rows: z.number().int().min(1).max(MAX_SIDE).optional(),
			orientation: z.enum(["pointy", "flat"]).optional(),
			grid: z.object({ size: z.number().min(2).max(2000), originX: z.number().min(-5000).max(50_000), originY: z.number().min(-5000).max(50_000) }).optional(),
			image: z.object({ fileId: z.string(), w: z.number().int().min(1).max(40_000), h: z.number().int().min(1).max(40_000) }).nullable().optional(),
			ambience: z.object({ fileId: z.string() }).nullable().optional(),
		}),
	);
	if (body.image) {
		const f = await first<{ id: string }>(c.env.DB, "SELECT id FROM files WHERE id = ? AND campaign_id = ?", body.image.fileId, cid(c));
		if (!f) throw badRequest("That picture was not found.");
	}
	if (body.ambience) {
		const f = await first<{ id: string }>(c.env.DB, "SELECT id FROM files WHERE id = ? AND campaign_id = ? AND purpose = 'map-ambience'", body.ambience.fileId, cid(c));
		if (!f) throw badRequest("That sound was not found.");
	}
	const orientation = body.orientation ?? map.orientation;
	// Turning the hexes changes where they sit, so an old grid no longer fits.
	const grid = body.grid ?? (body.orientation && body.orientation !== map.orientation ? defaultGrid(orientation) : null);
	await run(
		c.env.DB,
		"UPDATE maps SET name = COALESCE(?, name), cols = COALESCE(?, cols), rows = COALESCE(?, rows), orientation = ?, grid = COALESCE(?, grid) WHERE id = ?",
		body.name ?? null,
		map.kind === "hex" ? (body.cols ?? null) : null,
		map.kind === "hex" ? (body.rows ?? null) : null,
		orientation,
		grid ? JSON.stringify(grid) : null,
		map.id,
	);
	if (body.image !== undefined) {
		await run(c.env.DB, "UPDATE maps SET image_file_id = ?, image_w = ?, image_h = ? WHERE id = ?", body.image?.fileId ?? null, body.image?.w ?? null, body.image?.h ?? null, map.id);
	}
	if (body.ambience !== undefined) await run(c.env.DB, "UPDATE maps SET ambience_file_id = ? WHERE id = ?", body.ambience?.fileId ?? null, map.id);
	return c.json({ ok: true });
});

async function deleteTiles(c: Ctx, mapId: string): Promise<void> {
	const prefix = `c/${cid(c)}/t/${mapId}/`;
	for (let i = 0; i < 20; i++) {
		const page = await c.env.FILES.list({ prefix, limit: 500 });
		if (page.objects.length === 0) return;
		await c.env.FILES.delete(page.objects.map((o) => o.key));
		if (!page.truncated) return;
	}
}

mapApi.delete("/maps/:mid", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const kids = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM places WHERE map_id = ? AND child_map_id IS NOT NULL", map.id);
	if (kids && kids.n > 0) throw badRequest("Places on this map have maps of their own. Delete those maps first.");
	await c.env.DB.batch([
		c.env.DB.prepare("UPDATE places SET child_map_id = NULL WHERE child_map_id = ?").bind(map.id),
		c.env.DB.prepare("DELETE FROM place_state WHERE place_id IN (SELECT id FROM places WHERE map_id = ?)").bind(map.id),
		c.env.DB.prepare("DELETE FROM places WHERE map_id = ?").bind(map.id),
		c.env.DB.prepare("DELETE FROM hexes WHERE map_id = ?").bind(map.id),
		c.env.DB.prepare("DELETE FROM hex_state WHERE map_id = ?").bind(map.id),
		c.env.DB.prepare("DELETE FROM map_tiles WHERE map_id = ?").bind(map.id),
		c.env.DB.prepare("DELETE FROM map_notes WHERE map_id = ?").bind(map.id),
		c.env.DB.prepare("UPDATE bastions SET map_id = NULL, col = NULL, row = NULL WHERE map_id = ?").bind(map.id),
		c.env.DB.prepare("DELETE FROM maps WHERE id = ?").bind(map.id),
	]);
	await deleteTiles(c, map.id);
	await logEvent(c, { campaignId: cid(c), kind: "map.deleted", summary: `Map deleted: ${map.name}.` });
	return c.json({ ok: true });
});

// ---------- hexes: what they are ----------

mapApi.put("/maps/:mid/hexes", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const body = await readBody(
		c,
		z.object({
			hexes: z
				.array(
					cell.extend({
						terrain: z.string().max(30).optional(),
						level: z.number().int().min(MIN_LEVEL).max(MAX_LEVEL).optional(),
						paths: z.string().regex(/^[rtw]{0,3}$/).optional(),
						name: z.string().max(80).optional(),
						text: z.string().max(8000).optional(),
						dmNotes: z.string().max(8000).optional(),
					}),
				)
				.min(1)
				.max(3000),
		}),
	);
	if (body.hexes.some((h) => !inBounds(map, h.col, h.row))) throw badRequest("A hex lies outside this map.");
	const sql =
		"INSERT INTO hexes (map_id, col, row, terrain, name, player_text, dm_notes, level, paths) VALUES (?1, ?2, ?3, COALESCE(?4, 'unknown'), COALESCE(?5, ''), COALESCE(?6, ''), COALESCE(?7, ''), COALESCE(?8, 0), COALESCE(?9, '')) ON CONFLICT (map_id, col, row) DO UPDATE SET terrain = COALESCE(?4, terrain), name = COALESCE(?5, name), player_text = COALESCE(?6, player_text), dm_notes = COALESCE(?7, dm_notes), level = COALESCE(?8, level), paths = COALESCE(?9, paths)";
	await batch(
		c.env.DB,
		body.hexes.map((h) => c.env.DB.prepare(sql).bind(map.id, h.col, h.row, h.terrain ?? null, h.name ?? null, h.text ?? null, h.dmNotes ?? null, h.level ?? null, h.paths ?? null)),
	);
	return c.json({ ok: true });
});

// ---------- hexes: what the party knows ----------

const STAGE_UP = "INSERT INTO hex_state (map_id, col, row, stage) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (map_id, col, row) DO UPDATE SET stage = MAX(stage, ?4)";
const STAGE_SET = "INSERT INTO hex_state (map_id, col, row, stage) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (map_id, col, row) DO UPDATE SET stage = ?4";

mapApi.post("/maps/:mid/reveal", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const body = await readBody(c, z.object({ cells: z.array(cell).min(1).max(3000), stage: z.number().int().min(0).max(4), raiseOnly: z.boolean().default(false) }));
	if (body.cells.some((h) => !inBounds(map, h.col, h.row))) throw badRequest("A hex lies outside this map.");
	const sql = body.raiseOnly ? STAGE_UP : STAGE_SET;
	await batch(
		c.env.DB,
		body.cells.map((h) => c.env.DB.prepare(sql).bind(map.id, h.col, h.row, body.stage)),
	);
	const n = body.cells.length;
	const what = `${n} hex${n === 1 ? "" : "es"}`;
	if (body.stage > HEX.hidden) {
		await logEvent(c, { campaignId: cid(c), kind: "map.revealed", audience: await newsAudience(c, map.id), summary: `${map.name}: ${what} now ${HEX_STAGES[body.stage]!.toLowerCase()}.`, data: { mapId: map.id, cells: body.cells, stage: body.stage } });
	} else {
		await logEvent(c, { campaignId: cid(c), kind: "map.hidden", summary: `${map.name}: ${what} hidden again.`, data: { mapId: map.id, cells: body.cells } });
	}
	return c.json({ ok: true });
});

mapApi.post("/maps/:mid/party", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const body = await readBody(c, z.object({ at: z.union([cell, z.object({ placeId: z.string() }), z.null()]), reveal: z.boolean().default(false) }));
	if (body.at === null) {
		await run(c.env.DB, "UPDATE maps SET party_col = NULL, party_row = NULL, party_place_id = NULL WHERE id = ?", map.id);
	} else if ("placeId" in body.at) {
		const place = await first<{ id: string }>(c.env.DB, "SELECT id FROM places WHERE id = ? AND map_id = ?", body.at.placeId, map.id);
		if (!place) throw badRequest("That place is not on this map.");
		await run(c.env.DB, "UPDATE maps SET party_col = NULL, party_row = NULL, party_place_id = ? WHERE id = ?", place.id, map.id);
	} else {
		const { col, row } = body.at;
		if (!inBounds(map, col, row)) throw badRequest("That hex lies outside this map.");
		const statements = [c.env.DB.prepare("UPDATE maps SET party_col = ?, party_row = ?, party_place_id = NULL WHERE id = ?").bind(col, row, map.id)];
		if (body.reveal) {
			// Arriving somewhere: the hex is visited, and the hexes around it come into sight.
			statements.push(c.env.DB.prepare(STAGE_UP).bind(map.id, col, row, HEX.visited));
			for (const n of neighbors(col, row, map.orientation)) if (inBounds(map, n.col, n.row)) statements.push(c.env.DB.prepare(STAGE_UP).bind(map.id, n.col, n.row, HEX.sighted));
		}
		await c.env.DB.batch(statements);
	}
	await logEvent(c, { campaignId: cid(c), kind: "party.moved", audience: await newsAudience(c, map.id), summary: `The party moved on ${map.name}.`, data: { mapId: map.id, at: body.at } });
	return c.json({ ok: true });
});

// ---------- places ----------

const placeFields = z.object({
	kind: z.enum(["feature", "site", "location"]),
	name: z.string().trim().min(1).max(80),
	icon: z.string().max(8).default(""),
	summary: z.string().max(8000).default(""),
	rumour: z.string().max(2000).default(""),
	dmNotes: z.string().max(8000).default(""),
	artFileId: z.string().nullable().default(null),
	facilities: z.array(z.string().max(30)).max(12).default([]),
	col: z.number().int().nullable().default(null),
	row: z.number().int().nullable().default(null),
	x: z.number().min(0).max(1).nullable().default(null),
	y: z.number().min(0).max(1).nullable().default(null),
});

function checkPlacePosition(map: MapRow, p: { col: number | null; row: number | null; x: number | null; y: number | null }): void {
	if (map.kind === "hex") {
		if (p.col === null || p.row === null || !inBounds(map, p.col, p.row)) throw badRequest("A place on a hex map needs a hex inside the map.");
	} else if (p.x === null || p.y === null) {
		throw badRequest("A place on a picture map needs a position.");
	}
}

mapApi.post("/maps/:mid/places", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const body = await readBody(c, placeFields);
	checkPlacePosition(map, body);
	const id = newId();
	const hex = map.kind === "hex";
	await run(
		c.env.DB,
		"INSERT INTO places (id, campaign_id, map_id, col, row, x, y, kind, name, icon, summary, rumour_text, dm_notes, art_file_id, facilities, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		id,
		cid(c),
		map.id,
		hex ? body.col : null,
		hex ? body.row : null,
		hex ? null : body.x,
		hex ? null : body.y,
		body.kind,
		body.name,
		body.icon,
		body.summary,
		body.rumour,
		body.dmNotes,
		body.artFileId,
		body.facilities.join(","),
		Date.now(),
	);
	return c.json({ id });
});

async function loadPlace(c: Ctx): Promise<PlaceRow & { campaign_id: string }> {
	const p = await first<PlaceRow & { campaign_id: string }>(c.env.DB, "SELECT p.*, s.stage FROM places p LEFT JOIN place_state s ON s.place_id = p.id WHERE p.id = ? AND p.campaign_id = ?", c.req.param("pid") ?? "", cid(c));
	if (!p) throw notFound("No such place.");
	return p;
}

mapApi.patch("/places/:pid", async (c) => {
	requireDm(c);
	const place = await loadPlace(c);
	const body = await readBody(c, placeFields.partial());
	const map = await loadMap(c, place.map_id);
	const pos = { col: body.col ?? place.col, row: body.row ?? place.row, x: body.x ?? place.x, y: body.y ?? place.y };
	checkPlacePosition(map, pos);
	await run(
		c.env.DB,
		"UPDATE places SET kind = ?, name = ?, icon = ?, summary = ?, rumour_text = ?, dm_notes = ?, art_file_id = ?, facilities = ?, col = ?, row = ?, x = ?, y = ? WHERE id = ?",
		body.kind ?? place.kind,
		body.name ?? place.name,
		body.icon ?? place.icon,
		body.summary ?? place.summary,
		body.rumour ?? place.rumour_text,
		body.dmNotes ?? place.dm_notes,
		body.artFileId === undefined ? place.art_file_id : body.artFileId,
		body.facilities === undefined ? (place.facilities ?? "") : body.facilities.join(","),
		pos.col,
		pos.row,
		pos.x,
		pos.y,
		place.id,
	);
	return c.json({ ok: true });
});

mapApi.delete("/places/:pid", async (c) => {
	requireDm(c);
	const place = await loadPlace(c);
	if (place.child_map_id) throw badRequest("This place has a map of its own. Delete that map first.");
	await c.env.DB.batch([
		c.env.DB.prepare("DELETE FROM place_state WHERE place_id = ?").bind(place.id),
		c.env.DB.prepare("UPDATE maps SET party_place_id = NULL WHERE party_place_id = ?").bind(place.id),
		c.env.DB.prepare("DELETE FROM places WHERE id = ?").bind(place.id),
	]);
	return c.json({ ok: true });
});

mapApi.post("/places/:pid/stage", async (c) => {
	requireDm(c);
	const place = await loadPlace(c);
	const { stage } = await readBody(c, z.object({ stage: z.number().int().min(0).max(3) }));
	const statements = [c.env.DB.prepare("INSERT INTO place_state (place_id, stage) VALUES (?1, ?2) ON CONFLICT (place_id) DO UPDATE SET stage = ?2").bind(place.id, stage)];
	const hexStage = hexStageForPlace(stage);
	if (place.col !== null && place.row !== null && hexStage > HEX.hidden) statements.push(c.env.DB.prepare(STAGE_UP).bind(place.map_id, place.col, place.row, hexStage));
	await c.env.DB.batch(statements);
	// The party's line never names a place that is only rumoured.
	const audience = await newsAudience(c, place.map_id);
	if (stage === PLACE.rumoured) await logEvent(c, { campaignId: cid(c), kind: "place.rumoured", audience, summary: "A rumour was marked on the map.", data: { placeId: place.id } });
	else if (stage >= PLACE.found) await logEvent(c, { campaignId: cid(c), kind: "place.stage", audience, summary: `${place.name}: ${PLACE_STAGES[stage]!.toLowerCase()}.`, data: { placeId: place.id, stage } });
	else await logEvent(c, { campaignId: cid(c), kind: "place.hidden", summary: `${place.name} hidden again.`, data: { placeId: place.id } });
	return c.json({ ok: true });
});

// ---------- the map picture, hex by hex ----------

// Starting a new set of slices throws the old set away.
mapApi.post("/maps/:mid/tiles/begin", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const version = map.tiles_version + 1;
	await c.env.DB.batch([c.env.DB.prepare("DELETE FROM map_tiles WHERE map_id = ?").bind(map.id), c.env.DB.prepare("UPDATE maps SET tiles_version = ? WHERE id = ?").bind(version, map.id)]);
	await deleteTiles(c, map.id);
	return c.json({ version });
});

// A batch of slices: form fields named t_<col>_<row>, each a small picture.
mapApi.post("/maps/:mid/tiles", async (c) => {
	requireDm(c);
	const map = await loadMap(c);
	const form = await c.req.formData();
	if (Number(form.get("version")) !== map.tiles_version) throw badRequest("These slices belong to an older version of the map picture.");
	const statements: D1PreparedStatement[] = [];
	for (const [name, value] of form.entries()) {
		const m = /^t_(\d+)_(\d+)$/.exec(name);
		if (!m || !(value instanceof File)) continue;
		const col = Number(m[1]);
		const row = Number(m[2]);
		if (!inBounds(map, col, row)) throw badRequest("A slice lies outside this map.");
		if (value.size > 400_000 || !["image/webp", "image/png", "image/jpeg"].includes(value.type)) throw badRequest("A slice was not a small picture.");
		await c.env.FILES.put(tileKey(cid(c), map.id, map.tiles_version, col, row), await value.arrayBuffer(), { httpMetadata: { contentType: value.type } });
		statements.push(c.env.DB.prepare("INSERT OR IGNORE INTO map_tiles (map_id, col, row) VALUES (?, ?, ?)").bind(map.id, col, row));
	}
	if (statements.length > 40) throw badRequest("Too many slices in one request.");
	if (statements.length) await c.env.DB.batch(statements);
	return c.json({ stored: statements.length });
});

mapApi.get("/maps/:mid/tiles/:version/:col/:row", async (c) => {
	const v = c.get("viewer");
	const { map } = await openMap(c);
	const col = Number(c.req.param("col"));
	const row = Number(c.req.param("row"));
	const version = Number(c.req.param("version"));
	if (!Number.isInteger(col) || !Number.isInteger(row) || version !== map.tiles_version) throw notFound();
	if (!v.isDm) {
		// The picture of a hex is given out only once the party has sighted it.
		const state = await first<{ stage: number }>(c.env.DB, "SELECT stage FROM hex_state WHERE map_id = ? AND col = ? AND row = ?", map.id, col, row);
		if (!state || state.stage < HEX.sighted) throw notFound();
	}
	const obj = await c.env.FILES.get(tileKey(cid(c), map.id, version, col, row));
	if (!obj) throw notFound();
	return new Response(obj.body, {
		headers: { "Content-Type": obj.httpMetadata?.contentType ?? "image/webp", "Cache-Control": "private, max-age=604800", "X-Content-Type-Options": "nosniff" },
	});
});

// ---------- notes ----------

mapApi.post("/maps/:mid/notes", async (c) => {
	const v = requireWriter(c);
	const { map } = await openMap(c);
	const body = await readBody(c, z.object({ col: z.number().int().nullable().default(null), row: z.number().int().nullable().default(null), text: z.string().trim().min(1).max(1000), shared: z.boolean().default(true) }));
	const id = newId();
	await run(c.env.DB, "INSERT INTO map_notes (id, map_id, col, row, author_id, text, shared, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, map.id, body.col, body.row, v.realUserId, body.text, body.shared ? 1 : 0, Date.now());
	return c.json({ id });
});

mapApi.delete("/notes/:nid", async (c) => {
	const v = requireWriter(c);
	const note = await first<{ id: string; author_id: string }>(
		c.env.DB,
		"SELECT n.id, n.author_id FROM map_notes n JOIN maps m ON m.id = n.map_id WHERE n.id = ? AND m.campaign_id = ?",
		c.req.param("nid") ?? "",
		cid(c),
	);
	if (!note) throw notFound();
	if (note.author_id !== v.realUserId && !v.isDm) throw forbidden("That note is someone else's.");
	await run(c.env.DB, "DELETE FROM map_notes WHERE id = ?", note.id);
	return c.json({ ok: true });
});
