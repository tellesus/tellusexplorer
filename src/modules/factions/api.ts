// Factions, where each character stands with them, the people the party knows, and
// heat. A player is sent only the factions and people the party has heard of, and only
// their own characters' standing. Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { newId } from "../../shared/ids.ts";
import { type App, type Ctx, badRequest, cid, notFound, readBody, requireDm } from "../../worker/app.ts";
import { all, first, run } from "../../worker/db.ts";
import { changeHeat, changeRep } from "../../worker/effects.ts";
import { logEvent } from "../../worker/events.ts";
import { linkerFor } from "../lore/links.ts";
import { tell } from "../../worker/live.ts";
import type { Effect } from "../../shared/effects.ts";
import { STARTER_CONTACTS, STARTER_FACTIONS, STARTER_JOBS } from "./starter.ts";
import { type ContactView, DEFAULT_RANKS, type FactionView, type FactionsView, HEAT_MAX, type Rank, heatName, rankIndex, rankName, reviveRanks } from "./rules.ts";

export const factionsApi = new Hono<App>();

// The DM's other open pages hear of every change made here. Players hear only through the events written for them.
// (Named paths, not "*": every module shares one address space, so "*" here would catch them all.)
for (const path of ["/factions", "/factions/*", "/contacts", "/contacts/*", "/heat"]) {
	factionsApi.use(path, async (c, next) => {
		await next();
		if (c.req.method !== "GET" && c.res.ok) tell(c, cid(c), "dm", "faction.changed");
	});
}

interface FactionRow {
	id: string;
	name: string;
	kind: string;
	summary: string;
	dm_notes: string;
	ranks: string;
	known: number;
}
interface ContactRow {
	id: string;
	faction_id: string | null;
	name: string;
	role: string;
	note: string;
	dm_notes: string;
	known: number;
}

const FACTION = "SELECT id, name, kind, summary, dm_notes, ranks, known FROM factions";
const CONTACT = "SELECT id, faction_id, name, role, note, dm_notes, known FROM contacts";

function contactView(c: Ctx, r: ContactRow): ContactView {
	const out: ContactView = { id: r.id, factionId: r.faction_id, name: r.name, role: r.role, note: r.note, known: !!r.known };
	if (c.get("viewer").isDm) out.dmNotes = r.dm_notes;
	return out;
}

/** Every faction of the campaign, by id: its name, ranks and whether the party knows it. Downtime uses this for what an activity asks. */
export async function factionIndex(c: Ctx): Promise<Map<string, { name: string; ranks: Rank[]; known: boolean }>> {
	const rows = await all<FactionRow>(c.env.DB, `${FACTION} WHERE campaign_id = ?`, cid(c));
	return new Map(rows.map((r) => [r.id, { name: r.name, ranks: reviveRanks(r.ranks), known: !!r.known }]));
}
export const repOf = async (c: Ctx, factionId: string, characterId: string): Promise<number> =>
	(await first<{ rep: number }>(c.env.DB, "SELECT rep FROM standing WHERE faction_id = ? AND character_id = ?", factionId, characterId))?.rep ?? 0;

factionsApi.get("/factions", async (c) => {
	const v = c.get("viewer");
	const db = c.env.DB;
	const [factions, contacts, characters, standing] = await Promise.all([
		all<FactionRow>(db, `${FACTION} WHERE campaign_id = ? ORDER BY ord, created_at`, cid(c)),
		all<ContactRow>(db, `${CONTACT} WHERE campaign_id = ? ORDER BY name COLLATE NOCASE`, cid(c)),
		all<{ id: string; name: string; owner_id: string; heat: number }>(db, "SELECT id, name, owner_id, heat FROM characters WHERE campaign_id = ? ORDER BY created_at", cid(c)),
		all<{ faction_id: string; character_id: string; rep: number }>(db, "SELECT s.faction_id, s.character_id, s.rep FROM standing s JOIN factions f ON f.id = s.faction_id WHERE f.campaign_id = ?", cid(c)),
	]);
	// A player's own characters only: where someone else stands with the thieves is theirs to tell.
	const mine = characters.filter((ch) => v.isDm || ch.owner_id === v.userId);
	const shownContacts = contacts.filter((p) => v.isDm || p.known);
	const shown = factions.filter((f) => v.isDm || f.known);
	// A summary may link to the library: a link to something the reader has not found is sent as "???".
	const link = await linkerFor(c, shown.map((f) => f.summary));
	const out: FactionsView = {
		factions: shown.map((f): FactionView => {
			const ranks = reviveRanks(f.ranks);
			const fv: FactionView = {
				id: f.id,
				name: f.name,
				kind: f.kind,
				summary: link(f.summary),
				ranks,
				known: !!f.known,
				standing: mine.map((ch) => {
					const rep = standing.find((s) => s.faction_id === f.id && s.character_id === ch.id)?.rep ?? 0;
					return { characterId: ch.id, characterName: ch.name, rep, rank: rankName(ranks, rep), next: ranks[rankIndex(ranks, rep) + 1] ?? null };
				}),
				contacts: shownContacts.filter((p) => p.faction_id === f.id).map((p) => contactView(c, p)),
			};
			if (v.isDm) {
				fv.dmNotes = f.dm_notes;
				fv.rawSummary = f.summary;
			}
			return fv;
		}),
		// Someone known whose faction is not: they are listed on their own, with no word of where they belong.
		loose: shownContacts.filter((p) => !p.faction_id || !shown.some((f) => f.id === p.faction_id)).map((p) => ({ ...contactView(c, p), factionId: v.isDm ? p.faction_id : null })),
		heat: mine.map((ch) => ({ characterId: ch.id, characterName: ch.name, heat: ch.heat, band: heatName(ch.heat) })),
	};
	return c.json(out);
});

// ---------- the DM's editors ----------

const rank = z.object({ name: z.string().trim().min(1).max(40), at: z.number().int().min(-100).max(1000) });
const factionFields = z.object({
	name: z.string().trim().min(1).max(80),
	kind: z.string().trim().max(30).default("Guild"),
	summary: z.string().max(2000).default(""),
	dmNotes: z.string().max(4000).default(""),
	ranks: z.array(rank).max(10).optional(),
	known: z.boolean().default(false),
});
const sorted = (ranks: Rank[]): string => JSON.stringify([...ranks].sort((a, b) => a.at - b.at));

factionsApi.post("/factions", async (c) => {
	requireDm(c);
	const b = await readBody(c, factionFields);
	const id = newId();
	const last = await first<{ n: number | null }>(c.env.DB, "SELECT MAX(ord) AS n FROM factions WHERE campaign_id = ?", cid(c));
	await run(c.env.DB, "INSERT INTO factions (id, campaign_id, name, kind, summary, dm_notes, ranks, known, ord, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, cid(c), b.name, b.kind || "Guild", b.summary, b.dmNotes, sorted(b.ranks ?? DEFAULT_RANKS), b.known ? 1 : 0, (last?.n ?? 0) + 1, Date.now());
	if (b.known) await logEvent(c, { campaignId: cid(c), kind: "faction.known", summary: `The party has heard of ${b.name}.`, audience: "party", data: { factionId: id } });
	return c.json({ id });
});

factionsApi.patch("/factions/:fid", async (c) => {
	requireDm(c);
	const b = await readBody(c, factionFields);
	const row = await first<FactionRow>(c.env.DB, `${FACTION} WHERE id = ? AND campaign_id = ?`, c.req.param("fid") ?? "", cid(c));
	if (!row) throw notFound("No such faction.");
	await run(c.env.DB, "UPDATE factions SET name = ?, kind = ?, summary = ?, dm_notes = ?, ranks = ?, known = ? WHERE id = ?", b.name, b.kind || "Guild", b.summary, b.dmNotes, b.ranks ? sorted(b.ranks) : row.ranks, b.known ? 1 : 0, row.id);
	if (b.known && !row.known) await logEvent(c, { campaignId: cid(c), kind: "faction.known", summary: `The party has heard of ${b.name}.`, audience: "party", data: { factionId: row.id } });
	return c.json({ ok: true });
});

factionsApi.delete("/factions/:fid", async (c) => {
	requireDm(c);
	const id = c.req.param("fid") ?? "";
	await c.env.DB.batch([
		c.env.DB.prepare("DELETE FROM factions WHERE id = ? AND campaign_id = ?").bind(id, cid(c)),
		c.env.DB.prepare("UPDATE contacts SET faction_id = NULL WHERE faction_id = ? AND campaign_id = ?").bind(id, cid(c)),
	]);
	return c.json({ ok: true });
});

// Set where a character stands, outright.
factionsApi.post("/factions/:fid/standing", async (c) => {
	requireDm(c);
	const b = await readBody(c, z.object({ characterId: z.string(), rep: z.number().int().min(-100).max(1000) }));
	const f = await first<FactionRow>(c.env.DB, `${FACTION} WHERE id = ? AND campaign_id = ?`, c.req.param("fid") ?? "", cid(c));
	if (!f) throw notFound("No such faction.");
	const ch = await first<{ id: string; name: string; owner_id: string }>(c.env.DB, "SELECT id, name, owner_id FROM characters WHERE id = ? AND campaign_id = ?", b.characterId, cid(c));
	if (!ch) throw badRequest("No such character.");
	const have = await repOf(c, f.id, ch.id);
	const delta = await changeRep(c, f.id, ch.id, b.rep - have);
	if (delta && f.known) {
		const ranks = reviveRanks(f.ranks);
		await logEvent(c, { campaignId: cid(c), kind: "faction.standing", summary: `${ch.name}'s standing with ${f.name} is now ${b.rep} (${rankName(ranks, b.rep)}).`, audience: ch.owner_id, data: { factionId: f.id, characterId: ch.id } });
	}
	return c.json({ rep: have + delta });
});

factionsApi.post("/heat", async (c) => {
	requireDm(c);
	const b = await readBody(c, z.object({ characterId: z.string(), heat: z.number().int().min(0).max(HEAT_MAX) }));
	const ch = await first<{ id: string; heat: number }>(c.env.DB, "SELECT id, heat FROM characters WHERE id = ? AND campaign_id = ?", b.characterId, cid(c));
	if (!ch) throw badRequest("No such character.");
	await changeHeat(c, cid(c), ch.id, b.heat - ch.heat);
	return c.json({ heat: b.heat });
});

const contactFields = z.object({
	name: z.string().trim().min(1).max(80),
	role: z.string().trim().max(120).default(""),
	note: z.string().max(2000).default(""),
	dmNotes: z.string().max(4000).default(""),
	factionId: z.string().max(40).nullable().default(null),
	known: z.boolean().default(false),
});
async function checkFaction(c: Ctx, id: string | null): Promise<void> {
	if (id && !(await first(c.env.DB, "SELECT 1 AS n FROM factions WHERE id = ? AND campaign_id = ?", id, cid(c)))) throw badRequest("No such faction.");
}

factionsApi.post("/contacts", async (c) => {
	requireDm(c);
	const b = await readBody(c, contactFields);
	await checkFaction(c, b.factionId);
	const id = newId();
	await run(c.env.DB, "INSERT INTO contacts (id, campaign_id, faction_id, name, role, note, dm_notes, known, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, cid(c), b.factionId, b.name, b.role, b.note, b.dmNotes, b.known ? 1 : 0, Date.now());
	if (b.known) await logEvent(c, { campaignId: cid(c), kind: "contact.known", summary: `A new contact: ${b.name}${b.role ? ` (${b.role})` : ""}.`, audience: "party", data: { contactId: id } });
	return c.json({ id });
});

factionsApi.patch("/contacts/:pid", async (c) => {
	requireDm(c);
	const b = await readBody(c, contactFields);
	await checkFaction(c, b.factionId);
	const row = await first<ContactRow>(c.env.DB, `${CONTACT} WHERE id = ? AND campaign_id = ?`, c.req.param("pid") ?? "", cid(c));
	if (!row) throw notFound("No such contact.");
	await run(c.env.DB, "UPDATE contacts SET faction_id = ?, name = ?, role = ?, note = ?, dm_notes = ?, known = ? WHERE id = ?", b.factionId, b.name, b.role, b.note, b.dmNotes, b.known ? 1 : 0, row.id);
	if (b.known && !row.known) await logEvent(c, { campaignId: cid(c), kind: "contact.known", summary: `A new contact: ${b.name}${b.role ? ` (${b.role})` : ""}.`, audience: "party", data: { contactId: row.id } });
	return c.json({ ok: true });
});

factionsApi.delete("/contacts/:pid", async (c) => {
	requireDm(c);
	await run(c.env.DB, "DELETE FROM contacts WHERE id = ? AND campaign_id = ?", c.req.param("pid") ?? "", cid(c));
	return c.json({ ok: true });
});

// ---------- an example to start from ----------

// Two factions, two people and the work they offer. What is already there under the same name is left alone.
factionsApi.post("/factions/starter", async (c) => {
	requireDm(c);
	const db = c.env.DB;
	const now = Date.now();
	const haveF = new Map((await all<{ id: string; name: string }>(db, "SELECT id, name FROM factions WHERE campaign_id = ?", cid(c))).map((r) => [r.name.toLowerCase(), r.id]));
	const haveP = new Map((await all<{ id: string; name: string }>(db, "SELECT id, name FROM contacts WHERE campaign_id = ?", cid(c))).map((r) => [r.name.toLowerCase(), r.id]));
	const haveA = new Set((await all<{ name: string }>(db, "SELECT name FROM activities WHERE campaign_id = ?", cid(c))).map((r) => r.name.toLowerCase()));
	const ids = new Map<string, string>();
	const statements: D1PreparedStatement[] = [];
	let factions = 0;
	let people = 0;
	let jobs = 0;
	for (const [i, f] of STARTER_FACTIONS.entries()) {
		let id = haveF.get(f.name.toLowerCase());
		if (!id) {
			id = newId();
			factions++;
			statements.push(db.prepare("INSERT INTO factions (id, campaign_id, name, kind, summary, dm_notes, ranks, known, ord, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)").bind(id, cid(c), f.name, f.kind, f.summary, f.dmNotes, sorted(f.ranks), f.known ? 1 : 0, 100 + i, now));
		}
		ids.set(f.key, id);
	}
	for (const p of STARTER_CONTACTS) {
		let id = haveP.get(p.name.toLowerCase());
		if (!id) {
			id = newId();
			people++;
			statements.push(db.prepare("INSERT INTO contacts (id, campaign_id, faction_id, name, role, note, dm_notes, known, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)").bind(id, cid(c), ids.get(p.faction) ?? null, p.name, p.role, p.note, p.dmNotes, now));
		}
		ids.set(p.key, id);
	}
	const real = (key: string): string => ids.get(key) ?? key;
	const last = (await first<{ n: number | null }>(db, "SELECT MAX(ord) AS n FROM activities WHERE campaign_id = ?", cid(c)))?.n ?? 0;
	for (const [i, job] of STARTER_JOBS.entries()) {
		if (haveA.has(job.name.toLowerCase())) continue;
		const def = {
			...job.def,
			gate: job.def.gate ? { ...job.def.gate, factionId: real(job.def.gate.factionId) } : null,
			outcomes: job.def.outcomes.map((o) => ({ ...o, effects: o.effects.map((e): Effect => (e.type === "rep" ? { ...e, factionId: real(e.factionId) } : e.type === "contact" ? { ...e, contactId: real(e.contactId) } : e)) })),
		};
		jobs++;
		statements.push(db.prepare("INSERT INTO activities (id, campaign_id, name, ord, enabled, def, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)").bind(newId(), cid(c), job.name, last + 1 + i, JSON.stringify(def), now));
	}
	if (statements.length) await db.batch(statements);
	await logEvent(c, { campaignId: cid(c), kind: "factions.starter", summary: `Brought in the example factions: ${factions} factions, ${people} people and ${jobs} kinds of work.` });
	return c.json({ factions, people, jobs });
});
