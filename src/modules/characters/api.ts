// Characters, what they carry, the party's stash, the item list and the calendar.
// Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { type Calendar, bastionTurnsBetween, dateOf, formatDate, reviveCalendar } from "../../shared/calendar.ts";
import type { Applied } from "../../shared/effects.ts";
import { newId } from "../../shared/ids.ts";
import { type App, type Ctx, badRequest, cid, forbidden, notFound, readBody, requireDm, requireWriter } from "../../worker/app.ts";
import { all, first, run } from "../../worker/db.ts";
import { effectsSchema } from "../../worker/effectSchema.ts";
import { STASH, applyEffects, changeGold, changeItem, serverDice } from "../../worker/effects.ts";
import { logEvent } from "../../worker/events.ts";
import { passDays } from "../clocks/api.ts";
import { type CharacterView, type Held, ITEM_KINDS, type ItemView, type PartyView, type PendingSheet, reviveSheet } from "./rules.ts";

export const charactersApi = new Hono<App>();

export interface CharacterRow {
	id: string;
	campaign_id: string;
	owner_id: string;
	owner_name: string | null;
	name: string;
	class: string;
	level: number;
	portrait_file_id: string | null;
	sheet: string;
	notes: string;
	pending: string | null;
	gold: number;
	days: number;
}
const CHARACTER = "SELECT ch.*, (SELECT display_name FROM members m WHERE m.campaign_id = ch.campaign_id AND m.user_id = ch.owner_id) AS owner_name FROM characters ch";

export async function loadCharacter(c: Ctx, id: string): Promise<CharacterRow> {
	const row = await first<CharacterRow>(c.env.DB, `${CHARACTER} WHERE ch.id = ? AND ch.campaign_id = ?`, id, cid(c));
	if (!row) throw notFound("No such character.");
	return row;
}

/** The character's own player (not a spectator), or the DM. */
export function mayPlay(c: Ctx, row: Pick<CharacterRow, "owner_id">): boolean {
	const v = c.get("viewer");
	return v.isDm || (row.owner_id === v.userId && v.role !== "spectator");
}

export async function campaignClock(c: Ctx): Promise<{ calendar: Calendar; day: number }> {
	const row = await first<{ calendar: string; day: number }>(c.env.DB, "SELECT calendar, day FROM campaigns WHERE id = ?", cid(c));
	let raw: unknown = {};
	try {
		raw = JSON.parse(row?.calendar || "{}");
	} catch {
		// keep the default
	}
	return { calendar: reviveCalendar(raw), day: row?.day ?? 0 };
}

interface HeldRow {
	holder: string;
	item_id: string;
	qty: number;
	name: string;
	kind: string;
	description: string;
	value: number;
}

/** Everything held in the campaign, by holder. Callers hand each viewer only their own share. */
export async function holdings(c: Ctx): Promise<Map<string, Held[]>> {
	const rows = await all<HeldRow>(
		c.env.DB,
		"SELECT v.holder, v.item_id, v.qty, i.name, i.kind, i.description, i.value FROM inventory v JOIN items i ON i.id = v.item_id WHERE v.campaign_id = ? ORDER BY i.name COLLATE NOCASE",
		cid(c),
	);
	const out = new Map<string, Held[]>();
	for (const r of rows) {
		const list = out.get(r.holder) ?? [];
		list.push({ itemId: r.item_id, name: r.name, kind: r.kind, description: r.description, value: r.value, qty: r.qty });
		out.set(r.holder, list);
	}
	return out;
}

function parsePending(json: string | null): PendingSheet | null {
	if (!json) return null;
	try {
		const p = JSON.parse(json) as PendingSheet;
		return Object.keys(p).length ? p : null;
	} catch {
		return null;
	}
}

function view(c: Ctx, row: CharacterRow, held: Map<string, Held[]>): CharacterView {
	const v = c.get("viewer");
	const mine = row.owner_id === v.userId;
	const out: CharacterView = {
		id: row.id,
		name: row.name,
		class: row.class,
		level: row.level,
		portraitFileId: row.portrait_file_id,
		ownerId: row.owner_id,
		ownerName: row.owner_name ?? "Someone who has left",
		mine,
	};
	if (v.isDm || mine) out.full = { sheet: reviveSheet(row.sheet), notes: row.notes, gold: row.gold, days: row.days, items: held.get(row.id) ?? [], pending: parsePending(row.pending) };
	return out;
}

// ---------- reading ----------

charactersApi.get("/party", async (c) => {
	const v = c.get("viewer");
	const db = c.env.DB;
	const [rows, held, clock, camp] = await Promise.all([
		all<CharacterRow>(db, `${CHARACTER} WHERE ch.campaign_id = ? ORDER BY ch.created_at`, cid(c)),
		holdings(c),
		campaignClock(c),
		first<{ stash_gold: number }>(db, "SELECT stash_gold FROM campaigns WHERE id = ?", cid(c)),
	]);
	const out: PartyView = {
		day: clock.day,
		date: formatDate(clock.calendar, clock.day),
		season: dateOf(clock.calendar, clock.day).season,
		calendar: clock.calendar,
		characters: rows.map((r) => view(c, r, held)),
		stash: { gold: camp?.stash_gold ?? 0, items: held.get(STASH) ?? [] },
	};
	if (v.isDm) {
		const items = await all<{ id: string; name: string; kind: string; description: string; dm_notes: string; value: number }>(db, "SELECT id, name, kind, description, dm_notes, value FROM items WHERE campaign_id = ? ORDER BY name COLLATE NOCASE", cid(c));
		out.catalog = items.map((i): ItemView => ({ id: i.id, name: i.name, kind: i.kind, description: i.description, dmNotes: i.dm_notes, value: i.value }));
	}
	return c.json(out);
});

// ---------- characters ----------

const bonuses = z.record(z.string().max(60), z.number().int().min(-10).max(30)).refine((r) => Object.keys(r).length <= 80, "has too many entries");
const sheetFields = z.object({
	name: z.string().trim().min(1).max(60),
	class: z.string().trim().max(60),
	level: z.number().int().min(1).max(20),
	portraitFileId: z.string().nullable(),
	notes: z.string().max(8000),
	languages: z.string().max(400),
	skills: bonuses,
	tools: bonuses,
});

async function checkPortrait(c: Ctx, fileId: string | null | undefined): Promise<void> {
	if (!fileId) return;
	if (!(await first(c.env.DB, "SELECT 1 AS n FROM files WHERE id = ? AND campaign_id = ? AND purpose = 'portrait'", fileId, cid(c)))) throw badRequest("That picture was not found.");
}

charactersApi.post("/characters", async (c) => {
	const v = requireWriter(c);
	const body = await readBody(c, sheetFields.pick({ name: true }).extend({ class: z.string().trim().max(60).default(""), level: z.number().int().min(1).max(20).default(1), ownerId: z.string().optional() }));
	let owner = v.realUserId;
	if (body.ownerId && body.ownerId !== owner) {
		if (!v.isDm) throw forbidden("Only the DM can make a character for someone else.");
		if (!(await first(c.env.DB, "SELECT 1 AS n FROM members WHERE campaign_id = ? AND user_id = ?", cid(c), body.ownerId))) throw badRequest("That person is not in this campaign.");
		owner = body.ownerId;
	}
	const count = await first<{ n: number }>(c.env.DB, "SELECT COUNT(*) AS n FROM characters WHERE campaign_id = ? AND owner_id = ?", cid(c), owner);
	if ((count?.n ?? 0) >= 8) throw badRequest("That is as many characters as one person can keep in a campaign.");
	const id = newId();
	const now = Date.now();
	// A player's class and level wait for the DM, like any other change to what they roll with.
	const pending: PendingSheet | null = v.isDm ? null : { class: body.class, level: body.level };
	await run(
		c.env.DB,
		"INSERT INTO characters (id, campaign_id, owner_id, name, class, level, pending, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
		id,
		cid(c),
		owner,
		body.name,
		v.isDm ? body.class : "",
		v.isDm ? body.level : 1,
		pending ? JSON.stringify(pending) : null,
		now,
		now,
	);
	await logEvent(c, { campaignId: cid(c), kind: "character.created", summary: `${body.name} joined the party.`, audience: "party", data: { characterId: id } });
	return c.json({ id });
});

charactersApi.patch("/characters/:chid", async (c) => {
	const row = await loadCharacter(c, c.req.param("chid") ?? "");
	if (!mayPlay(c, row)) throw forbidden("Only its player or the DM can change a character.");
	const v = c.get("viewer");
	const body = await readBody(c, sheetFields.partial());
	await checkPortrait(c, body.portraitFileId);
	const sheet = reviveSheet(row.sheet);
	if (body.languages !== undefined) sheet.languages = body.languages;
	let cls = row.class;
	let level = row.level;
	let pending = parsePending(row.pending);
	const rolled: PendingSheet = {};
	if (body.class !== undefined && body.class !== row.class) rolled.class = body.class;
	if (body.level !== undefined && body.level !== row.level) rolled.level = body.level;
	if (body.skills !== undefined && JSON.stringify(body.skills) !== JSON.stringify(sheet.skills)) rolled.skills = body.skills;
	if (body.tools !== undefined && JSON.stringify(body.tools) !== JSON.stringify(sheet.tools)) rolled.tools = body.tools;
	if (v.isDm) {
		// The DM's changes stand at once, and settle anything that was waiting on the same line.
		if (rolled.class !== undefined) cls = rolled.class;
		if (rolled.level !== undefined) level = rolled.level;
		if (rolled.skills) sheet.skills = rolled.skills;
		if (rolled.tools) sheet.tools = rolled.tools;
	} else if (Object.keys(rolled).length) {
		pending = { ...pending, ...rolled };
		await logEvent(c, { campaignId: cid(c), kind: "character.asked", summary: `${v.name} asked to change ${row.name}'s sheet.`, data: { characterId: row.id } });
	}
	await run(
		c.env.DB,
		"UPDATE characters SET name = ?, class = ?, level = ?, portrait_file_id = ?, notes = ?, sheet = ?, pending = ?, updated_at = ? WHERE id = ?",
		body.name ?? row.name,
		cls,
		level,
		body.portraitFileId === undefined ? row.portrait_file_id : body.portraitFileId,
		body.notes ?? row.notes,
		JSON.stringify(sheet),
		pending && Object.keys(pending).length ? JSON.stringify(pending) : null,
		Date.now(),
		row.id,
	);
	return c.json({ ok: true, waiting: !v.isDm && Object.keys(rolled).length > 0 });
});

charactersApi.post("/characters/:chid/review", async (c) => {
	requireDm(c);
	const row = await loadCharacter(c, c.req.param("chid") ?? "");
	const { approve } = await readBody(c, z.object({ approve: z.boolean() }));
	const pending = parsePending(row.pending);
	if (!pending) throw badRequest("Nothing is waiting on this character.");
	if (approve) {
		const sheet = reviveSheet(row.sheet);
		if (pending.skills) sheet.skills = pending.skills;
		if (pending.tools) sheet.tools = pending.tools;
		await run(c.env.DB, "UPDATE characters SET class = ?, level = ?, sheet = ?, pending = NULL, updated_at = ? WHERE id = ?", pending.class ?? row.class, pending.level ?? row.level, JSON.stringify(sheet), Date.now(), row.id);
	} else {
		await run(c.env.DB, "UPDATE characters SET pending = NULL, updated_at = ? WHERE id = ?", Date.now(), row.id);
	}
	await logEvent(c, {
		campaignId: cid(c),
		kind: "character.reviewed",
		summary: approve ? `The DM approved the changes to ${row.name}'s sheet.` : `The DM turned down the changes to ${row.name}'s sheet.`,
		audience: row.owner_id,
		data: { characterId: row.id },
	});
	return c.json({ ok: true });
});

charactersApi.delete("/characters/:chid", async (c) => {
	const row = await loadCharacter(c, c.req.param("chid") ?? "");
	if (!mayPlay(c, row)) throw forbidden("Only its player or the DM can remove a character.");
	const db = c.env.DB;
	await db.batch([
		// What they carried is left for the party rather than lost.
		db.prepare("UPDATE puzzle_boxes SET holder = 'stash' WHERE campaign_id = ? AND holder = ?").bind(cid(c), row.id),
		db.prepare("INSERT INTO inventory (campaign_id, holder, item_id, qty) SELECT campaign_id, 'stash', item_id, qty FROM inventory WHERE campaign_id = ?1 AND holder = ?2 ON CONFLICT (campaign_id, holder, item_id) DO UPDATE SET qty = qty + excluded.qty").bind(cid(c), row.id),
		db.prepare("DELETE FROM inventory WHERE campaign_id = ? AND holder = ?").bind(cid(c), row.id),
		db.prepare("UPDATE campaigns SET stash_gold = stash_gold + ? WHERE id = ?").bind(row.gold, cid(c)),
		db.prepare("UPDATE projects SET status = 'dropped' WHERE campaign_id = ? AND character_id = ? AND status = 'active'").bind(cid(c), row.id),
		db.prepare("DELETE FROM characters WHERE id = ?").bind(row.id),
	]);
	await logEvent(c, { campaignId: cid(c), kind: "character.removed", summary: `${row.name} left the party. What they carried went to the stash.`, audience: "party" });
	return c.json({ ok: true });
});

// ---------- the DM's grant button ----------

/** Writes a line in the ledger of what changed, which is what "undo" reads back. */
export async function writeLedger<D extends { applied: Applied[] }>(
	c: Ctx,
	entry: { character: Pick<CharacterRow, "id" | "owner_id">; activityId?: string | null; title: string; status?: "done" | "waiting"; intent?: string; detail: D },
): Promise<string> {
	const id = newId();
	const now = Date.now();
	await run(
		c.env.DB,
		"INSERT INTO downtime_log (id, campaign_id, character_id, user_id, activity_id, title, status, intent, detail, created_at, settled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		id,
		cid(c),
		entry.character.id,
		entry.character.owner_id,
		entry.activityId ?? null,
		entry.title,
		entry.status ?? "done",
		entry.intent ?? "",
		JSON.stringify(entry.detail),
		now,
		entry.status === "waiting" ? null : now,
	);
	return id;
}

charactersApi.post("/characters/:chid/grant", async (c) => {
	requireDm(c);
	const row = await loadCharacter(c, c.req.param("chid") ?? "");
	const body = await readBody(c, z.object({ effects: effectsSchema.min(1), story: z.string().max(1000).default("") }));
	const res = await applyEffects(c, { campaignId: cid(c), characterId: row.id, userId: row.owner_id, name: row.name }, body.effects, serverDice);
	await writeLedger(c, { character: row, title: "From the DM", detail: { story: body.story, lines: res.lines, applied: res.applied } });
	await logEvent(c, {
		campaignId: cid(c),
		kind: "character.granted",
		summary: `${row.name}: ${res.lines.join(", ") || "nothing changed"}.${body.story ? ` ${body.story}` : ""}`,
		audience: row.owner_id,
		data: { characterId: row.id },
	});
	return c.json({ lines: res.lines });
});

// Downtime days for everyone, or for the characters named.
charactersApi.post("/characters/award", async (c) => {
	const v = requireDm(c);
	const body = await readBody(c, z.object({ days: z.number().int().min(-365).max(365), characterIds: z.array(z.string()).max(60).optional() }));
	if (!body.days) throw badRequest("How many days?");
	const rows = await all<{ id: string; name: string }>(c.env.DB, "SELECT id, name FROM characters WHERE campaign_id = ?", cid(c));
	const chosen = body.characterIds ? rows.filter((r) => body.characterIds!.includes(r.id)) : rows;
	if (chosen.length === 0) throw badRequest("There is nobody to give them to.");
	await c.env.DB.batch(chosen.map((r) => c.env.DB.prepare("UPDATE characters SET days = MAX(0, days + ?) WHERE id = ?").bind(body.days, r.id)));
	const who = chosen.length === rows.length ? "Everyone" : chosen.map((r) => r.name).join(", ");
	const n = Math.abs(body.days);
	await logEvent(c, { campaignId: cid(c), kind: "downtime.awarded", summary: body.days > 0 ? `${who}: ${n} downtime day${n === 1 ? "" : "s"} to spend.` : `${v.name} took back ${n} downtime day${n === 1 ? "" : "s"} (${who}).`, audience: "party" });
	return c.json({ ok: true });
});

// ---------- handing things over ----------

const handover = z.object({ gold: z.number().int().min(1).max(1_000_000).optional(), itemId: z.string().optional(), qty: z.number().int().min(1).max(9999).default(1) });

async function move(c: Ctx, from: string, to: string, what: z.infer<typeof handover>): Promise<string> {
	if (!what.gold && !what.itemId) throw badRequest("Say what to hand over.");
	const parts: string[] = [];
	if (what.gold) {
		const taken = await changeGold(c, cid(c), from, -what.gold);
		if (-taken !== what.gold) {
			await changeGold(c, cid(c), from, -taken);
			throw badRequest("There is not that much gold there.");
		}
		await changeGold(c, cid(c), to, what.gold);
		parts.push(`${what.gold} GP`);
	}
	if (what.itemId) {
		const item = await first<{ name: string }>(c.env.DB, "SELECT name FROM items WHERE id = ? AND campaign_id = ?", what.itemId, cid(c));
		const have = (await first<{ qty: number }>(c.env.DB, "SELECT qty FROM inventory WHERE campaign_id = ? AND holder = ? AND item_id = ?", cid(c), from, what.itemId))?.qty ?? 0;
		if (!item || have < what.qty) throw badRequest("There are not that many of those there.");
		await changeItem(c, cid(c), from, what.itemId, -what.qty);
		await changeItem(c, cid(c), to, what.itemId, what.qty);
		parts.push(`${what.qty} × ${item.name}`);
	}
	return parts.join(" and ");
}

charactersApi.post("/characters/:chid/give", async (c) => {
	const row = await loadCharacter(c, c.req.param("chid") ?? "");
	if (!mayPlay(c, row)) throw forbidden("Only its player or the DM can hand over what a character holds.");
	const body = await readBody(c, handover.extend({ to: z.string().min(1).max(40) }));
	if (body.to === row.id) throw badRequest("They already have it.");
	if (body.to === STASH) {
		const what = await move(c, row.id, STASH, body);
		await logEvent(c, { campaignId: cid(c), kind: "stash.added", summary: `${row.name} put ${what} in the party's stash.`, audience: "party" });
	} else {
		const other = await loadCharacter(c, body.to);
		const what = await move(c, row.id, other.id, body);
		await logEvent(c, { campaignId: cid(c), kind: "character.gave", summary: `${row.name} gave ${what} to ${other.name}.`, audience: other.owner_id });
	}
	return c.json({ ok: true });
});

charactersApi.post("/stash/take", async (c) => {
	const body = await readBody(c, handover.extend({ characterId: z.string() }));
	const row = await loadCharacter(c, body.characterId);
	if (!mayPlay(c, row)) throw forbidden("Only its player or the DM can take things for a character.");
	const what = await move(c, STASH, row.id, body);
	await logEvent(c, { campaignId: cid(c), kind: "stash.taken", summary: `${row.name} took ${what} from the party's stash.`, audience: "party" });
	return c.json({ ok: true });
});

// ---------- the item list ----------

const itemFields = z.object({
	name: z.string().trim().min(1).max(80),
	kind: z.enum(ITEM_KINDS).default("Gear"),
	description: z.string().max(4000).default(""),
	dmNotes: z.string().max(4000).default(""),
	value: z.number().int().min(0).max(10_000_000).default(0),
});

charactersApi.post("/items", async (c) => {
	requireDm(c);
	const body = await readBody(c, itemFields);
	const id = newId();
	await run(c.env.DB, "INSERT INTO items (id, campaign_id, name, kind, description, dm_notes, value, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, cid(c), body.name, body.kind, body.description, body.dmNotes, body.value, Date.now());
	return c.json({ id });
});

charactersApi.patch("/items/:iid", async (c) => {
	requireDm(c);
	const body = await readBody(c, itemFields);
	const changed = await run(c.env.DB, "UPDATE items SET name = ?, kind = ?, description = ?, dm_notes = ?, value = ? WHERE id = ? AND campaign_id = ?", body.name, body.kind, body.description, body.dmNotes, body.value, c.req.param("iid") ?? "", cid(c));
	if (!changed) throw notFound("No such item.");
	return c.json({ ok: true });
});

charactersApi.delete("/items/:iid", async (c) => {
	requireDm(c);
	const iid = c.req.param("iid") ?? "";
	await c.env.DB.batch([c.env.DB.prepare("DELETE FROM inventory WHERE campaign_id = ? AND item_id = ?").bind(cid(c), iid), c.env.DB.prepare("DELETE FROM items WHERE id = ? AND campaign_id = ?").bind(iid, cid(c))]);
	return c.json({ ok: true });
});

// ---------- the calendar ----------

const calendarSchema = z.object({
	months: z
		.array(z.object({ name: z.string().trim().min(1).max(40), days: z.number().int().min(1).max(100) }))
		.min(1)
		.max(30),
	weekdays: z.array(z.string().trim().min(1).max(30)).max(14),
	seasons: z.array(z.object({ name: z.string().trim().min(1).max(30), months: z.array(z.number().int().min(0).max(29)).max(30) })).max(8),
	startYear: z.number().int().min(-100_000).max(100_000),
	era: z.string().trim().max(40),
	bastionEvery: z.number().int().min(0).max(365),
});

charactersApi.put("/calendar", async (c) => {
	requireDm(c);
	const body = await readBody(c, z.object({ calendar: calendarSchema, day: z.number().int().min(0).max(10_000_000).optional() }));
	await run(c.env.DB, "UPDATE campaigns SET calendar = ?, day = COALESCE(?, day) WHERE id = ?", JSON.stringify(body.calendar), body.day ?? null, cid(c));
	await logEvent(c, { campaignId: cid(c), kind: "calendar.edited", summary: "The calendar was changed." });
	return c.json({ ok: true });
});

charactersApi.post("/calendar/advance", async (c) => {
	requireDm(c);
	const body = await readBody(c, z.object({ days: z.number().int().min(1).max(3650), award: z.boolean().default(false), note: z.string().trim().max(300).default("") }));
	const { calendar, day } = await campaignClock(c);
	const to = day + body.days;
	const turns = bastionTurnsBetween(calendar, day, to);
	const statements = [c.env.DB.prepare("UPDATE campaigns SET day = ?, bastion_turn = bastion_turn + ? WHERE id = ?").bind(to, turns, cid(c))];
	if (body.award) statements.push(c.env.DB.prepare("UPDATE characters SET days = days + ? WHERE campaign_id = ?").bind(body.days, cid(c)));
	await c.env.DB.batch(statements);
	const n = body.days;
	const parts = [`${n} day${n === 1 ? "" : "s"} pass${n === 1 ? "es" : ""}${body.note ? `: ${body.note}` : "."}`, `It is now ${formatDate(calendar, to)}.`];
	if (body.award) parts.push(`Everyone has ${n} more downtime day${n === 1 ? "" : "s"} to spend.`);
	if (turns) parts.push(turns === 1 ? "A bastion turn has come round." : `${turns} bastion turns have come round.`);
	const clocks = await passDays(c, n);
	if (clocks.length) parts.push(`${clocks.join(". ")}.`);
	await logEvent(c, { campaignId: cid(c), kind: "calendar.advanced", summary: parts.join(" "), audience: "party", data: { from: day, to, turns } });
	return c.json({ day: to, date: formatDate(calendar, to), turns });
});
