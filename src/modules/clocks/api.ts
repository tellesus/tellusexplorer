// Clocks: named counters the DM sets going. One can tick by itself as the calendar
// moves on ("the hive breeds: every 3 days"), be ticked by hand, or be ticked by an
// effect. Players see only the ones the DM has chosen to show; when one fills, the DM
// is told. Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import { newId } from "../../shared/ids.ts";
import { type App, type Ctx, cid, notFound, readBody, requireDm } from "../../worker/app.ts";
import { all, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { tell } from "../../worker/live.ts";
import type { ClockView, ClocksView } from "./rules.ts";

export const clocksApi = new Hono<App>();

// The DM's other open pages hear of every change made here. Players hear only through the events written for them.
// (Named paths, not "*": every module shares one address space, so "*" here would catch them all.)
for (const path of ["/clocks", "/clocks/*"]) {
	clocksApi.use(path, async (c, next) => {
		await next();
		if (c.req.method !== "GET" && c.res.ok) tell(c, cid(c), "dm", "clock.changed");
	});
}

interface Row {
	id: string;
	name: string;
	note: string;
	dm_notes: string;
	size: number;
	filled: number;
	every_days: number;
	carry: number;
	visible: number;
	seen: number;
}

const SELECT = "SELECT id, name, note, dm_notes, size, filled, every_days, carry, visible, seen FROM clocks";

function view(c: Ctx, r: Row): ClockView {
	const out: ClockView = { id: r.id, name: r.name, note: r.note, size: r.size, filled: r.filled };
	if (c.get("viewer").isDm) Object.assign(out, { visible: !!r.visible, everyDays: r.every_days, dmNotes: r.dm_notes, waiting: r.filled >= r.size && !r.seen });
	return out;
}

/** Says so, once, when a clock has just filled. */
async function announce(c: Ctx, r: Row, before: number, after: number): Promise<void> {
	if (after < r.size || before >= r.size) return;
	await run(c.env.DB, "UPDATE clocks SET seen = 0 WHERE id = ?", r.id);
	await logEvent(c, { campaignId: cid(c), kind: "clock.filled", summary: `The clock "${r.name}" has filled.${r.dm_notes ? ` ${r.dm_notes}` : ""}`, data: { clockId: r.id } });
	if (r.visible) await logEvent(c, { campaignId: cid(c), kind: "clock.struck", summary: `${r.name}: the clock has run out.`, audience: "party", data: { clockId: r.id } });
}

/**
 * Moves one clock by so many segments, never past either end. Returns what it came to,
 * or null if there is no such clock. `quiet` is for putting a tick back: nothing is said.
 */
export async function tickClock(c: Ctx, id: string, by: number, quiet = false): Promise<{ name: string; delta: number; filled: number; size: number; visible: boolean } | null> {
	const r = await first<Row>(c.env.DB, `${SELECT} WHERE id = ? AND campaign_id = ?`, id, cid(c));
	if (!r) return null;
	const next = Math.max(0, Math.min(r.size, r.filled + Math.trunc(by)));
	if (next !== r.filled) {
		await run(c.env.DB, "UPDATE clocks SET filled = ?, seen = CASE WHEN ? < size THEN 1 ELSE seen END WHERE id = ?", next, next, r.id);
		if (!quiet) await announce(c, r, r.filled, next);
	}
	return { name: r.name, delta: next - r.filled, filled: next, size: r.size, visible: !!r.visible };
}

/** The calendar moved on: every clock that keeps time counts the days. Returns the visible ones that moved, for the timeline. */
export async function passDays(c: Ctx, days: number): Promise<string[]> {
	if (days <= 0) return [];
	const rows = await all<Row>(c.env.DB, `${SELECT} WHERE campaign_id = ? AND every_days > 0 AND filled < size`, cid(c));
	const moved: string[] = [];
	for (const r of rows) {
		const total = r.carry + days;
		const ticks = Math.floor(total / r.every_days);
		const next = Math.min(r.size, r.filled + ticks);
		await run(c.env.DB, "UPDATE clocks SET filled = ?, carry = ? WHERE id = ?", next, next >= r.size ? 0 : total % r.every_days, r.id);
		if (next !== r.filled) {
			if (r.visible) moved.push(`${r.name}: ${next} of ${r.size}`);
			await announce(c, r, r.filled, next);
		}
	}
	return moved;
}

/** Clocks that have filled and wait on the DM, for the inbox. */
export async function filledClocks(c: Ctx): Promise<Array<{ id: string; name: string; note: string }>> {
	return (await all<Row>(c.env.DB, `${SELECT} WHERE campaign_id = ? AND filled >= size AND seen = 0 ORDER BY ord, created_at`, cid(c))).map((r) => ({ id: r.id, name: r.name, note: r.dm_notes || r.note }));
}

clocksApi.get("/clocks", async (c) => {
	const rows = await all<Row>(c.env.DB, `${SELECT} WHERE campaign_id = ? ORDER BY ord, created_at`, cid(c));
	const isDm = c.get("viewer").isDm;
	const out: ClocksView = { clocks: rows.filter((r) => isDm || r.visible).map((r) => view(c, r)) };
	return c.json(out);
});

const fields = z.object({
	name: z.string().trim().min(1).max(80),
	note: z.string().trim().max(400).default(""),
	dmNotes: z.string().max(2000).default(""),
	size: z.number().int().min(2).max(24).default(6),
	everyDays: z.number().int().min(0).max(365).default(0),
	visible: z.boolean().default(false),
});

clocksApi.post("/clocks", async (c) => {
	requireDm(c);
	const b = await readBody(c, fields);
	const id = newId();
	const last = await first<{ n: number | null }>(c.env.DB, "SELECT MAX(ord) AS n FROM clocks WHERE campaign_id = ?", cid(c));
	await run(c.env.DB, "INSERT INTO clocks (id, campaign_id, name, note, dm_notes, size, every_days, visible, ord, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", id, cid(c), b.name, b.note, b.dmNotes, b.size, b.everyDays, b.visible ? 1 : 0, (last?.n ?? 0) + 1, Date.now());
	if (b.visible) await logEvent(c, { campaignId: cid(c), kind: "clock.shown", summary: `A clock has started: ${b.name}.`, audience: "party", data: { clockId: id } });
	return c.json({ id });
});

clocksApi.patch("/clocks/:kid", async (c) => {
	requireDm(c);
	const b = await readBody(c, fields);
	const r = await first<Row>(c.env.DB, `${SELECT} WHERE id = ? AND campaign_id = ?`, c.req.param("kid") ?? "", cid(c));
	if (!r) throw notFound("No such clock.");
	const filled = Math.min(r.filled, b.size);
	await run(c.env.DB, "UPDATE clocks SET name = ?, note = ?, dm_notes = ?, size = ?, filled = ?, every_days = ?, visible = ?, seen = CASE WHEN ? < ? THEN 1 ELSE seen END WHERE id = ?", b.name, b.note, b.dmNotes, b.size, filled, b.everyDays, b.visible ? 1 : 0, filled, b.size, r.id);
	if (b.visible && !r.visible) await logEvent(c, { campaignId: cid(c), kind: "clock.shown", summary: `A clock has come to light: ${b.name}.`, audience: "party", data: { clockId: r.id } });
	return c.json({ ok: true });
});

clocksApi.delete("/clocks/:kid", async (c) => {
	requireDm(c);
	await run(c.env.DB, "DELETE FROM clocks WHERE id = ? AND campaign_id = ?", c.req.param("kid") ?? "", cid(c));
	return c.json({ ok: true });
});

// Tick it by hand, either way, or set it back to empty.
clocksApi.post("/clocks/:kid/tick", async (c) => {
	requireDm(c);
	const b = await readBody(c, z.object({ by: z.number().int().min(-24).max(24).optional(), reset: z.boolean().optional() }));
	const id = c.req.param("kid") ?? "";
	if (b.reset) {
		const changed = await run(c.env.DB, "UPDATE clocks SET filled = 0, carry = 0, seen = 1 WHERE id = ? AND campaign_id = ?", id, cid(c));
		if (!changed) throw notFound("No such clock.");
		return c.json({ filled: 0 });
	}
	const res = await tickClock(c, id, b.by ?? 1);
	if (!res) throw notFound("No such clock.");
	if (res.visible && res.delta) await logEvent(c, { campaignId: cid(c), kind: "clock.ticked", summary: `${res.name}: ${res.filled} of ${res.size}.`, audience: "party", data: { clockId: id } });
	return c.json({ filled: res.filled });
});

// The DM has seen that it filled: it stays full and leaves the inbox.
clocksApi.post("/clocks/:kid/seen", async (c) => {
	requireDm(c);
	await run(c.env.DB, "UPDATE clocks SET seen = 1 WHERE id = ? AND campaign_id = ?", c.req.param("kid") ?? "", cid(c));
	return c.json({ ok: true });
});
