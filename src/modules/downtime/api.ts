// Downtime: spending days on activities, crafting over several days, the DM's rulings
// and undo, and the list of everything waiting on the DM. The server rolls every die.
// Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { dateOf, formatDate } from "../../shared/calendar.ts";
import { type Applied, FACILITIES, splitList } from "../../shared/effects.ts";
import { newId } from "../../shared/ids.ts";
import { HEX, PLACE, TERRAINS, terrainById } from "../../shared/types.ts";
import { type App, type Ctx, badRequest, cid, forbidden, notFound, readBody, requireDm } from "../../worker/app.ts";
import { all, first, run } from "../../worker/db.ts";
import { effectsSchema } from "../../worker/effectSchema.ts";
import { type Result, applyEffects, changeDays, changeGold, changeItem, serverDice, undoApplied } from "../../worker/effects.ts";
import { logEvent } from "../../worker/events.ts";
import { type CharacterRow, campaignClock, loadCharacter, mayPlay, writeLedger } from "../characters/api.ts";
import { type PendingSheet, type Sheet, bonusFor, reviveSheet } from "../characters/rules.ts";
import { filledClocks } from "../clocks/api.ts";
import { factionIndex, repOf } from "../factions/api.ts";
import type { Rank } from "../factions/rules.ts";
import {
	type Activity,
	type ActivityView,
	BAND_NAMES,
	type CheckRoll,
	type DowntimeView,
	type InboxView,
	type LogDetail,
	type LogView,
	type ProjectView,
	type Recipe,
	type RecipeView,
	type Where,
	resolve,
	whyNotHere,
} from "./rules.ts";
import { STARTER_ACTIVITIES, STARTER_ITEMS, STARTER_RECIPES } from "./starter.ts";

export const downtimeApi = new Hono<App>();

// ---------- where the party is ----------

/** Rooms of a bastion that serve as a facility for the party while they stand in its hex. */
const BASTION_ROOMS: Record<string, string> = {
	library: "library",
	archive: "library",
	"arcane-study": "library",
	scriptorium: "library",
	workshop: "workshop",
	"artificers-forge": "workshop",
	smithy: "smithy",
	sanctuary: "temple",
	sacristy: "temple",
	pub: "tavern",
	laboratory: "apothecary",
	greenhouse: "apothecary",
	storehouse: "market",
	guildhall: "guildhall",
};

export async function partyWhere(c: Ctx): Promise<Where> {
	const db = c.env.DB;
	const maps = await all<{ id: string; party_col: number | null; party_row: number | null; party_place_id: string | null }>(
		db,
		"SELECT id, party_col, party_row, party_place_id FROM maps WHERE campaign_id = ? AND (party_col IS NOT NULL OR party_place_id IS NOT NULL) ORDER BY created_at",
		cid(c),
	);
	let terrain: string | null = null;
	let hexName = "";
	const facilities = new Set<string>();
	const names: string[] = [];
	type PlaceBit = { name: string; facilities: string; stage: number | null };
	const takePlace = (p: PlaceBit): void => {
		// A place the party has not found offers them nothing, and is not named.
		if ((p.stage ?? 0) < PLACE.found) return;
		names.push(p.name);
		for (const f of splitList(p.facilities)) facilities.add(f);
	};
	for (const m of maps) {
		if (m.party_place_id) {
			const p = await first<PlaceBit>(db, "SELECT p.name, p.facilities, s.stage FROM places p LEFT JOIN place_state s ON s.place_id = p.id WHERE p.id = ?", m.party_place_id);
			if (p) takePlace(p);
			continue;
		}
		const hex = await first<{ terrain: string; name: string; stage: number | null }>(
			db,
			"SELECT h.terrain, h.name, (SELECT stage FROM hex_state s WHERE s.map_id = h.map_id AND s.col = h.col AND s.row = h.row) AS stage FROM hexes h WHERE h.map_id = ? AND h.col = ? AND h.row = ?",
			m.id,
			m.party_col,
			m.party_row,
		);
		if (hex && terrain === null) {
			terrain = hex.terrain;
			if ((hex.stage ?? 0) >= HEX.sighted) hexName = hex.name;
		}
		for (const p of await all<PlaceBit>(db, "SELECT p.name, p.facilities, s.stage FROM places p LEFT JOIN place_state s ON s.place_id = p.id WHERE p.map_id = ? AND p.col = ? AND p.row = ?", m.id, m.party_col, m.party_row)) takePlace(p);
		for (const b of await all<{ data: string }>(db, "SELECT data FROM bastions WHERE campaign_id = ? AND map_id = ? AND col = ? AND row = ? AND status = 'approved'", cid(c), m.id, m.party_col, m.party_row)) {
			try {
				for (const s of (JSON.parse(b.data) as { specials?: Array<{ key: string }> }).specials ?? []) if (BASTION_ROOMS[s.key]) facilities.add(BASTION_ROOMS[s.key]!);
			} catch {
				// a bastion that cannot be read offers nothing
			}
		}
	}
	const ground = terrain && terrain !== "unknown" ? terrainById(terrain).name.toLowerCase() : "";
	let label = "The DM has not put the party on a map yet.";
	if (maps.length) label = names.length ? names.join(", ") : hexName || (ground ? `Out in the ${ground}` : "Somewhere off the map");
	return { terrain, facilities: FACILITIES.map((f) => f.id as string).filter((f) => facilities.has(f)), label };
}

// ---------- reading ----------

interface ActivityRow {
	id: string;
	name: string;
	ord: number;
	enabled: number;
	def: string;
}
interface RecipeRow {
	id: string;
	name: string;
	known: number;
	def: string;
}
interface LogRow {
	id: string;
	character_id: string;
	character_name: string | null;
	user_id: string;
	activity_id: string | null;
	title: string;
	status: LogView["status"];
	intent: string;
	detail: string;
	created_at: number;
}
type StoredDetail = LogDetail & { applied: Applied[] };

const itemNames = async (c: Ctx): Promise<Map<string, string>> => new Map((await all<{ id: string; name: string }>(c.env.DB, "SELECT id, name FROM items WHERE campaign_id = ?", cid(c))).map((i) => [i.id, i.name]));

type Factions = Map<string, { name: string; ranks: Rank[]; known: boolean }>;
/** What an activity asks of a character's standing, in words; "" when the faction or rank has since gone. */
function needsText(def: Activity, factions: Factions): string | null {
	if (!def.gate) return null;
	const f = factions.get(def.gate.factionId);
	const rank = f?.ranks[def.gate.rank];
	return f && rank ? `${rank.name} with ${f.name}` : "";
}

function activityView(c: Ctx, row: ActivityRow, names: Map<string, string>, at: Where, factions: Factions): ActivityView {
	const def = JSON.parse(row.def) as Activity;
	const out: ActivityView = {
		id: row.id,
		name: row.name,
		kind: def.kind,
		summary: def.summary,
		cost: { days: def.cost.days, gold: def.cost.gold, items: def.cost.items.map((i) => ({ itemId: i.itemId, name: names.get(i.itemId) ?? "something that no longer exists", qty: i.qty })) },
		options: def.roll.type === "check" ? def.roll.options : [],
		rolls: def.roll.type === "check",
		dmCall: def.settle === "dm",
		repeat: def.repeat && def.settle === "auto",
		blocked: whyNotHere(def.where, at),
		needs: needsText(def, factions) || null,
		enabled: !!row.enabled,
	};
	if (c.get("viewer").isDm) out.def = def;
	return out;
}

function recipeView(row: RecipeRow, names: Map<string, string>, at: Where): RecipeView {
	const def = JSON.parse(row.def) as Recipe;
	const named = (i: { itemId: string; qty: number }): { itemId: string; name: string; qty: number } => ({ itemId: i.itemId, name: names.get(i.itemId) ?? "something that no longer exists", qty: i.qty });
	return {
		id: row.id,
		name: row.name,
		known: !!row.known,
		makes: named(def),
		ingredients: def.ingredients.map(named),
		tool: def.tool,
		facility: def.facility,
		days: def.days,
		gold: def.gold,
		note: def.note,
		blocked: whyNotHere({ terrains: [], facilities: def.facility ? [def.facility] : [] }, at),
	};
}

function logView(row: LogRow): LogView {
	const { applied: _applied, ...detail } = JSON.parse(row.detail || "{}") as StoredDetail;
	return { id: row.id, characterId: row.character_id, characterName: row.character_name ?? "Someone who has left", title: row.title, status: row.status, intent: row.intent, detail, createdAt: row.created_at };
}
const LOG = "SELECT l.*, (SELECT name FROM characters ch WHERE ch.id = l.character_id) AS character_name FROM downtime_log l";

downtimeApi.get("/downtime", async (c) => {
	const v = c.get("viewer");
	const db = c.env.DB;
	const [at, names, clock, factions, activities, recipes, projects] = await Promise.all([
		partyWhere(c),
		itemNames(c),
		campaignClock(c),
		factionIndex(c),
		all<ActivityRow>(db, "SELECT id, name, ord, enabled, def FROM activities WHERE campaign_id = ? ORDER BY ord, created_at", cid(c)),
		all<RecipeRow>(db, "SELECT id, name, known, def FROM recipes WHERE campaign_id = ? ORDER BY name COLLATE NOCASE", cid(c)),
		all<{ id: string; name: string; recipe_id: string; character_id: string; character_name: string | null; days_done: number; days_needed: number; status: ProjectView["status"] }>(
			db,
			"SELECT p.id, p.name, p.recipe_id, p.character_id, p.days_done, p.days_needed, p.status, (SELECT name FROM characters ch WHERE ch.id = p.character_id) AS character_name FROM projects p WHERE p.campaign_id = ? AND p.status != 'dropped' ORDER BY p.status, p.updated_at DESC LIMIT 40",
			cid(c),
		),
	]);
	const log = v.isDm
		? await all<LogRow>(db, `${LOG} WHERE l.campaign_id = ? ORDER BY l.created_at DESC LIMIT 60`, cid(c))
		: await all<LogRow>(db, `${LOG} WHERE l.campaign_id = ? AND l.user_id = ? ORDER BY l.created_at DESC LIMIT 40`, cid(c), v.userId ?? "");
	const entries = v.isDm
		? await all<{ id: string; title: string }>(db, "SELECT id, title FROM lore_entries WHERE campaign_id = ? ORDER BY title COLLATE NOCASE", cid(c))
		: await all<{ id: string; title: string }>(
				db,
				"SELECT DISTINCT e.id, e.title FROM lore_entries e JOIN lore_stages s ON s.entry_id = e.id JOIN lore_reveals r ON r.stage_id = s.id WHERE e.campaign_id = ? AND (r.audience = 'party' OR r.audience = ?) ORDER BY e.title COLLATE NOCASE",
				cid(c),
				v.userId ?? "",
			);
	const facilityOf = new Map(recipes.map((r) => [r.id, (JSON.parse(r.def) as Recipe).facility]));
	const out: DowntimeView = {
		date: formatDate(clock.calendar, clock.day),
		season: dateOf(clock.calendar, clock.day).season,
		where: at,
		// Work for a faction the party has not heard of is not on offer, and would give its name away.
		activities: activities.filter((a) => v.isDm || (a.enabled && offered(JSON.parse(a.def) as Activity, factions))).map((a) => activityView(c, a, names, at, factions)),
		recipes: recipes.filter((r) => v.isDm || r.known).map((r) => recipeView(r, names, at)),
		projects: projects.map((p) => ({
			id: p.id,
			name: p.name,
			characterId: p.character_id,
			characterName: p.character_name ?? "Someone who has left",
			daysDone: p.days_done,
			daysNeeded: p.days_needed,
			status: p.status,
			blocked: whyNotHere({ terrains: [], facilities: facilityOf.get(p.recipe_id) ? [facilityOf.get(p.recipe_id)!] : [] }, at),
		})),
		log: log.map(logView),
		entries,
	};
	return c.json(out);
});

const offered = (def: Activity, factions: Factions): boolean => !def.gate || !!factions.get(def.gate.factionId)?.known;

// ---------- doing something ----------

/** Takes a cost from a character, or says why it cannot be paid. Nothing is taken unless all of it can be. */
async function pay(c: Ctx, ch: CharacterRow, cost: { days: number; gold: number; items: Array<{ itemId: string; qty: number }> }, names: Map<string, string>): Promise<Applied[]> {
	if (cost.days > ch.days) throw badRequest(`That takes ${cost.days} downtime day${cost.days === 1 ? "" : "s"} and ${ch.name} has ${ch.days}.`);
	if (cost.gold > ch.gold) throw badRequest(`That costs ${cost.gold} GP and ${ch.name} has ${ch.gold}.`);
	for (const i of cost.items) {
		const have = (await first<{ qty: number }>(c.env.DB, "SELECT qty FROM inventory WHERE campaign_id = ? AND holder = ? AND item_id = ?", cid(c), ch.id, i.itemId))?.qty ?? 0;
		if (have < i.qty) throw badRequest(`That needs ${i.qty} × ${names.get(i.itemId) ?? "something"} and ${ch.name} has ${have}.`);
	}
	const applied: Applied[] = [];
	if (cost.days) applied.push({ type: "days", characterId: ch.id, delta: await changeDays(c, cid(c), ch.id, -cost.days) });
	if (cost.gold) applied.push({ type: "gold", holder: ch.id, delta: await changeGold(c, cid(c), ch.id, -cost.gold) });
	for (const i of cost.items) applied.push({ type: "item", holder: ch.id, itemId: i.itemId, delta: await changeItem(c, cid(c), ch.id, i.itemId, -i.qty), name: names.get(i.itemId) ?? "" });
	return applied;
}

const describeRoll = (r: CheckRoll): string => `d20 (${r.die}) ${r.bonus >= 0 ? "+" : "−"} ${Math.abs(r.bonus)} = ${r.total}: ${BAND_NAMES[r.band]}`;

downtimeApi.post("/downtime/do", async (c) => {
	const v = c.get("viewer");
	const body = await readBody(
		c,
		z.object({
			characterId: z.string(),
			activityId: z.string(),
			times: z.number().int().min(1).max(30).default(1),
			with: z.string().max(60).optional(),
			intent: z.string().trim().max(600).default(""),
			entryId: z.string().optional(),
		}),
	);
	const ch = await loadCharacter(c, body.characterId);
	if (!mayPlay(c, ch)) throw forbidden("Only its player or the DM can spend a character's days.");
	const row = await first<ActivityRow>(c.env.DB, "SELECT id, name, ord, enabled, def FROM activities WHERE id = ? AND campaign_id = ?", body.activityId, cid(c));
	if (!row || (!row.enabled && !v.isDm)) throw notFound("No such activity.");
	const act = JSON.parse(row.def) as Activity;
	const at = await partyWhere(c);
	const blocked = whyNotHere(act.where, at);
	// The DM may wave a character through: "you can do that on the road, this once".
	if (blocked && !v.isDm) throw badRequest(blocked);
	if (act.gate && !v.isDm) {
		const f = (await factionIndex(c)).get(act.gate.factionId);
		if (!f?.known) throw notFound("No such activity.");
		const rank = f.ranks[act.gate.rank];
		if (rank && (await repOf(c, act.gate.factionId, ch.id)) < rank.at) throw badRequest(`${ch.name} would need to be ${rank.name} with ${f.name} for that.`);
	}
	const times = act.repeat && act.settle === "auto" ? body.times : 1;

	const sheet = reviveSheet(ch.sheet);
	let withId = "";
	if (act.roll.type === "check") {
		withId = body.with ?? act.roll.options[0] ?? "";
		if (act.roll.options.length && !act.roll.options.includes(withId)) throw badRequest("That is not one of the skills this can be rolled with.");
		if (!withId) throw badRequest("Choose what to roll with.");
	}

	// Research is aimed at something in the library: the next stage of it that can be found.
	let target: { entryId: string; title: string; stageId: string | null; dc: number | null } | null = null;
	if (act.kind === "research") {
		const entry = body.entryId
			? await first<{ id: string; title: string }>(
					c.env.DB,
					"SELECT e.id, e.title FROM lore_entries e WHERE e.id = ?1 AND e.campaign_id = ?2 AND (?3 = 1 OR EXISTS (SELECT 1 FROM lore_stages s JOIN lore_reveals r ON r.stage_id = s.id WHERE s.entry_id = e.id AND (r.audience = 'party' OR r.audience = ?4)))",
					body.entryId,
					cid(c),
					v.isDm ? 1 : 0,
					ch.owner_id,
				)
			: null;
		if (!entry) throw badRequest("Choose something from your library to look into.");
		const next = await first<{ id: string; research_dc: number }>(
			c.env.DB,
			"SELECT s.id, s.research_dc FROM lore_stages s WHERE s.entry_id = ? AND s.research_dc IS NOT NULL AND NOT EXISTS (SELECT 1 FROM lore_reveals r WHERE r.stage_id = s.id AND r.audience = 'party') ORDER BY s.ord LIMIT 1",
			entry.id,
		);
		target = { entryId: entry.id, title: entry.title, stageId: next?.id ?? null, dc: next?.research_dc ?? null };
	}

	const names = await itemNames(c);
	const applied = await pay(c, ch, { days: act.cost.days * times, gold: act.cost.gold * times, items: act.cost.items.map((i) => ({ itemId: i.itemId, qty: i.qty * times })) }, names);
	const who = { campaignId: cid(c), characterId: ch.id, userId: ch.owner_id, name: ch.name };
	const detail: StoredDetail = { times, rolls: [], stories: [], lines: [], applied };
	if (target) detail.target = { entryId: target.entryId, title: target.title };

	if (act.settle === "dm") {
		const r = act.roll.type === "check" ? resolve(act, bonusFor(sheet, withId), withId, serverDice) : null;
		if (r?.roll) detail.rolls!.push(r.roll);
		detail.choices = act.outcomes.map((o) => ({ id: o.id, label: o.label || (o.band ? BAND_NAMES[o.band] : "Outcome") }));
		const id = await writeLedger(c, { character: ch, activityId: row.id, title: row.name, status: "waiting", intent: body.intent, detail });
		await logEvent(c, { campaignId: cid(c), kind: "downtime.asked", summary: `${ch.name} is waiting on your ruling: ${row.name}.${body.intent ? ` "${body.intent}"` : ""}`, data: { logId: id } });
		return c.json(await savedLog(c, id));
	}

	for (let i = 0; i < times; i++) {
		if (target && !target.stageId) {
			// Nothing more can be found by reading: say so rather than roll for nothing.
			detail.stories!.push(`You go through everything on ${target.title} and find nothing beyond what is already known.`);
			break;
		}
		const r = resolve(act, bonusFor(sheet, withId), withId, serverDice, target?.dc ?? undefined);
		detail.rolls!.push(r.roll);
		if (r.outcome?.text) detail.stories!.push(r.outcome.text);
		let res: Result = { applied: [], lines: [] };
		const won = r.roll ? r.roll.band === "success" || r.roll.band === "great" : true;
		if (target?.stageId && won) {
			res = await applyEffects(c, who, [{ type: "lore", stageId: target.stageId, secret: false }], serverDice);
			target.stageId = null;
		}
		const more = r.outcome ? await applyEffects(c, who, r.outcome.effects, serverDice) : { applied: [], lines: [] };
		detail.applied.push(...res.applied, ...more.applied);
		detail.lines!.push(...res.lines, ...more.lines);
		if (target && won) break;
	}
	const id = await writeLedger(c, { character: ch, activityId: row.id, title: row.name, intent: body.intent, detail });
	await logEvent(c, {
		campaignId: cid(c),
		kind: "downtime.done",
		summary: `${ch.name}: ${row.name}${times > 1 ? ` × ${times}` : ""}. ${detail.lines!.join(", ") || "Nothing to show for it."}`,
		audience: ch.owner_id,
		data: { logId: id },
	});
	return c.json(await savedLog(c, id));
});

async function savedLog(c: Ctx, id: string): Promise<LogView> {
	return logView((await first<LogRow>(c.env.DB, `${LOG} WHERE l.id = ?`, id))!);
}

async function loadLog(c: Ctx): Promise<LogRow> {
	const row = await first<LogRow>(c.env.DB, `${LOG} WHERE l.id = ? AND l.campaign_id = ?`, c.req.param("lid") ?? "", cid(c));
	if (!row) throw notFound("No such entry.");
	return row;
}

// The DM's ruling on something a player asked to do: pick an outcome, or turn it down and give the days back.
downtimeApi.post("/downtime/log/:lid/rule", async (c) => {
	requireDm(c);
	const row = await loadLog(c);
	if (row.status !== "waiting") throw badRequest("That has already been settled.");
	const body = await readBody(c, z.object({ outcomeId: z.string().nullable(), story: z.string().trim().max(1000).default("") }));
	const detail = JSON.parse(row.detail) as StoredDetail;
	const ownerId = row.user_id;
	const name = row.character_name ?? "Someone";
	if (body.outcomeId === null) {
		await undoApplied(c, cid(c), detail.applied);
		detail.story = body.story;
		await run(c.env.DB, "UPDATE downtime_log SET status = 'refused', detail = ?, settled_at = ? WHERE id = ?", JSON.stringify({ ...detail, applied: [] }), Date.now(), row.id);
		await logEvent(c, { campaignId: cid(c), kind: "downtime.refused", summary: `${name}: the DM turned down "${row.title}" and gave back what it cost.${body.story ? ` ${body.story}` : ""}`, audience: ownerId });
		return c.json({ ok: true });
	}
	const act = row.activity_id ? await first<{ def: string }>(c.env.DB, "SELECT def FROM activities WHERE id = ? AND campaign_id = ?", row.activity_id, cid(c)) : null;
	const outcome = act ? (JSON.parse(act.def) as Activity).outcomes.find((o) => o.id === body.outcomeId) : null;
	if (!outcome) throw badRequest("That outcome is no longer part of the activity.");
	const res = await applyEffects(c, { campaignId: cid(c), characterId: row.character_id, userId: ownerId, name }, outcome.effects, serverDice);
	detail.stories = outcome.text ? [outcome.text] : [];
	detail.story = body.story;
	detail.lines = res.lines;
	detail.applied.push(...res.applied);
	delete detail.choices;
	await run(c.env.DB, "UPDATE downtime_log SET status = 'done', detail = ?, settled_at = ? WHERE id = ?", JSON.stringify(detail), Date.now(), row.id);
	await logEvent(c, { campaignId: cid(c), kind: "downtime.ruled", summary: `${name}: ${row.title}. ${body.story || outcome.text || outcome.label}${res.lines.length ? ` (${res.lines.join(", ")})` : ""}`, audience: ownerId, data: { logId: row.id } });
	return c.json({ ok: true });
});

downtimeApi.post("/downtime/log/:lid/undo", async (c) => {
	requireDm(c);
	const row = await loadLog(c);
	if (row.status !== "done" && row.status !== "waiting") throw badRequest("That has already been undone.");
	const detail = JSON.parse(row.detail) as StoredDetail;
	await undoApplied(c, cid(c), detail.applied);
	await run(c.env.DB, "UPDATE downtime_log SET status = 'undone', detail = ?, settled_at = ? WHERE id = ?", JSON.stringify({ ...detail, applied: [] }), Date.now(), row.id);
	await logEvent(c, { campaignId: cid(c), kind: "downtime.undone", summary: `${row.character_name ?? "Someone"}: the DM undid "${row.title}". What it cost and what it gave have been put back.`, audience: row.user_id });
	return c.json({ ok: true });
});

// ---------- activities and recipes: the DM's editors ----------

const stock = z.array(z.object({ itemId: z.string().min(1).max(40), qty: z.number().int().min(1).max(99) })).max(8);
const activitySchema = z.object({
	kind: z.enum(["forage", "craft", "network", "research", "work", "other"]),
	summary: z.string().max(600),
	where: z.object({ terrains: z.array(z.enum(TERRAINS.map((t) => t.id) as [string, ...string[]])).max(TERRAINS.length), facilities: z.array(z.string().max(30)).max(8) }),
	cost: z.object({ days: z.number().int().min(0).max(365), gold: z.number().int().min(0).max(1_000_000), items: stock }),
	roll: z.discriminatedUnion("type", [
		z.object({ type: z.literal("none") }),
		z.object({ type: z.literal("check"), options: z.array(z.string().min(1).max(60)).max(12), dc: z.number().int().min(1).max(40) }),
		z.object({ type: z.literal("table") }),
	]),
	settle: z.enum(["auto", "dm"]),
	repeat: z.boolean(),
	gate: z.object({ factionId: z.string().min(1).max(40), rank: z.number().int().min(0).max(9) }).nullable().optional(),
	outcomes: z
		.array(
			z.object({
				id: z.string().min(1).max(20),
				band: z.enum(["bad", "fail", "success", "great"]).nullable(),
				weight: z.number().int().min(1).max(100).default(1),
				label: z.string().trim().max(60).default(""),
				text: z.string().max(1000).default(""),
				effects: effectsSchema,
			}),
		)
		.min(1)
		.max(8),
});
const activityBody = z.object({ name: z.string().trim().min(1).max(80), enabled: z.boolean().default(true), def: activitySchema });

function checkActivity(def: Activity): void {
	if (new Set(def.outcomes.map((o) => o.id)).size !== def.outcomes.length) throw badRequest("Two outcomes share an id.");
	if (def.roll.type === "check" && def.settle === "auto" && !def.outcomes.some((o) => o.band)) throw badRequest("Say which outcome is a success and which a failure.");
}

downtimeApi.post("/activities", async (c) => {
	requireDm(c);
	const body = await readBody(c, activityBody);
	checkActivity(body.def);
	const id = newId();
	const last = await first<{ n: number | null }>(c.env.DB, "SELECT MAX(ord) AS n FROM activities WHERE campaign_id = ?", cid(c));
	await run(c.env.DB, "INSERT INTO activities (id, campaign_id, name, ord, enabled, def, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", id, cid(c), body.name, (last?.n ?? 0) + 1, body.enabled ? 1 : 0, JSON.stringify(body.def), Date.now());
	return c.json({ id });
});

downtimeApi.patch("/activities/:aid", async (c) => {
	requireDm(c);
	const body = await readBody(c, activityBody);
	checkActivity(body.def);
	const changed = await run(c.env.DB, "UPDATE activities SET name = ?, enabled = ?, def = ? WHERE id = ? AND campaign_id = ?", body.name, body.enabled ? 1 : 0, JSON.stringify(body.def), c.req.param("aid") ?? "", cid(c));
	if (!changed) throw notFound("No such activity.");
	return c.json({ ok: true });
});

downtimeApi.delete("/activities/:aid", async (c) => {
	requireDm(c);
	await run(c.env.DB, "DELETE FROM activities WHERE id = ? AND campaign_id = ?", c.req.param("aid") ?? "", cid(c));
	return c.json({ ok: true });
});

const recipeBody = z.object({
	name: z.string().trim().min(1).max(80),
	known: z.boolean().default(true),
	def: z.object({
		itemId: z.string().min(1).max(40),
		qty: z.number().int().min(1).max(99),
		ingredients: stock,
		tool: z.string().max(60),
		facility: z.string().max(30),
		days: z.number().int().min(1).max(365),
		gold: z.number().int().min(0).max(1_000_000),
		note: z.string().max(600),
	}),
});

async function checkRecipe(c: Ctx, def: Recipe): Promise<void> {
	if (!(await first(c.env.DB, "SELECT 1 AS n FROM items WHERE id = ? AND campaign_id = ?", def.itemId, cid(c)))) throw badRequest("Choose what the recipe makes.");
}

downtimeApi.post("/recipes", async (c) => {
	requireDm(c);
	const body = await readBody(c, recipeBody);
	await checkRecipe(c, body.def);
	const id = newId();
	await run(c.env.DB, "INSERT INTO recipes (id, campaign_id, name, known, def, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, cid(c), body.name, body.known ? 1 : 0, JSON.stringify(body.def), Date.now());
	return c.json({ id });
});

downtimeApi.patch("/recipes/:rid", async (c) => {
	requireDm(c);
	const body = await readBody(c, recipeBody);
	await checkRecipe(c, body.def);
	const changed = await run(c.env.DB, "UPDATE recipes SET name = ?, known = ?, def = ? WHERE id = ? AND campaign_id = ?", body.name, body.known ? 1 : 0, JSON.stringify(body.def), c.req.param("rid") ?? "", cid(c));
	if (!changed) throw notFound("No such recipe.");
	return c.json({ ok: true });
});

downtimeApi.delete("/recipes/:rid", async (c) => {
	requireDm(c);
	await run(c.env.DB, "DELETE FROM recipes WHERE id = ? AND campaign_id = ?", c.req.param("rid") ?? "", cid(c));
	return c.json({ ok: true });
});

// ---------- crafting over several days ----------

/** Why this character cannot work on this recipe here, or null. The DM is never stopped. */
function whyNotCraft(c: Ctx, def: Recipe, sheet: Sheet, at: Where, name: string): string | null {
	if (c.get("viewer").isDm) return null;
	if (def.tool && sheet.tools[def.tool] === undefined) return `${name} does not have the tool this needs on their sheet.`;
	return whyNotHere({ terrains: [], facilities: def.facility ? [def.facility] : [] }, at);
}

downtimeApi.post("/projects", async (c) => {
	const body = await readBody(c, z.object({ characterId: z.string(), recipeId: z.string() }));
	const ch = await loadCharacter(c, body.characterId);
	if (!mayPlay(c, ch)) throw forbidden("Only its player or the DM can start work for a character.");
	const recipe = await first<RecipeRow>(c.env.DB, "SELECT id, name, known, def FROM recipes WHERE id = ? AND campaign_id = ?", body.recipeId, cid(c));
	if (!recipe || (!recipe.known && !c.get("viewer").isDm)) throw notFound("No such recipe.");
	const def = JSON.parse(recipe.def) as Recipe;
	const why = whyNotCraft(c, def, reviveSheet(ch.sheet), await partyWhere(c), ch.name);
	if (why) throw badRequest(why);
	const applied = await pay(c, ch, { days: 0, gold: def.gold, items: def.ingredients }, await itemNames(c));
	const id = newId();
	const now = Date.now();
	await run(c.env.DB, "INSERT INTO projects (id, campaign_id, recipe_id, character_id, name, days_done, days_needed, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?)", id, cid(c), recipe.id, ch.id, recipe.name, def.days, now, now);
	applied.push({ type: "project", projectId: id, days: 0, started: true, finished: false });
	await writeLedger(c, { character: ch, title: `Began making: ${recipe.name}`, detail: { lines: [`It will take ${def.days} day${def.days === 1 ? "" : "s"} of work.`], applied } });
	await logEvent(c, { campaignId: cid(c), kind: "project.started", summary: `${ch.name} began making ${recipe.name}.`, audience: "party", data: { projectId: id } });
	return c.json({ id });
});

downtimeApi.post("/projects/:pid/work", async (c) => {
	const body = await readBody(c, z.object({ characterId: z.string(), days: z.number().int().min(1).max(365) }));
	const ch = await loadCharacter(c, body.characterId);
	if (!mayPlay(c, ch)) throw forbidden("Only its player or the DM can spend a character's days.");
	const p = await first<{ id: string; name: string; recipe_id: string; character_id: string; days_done: number; days_needed: number; status: string }>(c.env.DB, "SELECT * FROM projects WHERE id = ? AND campaign_id = ?", c.req.param("pid") ?? "", cid(c));
	if (!p || p.status !== "active") throw notFound("That is not being worked on.");
	const recipe = await first<RecipeRow>(c.env.DB, "SELECT id, name, known, def FROM recipes WHERE id = ? AND campaign_id = ?", p.recipe_id, cid(c));
	if (!recipe) throw badRequest("The recipe for this no longer exists. Ask your DM.");
	const def = JSON.parse(recipe.def) as Recipe;
	const why = whyNotCraft(c, def, reviveSheet(ch.sheet), await partyWhere(c), ch.name);
	if (why) throw badRequest(why);
	const days = Math.min(body.days, p.days_needed - p.days_done);
	if (days > ch.days) throw badRequest(`${ch.name} has ${ch.days} downtime day${ch.days === 1 ? "" : "s"} to spend.`);
	const done = p.days_done + days;
	const finished = done >= p.days_needed;
	const applied: Applied[] = [{ type: "days", characterId: ch.id, delta: await changeDays(c, cid(c), ch.id, -days) }];
	await run(c.env.DB, "UPDATE projects SET days_done = ?, status = ?, updated_at = ? WHERE id = ?", done, finished ? "done" : "active", Date.now(), p.id);
	applied.push({ type: "project", projectId: p.id, days, started: false, finished });
	const lines = [`${days} day${days === 1 ? "" : "s"} of work (${done} of ${p.days_needed})`];
	if (finished) {
		// The finished thing goes to whoever began the work.
		const maker = (await first<CharacterRow>(c.env.DB, "SELECT * FROM characters WHERE id = ? AND campaign_id = ?", p.character_id, cid(c))) ?? ch;
		const res = await applyEffects(c, { campaignId: cid(c), characterId: maker.id, userId: maker.owner_id, name: maker.name }, [{ type: "item", itemId: def.itemId, qty: String(def.qty) }], serverDice);
		applied.push(...res.applied);
		lines.push(`Finished: ${res.lines.join(", ") || recipe.name}`);
		await logEvent(c, { campaignId: cid(c), kind: "project.finished", summary: `${p.name} is finished (${maker.name}).`, audience: "party", data: { projectId: p.id } });
	}
	await writeLedger(c, { character: ch, title: `Worked on: ${p.name}`, detail: { lines, applied } });
	return c.json({ done, finished });
});

downtimeApi.delete("/projects/:pid", async (c) => {
	const p = await first<{ id: string; name: string; character_id: string }>(c.env.DB, "SELECT id, name, character_id FROM projects WHERE id = ? AND campaign_id = ? AND status = 'active'", c.req.param("pid") ?? "", cid(c));
	if (!p) throw notFound("That is not being worked on.");
	const ch = await first<CharacterRow>(c.env.DB, "SELECT * FROM characters WHERE id = ? AND campaign_id = ?", p.character_id, cid(c));
	if (!c.get("viewer").isDm && !(ch && mayPlay(c, ch))) throw forbidden("Only whoever began it, or the DM, can abandon it.");
	await run(c.env.DB, "UPDATE projects SET status = 'dropped', updated_at = ? WHERE id = ?", Date.now(), p.id);
	await logEvent(c, { campaignId: cid(c), kind: "project.dropped", summary: `Work on ${p.name} was abandoned.`, audience: "party" });
	return c.json({ ok: true });
});

// ---------- the starter set ----------

downtimeApi.post("/downtime/starter", async (c) => {
	requireDm(c);
	const db = c.env.DB;
	const now = Date.now();
	const have = new Map((await all<{ id: string; name: string }>(db, "SELECT id, name FROM items WHERE campaign_id = ?", cid(c))).map((i) => [i.name.toLowerCase(), i.id]));
	const ids = new Map<string, string>();
	const statements: D1PreparedStatement[] = [];
	let items = 0;
	for (const i of STARTER_ITEMS) {
		let id = have.get(i.name.toLowerCase());
		if (!id) {
			id = newId();
			items++;
			statements.push(db.prepare("INSERT INTO items (id, campaign_id, name, kind, description, value, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(id, cid(c), i.name, i.kind, i.description, i.value, now));
		}
		ids.set(i.key, id);
	}
	// Every item key inside a definition is swapped for the campaign's own id for that item.
	const swap = <T>(def: T): T => JSON.parse(JSON.stringify(def), (k, value) => (k === "itemId" && typeof value === "string" ? (ids.get(value) ?? value) : value)) as T;
	const haveActs = new Set((await all<{ name: string }>(db, "SELECT name FROM activities WHERE campaign_id = ?", cid(c))).map((a) => a.name.toLowerCase()));
	const haveRecipes = new Set((await all<{ name: string }>(db, "SELECT name FROM recipes WHERE campaign_id = ?", cid(c))).map((a) => a.name.toLowerCase()));
	let activities = 0;
	let recipes = 0;
	STARTER_ACTIVITIES.forEach((a, i) => {
		if (haveActs.has(a.name.toLowerCase())) return;
		activities++;
		statements.push(db.prepare("INSERT INTO activities (id, campaign_id, name, ord, enabled, def, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)").bind(newId(), cid(c), a.name, haveActs.size + i + 1, JSON.stringify(swap(a.def)), now + i));
	});
	for (const r of STARTER_RECIPES) {
		if (haveRecipes.has(r.name.toLowerCase())) continue;
		recipes++;
		statements.push(db.prepare("INSERT INTO recipes (id, campaign_id, name, known, def, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(newId(), cid(c), r.name, r.known ? 1 : 0, JSON.stringify(swap(r.def)), now));
	}
	if (statements.length) await db.batch(statements);
	await logEvent(c, { campaignId: cid(c), kind: "downtime.starter", summary: `Brought in the starter downtime set: ${items} items, ${activities} activities and ${recipes} recipes.` });
	return c.json({ items, activities, recipes });
});

// ---------- everything waiting on the DM ----------

downtimeApi.get("/inbox", async (c) => {
	requireDm(c);
	const db = c.env.DB;
	const owner = "(SELECT display_name FROM members m WHERE m.campaign_id = x.campaign_id AND m.user_id = x.owner_id) AS owner_name";
	const [clocks, sheets, rulings, bastions] = await Promise.all([
		filledClocks(c),
		all<{ id: string; name: string; class: string; level: number; sheet: string; pending: string; owner_name: string | null }>(db, `SELECT x.id, x.name, x.class, x.level, x.sheet, x.pending, ${owner} FROM characters x WHERE x.campaign_id = ? AND x.pending IS NOT NULL ORDER BY x.updated_at`, cid(c)),
		all<LogRow>(db, `${LOG} WHERE l.campaign_id = ? AND l.status = 'waiting' ORDER BY l.created_at`, cid(c)),
		all<{ id: string; name: string; owner_name: string | null }>(db, `SELECT x.id, x.name, ${owner} FROM bastions x WHERE x.campaign_id = ? AND x.status = 'proposed' ORDER BY x.updated_at`, cid(c)),
	]);
	const out: InboxView = {
		sheets: sheets.map((s) => ({ characterId: s.id, name: s.name, ownerName: s.owner_name ?? "Someone who has left", class: s.class, level: s.level, sheet: reviveSheet(s.sheet), pending: JSON.parse(s.pending) as PendingSheet })),
		rulings: rulings.map(logView),
		bastions: bastions.map((b) => ({ id: b.id, name: b.name, ownerName: b.owner_name ?? "Someone who has left" })),
		clocks,
		count: sheets.length + rulings.length + bastions.length + clocks.length,
	};
	return c.json(out);
});
