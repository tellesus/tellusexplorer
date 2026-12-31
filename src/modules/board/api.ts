// The "Where next?" board: everything the party could follow up, in one list, with a
// mark from each player on what interests them. It is built from what the party
// already knows (unconfirmed rumours in the library, rumours and unfinished places on
// the map) plus leads anyone writes by hand. Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { newId } from "../../shared/ids.ts";
import { PLACE } from "../../shared/types.ts";
import { type App, type Ctx, badRequest, cid, forbidden, notFound, readBody, requireWriter } from "../../worker/app.ts";
import { all, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { tell } from "../../worker/live.ts";
import { linkerFor } from "../lore/links.ts";
import type { BoardView, LeadView } from "./rules.ts";

export const boardApi = new Hono<App>();

type Bare = Omit<LeadView, "interested" | "iAmIn">;

/** Every lead the viewer may see. Nothing here is built from a row the viewer could not already read elsewhere. */
async function gather(c: Ctx): Promise<Bare[]> {
	const v = c.get("viewer");
	const db = c.env.DB;
	const me = v.userId ?? "";
	const out: Bare[] = [];

	const written = await all<{ id: string; title: string; note: string; author_id: string; status: string; author: string | null }>(
		db,
		"SELECT l.id, l.title, l.note, l.author_id, l.status, (SELECT display_name FROM members m WHERE m.campaign_id = l.campaign_id AND m.user_id = l.author_id) AS author FROM leads l WHERE l.campaign_id = ? ORDER BY COALESCE(l.closed_at, l.created_at) DESC LIMIT 200",
		cid(c),
	);
	for (const l of written) out.push({ key: `lead:${l.id}`, source: "lead", title: l.title, note: l.note, link: null, by: l.author ?? "Someone who has left", mine: v.isDm || l.author_id === v.userId, secret: null, done: l.status === "done" });

	// Rumours still unsettled. To a player: the ones the party has heard, and any told to them alone.
	const heard = await all<{ id: string; title: string; audience: string; who: string | null }>(
		db,
		`SELECT e.id, e.title, r.audience, (SELECT display_name FROM members m WHERE m.campaign_id = e.campaign_id AND m.user_id = r.audience) AS who
		 FROM lore_entries e JOIN lore_stages s ON s.entry_id = e.id JOIN lore_reveals r ON r.stage_id = s.id
		 WHERE e.campaign_id = ?1 AND e.is_rumour = 1 AND e.rumour_state = 'unconfirmed' AND (?2 = 1 OR r.audience = 'party' OR r.audience = ?3)
		 ORDER BY e.title COLLATE NOCASE`,
		cid(c),
		v.isDm ? 1 : 0,
		me,
	);
	const rumours = new Map<string, { title: string; party: boolean; who: Set<string> }>();
	for (const r of heard) {
		const got = rumours.get(r.id) ?? { title: r.title, party: false, who: new Set<string>() };
		if (r.audience === "party") got.party = true;
		else got.who.add(r.who ?? "someone who has left");
		rumours.set(r.id, got);
	}
	for (const [id, r] of rumours) out.push({ key: `lore:${id}`, source: "rumour", title: r.title, note: "", link: { to: "library", id }, by: null, mine: false, secret: r.party ? null : v.isDm ? [...r.who].join(", ") : "you", done: false });

	// Places on maps the party can open: a "?" they have heard of, or a site found and not yet cleared.
	const places = await all<{ id: string; name: string; kind: string; rumour_text: string; summary: string; stage: number; map_id: string; map_name: string; col: number | null; row: number | null; door: number | null }>(
		db,
		`SELECT p.id, p.name, p.kind, p.rumour_text, p.summary, COALESCE(ps.stage, 0) AS stage, p.map_id, m.name AS map_name, p.col, p.row,
			(SELECT MAX(COALESCE(ds.stage, 0)) FROM places d LEFT JOIN place_state ds ON ds.place_id = d.id WHERE d.child_map_id = p.map_id) AS door
		 FROM places p JOIN maps m ON m.id = p.map_id LEFT JOIN place_state ps ON ps.place_id = p.id
		 WHERE p.campaign_id = ? AND COALESCE(ps.stage, 0) IN (?, ?) ORDER BY m.created_at, p.created_at`,
		cid(c),
		PLACE.rumoured,
		PLACE.found,
	);
	for (const p of places) {
		// A map behind a place nobody has found does not exist, as far as the party knows.
		if (p.door !== null && p.door < PLACE.found) continue;
		const hex = p.col !== null && p.row !== null ? `${p.col},${p.row}` : null;
		if (p.stage === PLACE.rumoured) out.push({ key: `place:${p.id}`, source: "place", title: `A rumour on ${p.map_name}`, note: p.rumour_text, link: { to: "map", id: p.map_id, hex }, by: null, mine: false, secret: null, done: false });
		else if (p.kind !== "feature") out.push({ key: `place:${p.id}`, source: "place", title: p.name, note: p.summary.split("\n")[0]!, link: { to: "map", id: p.map_id, hex }, by: null, mine: false, secret: null, done: false });
	}
	// Text written elsewhere may link to the library: a link to something the reader has not found becomes "???".
	const link = await linkerFor(c, out.map((l) => l.note));
	return out.map((l) => (l.source === "lead" && l.mine ? { ...l, note: link(l.note), rawNote: l.note } : { ...l, note: link(l.note) }));
}

boardApi.get("/board", async (c) => {
	const v = c.get("viewer");
	const leads = await gather(c);
	const votes = await all<{ lead_key: string; user_id: string; name: string | null }>(
		c.env.DB,
		"SELECT x.lead_key, x.user_id, (SELECT display_name FROM members m WHERE m.campaign_id = x.campaign_id AND m.user_id = x.user_id) AS name FROM lead_votes x WHERE x.campaign_id = ? ORDER BY x.created_at",
		cid(c),
	);
	const full = leads.map((l): LeadView => {
		const mine = votes.filter((x) => x.lead_key === l.key && x.name !== null);
		return { ...l, interested: mine.map((x) => x.name!), iAmIn: mine.some((x) => x.user_id === v.userId) };
	});
	const open = full.filter((l) => !l.done);
	// Most wanted first; the order they were gathered in settles a tie.
	open.sort((a, b) => b.interested.length - a.interested.length);
	const out: BoardView = { leads: open, done: full.filter((l) => l.done).slice(0, 30) };
	return c.json(out);
});

const leadFields = z.object({ title: z.string().trim().min(1).max(120), note: z.string().trim().max(1000).default("") });

boardApi.post("/leads", async (c) => {
	const v = requireWriter(c);
	const b = await readBody(c, leadFields);
	const id = newId();
	await run(c.env.DB, "INSERT INTO leads (id, campaign_id, title, note, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, cid(c), b.title, b.note, v.realUserId, Date.now());
	await logEvent(c, { campaignId: cid(c), kind: "lead.added", summary: `${v.name} added a lead to the board: ${b.title}.`, audience: "party", data: { leadId: id } });
	return c.json({ id });
});

async function ownLead(c: Ctx): Promise<{ id: string; title: string; status: string }> {
	const v = requireWriter(c);
	const row = await first<{ id: string; title: string; status: string; author_id: string }>(c.env.DB, "SELECT id, title, status, author_id FROM leads WHERE id = ? AND campaign_id = ?", c.req.param("lid") ?? "", cid(c));
	if (!row) throw notFound("No such lead.");
	if (!v.isDm && row.author_id !== v.userId) throw forbidden("Only whoever wrote a lead, or the DM, can change it.");
	return row;
}

boardApi.patch("/leads/:lid", async (c) => {
	const row = await ownLead(c);
	const b = await readBody(c, leadFields.partial().extend({ done: z.boolean().optional() }));
	const status = b.done === undefined ? row.status : b.done ? "done" : "open";
	await run(c.env.DB, "UPDATE leads SET title = COALESCE(?, title), note = COALESCE(?, note), status = ?, closed_at = ? WHERE id = ?", b.title ?? null, b.note ?? null, status, status === "done" ? Date.now() : null, row.id);
	if (status !== row.status) await logEvent(c, { campaignId: cid(c), kind: status === "done" ? "lead.done" : "lead.reopened", summary: status === "done" ? `Crossed off the board: ${row.title}.` : `Back on the board: ${row.title}.`, audience: "party", data: { leadId: row.id } });
	else tell(c, cid(c), "party", "lead.edited");
	return c.json({ ok: true });
});

boardApi.delete("/leads/:lid", async (c) => {
	const row = await ownLead(c);
	await c.env.DB.batch([c.env.DB.prepare("DELETE FROM leads WHERE id = ?").bind(row.id), c.env.DB.prepare("DELETE FROM lead_votes WHERE campaign_id = ? AND lead_key = ?").bind(cid(c), `lead:${row.id}`)]);
	tell(c, cid(c), "party", "lead.removed");
	return c.json({ ok: true });
});

// "I want to follow this", or not after all. Only something on the viewer's own board can be marked.
boardApi.post("/board/interest", async (c) => {
	const v = requireWriter(c);
	const b = await readBody(c, z.object({ key: z.string().min(1).max(80), on: z.boolean() }));
	if (!(await gather(c)).some((l) => l.key === b.key && !l.done)) throw badRequest("That is not on the board.");
	if (b.on) await run(c.env.DB, "INSERT OR IGNORE INTO lead_votes (campaign_id, lead_key, user_id, created_at) VALUES (?, ?, ?, ?)", cid(c), b.key, v.realUserId, Date.now());
	else await run(c.env.DB, "DELETE FROM lead_votes WHERE campaign_id = ? AND lead_key = ? AND user_id = ?", cid(c), b.key, v.realUserId);
	tell(c, cid(c), "party", "board.interest");
	return c.json({ ok: true });
});
