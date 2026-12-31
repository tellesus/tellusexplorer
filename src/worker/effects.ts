// The one place effects are applied. Each change is recorded exactly as it happened
// (an `Applied`), so the DM can undo a downtime result or a grant later.

import { type Applied, type Effect, type Rng, pickWeighted, rollDice } from "../shared/effects.ts";
import { HEX_STAGES } from "../shared/types.ts";
import { tickClock } from "../modules/clocks/api.ts";
import { HEAT_MAX, heatBand, heatName, rankIndex, reviveRanks } from "../modules/factions/rules.ts";
import type { Ctx } from "./app.ts";
import { first, run } from "./db.ts";
import { logEvent } from "./events.ts";

/** Dice nobody can see coming or roll again. */
export const serverDice: Rng = { d: (n) => 1 + (crypto.getRandomValues(new Uint32Array(1))[0]! % Math.max(1, Math.floor(n))) };

export const STASH = "stash";

export interface Target {
	campaignId: string;
	/** Who gains and loses. With none, gold and items go to the party's stash. */
	characterId: string | null;
	/** That character's player: the one who learns a secret. */
	userId: string | null;
	/** For the timeline. */
	name: string;
}

export interface Result {
	applied: Applied[];
	/** What happened, in words the player may read. */
	lines: string[];
}

/** Adds to (or takes from) a purse and says how much really changed: nobody goes below nothing. */
export async function changeGold(c: Ctx, campaignId: string, holder: string, delta: number): Promise<number> {
	if (!delta) return 0;
	const db = c.env.DB;
	if (holder === STASH) {
		const have = (await first<{ g: number }>(db, "SELECT stash_gold AS g FROM campaigns WHERE id = ?", campaignId))?.g ?? 0;
		const next = Math.max(0, have + delta);
		await run(db, "UPDATE campaigns SET stash_gold = ? WHERE id = ?", next, campaignId);
		return next - have;
	}
	const have = (await first<{ g: number }>(db, "SELECT gold AS g FROM characters WHERE id = ? AND campaign_id = ?", holder, campaignId))?.g;
	if (have === undefined) return 0;
	const next = Math.max(0, have + delta);
	await run(db, "UPDATE characters SET gold = ? WHERE id = ?", next, holder);
	return next - have;
}

export async function changeDays(c: Ctx, campaignId: string, characterId: string, delta: number): Promise<number> {
	if (!delta) return 0;
	const have = (await first<{ d: number }>(c.env.DB, "SELECT days AS d FROM characters WHERE id = ? AND campaign_id = ?", characterId, campaignId))?.d;
	if (have === undefined) return 0;
	const next = Math.max(0, have + delta);
	await run(c.env.DB, "UPDATE characters SET days = ? WHERE id = ?", next, characterId);
	return next - have;
}

export async function changeItem(c: Ctx, campaignId: string, holder: string, itemId: string, delta: number): Promise<number> {
	if (!delta) return 0;
	const db = c.env.DB;
	const have = (await first<{ qty: number }>(db, "SELECT qty FROM inventory WHERE campaign_id = ? AND holder = ? AND item_id = ?", campaignId, holder, itemId))?.qty ?? 0;
	const next = Math.max(0, have + delta);
	if (next === 0) await run(db, "DELETE FROM inventory WHERE campaign_id = ? AND holder = ? AND item_id = ?", campaignId, holder, itemId);
	else await run(db, "INSERT INTO inventory (campaign_id, holder, item_id, qty) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (campaign_id, holder, item_id) DO UPDATE SET qty = ?4", campaignId, holder, itemId, next);
	return next - have;
}

/** Changes a character's reputation with a faction and says by how much. */
export async function changeRep(c: Ctx, factionId: string, characterId: string, delta: number): Promise<number> {
	if (!delta) return 0;
	const have = (await first<{ rep: number }>(c.env.DB, "SELECT rep FROM standing WHERE faction_id = ? AND character_id = ?", factionId, characterId))?.rep ?? 0;
	const next = Math.max(-100, Math.min(1000, have + delta));
	await run(c.env.DB, "INSERT INTO standing (faction_id, character_id, rep) VALUES (?1, ?2, ?3) ON CONFLICT (faction_id, character_id) DO UPDATE SET rep = ?3", factionId, characterId, next);
	return next - have;
}

/** Heat never falls below nothing. Returns how much really changed. */
export async function changeHeat(c: Ctx, campaignId: string, characterId: string, delta: number): Promise<number> {
	if (!delta) return 0;
	const have = (await first<{ h: number }>(c.env.DB, "SELECT heat AS h FROM characters WHERE id = ? AND campaign_id = ?", characterId, campaignId))?.h;
	if (have === undefined) return 0;
	const next = Math.max(0, Math.min(HEAT_MAX, have + delta));
	await run(c.env.DB, "UPDATE characters SET heat = ? WHERE id = ?", next, characterId);
	return next - have;
}

const signed = (n: number): string => (n > 0 ? `+${n}` : `−${-n}`);

export async function applyEffects(c: Ctx, target: Target, effects: Effect[], rng: Rng): Promise<Result> {
	const db = c.env.DB;
	const { campaignId } = target;
	const holder = target.characterId ?? STASH;
	const out: Result = { applied: [], lines: [] };

	const giveItem = async (itemId: string, qty: number): Promise<void> => {
		const item = await first<{ name: string }>(db, "SELECT name FROM items WHERE id = ? AND campaign_id = ?", itemId, campaignId);
		if (!item || !qty) return;
		const delta = await changeItem(c, campaignId, holder, itemId, qty);
		if (!delta) return;
		out.applied.push({ type: "item", holder, itemId, delta, name: item.name });
		out.lines.push(delta > 0 ? `${delta} × ${item.name}` : `Lost ${-delta} × ${item.name}`);
	};

	const revealStage = async (stageId: string, secret: boolean): Promise<boolean> => {
		const stage = await first<{ id: string; title: string; entry_id: string }>(db, "SELECT s.id, e.title, e.id AS entry_id FROM lore_stages s JOIN lore_entries e ON e.id = s.entry_id WHERE s.id = ? AND e.campaign_id = ?", stageId, campaignId);
		if (!stage) return false;
		const audience = secret && target.userId ? target.userId : "party";
		// Already party knowledge: nothing new to learn.
		if (await first(db, "SELECT 1 AS n FROM lore_reveals WHERE stage_id = ? AND audience IN ('party', ?)", stageId, audience)) return false;
		await run(db, "INSERT OR IGNORE INTO lore_reveals (stage_id, audience, revealed_by, revealed_at) VALUES (?, ?, NULL, ?)", stageId, audience, Date.now());
		out.applied.push({ type: "lore", stageId, audience, title: stage.title });
		out.lines.push(audience === "party" ? `New in the library: ${stage.title}` : `You alone learned something: ${stage.title}`);
		await logEvent(c, {
			campaignId,
			kind: "lore.revealed",
			audience,
			summary: audience === "party" ? `New in the library: ${stage.title}.` : `You alone learned something: ${stage.title}.`,
			data: { entryId: stage.entry_id, stageId },
		});
		return true;
	};

	for (const e of effects) {
		if (e.type === "gold") {
			const delta = await changeGold(c, campaignId, holder, rollDice(e.amount, rng));
			if (delta) {
				out.applied.push({ type: "gold", holder, delta });
				out.lines.push(`${signed(delta)} GP`);
			}
		} else if (e.type === "days") {
			if (!target.characterId) continue;
			const delta = await changeDays(c, campaignId, target.characterId, rollDice(e.amount, rng));
			if (delta) {
				out.applied.push({ type: "days", characterId: target.characterId, delta });
				out.lines.push(`${signed(delta)} downtime day${Math.abs(delta) === 1 ? "" : "s"}`);
			}
		} else if (e.type === "item") {
			await giveItem(e.itemId, rollDice(e.qty, rng));
		} else if (e.type === "loot") {
			for (let i = 0; i < e.picks; i++) {
				const row = pickWeighted(e.rows, rng);
				if (row) await giveItem(row.itemId, rollDice(row.qty, rng));
			}
		} else if (e.type === "lore") {
			await revealStage(e.stageId, e.secret);
		} else if (e.type === "rumour") {
			// A rumour nobody in the party has heard any part of.
			const fresh = await first<{ id: string }>(
				db,
				"SELECT s.id FROM lore_entries e JOIN lore_stages s ON s.entry_id = e.id WHERE e.campaign_id = ? AND e.is_rumour = 1 AND s.ord = (SELECT MIN(ord) FROM lore_stages WHERE entry_id = e.id) AND NOT EXISTS (SELECT 1 FROM lore_reveals r JOIN lore_stages s2 ON s2.id = r.stage_id WHERE s2.entry_id = e.id AND r.audience = 'party') ORDER BY RANDOM() LIMIT 1",
				campaignId,
			);
			if (!fresh || !(await revealStage(fresh.id, false))) out.lines.push("Nothing new is being said.");
		} else if (e.type === "hex") {
			const map = await first<{ name: string; cols: number; rows: number }>(db, "SELECT name, cols, rows FROM maps WHERE id = ? AND campaign_id = ? AND kind = 'hex'", e.mapId, campaignId);
			if (!map || e.col >= map.cols || e.row >= map.rows) continue;
			const from = (await first<{ stage: number }>(db, "SELECT stage FROM hex_state WHERE map_id = ? AND col = ? AND row = ?", e.mapId, e.col, e.row))?.stage ?? 0;
			if (from >= e.stage) continue;
			await run(db, "INSERT INTO hex_state (map_id, col, row, stage) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (map_id, col, row) DO UPDATE SET stage = ?4", e.mapId, e.col, e.row, e.stage);
			out.applied.push({ type: "hex", mapId: e.mapId, col: e.col, row: e.row, from, to: e.stage });
			out.lines.push(`A hex on ${map.name} is now ${HEX_STAGES[e.stage]!.toLowerCase()}`);
		} else if (e.type === "recipe") {
			const r = await first<{ name: string; known: number }>(db, "SELECT name, known FROM recipes WHERE id = ? AND campaign_id = ?", e.recipeId, campaignId);
			if (!r || r.known) continue;
			await run(db, "UPDATE recipes SET known = 1 WHERE id = ?", e.recipeId);
			out.applied.push({ type: "recipe", recipeId: e.recipeId, name: r.name });
			out.lines.push(`Learned how to make: ${r.name}`);
		} else if (e.type === "box") {
			const box = await first<{ name: string }>(db, "SELECT name FROM puzzle_boxes WHERE id = ? AND campaign_id = ? AND holder IS NULL", e.boxId, campaignId);
			if (!box) continue;
			await run(db, "UPDATE puzzle_boxes SET holder = ?, updated_at = ? WHERE id = ?", holder, Date.now(), e.boxId);
			out.applied.push({ type: "box", boxId: e.boxId, name: box.name });
			out.lines.push(`A puzzle box: ${box.name}`);
		} else if (e.type === "rep") {
			if (!target.characterId) continue;
			const f = await first<{ name: string; ranks: string; known: number }>(db, "SELECT name, ranks, known FROM factions WHERE id = ? AND campaign_id = ?", e.factionId, campaignId);
			if (!f) continue;
			const before = (await first<{ rep: number }>(db, "SELECT rep FROM standing WHERE faction_id = ? AND character_id = ?", e.factionId, target.characterId))?.rep ?? 0;
			const delta = await changeRep(c, e.factionId, target.characterId, rollDice(e.amount, rng));
			if (!delta) continue;
			out.applied.push({ type: "rep", factionId: e.factionId, characterId: target.characterId, delta });
			// Standing with a faction nobody has heard of would give its name away: earning it is how the party hears.
			if (!f.known) await run(db, "UPDATE factions SET known = 1 WHERE id = ?", e.factionId);
			const ranks = reviveRanks(f.ranks);
			const was = rankIndex(ranks, before);
			const now = rankIndex(ranks, before + delta);
			out.lines.push(`${signed(delta)} standing with ${f.name}${now > was ? `: now ${ranks[now]!.name}` : now < was ? `: no longer ${ranks[was]!.name}` : ""}`);
		} else if (e.type === "heat") {
			if (!target.characterId) continue;
			const before = (await first<{ h: number }>(db, "SELECT heat AS h FROM characters WHERE id = ? AND campaign_id = ?", target.characterId, campaignId))?.h ?? 0;
			const delta = await changeHeat(c, campaignId, target.characterId, rollDice(e.amount, rng));
			if (!delta) continue;
			out.applied.push({ type: "heat", characterId: target.characterId, delta });
			out.lines.push(delta > 0 ? `Heat ${signed(delta)}` : `Heat cools by ${-delta}`);
			if (heatBand(before + delta) > heatBand(before)) await logEvent(c, { campaignId, kind: "heat.rose", summary: `${target.name} is now ${heatName(before + delta).toLowerCase()} (heat ${before + delta}). A thread to pick up.`, data: { characterId: target.characterId } });
		} else if (e.type === "contact") {
			const p = await first<{ name: string; role: string; known: number }>(db, "SELECT name, role, known FROM contacts WHERE id = ? AND campaign_id = ?", e.contactId, campaignId);
			if (!p || p.known) continue;
			await run(db, "UPDATE contacts SET known = 1 WHERE id = ?", e.contactId);
			out.applied.push({ type: "contact", contactId: e.contactId, name: p.name });
			out.lines.push(`A new contact: ${p.name}${p.role ? ` (${p.role})` : ""}`);
		} else if (e.type === "clock") {
			const ticked = await tickClock(c, e.clockId, rollDice(e.amount, rng));
			if (!ticked || !ticked.delta) continue;
			out.applied.push({ type: "clock", clockId: e.clockId, delta: ticked.delta, name: ticked.name });
			// A hidden clock moves without a word to the player.
			if (ticked.visible) out.lines.push(`${ticked.name}: ${ticked.filled} of ${ticked.size}`);
		} else if (e.type === "note") {
			if (!e.text.trim()) continue;
			out.applied.push({ type: "note", text: e.text });
			await logEvent(c, { campaignId, kind: "downtime.note", summary: `A thread to pick up (${target.name}): ${e.text}` });
		}
	}
	return out;
}

/** Puts back everything in the list, newest first. */
export async function undoApplied(c: Ctx, campaignId: string, applied: Applied[]): Promise<void> {
	const db = c.env.DB;
	for (const a of [...applied].reverse()) {
		if (a.type === "gold") await changeGold(c, campaignId, a.holder, -a.delta);
		else if (a.type === "days") await changeDays(c, campaignId, a.characterId, -a.delta);
		else if (a.type === "item") await changeItem(c, campaignId, a.holder, a.itemId, -a.delta);
		else if (a.type === "lore") await run(db, "DELETE FROM lore_reveals WHERE stage_id = ? AND audience = ?", a.stageId, a.audience);
		else if (a.type === "hex") await run(db, "UPDATE hex_state SET stage = ? WHERE map_id = ? AND col = ? AND row = ? AND stage = ?", a.from, a.mapId, a.col, a.row, a.to);
		else if (a.type === "recipe") await run(db, "UPDATE recipes SET known = 0 WHERE id = ? AND campaign_id = ?", a.recipeId, campaignId);
		else if (a.type === "box") await run(db, "UPDATE puzzle_boxes SET holder = NULL WHERE id = ? AND campaign_id = ?", a.boxId, campaignId);
		else if (a.type === "rep") await changeRep(c, a.factionId, a.characterId, -a.delta);
		else if (a.type === "heat") await changeHeat(c, campaignId, a.characterId, -a.delta);
		else if (a.type === "contact") await run(db, "UPDATE contacts SET known = 0 WHERE id = ? AND campaign_id = ?", a.contactId, campaignId);
		else if (a.type === "clock") await tickClock(c, a.clockId, -a.delta, true);
		else if (a.type === "project") {
			if (a.started) await run(db, "DELETE FROM projects WHERE id = ? AND campaign_id = ?", a.projectId, campaignId);
			else await run(db, "UPDATE projects SET days_done = MAX(0, days_done - ?), status = 'active', updated_at = ? WHERE id = ? AND campaign_id = ?", a.days, Date.now(), a.projectId, campaignId);
		}
	}
}
