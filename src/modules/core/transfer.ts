// A campaign in and out of a file: backups, a blank copy for a new group, a copy to
// experiment in, moving to another site. Also deleting a campaign for good.
//
// An import always makes a NEW campaign, owned by whoever brought the file. Nothing in a
// file can touch a campaign that already exists: every row is given a fresh id, every row
// is tied to the new campaign, and a row that points at something outside the file is
// dropped or has the pointer cleared.

import { Hono } from "hono";
import { z } from "zod";
import { newId } from "../../shared/ids.ts";
import { DEFAULT_RULESET } from "../../shared/rulesets.ts";
import { EXPORT_FORMAT, type ImportResult } from "../../shared/transfer.ts";
import { type App, badRequest, cid, forbidden, notFound, readBody, requireDm } from "../../worker/app.ts";
import { requireUser } from "../../worker/auth.ts";
import { all, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { AUDIO_TYPES, IMAGE_TYPES, PURPOSES, fileKey } from "./api.ts";

export const transferApi = new Hono<App>();

type Row = Record<string, string | number | null>;

interface Spec {
	t: string;
	/** Rows have an id of their own, which an import replaces. */
	hasId?: boolean;
	/** How an export finds the rows, for tables with no campaign_id of their own. */
	via?: string;
	/** Pointers that must lead to a row in the same file, or the row is dropped. column: table. */
	need?: Record<string, string>;
	/** Pointers that are cleared if they lead nowhere. */
	maybe?: Record<string, string>;
	/** Columns holding a person's id. */
	users?: string[];
	/** What a blank copy does with the table: content is kept, what happened in play is left out. */
	blank: "keep" | "drop";
	/** What a blank copy winds back on each row it keeps. */
	reset?: (row: Row) => void;
}

// Parents come before their children, so every row's parent is already there when it is written.
const SPECS: Spec[] = [
	{ t: "game_sessions", hasId: true, blank: "drop" },
	{ t: "files", hasId: true, users: ["uploader_id"], blank: "keep" },
	{
		t: "maps",
		hasId: true,
		maybe: { image_file_id: "files", ambience_file_id: "files", party_place_id: "places" },
		blank: "keep",
		reset: (r) => {
			r.party_col = null;
			r.party_row = null;
			r.party_place_id = null;
		},
	},
	{ t: "hexes", via: "SELECT x.* FROM hexes x JOIN maps m ON m.id = x.map_id WHERE m.campaign_id = ?", need: { map_id: "maps" }, blank: "keep" },
	{ t: "hex_state", via: "SELECT x.* FROM hex_state x JOIN maps m ON m.id = x.map_id WHERE m.campaign_id = ?", need: { map_id: "maps" }, blank: "drop" },
	{ t: "places", hasId: true, need: { map_id: "maps" }, maybe: { child_map_id: "maps", art_file_id: "files" }, blank: "keep" },
	{ t: "place_state", via: "SELECT x.* FROM place_state x JOIN places p ON p.id = x.place_id WHERE p.campaign_id = ?", need: { place_id: "places" }, blank: "drop" },
	{ t: "map_notes", hasId: true, via: "SELECT x.* FROM map_notes x JOIN maps m ON m.id = x.map_id WHERE m.campaign_id = ?", need: { map_id: "maps" }, users: ["author_id"], blank: "drop" },
	{
		t: "lore_entries",
		hasId: true,
		maybe: { art_file_id: "files" },
		blank: "keep",
		reset: (r) => {
			if ("rumour_state" in r) r.rumour_state = "unconfirmed";
		},
	},
	{ t: "lore_stages", hasId: true, via: "SELECT x.* FROM lore_stages x JOIN lore_entries e ON e.id = x.entry_id WHERE e.campaign_id = ?", need: { entry_id: "lore_entries" }, blank: "keep" },
	{
		t: "lore_reveals",
		via: "SELECT x.* FROM lore_reveals x JOIN lore_stages s ON s.id = x.stage_id JOIN lore_entries e ON e.id = s.entry_id WHERE e.campaign_id = ?",
		need: { stage_id: "lore_stages" },
		users: ["audience", "revealed_by"],
		blank: "drop",
	},
	{ t: "journal", hasId: true, maybe: { session_id: "game_sessions" }, users: ["author_id"], blank: "drop" },
	{ t: "bastions", hasId: true, maybe: { art_file_id: "files", map_id: "maps", offer_want: "bastions" }, users: ["owner_id", "offer_to"], blank: "drop" },
	{ t: "characters", hasId: true, maybe: { portrait_file_id: "files" }, users: ["owner_id"], blank: "drop" },
	{ t: "items", hasId: true, blank: "keep" },
	{ t: "inventory", need: { item_id: "items" }, blank: "drop" },
	{ t: "activities", hasId: true, blank: "keep" },
	{ t: "recipes", hasId: true, blank: "keep" },
	{ t: "projects", hasId: true, need: { character_id: "characters" }, blank: "drop" },
	{ t: "downtime_log", hasId: true, users: ["user_id"], blank: "drop" },
	{
		t: "puzzle_boxes",
		hasId: true,
		blank: "keep",
		reset: (r) => {
			r.holder = null;
			r.layer = 0;
			r.state = "{}";
			r.solved_at = null;
			r.version = 1;
		},
	},
	{
		t: "factions",
		hasId: true,
		blank: "keep",
		reset: (r) => {
			r.known = 0;
		},
	},
	{ t: "standing", via: "SELECT x.* FROM standing x JOIN factions f ON f.id = x.faction_id WHERE f.campaign_id = ?", need: { faction_id: "factions", character_id: "characters" }, blank: "drop" },
	{
		t: "contacts",
		hasId: true,
		maybe: { faction_id: "factions" },
		blank: "keep",
		reset: (r) => {
			r.known = 0;
		},
	},
	{
		t: "clocks",
		hasId: true,
		blank: "keep",
		reset: (r) => {
			r.filled = 0;
			r.carry = 0;
			r.seen = 1;
			r.visible = 0;
		},
	},
	{ t: "leads", hasId: true, users: ["author_id"], blank: "drop" },
	{ t: "lead_votes", users: ["user_id"], blank: "drop" },
	{ t: "events", maybe: { session_id: "game_sessions" }, users: ["actor_id", "audience"], blank: "drop" },
];
/** What a blank copy winds back on the campaign itself. */
const CAMPAIGN_STATE = ["current_session_id", "bastion_turn", "stash_gold", "day"];

// ---------- export ----------

transferApi.get("/campaigns/:cid/export", async (c) => {
	requireDm(c);
	const db = c.env.DB;
	const id = cid(c);
	const out: Record<string, unknown> = { format: EXPORT_FORMAT, exportedAt: new Date().toISOString() };
	// The Discord webhook is a key to someone's channel: it stays out of the file.
	out.campaign = { ...(await first<Row>(db, "SELECT * FROM campaigns WHERE id = ?", id)), discord_webhook: "" };
	out.members = await all(db, "SELECT * FROM members WHERE campaign_id = ?", id);
	const lists = await db.batch<Row>(SPECS.map((s) => db.prepare(s.via ?? `SELECT * FROM ${s.t} WHERE campaign_id = ?`).bind(id)));
	SPECS.forEach((s, i) => (out[s.t] = lists[i]!.results));
	// Which hexes have a slice of the map picture. The slices themselves travel in a bundle, not here.
	out.map_tiles = await all(db, "SELECT x.* FROM map_tiles x JOIN maps m ON m.id = x.map_id WHERE m.campaign_id = ?", id);
	await logEvent(c, { campaignId: id, kind: "campaign.exported", summary: "The campaign was exported." });
	return new Response(JSON.stringify(out, null, 1), {
		headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="campaign-${id}.json"` },
	});
});

// ---------- import ----------

const ID = /^[0-9a-hjkmnp-tv-z]{14}$/;
// An id standing alone, wherever it appears: in a column, inside stored JSON, in "lead:<id>".
const TOKEN = /(?<![0-9a-z])[0-9a-hjkmnp-tv-z]{14}(?![0-9a-z])/g;
const cell = z.union([z.string(), z.number(), z.null(), z.boolean()]);
const rowsSchema = z.array(z.record(z.string(), cell)).max(100_000);
const MAX_BYTES = 24_000_000;

function tidyRow(raw: Record<string, string | number | boolean | null>): Row {
	const out: Row = {};
	for (const [k, v] of Object.entries(raw)) out[k] = typeof v === "boolean" ? (v ? 1 : 0) : v;
	return out;
}

transferApi.post("/import", requireUser, async (c) => {
	if (Number(c.req.header("Content-Length") ?? 0) > MAX_BYTES) throw badRequest("That file is too big to bring in (the limit is 24 MB without its pictures).");
	const body = await readBody(
		c,
		z.object({
			mode: z.enum(["template", "backup"]),
			name: z.string().trim().min(1).max(80).optional(),
			/** True when the caller is about to send the pictures too (see the PUT below). */
			pictures: z.boolean().default(false),
			data: z.object({ format: z.string(), campaign: z.record(z.string(), cell) }).catchall(z.unknown()),
		}),
	);
	const { data, mode } = body;
	if (data.format !== EXPORT_FORMAT) throw badRequest("That is not a campaign file this site can read.");
	const me = c.get("user");
	const db = c.env.DB;
	const blank = mode === "template";
	const oldCid = String(data.campaign.id ?? "");
	if (!ID.test(oldCid)) throw badRequest("That file has no campaign in it.");

	// ----- read the tables, and give every row a new id -----
	const swap = new Map<string, string>();
	const newCid = newId();
	swap.set(oldCid, newCid);
	const tables = new Map<string, Row[]>();
	const ids = new Map<string, Set<string>>();
	for (const s of SPECS) {
		const parsed = rowsSchema.safeParse(data[s.t] ?? []);
		if (!parsed.success) throw badRequest(`The file's list of ${s.t.replace(/_/g, " ")} could not be read.`);
		let rows = parsed.data.map(tidyRow);
		if (blank && s.blank === "drop") rows = [];
		if (s.t === "files" && (!body.pictures || blank)) rows = rows.filter((r) => body.pictures && r.purpose !== "portrait" && r.purpose !== "bastion-art");
		if (s.hasId) {
			const seen = new Set<string>();
			for (const r of rows) {
				const id = String(r.id ?? "");
				if (!ID.test(id) || seen.has(id) || id === oldCid) throw badRequest("That file was not written by this site, or has been changed by hand.");
				seen.add(id);
				swap.set(id, newId());
			}
			ids.set(s.t, seen);
		}
		tables.set(s.t, rows);
	}

	// ----- pointers: a row whose parent is not in the file goes; a loose pointer is cleared -----
	for (const s of SPECS) {
		let rows = tables.get(s.t)!;
		for (const [col, parent] of Object.entries(s.need ?? {})) rows = rows.filter((r) => typeof r[col] === "string" && ids.get(parent)?.has(r[col] as string));
		for (const [col, parent] of Object.entries(s.maybe ?? {})) for (const r of rows) if (r[col] != null && !ids.get(parent)?.has(String(r[col]))) r[col] = null;
		for (const r of rows) {
			if (!s.via) r.campaign_id = oldCid;
			if (s.t === "events") delete r.id;
			if (blank) s.reset?.(r);
		}
		tables.set(s.t, rows);
	}

	// ----- people: someone this site does not know becomes whoever is bringing the file in -----
	const memberRows = rowsSchema.safeParse(data.members ?? []);
	if (!memberRows.success) throw badRequest("The file's list of members could not be read.");
	const fileMembers = memberRows.data.map(tidyRow).filter((m) => typeof m.user_id === "string" && ID.test(m.user_id));
	const people = new Set<string>(fileMembers.map((m) => m.user_id as string));
	if (typeof data.campaign.owner_id === "string") people.add(data.campaign.owner_id);
	for (const s of SPECS) for (const col of s.users ?? []) for (const r of tables.get(s.t)!) if (typeof r[col] === "string" && ID.test(r[col] as string)) people.add(r[col] as string);
	people.delete(me.id);
	let members: Row[] = [];
	if (blank) {
		for (const p of people) swap.set(p, me.id);
	} else {
		const list = JSON.stringify([...people]);
		const known = new Set((await all<{ id: string }>(db, "SELECT id FROM users WHERE id IN (SELECT value FROM json_each(?))", list)).map((r) => r.id));
		for (const p of people) if (!known.has(p)) swap.set(p, me.id);
		// Only people who already share a campaign with you are put straight back at the table.
		// Anyone else keeps what was theirs, and gets it back when they accept a new invitation.
		const near = new Set((await all<{ user_id: string }>(db, "SELECT DISTINCT user_id FROM members WHERE campaign_id IN (SELECT campaign_id FROM members WHERE user_id = ?)", me.id)).map((r) => r.user_id));
		members = fileMembers
			.filter((m) => m.user_id !== me.id && known.has(m.user_id as string) && near.has(m.user_id as string))
			.map((m) => ({ campaign_id: oldCid, user_id: m.user_id!, role: m.role === "owner" || m.role === "dm" ? "dm" : m.role === "spectator" ? "spectator" : "player", display_name: String(m.display_name ?? "").slice(0, 40) || "Someone", lore_seen_at: m.lore_seen_at ?? 0, joined_at: m.joined_at ?? Date.now() }));
	}
	const mine = fileMembers.find((m) => m.user_id === me.id);
	members.unshift({ campaign_id: oldCid, user_id: me.id, role: "owner", display_name: blank ? me.name : String(mine?.display_name ?? me.name).slice(0, 40), lore_seen_at: 0, joined_at: blank ? Date.now() : Number(mine?.joined_at ?? 0) || Math.min(Date.now(), ...members.map((m) => Number(m.joined_at))) - 1 });

	// ----- the campaign itself -----
	const campaign = tidyRow(data.campaign);
	if (blank) for (const k of CAMPAIGN_STATE) delete campaign[k];
	else if (campaign.current_session_id != null && !ids.get("game_sessions")?.has(String(campaign.current_session_id))) campaign.current_session_id = null;
	delete campaign.discord_webhook;
	const fileName = typeof campaign.name === "string" && campaign.name.trim() ? campaign.name.trim().slice(0, 80) : "A campaign";
	Object.assign(campaign, { id: oldCid, name: body.name ?? fileName, owner_id: me.id, created_at: Date.now() });
	if (typeof campaign.tagline !== "string") campaign.tagline = "";
	if (typeof campaign.ruleset !== "string") campaign.ruleset = DEFAULT_RULESET;

	// ----- write it all at once: either the whole campaign arrives or none of it -----
	const columns = new Map<string, Set<string>>();
	// Only the tables written below are asked about: on Cloudflare the database also holds tables of
	// its own (_cf_KV), and asking for their columns is refused, which fails the whole query.
	const wanted = JSON.stringify(["campaigns", "members", ...SPECS.map((s) => s.t)]);
	for (const r of await all<{ t: string; c: string }>(db, "SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table' AND m.name IN (SELECT value FROM json_each(?))", wanted)) {
		if (!columns.has(r.t)) columns.set(r.t, new Set());
		columns.get(r.t)!.add(r.c);
	}
	const swapText = (text: string): string => text.replace(TOKEN, (m) => swap.get(m) ?? m);
	const statements: D1PreparedStatement[] = [];
	const write = (table: string, rows: Row[]): void => {
		if (rows.length === 0) return;
		const known = columns.get(table) ?? new Set<string>();
		const keys = new Set<string>();
		for (const r of rows) for (const k of Object.keys(r)) if (known.has(k)) keys.add(k);
		const cols = [...keys];
		const sql = `INSERT OR IGNORE INTO ${table} (${cols.join(", ")}) SELECT ${cols.map((k) => `json_extract(value, '$.${k}')`).join(", ")} FROM json_each(?)`;
		// A bound value may not be very large, so a long table goes in several pieces.
		let piece: string[] = [];
		let size = 0;
		const flush = (): void => {
			if (piece.length) statements.push(db.prepare(sql).bind(swapText(`[${piece.join(",")}]`)));
			piece = [];
			size = 0;
		};
		for (const r of rows) {
			const text = JSON.stringify(r);
			if (text.length > 900_000) throw badRequest("Something in that file is too large to bring in.");
			if (size + text.length > 400_000) flush();
			piece.push(text);
			size += text.length;
		}
		flush();
	};
	write("campaigns", [campaign]);
	write("members", members);
	for (const s of SPECS) write(s.t, tables.get(s.t)!);
	if (statements.length > 400) throw badRequest("That campaign is too large to bring in at once.");
	await db.batch(statements);
	await logEvent(c, blank ? { campaignId: newCid, kind: "campaign.created", summary: `${campaign.name} begins.`, audience: "party" } : { campaignId: newCid, kind: "campaign.restored", summary: `Brought in from a backup of ${fileName}.` });

	const pick = (table: string): Record<string, string> => Object.fromEntries([...(ids.get(table) ?? [])].filter((id) => tables.get(table)!.some((r) => r.id === id)).map((id) => [id, swap.get(id)!]));
	const result: ImportResult = { id: newCid, files: pick("files"), maps: pick("maps") };
	return c.json(result);
});

// ---------- pictures for a campaign that has just been brought in ----------

// The body of a picture whose row arrived in an import. It can be sent once, to a row that has none.
transferApi.put("/campaigns/:cid/files/:fid", async (c) => {
	requireDm(c);
	const fid = c.req.param("fid") ?? "";
	const row = await first<{ purpose: string; content_type: string }>(c.env.DB, "SELECT purpose, content_type FROM files WHERE id = ? AND campaign_id = ?", fid, cid(c));
	if (!row) throw notFound();
	const type = (c.req.header("Content-Type") ?? "").split(";")[0]!.trim();
	if (type !== row.content_type || !(IMAGE_TYPES.has(type) || AUDIO_TYPES.has(type))) throw badRequest("That is not the kind of file this was.");
	const key = fileKey(cid(c), fid);
	if (await c.env.FILES.head(key)) throw badRequest("That picture is already here.");
	const bytes = await c.req.arrayBuffer();
	if (bytes.byteLength === 0 || bytes.byteLength > (PURPOSES[row.purpose] ?? 5_000_000)) throw badRequest("That file is empty or too big.");
	await c.env.FILES.put(key, bytes, { httpMetadata: { contentType: type } });
	await run(c.env.DB, "UPDATE files SET size = ? WHERE id = ?", bytes.byteLength, fid);
	return c.json({ ok: true });
});

// Forget any picture whose body never arrived, so nothing points at a picture that is not there.
transferApi.post("/campaigns/:cid/files/tidy", async (c) => {
	requireDm(c);
	const db = c.env.DB;
	const have = new Set<string>();
	const prefix = `c/${cid(c)}/f/`;
	let cursor: string | undefined;
	for (let i = 0; i < 20; i++) {
		const page = await c.env.FILES.list({ prefix, limit: 1000, cursor });
		for (const o of page.objects) have.add(o.key.slice(prefix.length));
		if (!page.truncated) break;
		cursor = page.cursor;
	}
	const missing = (await all<{ id: string }>(db, "SELECT id FROM files WHERE campaign_id = ?", cid(c))).map((r) => r.id).filter((id) => !have.has(id));
	if (missing.length) {
		const list = JSON.stringify(missing);
		const gone = "IN (SELECT value FROM json_each(?2))";
		await db.batch([
			db.prepare(`UPDATE maps SET image_file_id = NULL, image_w = NULL, image_h = NULL WHERE campaign_id = ?1 AND image_file_id ${gone}`).bind(cid(c), list),
			db.prepare(`UPDATE maps SET ambience_file_id = NULL WHERE campaign_id = ?1 AND ambience_file_id ${gone}`).bind(cid(c), list),
			db.prepare(`UPDATE places SET art_file_id = NULL WHERE campaign_id = ?1 AND art_file_id ${gone}`).bind(cid(c), list),
			db.prepare(`UPDATE lore_entries SET art_file_id = NULL WHERE campaign_id = ?1 AND art_file_id ${gone}`).bind(cid(c), list),
			db.prepare(`UPDATE bastions SET art_file_id = NULL WHERE campaign_id = ?1 AND art_file_id ${gone}`).bind(cid(c), list),
			db.prepare(`UPDATE characters SET portrait_file_id = NULL WHERE campaign_id = ?1 AND portrait_file_id ${gone}`).bind(cid(c), list),
			db.prepare(`DELETE FROM files WHERE campaign_id = ?1 AND id ${gone}`).bind(cid(c), list),
		]);
	}
	return c.json({ kept: have.size, missing: missing.length });
});

// ---------- deleting a campaign ----------

// For good: every row and every picture. Only the owner, and only by typing the campaign's name.
transferApi.delete("/campaigns/:cid", async (c) => {
	const v = c.get("viewer");
	if (v.realRole !== "owner") throw forbidden("Only the campaign's owner can delete it.");
	const body = await readBody(c, z.object({ name: z.string() }));
	const camp = await first<{ name: string }>(c.env.DB, "SELECT name FROM campaigns WHERE id = ?", cid(c));
	if (!camp) throw notFound();
	if (body.name.trim() !== camp.name.trim()) throw badRequest("That is not this campaign's name.");
	// Everything in the database hangs off the campaign and goes with it.
	await run(c.env.DB, "DELETE FROM campaigns WHERE id = ?", cid(c));
	const prefix = `c/${cid(c)}/`;
	for (let i = 0; i < 20; i++) {
		const page = await c.env.FILES.list({ prefix, limit: 500 });
		if (page.objects.length) await c.env.FILES.delete(page.objects.map((o) => o.key));
		if (!page.truncated) break;
	}
	return c.json({ ok: true });
});
