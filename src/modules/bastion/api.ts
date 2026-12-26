// Bastions. A player proposes one; the DM approves it or sends it back. The owner (and
// the DM) build and lay it out by sending actions; the server applies each with the
// same rules the browser used and keeps the result. Bastion turns are called by the DM
// for the whole campaign, and the server rolls every die in them.
// Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { newId } from "../../shared/ids.ts";
import { type BastionMark, HEX } from "../../shared/types.ts";
import { type App, type Ctx, HttpError, badRequest, cid, forbidden, notFound, readBody, requireDm, requireWriter } from "../../worker/app.ts";
import { all, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { placeOpensMap } from "../map/rules.ts";
import { type Action, type Bastion, type BastionAt, type BastionCard, type BastionList, type BastionStatus, type BastionView, type Rng, apply, canOrder, optionsFor, orderCost, resolvePending, revive, starterBastion, summary, takeTurn } from "./rules.ts";

export const bastionApi = new Hono<App>();

interface Row {
	id: string;
	campaign_id: string;
	owner_id: string;
	owner_name: string | null;
	name: string;
	status: BastionStatus;
	pitch: string;
	dm_note: string;
	art_file_id: string | null;
	turn_base: number;
	summary: string;
	data: string;
	version: number;
	map_id: string | null;
	col: number | null;
	row: number | null;
	map_name: string | null;
	map_cols: number | null;
	map_rows: number | null;
	/** What the party knows of the hex it stands on. */
	hex_stage: number | null;
	/** How far the party has got with the place that leads to its map; null for a map with no way in to find. */
	door_stage: number | null;
}
const COLUMNS =
	"b.id, b.campaign_id, b.owner_id, b.name, b.status, b.pitch, b.dm_note, b.art_file_id, b.turn_base, b.summary, b.version, (SELECT display_name FROM members m WHERE m.campaign_id = b.campaign_id AND m.user_id = b.owner_id) AS owner_name, " +
	"b.map_id, b.col, b.row, mp.name AS map_name, mp.cols AS map_cols, mp.rows AS map_rows, " +
	"(SELECT s.stage FROM hex_state s WHERE s.map_id = b.map_id AND s.col = b.col AND s.row = b.row) AS hex_stage, " +
	"(SELECT MAX(COALESCE(ps.stage, 0)) FROM places p LEFT JOIN place_state ps ON ps.place_id = p.id WHERE p.child_map_id = b.map_id) AS door_stage";
const FROM = "FROM bastions b LEFT JOIN maps mp ON mp.id = b.map_id AND mp.campaign_id = b.campaign_id";

/** Dice the player cannot see coming or roll again. */
const dice: Rng = { d: (n) => 1 + (crypto.getRandomValues(new Uint32Array(1))[0]! % n) };

const campaignTurn = async (c: Ctx): Promise<number> => (await first<{ t: number }>(c.env.DB, "SELECT bastion_turn AS t FROM campaigns WHERE id = ?", cid(c)))?.t ?? 0;
const waiting = (row: Pick<Row, "status" | "turn_base">, taken: number, campaign: number): number => (row.status === "approved" ? Math.max(0, campaign - row.turn_base - taken) : 0);

function canSee(c: Ctx, row: Pick<Row, "status" | "owner_id">): boolean {
	const v = c.get("viewer");
	return v.isDm || row.owner_id === v.userId || row.status === "approved";
}
const canEdit = (c: Ctx, row: Pick<Row, "owner_id">): boolean => {
	const v = c.get("viewer");
	return v.isDm || (row.owner_id === v.userId && v.role !== "spectator");
};

async function load(c: Ctx): Promise<Row> {
	const row = await first<Row>(c.env.DB, `SELECT ${COLUMNS}, b.data ${FROM} WHERE b.id = ? AND b.campaign_id = ?`, c.req.param("bid") ?? "", cid(c));
	// One you may not see and one that does not exist look the same.
	if (!row || !canSee(c, row)) throw notFound("No such bastion.");
	return row;
}

/**
 * Where a bastion stands, as far as the viewer may be told. A player learns it only
 * where they could see the marker: on a map they can open, in a hex the party knows.
 */
function whereOf(c: Ctx, row: Omit<Row, "data">): BastionAt | null {
	if (!row.map_id || row.map_name === null || row.col === null || row.row === null) return null;
	// A map made smaller leaves the hex beyond its edge.
	if (row.col >= (row.map_cols ?? 0) || row.row >= (row.map_rows ?? 0)) return null;
	if (!c.get("viewer").isDm) {
		if (row.door_stage !== null && !placeOpensMap(row.door_stage)) return null;
		if ((row.hex_stage ?? 0) <= HEX.hidden) return null;
	}
	return { mapId: row.map_id, mapName: row.map_name, col: row.col, row: row.row };
}

/** The bastions to draw on a map, for whoever is asking. The map module calls this when it sends a map. */
export async function marksOn(c: Ctx, mapId: string): Promise<BastionMark[]> {
	const rows = await all<Omit<Row, "data">>(c.env.DB, `SELECT ${COLUMNS} ${FROM} WHERE b.campaign_id = ? AND b.map_id = ? ORDER BY b.created_at`, cid(c), mapId);
	const v = c.get("viewer");
	return rows
		.filter((r) => canSee(c, r) && whereOf(c, r))
		.map((r) => ({ id: r.id, name: r.name, ownerName: r.owner_name ?? "Someone who has left", col: r.col!, row: r.row!, proposed: r.status !== "approved", mine: r.owner_id === v.userId }));
}

function card(c: Ctx, row: Omit<Row, "data">, campaign: number): BastionCard {
	const v = c.get("viewer");
	const s = JSON.parse(row.summary) as BastionCard["summary"];
	const mine = row.owner_id === v.userId;
	return {
		id: row.id,
		name: row.name,
		status: row.status,
		ownerId: row.owner_id,
		ownerName: row.owner_name ?? "Someone who has left",
		pitch: row.pitch,
		artFileId: row.art_file_id,
		summary: s,
		turnsWaiting: waiting(row, s.turn ?? 0, campaign),
		mine,
		at: whereOf(c, row),
	};
}

function view(c: Ctx, row: Row, data: Bastion, campaign: number): BastionView {
	const { summary: _s, ...rest } = card(c, row, campaign);
	const edit = canEdit(c, row);
	// The owner's private notes stay with the owner and the DM.
	const shown = edit ? data : { ...data, notes: "" };
	return { ...rest, turnsWaiting: waiting(row, data.turn, campaign), dmNote: edit ? row.dm_note : "", canEdit: edit, version: row.version, data: shown };
}

/** Write the bastion back, but only if nobody else has since. */
async function save(c: Ctx, row: Row, data: Bastion, version: number): Promise<Row> {
	if (version !== row.version) throw new HttpError(409, "Someone else changed this bastion a moment ago. It has been reloaded.");
	data.name = row.name;
	const json = JSON.stringify(data);
	if (json.length > 400_000) throw badRequest("This bastion has grown too large to save.");
	const changed = await run(
		c.env.DB,
		"UPDATE bastions SET data = ?, summary = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
		json,
		JSON.stringify(summary(data)),
		Date.now(),
		row.id,
		row.version,
	);
	if (changed === 0) throw new HttpError(409, "Someone else changed this bastion a moment ago. It has been reloaded.");
	return { ...row, data: json, summary: JSON.stringify(summary(data)), version: row.version + 1 };
}

// ---------- reading ----------

bastionApi.get("/bastions", async (c) => {
	const rows = await all<Omit<Row, "data">>(c.env.DB, `SELECT ${COLUMNS} ${FROM} WHERE b.campaign_id = ? ORDER BY b.created_at`, cid(c));
	const turn = await campaignTurn(c);
	const out: BastionList = { turn, bastions: rows.filter((r) => canSee(c, r)).map((r) => card(c, r, turn)) };
	return c.json(out);
});

bastionApi.get("/bastions/:bid", async (c) => {
	const row = await load(c);
	return c.json(view(c, row, revive(row.data), await campaignTurn(c)));
});

// ---------- proposing and reviewing ----------

bastionApi.post("/bastions", async (c) => {
	const v = requireWriter(c);
	const body = await readBody(
		c,
		z.object({
			name: z.string().trim().min(1).max(80),
			character: z.string().trim().max(80).default(""),
			level: z.number().int().min(1).max(20).default(5),
			pitch: z.string().max(4000).default(""),
			/** The DM may make one for a player. */
			ownerId: z.string().optional(),
		}),
	);
	let owner = v.realUserId;
	if (body.ownerId && body.ownerId !== owner) {
		if (!v.isDm) throw forbidden("Only the DM can make a bastion for someone else.");
		if (!(await first(c.env.DB, "SELECT 1 AS n FROM members WHERE campaign_id = ? AND user_id = ?", cid(c), body.ownerId))) throw badRequest("That person is not in this campaign.");
		owner = body.ownerId;
	}
	const turn = await campaignTurn(c);
	const data = starterBastion({ name: body.name, character: body.character, level: body.level });
	const id = newId();
	const now = Date.now();
	// What the DM makes needs no approval.
	const status: BastionStatus = v.isDm ? "approved" : "proposed";
	await run(
		c.env.DB,
		"INSERT INTO bastions (id, campaign_id, owner_id, name, status, pitch, turn_base, summary, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
		id,
		cid(c),
		owner,
		body.name,
		status,
		body.pitch,
		turn - 1,
		JSON.stringify(summary(data)),
		JSON.stringify(data),
		now,
		now,
	);
	await logEvent(c, {
		campaignId: cid(c),
		kind: status === "approved" ? "bastion.founded" : "bastion.proposed",
		summary: status === "approved" ? `A bastion was founded: ${body.name}.` : `${v.name} proposed a bastion: ${body.name}.`,
		audience: status === "approved" ? "party" : "dm",
		data: { bastionId: id },
	});
	return c.json({ id, status });
});

bastionApi.patch("/bastions/:bid", async (c) => {
	const row = await load(c);
	if (!canEdit(c, row)) throw forbidden("Only its owner or the DM can change a bastion.");
	const body = await readBody(c, z.object({ name: z.string().trim().min(1).max(80).optional(), pitch: z.string().max(4000).optional(), artFileId: z.string().nullable().optional(), resubmit: z.boolean().optional() }));
	if (body.artFileId) {
		const f = await first(c.env.DB, "SELECT 1 AS n FROM files WHERE id = ? AND campaign_id = ? AND purpose = 'bastion-art'", body.artFileId, cid(c));
		if (!f) throw badRequest("That picture was not found.");
	}
	const status: BastionStatus = body.resubmit && row.status === "returned" ? "proposed" : row.status;
	await run(
		c.env.DB,
		"UPDATE bastions SET name = ?, pitch = ?, art_file_id = ?, status = ?, updated_at = ? WHERE id = ?",
		body.name ?? row.name,
		body.pitch ?? row.pitch,
		body.artFileId === undefined ? row.art_file_id : body.artFileId,
		status,
		Date.now(),
		row.id,
	);
	if (status !== row.status) await logEvent(c, { campaignId: cid(c), kind: "bastion.proposed", summary: `${c.get("viewer").name} sent the bastion ${body.name ?? row.name} back for another look.`, data: { bastionId: row.id } });
	return c.json({ ok: true });
});

bastionApi.post("/bastions/:bid/review", async (c) => {
	requireDm(c);
	const row = await load(c);
	const body = await readBody(c, z.object({ decision: z.enum(["approve", "return"]), note: z.string().max(2000).default("") }));
	if (body.decision === "approve") {
		const turn = await campaignTurn(c);
		const taken = revive(row.data).turn;
		// Approved now: one turn waiting, however many the campaign has had.
		await run(c.env.DB, "UPDATE bastions SET status = 'approved', dm_note = ?, turn_base = ?, updated_at = ? WHERE id = ?", body.note, row.status === "approved" ? row.turn_base : turn - 1 - taken, Date.now(), row.id);
		if (row.status !== "approved") await logEvent(c, { campaignId: cid(c), kind: "bastion.founded", summary: `A bastion was founded: ${row.name}.`, audience: "party", data: { bastionId: row.id } });
	} else {
		await run(c.env.DB, "UPDATE bastions SET status = 'returned', dm_note = ?, updated_at = ? WHERE id = ?", body.note, Date.now(), row.id);
		await logEvent(c, { campaignId: cid(c), kind: "bastion.returned", summary: `The DM sent back the bastion ${row.name}${body.note ? `: ${body.note}` : "."}`, audience: row.owner_id, data: { bastionId: row.id } });
	}
	return c.json({ ok: true });
});

bastionApi.delete("/bastions/:bid", async (c) => {
	const row = await load(c);
	const v = c.get("viewer");
	// A player may withdraw a proposal; once it stands, only the DM can raze it.
	if (!v.isDm && !(row.owner_id === v.userId && row.status !== "approved")) throw forbidden("Only the DM can remove a bastion that has been approved.");
	await run(c.env.DB, "DELETE FROM bastions WHERE id = ?", row.id);
	await logEvent(c, { campaignId: cid(c), kind: "bastion.removed", summary: `The bastion ${row.name} was removed.`, data: { bastionId: row.id } });
	return c.json({ ok: true });
});

// ---------- where it stands ----------

// Mark the bastion in a hex of one of the campaign's hex maps, or (with null) take it off the map.
bastionApi.post("/bastions/:bid/site", async (c) => {
	const row = await load(c);
	if (!canEdit(c, row)) throw forbidden("Only its owner or the DM can say where a bastion stands.");
	const body = await readBody(c, z.object({ at: z.object({ mapId: z.string(), col: z.number().int().min(0).max(200), row: z.number().int().min(0).max(200) }).nullable() }));
	if (!body.at) {
		await run(c.env.DB, "UPDATE bastions SET map_id = NULL, col = NULL, row = NULL, updated_at = ? WHERE id = ?", Date.now(), row.id);
		return c.json({ ok: true });
	}
	const { mapId, col, row: hexRow } = body.at;
	const map = await first<{ id: string; kind: string; cols: number; rows: number; door_stage: number | null; hex_stage: number | null }>(
		c.env.DB,
		"SELECT m.id, m.kind, m.cols, m.rows, (SELECT MAX(COALESCE(ps.stage, 0)) FROM places p LEFT JOIN place_state ps ON ps.place_id = p.id WHERE p.child_map_id = m.id) AS door_stage, (SELECT s.stage FROM hex_state s WHERE s.map_id = m.id AND s.col = ? AND s.row = ?) AS hex_stage FROM maps m WHERE m.id = ? AND m.campaign_id = ?",
		col,
		hexRow,
		mapId,
		cid(c),
	);
	const isDm = c.get("viewer").isDm;
	// To a player, a map behind an unfound place does not exist, and ground nobody has seen cannot be built on.
	if (!map || (!isDm && map.door_stage !== null && !placeOpensMap(map.door_stage))) throw notFound("No such map.");
	if (map.kind !== "hex") throw badRequest("A bastion is marked in a hex, so it needs a hex map.");
	const inside = col < map.cols && hexRow < map.rows;
	if (!isDm && (!inside || (map.hex_stage ?? 0) <= HEX.hidden)) throw badRequest("The party has not found that ground yet.");
	if (!inside) throw badRequest("That hex lies outside the map.");
	await run(c.env.DB, "UPDATE bastions SET map_id = ?, col = ?, row = ?, updated_at = ? WHERE id = ?", map.id, col, hexRow, Date.now(), row.id);
	return c.json({ ok: true });
});

// ---------- building ----------

bastionApi.post("/bastions/:bid/act", async (c) => {
	const row = await load(c);
	if (!canEdit(c, row)) throw forbidden("Only its owner or the DM can change a bastion.");
	// The shape of each action is checked by the rules themselves, which refuse anything odd.
	const body = await readBody(c, z.object({ version: z.number().int(), actions: z.array(z.object({ type: z.string() }).passthrough()).min(1).max(40) }));
	const data = revive(row.data);
	const who = { isDm: c.get("viewer").isDm };
	for (const a of body.actions) {
		let why: string | undefined;
		try {
			why = apply(data, a as unknown as Action, who, dice);
		} catch {
			why = "That change was not understood.";
		}
		if (why === undefined) why = "That change was not understood.";
		if (why) throw badRequest(why);
	}
	const named = body.actions.find((a) => a.type === "set" && typeof (a as { name?: unknown }).name === "string");
	if (named) {
		row.name = data.name;
		await run(c.env.DB, "UPDATE bastions SET name = ? WHERE id = ?", data.name, row.id);
	}
	const saved = await save(c, row, data, body.version);
	return c.json(view(c, saved, data, await campaignTurn(c)));
});

// ---------- turns ----------

bastionApi.post("/bastions/turn", async (c) => {
	const v = requireDm(c);
	await run(c.env.DB, "UPDATE campaigns SET bastion_turn = bastion_turn + 1 WHERE id = ?", cid(c));
	const turn = await campaignTurn(c);
	await logEvent(c, { campaignId: cid(c), kind: "bastion.turn-called", summary: `${v.name} called bastion turn ${turn}. Every bastion may give its orders.`, audience: "party", data: { turn } });
	return c.json({ turn });
});

bastionApi.post("/bastions/:bid/turn", async (c) => {
	const row = await load(c);
	if (!canEdit(c, row)) throw forbidden("Only its owner or the DM can run a bastion's turn.");
	if (row.status !== "approved") throw badRequest("The DM has not approved this bastion yet.");
	const v = c.get("viewer");
	const body = await readBody(
		c,
		z.object({
			version: z.number().int(),
			mode: z.enum(["orders", "maintain"]),
			days: z.number().int().min(0).max(365).optional(),
			orders: z.record(z.string(), z.object({ opt: z.union([z.number().int().min(0), z.literal("")]), input: z.record(z.string(), z.union([z.string().max(200), z.number()])).optional() })).default({}),
		}),
	);
	const data = revive(row.data);
	const campaign = await campaignTurn(c);
	if (!v.isDm && waiting(row, data.turn, campaign) < 1) throw badRequest("No bastion turn is waiting. The DM calls the next one.");
	if (data.pending) throw badRequest("An event is waiting for a decision first.");
	if (body.mode === "orders") {
		let cost = 0;
		for (const [id, o] of Object.entries(body.orders)) {
			const s = data.specials.find((x) => x.id === id);
			if (!s || o.opt === "") continue;
			const opt = optionsFor(data, s)[o.opt];
			if (!opt || opt.locked || canOrder(data, s)) continue;
			cost += orderCost(data, s, opt, o.input ?? {});
		}
		if (cost > data.gold && !v.isDm) throw badRequest(`Those orders cost ${cost} GP and the treasury holds ${data.gold}.`);
	}
	// Only the DM says how long it has been; otherwise it is the bastion's usual turn length.
	const lines = takeTurn(data, { mode: body.mode, orders: body.orders, days: v.isDm ? body.days : undefined }, dice);
	// A turn the DM runs outside the campaign's count does not use up one that is waiting.
	if (waiting(row, data.turn - 1, campaign) < 1) {
		row.turn_base -= 1;
		await run(c.env.DB, "UPDATE bastions SET turn_base = ? WHERE id = ?", row.turn_base, row.id);
	}
	const saved = await save(c, row, data, body.version);
	await logEvent(c, { campaignId: cid(c), kind: "bastion.turn", summary: `${row.name}: bastion turn ${data.turn} (${body.mode === "maintain" ? "maintained" : "orders given"}).`, audience: "party", data: { bastionId: row.id, lines } });
	return c.json({ lines, bastion: view(c, saved, data, campaign) });
});

bastionApi.post("/bastions/:bid/resolve", async (c) => {
	const row = await load(c);
	if (!canEdit(c, row)) throw forbidden("Only its owner or the DM can decide that.");
	const body = await readBody(c, z.object({ version: z.number().int(), choice: z.union([z.string().max(20), z.number().int().min(0).max(100)]) }));
	const data = revive(row.data);
	if (!data.pending) throw badRequest("Nothing is waiting for a decision.");
	if (data.pending.type === "criminal" && body.choice === "pay" && data.gold < data.pending.bribe && !c.get("viewer").isDm) throw badRequest(`The bribe is ${data.pending.bribe} GP and the treasury holds ${data.gold}.`);
	if (data.pending.type === "opportunity" && body.choice === "accept" && data.gold < 500 && !c.get("viewer").isDm) throw badRequest(`It costs 500 GP and the treasury holds ${data.gold}.`);
	const lines = resolvePending(data, body.choice, dice);
	const saved = await save(c, row, data, body.version);
	return c.json({ lines, bastion: view(c, saved, data, await campaignTurn(c)) });
});
