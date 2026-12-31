// The lore library and the journal. Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { PACKS, type Pack } from "../../content/packs.ts";
import { newId } from "../../shared/ids.ts";
import { type JournalView, LORE_CATEGORIES } from "../../shared/types.ts";
import { type App, type Ctx, badRequest, cid, forbidden, notFound, readBody, requireDm, requireWriter } from "../../worker/app.ts";
import { all, batch, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { linkerFor } from "./links.ts";
import { tell } from "../../worker/live.ts";
import { type EntryRow, type LoreData, PARTY, type RevealRow, type StageRow, audienceIncludes, dmLoreView, playerLoreView, rawBodies } from "./rules.ts";

export const loreApi = new Hono<App>();

async function loadLore(c: Ctx): Promise<LoreData> {
	const db = c.env.DB;
	const [entries, stages, reveals] = await Promise.all([
		all<EntryRow>(db, "SELECT id, title, category, tags, is_rumour, rumour_state, art_file_id, dm_notes, updated_at FROM lore_entries WHERE campaign_id = ? ORDER BY title COLLATE NOCASE", cid(c)),
		all<StageRow>(db, "SELECT s.id, s.entry_id, s.ord, s.label, s.body, s.research_dc FROM lore_stages s JOIN lore_entries e ON e.id = s.entry_id WHERE e.campaign_id = ?", cid(c)),
		all<RevealRow>(db, "SELECT r.stage_id, r.audience, r.revealed_at FROM lore_reveals r JOIN lore_stages s ON s.id = r.stage_id JOIN lore_entries e ON e.id = s.entry_id WHERE e.campaign_id = ?", cid(c)),
	]);
	return { entries, stages, reveals };
}

loreApi.get("/lore", async (c) => {
	const v = c.get("viewer");
	const data = await loadLore(c);
	if (v.isDm) return c.json({ entries: dmLoreView(data), raw: rawBodies(data) });
	const seen = v.userId ? await first<{ lore_seen_at: number }>(c.env.DB, "SELECT lore_seen_at FROM members WHERE campaign_id = ? AND user_id = ?", cid(c), v.userId) : null;
	return c.json({ entries: playerLoreView(data, v.userId, seen?.lore_seen_at ?? 0) });
});

// "I have read what is new."
loreApi.post("/lore/seen", async (c) => {
	const v = c.get("viewer");
	await run(c.env.DB, "UPDATE members SET lore_seen_at = ? WHERE campaign_id = ? AND user_id = ?", Date.now(), cid(c), v.realUserId);
	return c.json({ ok: true });
});

const stageInput = z.object({ id: z.string().optional(), label: z.string().trim().max(60).default(""), body: z.string().max(40_000).default(""), researchDc: z.number().int().min(1).max(40).nullable().default(null) });
const entryInput = z.object({
	title: z.string().trim().min(1).max(120),
	category: z.enum(LORE_CATEGORIES).default("Other"),
	tags: z.array(z.string().trim().min(1).max(30)).max(20).default([]),
	isRumour: z.boolean().default(false),
	rumourState: z.enum(["unconfirmed", "confirmed", "debunked"]).default("unconfirmed"),
	artFileId: z.string().nullable().default(null),
	dmNotes: z.string().max(20_000).default(""),
	stages: z.array(stageInput).min(1).max(12),
});

loreApi.post("/lore", async (c) => {
	requireDm(c);
	const body = await readBody(c, entryInput);
	const id = newId();
	const now = Date.now();
	const db = c.env.DB;
	await db.batch([
		db
			.prepare("INSERT INTO lore_entries (id, campaign_id, title, category, tags, is_rumour, rumour_state, art_file_id, dm_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
			.bind(id, cid(c), body.title, body.category, body.tags.join(", "), body.isRumour ? 1 : 0, body.rumourState, body.artFileId, body.dmNotes, now, now),
		...body.stages.map((s, i) => db.prepare("INSERT INTO lore_stages (id, entry_id, ord, label, body, research_dc) VALUES (?, ?, ?, ?, ?, ?)").bind(newId(), id, i, s.label, s.body, s.researchDc)),
	]);
	await logEvent(c, { campaignId: cid(c), kind: "lore.created", summary: `Lore written: ${body.title}.`, data: { entryId: id } });
	return c.json({ id });
});

async function loadEntry(c: Ctx): Promise<{ id: string; title: string }> {
	const e = await first<{ id: string; title: string }>(c.env.DB, "SELECT id, title FROM lore_entries WHERE id = ? AND campaign_id = ?", c.req.param("eid") ?? "", cid(c));
	if (!e) throw notFound("No such entry.");
	return e;
}

loreApi.patch("/lore/:eid", async (c) => {
	requireDm(c);
	const entry = await loadEntry(c);
	const body = await readBody(c, entryInput);
	const db = c.env.DB;
	const existing = new Set((await all<{ id: string }>(db, "SELECT id FROM lore_stages WHERE entry_id = ?", entry.id)).map((s) => s.id));
	const kept = new Set<string>();
	const statements = [
		db
			.prepare("UPDATE lore_entries SET title = ?, category = ?, tags = ?, is_rumour = ?, rumour_state = ?, art_file_id = ?, dm_notes = ?, updated_at = ? WHERE id = ?")
			.bind(body.title, body.category, body.tags.join(", "), body.isRumour ? 1 : 0, body.rumourState, body.artFileId, body.dmNotes, Date.now(), entry.id),
	];
	body.stages.forEach((s, i) => {
		if (s.id && existing.has(s.id)) {
			kept.add(s.id);
			statements.push(db.prepare("UPDATE lore_stages SET ord = ?, label = ?, body = ?, research_dc = ? WHERE id = ?").bind(i, s.label, s.body, s.researchDc, s.id));
		} else {
			statements.push(db.prepare("INSERT INTO lore_stages (id, entry_id, ord, label, body, research_dc) VALUES (?, ?, ?, ?, ?, ?)").bind(newId(), entry.id, i, s.label, s.body, s.researchDc));
		}
	});
	// A stage taken out of the entry takes its reveals with it.
	for (const old of existing) {
		if (kept.has(old)) continue;
		statements.push(db.prepare("DELETE FROM lore_reveals WHERE stage_id = ?").bind(old));
		statements.push(db.prepare("DELETE FROM lore_stages WHERE id = ?").bind(old));
	}
	await batch(db, statements);
	return c.json({ ok: true });
});

loreApi.delete("/lore/:eid", async (c) => {
	requireDm(c);
	const entry = await loadEntry(c);
	await c.env.DB.batch([
		c.env.DB.prepare("DELETE FROM lore_reveals WHERE stage_id IN (SELECT id FROM lore_stages WHERE entry_id = ?)").bind(entry.id),
		c.env.DB.prepare("DELETE FROM lore_stages WHERE entry_id = ?").bind(entry.id),
		c.env.DB.prepare("DELETE FROM lore_entries WHERE id = ?").bind(entry.id),
	]);
	await logEvent(c, { campaignId: cid(c), kind: "lore.deleted", summary: `Lore deleted: ${entry.title}.` });
	return c.json({ ok: true });
});

const stageOf = (c: Ctx, entryId: string, stageId: string): Promise<{ id: string; label: string } | null> =>
	first<{ id: string; label: string }>(c.env.DB, "SELECT id, label FROM lore_stages WHERE id = ? AND entry_id = ?", stageId, entryId);

// Reveal a stage to the party or to one person, or take a reveal back.
loreApi.post("/lore/:eid/reveal", async (c) => {
	const v = requireDm(c);
	const entry = await loadEntry(c);
	const body = await readBody(c, z.object({ stageId: z.string(), audience: z.string().min(1).max(40), on: z.boolean().default(true) }));
	if (!(await stageOf(c, entry.id, body.stageId))) throw notFound("No such stage.");
	let who = "the party";
	if (body.audience !== PARTY) {
		const m = await first<{ display_name: string }>(c.env.DB, "SELECT display_name FROM members WHERE campaign_id = ? AND user_id = ?", cid(c), body.audience);
		if (!m) throw badRequest("That person is not in this campaign.");
		who = m.display_name;
	}
	if (!body.on) {
		await run(c.env.DB, "DELETE FROM lore_reveals WHERE stage_id = ? AND audience = ?", body.stageId, body.audience);
		await logEvent(c, { campaignId: cid(c), kind: "lore.hidden", summary: `Lore taken back from ${who}: ${entry.title}.`, data: { entryId: entry.id, stageId: body.stageId } });
		return c.json({ ok: true });
	}
	const changed = await run(c.env.DB, "INSERT OR IGNORE INTO lore_reveals (stage_id, audience, revealed_by, revealed_at) VALUES (?, ?, ?, ?)", body.stageId, body.audience, v.realUserId, Date.now());
	if (changed) {
		await logEvent(c, {
			campaignId: cid(c),
			kind: "lore.revealed",
			audience: body.audience,
			summary: body.audience === PARTY ? `New in the library: ${entry.title}.` : `You alone learned something: ${entry.title}.`,
			data: { entryId: entry.id, stageId: body.stageId },
		});
	}
	return c.json({ ok: true });
});

// A player who holds a secret may tell the party.
loreApi.post("/lore/:eid/share", async (c) => {
	const v = requireWriter(c);
	const entry = await loadEntry(c);
	const { stageId } = await readBody(c, z.object({ stageId: z.string() }));
	const mine = await first<{ stage_id: string }>(
		c.env.DB,
		"SELECT r.stage_id FROM lore_reveals r JOIN lore_stages s ON s.id = r.stage_id WHERE r.stage_id = ? AND s.entry_id = ? AND r.audience = ?",
		stageId,
		entry.id,
		v.realUserId,
	);
	if (!mine) throw notFound("You do not hold that secret.");
	const changed = await run(c.env.DB, "INSERT OR IGNORE INTO lore_reveals (stage_id, audience, revealed_by, revealed_at) VALUES (?, 'party', ?, ?)", stageId, v.realUserId, Date.now());
	if (changed) await logEvent(c, { campaignId: cid(c), kind: "lore.shared", audience: "party", summary: `${v.name} told the party what they know: ${entry.title}.`, data: { entryId: entry.id, stageId } });
	return c.json({ ok: true });
});

// Bring in a ready-made set of entries (all unrevealed), skipping titles already present.
/**
 * Adds a pack's entries to the campaign's library, skipping any title it already has.
 * Entries arrive unrevealed unless the pack is something the players have already been handed.
 */
export async function importPack(c: Ctx, source: Pack, opts: { revealToParty?: boolean } = {}): Promise<{ added: number; ids: Map<string, string> }> {
	const db = c.env.DB;
	const have = new Set((await all<{ title: string }>(db, "SELECT title FROM lore_entries WHERE campaign_id = ?", cid(c))).map((e) => e.title.toLowerCase()));
	const statements: D1PreparedStatement[] = [];
	const now = Date.now();
	let added = 0;
	const ids = new Map<string, string>();
	for (const e of source.entries) {
		if (have.has(e.title.toLowerCase())) continue;
		const id = newId();
		ids.set(e.title, id);
		added++;
		statements.push(
			db
				.prepare("INSERT INTO lore_entries (id, campaign_id, title, category, tags, dm_notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
				.bind(id, cid(c), e.title, e.category, e.tags.join(", "), e.dmNotes ?? "", now, now),
		);
		e.stages.forEach((s, i) => {
			const stageId = newId();
			statements.push(db.prepare("INSERT INTO lore_stages (id, entry_id, ord, label, body) VALUES (?, ?, ?, ?, ?)").bind(stageId, id, i, s.label, s.body));
			if (opts.revealToParty) statements.push(db.prepare("INSERT INTO lore_reveals (stage_id, audience, revealed_by, revealed_at) VALUES (?, 'party', ?, ?)").bind(stageId, c.get("user").id, now));
		});
	}
	await batch(db, statements);
	return { added, ids };
}

loreApi.post("/lore/import-pack", async (c) => {
	requireDm(c);
	const { pack } = await readBody(c, z.object({ pack: z.string() }));
	const source = PACKS[pack];
	if (!source) throw badRequest("No such pack.");
	const { added } = await importPack(c, source);
	await logEvent(c, { campaignId: cid(c), kind: "lore.imported", summary: `${added} entries brought in from "${source.name}".` });
	return c.json({ added });
});

// ---------- journal ----------

loreApi.get("/journal", async (c) => {
	const v = c.get("viewer");
	const rows = await all<{ id: string; kind: "recap" | "note"; title: string; body: string; author_id: string; author: string | null; shared: number; session_number: number | null; created_at: number; updated_at: number }>(
		c.env.DB,
		"SELECT j.id, j.kind, j.title, j.body, j.author_id, m.display_name AS author, j.shared, s.number AS session_number, j.created_at, j.updated_at FROM journal j LEFT JOIN members m ON m.campaign_id = j.campaign_id AND m.user_id = j.author_id LEFT JOIN game_sessions s ON s.id = j.session_id WHERE j.campaign_id = ? ORDER BY j.created_at DESC",
		cid(c),
	);
	// A private note is its author's alone: not even the DM is sent it.
	const mine = rows.filter((j) => j.shared || j.author_id === v.userId);
	const link = await linkerFor(
		c,
		mine.map((j) => j.body),
	);
	const entries: JournalView[] = mine.map((j) => ({
		id: j.id,
		kind: j.kind,
		title: j.title,
		body: link(j.body),
		...(j.author_id === v.userId || (v.isDm && j.kind === "recap") ? { rawBody: j.body } : {}),
		author: j.author ?? "Someone", mine: j.author_id === v.userId, shared: !!j.shared, sessionNumber: j.session_number,
		createdAt: j.created_at,
		updatedAt: j.updated_at,
	}));
	return c.json({ entries });
});

const journalInput = z.object({ title: z.string().trim().max(120).default(""), body: z.string().trim().min(1).max(40_000), shared: z.boolean().default(true), kind: z.enum(["recap", "note"]).default("note") });

loreApi.post("/journal", async (c) => {
	const v = requireWriter(c);
	const body = await readBody(c, journalInput);
	if (body.kind === "recap" && !v.isDm) throw forbidden("Only the DM writes recaps.");
	const id = newId();
	const now = Date.now();
	await run(
		c.env.DB,
		"INSERT INTO journal (id, campaign_id, kind, title, body, author_id, shared, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
		id,
		cid(c),
		body.kind,
		body.title,
		body.body,
		v.realUserId,
		body.kind === "recap" || body.shared ? 1 : 0,
		now,
		now,
	);
	tell(c, cid(c), body.kind === "recap" || body.shared ? "party" : v.realUserId, "journal.written");
	return c.json({ id });
});

async function ownJournal(c: Ctx): Promise<{ id: string; kind: string }> {
	const v = requireWriter(c);
	const j = await first<{ id: string; kind: string; author_id: string }>(c.env.DB, "SELECT id, kind, author_id FROM journal WHERE id = ? AND campaign_id = ?", c.req.param("jid") ?? "", cid(c));
	if (!j) throw notFound();
	// Authors edit their own; the DM may also edit any recap.
	if (j.author_id !== v.realUserId && !(v.isDm && j.kind === "recap")) throw forbidden("That entry is someone else's.");
	return j;
}

loreApi.patch("/journal/:jid", async (c) => {
	const j = await ownJournal(c);
	const body = await readBody(c, journalInput.omit({ kind: true }));
	await run(c.env.DB, "UPDATE journal SET title = ?, body = ?, shared = ?, updated_at = ? WHERE id = ?", body.title, body.body, j.kind === "recap" || body.shared ? 1 : 0, Date.now(), j.id);
	tell(c, cid(c), "party", "journal.edited");
	return c.json({ ok: true });
});

loreApi.delete("/journal/:jid", async (c) => {
	const j = await ownJournal(c);
	await run(c.env.DB, "DELETE FROM journal WHERE id = ?", j.id);
	tell(c, cid(c), "party", "journal.removed");
	return c.json({ ok: true });
});

export { audienceIncludes };
