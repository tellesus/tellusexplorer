// Puzzle boxes. The DM builds a box (or has one generated) and hands it to a character
// or the party's stash. Every move is sent here and checked here: the browser is shown
// how the puzzle stands, never how it is solved. Mounted under /api/campaigns/:cid.

import { Hono } from "hono";
import { z } from "zod";
import type { Effect } from "../../shared/effects.ts";
import { newId } from "../../shared/ids.ts";
import { HEX } from "../../shared/types.ts";
import { type App, type Ctx, HttpError, badRequest, cid, forbidden, notFound, readBody, requireDm } from "../../worker/app.ts";
import { all, first, run } from "../../worker/db.ts";
import { effectsSchema } from "../../worker/effectSchema.ts";
import { STASH, type Target, applyEffects, changeDays, changeItem, serverDice } from "../../worker/effects.ts";
import { logEvent } from "../../worker/events.ts";
import { type CharacterRow, loadCharacter, mayPlay, writeLedger } from "../characters/api.ts";
import { KINDS, KIND_LIST } from "./kinds/index.ts";
import { type BoxCard, type BoxDef, type BoxState, type BoxView, type Layer, type LayerState, type PuzzlesView, REQUIREMENT_HINTS, type Requirement, type RequirementView, blankLayerState, reviveState, sameWord } from "./rules.ts";

export const puzzlesApi = new Hono<App>();

interface BoxRow {
	id: string;
	campaign_id: string;
	name: string;
	description: string;
	inside: string;
	dm_notes: string;
	def: string;
	holder: string | null;
	layer: number;
	state: string;
	solved_at: number | null;
	version: number;
}
type Person = { id: string; name: string; owner_id: string };

const people = (c: Ctx): Promise<Person[]> => all<Person>(c.env.DB, "SELECT id, name, owner_id FROM characters WHERE campaign_id = ? ORDER BY created_at", cid(c));

/** May the viewer work on this box? Its holder's player may; anyone in the party may when it lies in the stash. */
function canPlay(c: Ctx, row: BoxRow, cast: Person[]): boolean {
	const v = c.get("viewer");
	if (v.isDm) return true;
	if (!row.holder || v.role === "spectator" || !v.userId) return false;
	if (row.holder === STASH) return true;
	return cast.find((p) => p.id === row.holder)?.owner_id === v.userId;
}

async function load(c: Ctx): Promise<{ row: BoxRow; def: BoxDef; state: BoxState; cast: Person[] }> {
	const row = await first<BoxRow>(c.env.DB, "SELECT * FROM puzzle_boxes WHERE id = ? AND campaign_id = ?", c.req.param("bid") ?? "", cid(c));
	// A box the DM has not handed out does not exist as far as anyone else can tell.
	if (!row || (!row.holder && !c.get("viewer").isDm)) throw notFound("No such puzzle box.");
	const def = JSON.parse(row.def) as BoxDef;
	return { row, def, state: reviveState(row.state, def), cast: await people(c) };
}

/** Which requirements of a layer are met right now. Some are things the player did; others are simply true or not. */
async function metNow(c: Ctx, row: BoxRow, layer: Layer, ls: LayerState, cast: Person[]): Promise<boolean[]> {
	const db = c.env.DB;
	const holderOwner = cast.find((p) => p.id === row.holder)?.owner_id ?? "";
	const out: boolean[] = [];
	for (const [i, r] of layer.requirements.entries()) {
		if (ls.met[i]) out.push(true);
		else if (r.type === "lore") out.push(!!(await first(db, "SELECT 1 AS n FROM lore_stages s JOIN lore_reveals r ON r.stage_id = s.id WHERE s.entry_id = ? AND (r.audience = 'party' OR r.audience = ?) LIMIT 1", r.entryId, holderOwner)));
		else if (r.type === "hex") out.push(((await first<{ stage: number }>(db, "SELECT stage FROM hex_state WHERE map_id = ? AND col = ? AND row = ?", r.mapId, r.col, r.row))?.stage ?? 0) >= HEX.visited);
		else if (r.type === "date") out.push(((await first<{ day: number }>(db, "SELECT day FROM campaigns WHERE id = ?", cid(c)))?.day ?? 0) >= r.day);
		else out.push(false);
	}
	return out;
}

function card(c: Ctx, row: BoxRow, def: BoxDef, state: BoxState, cast: Person[]): BoxCard {
	const v = c.get("viewer");
	const holder = cast.find((p) => p.id === row.holder);
	const layer = def.layers[row.layer];
	const waiting = !row.solved_at && !!layer && layer.requirements.some((r, i) => r.type === "partner" && !state.layers[row.layer]!.met[i]);
	return {
		id: row.id,
		name: row.name,
		description: row.description,
		holderId: row.holder,
		holderName: row.holder === STASH ? "The party's stash" : (holder?.name ?? (row.holder ? "Someone who has left" : "Not handed out")),
		layers: def.layers.length,
		opened: row.solved_at ? def.layers.length : row.layer,
		solved: !!row.solved_at,
		canPlay: canPlay(c, row, cast),
		wantsHand: waiting && v.role !== "spectator" && cast.some((p) => p.owner_id === v.userId && p.id !== row.holder),
	};
}

async function view(c: Ctx, row: BoxRow, def: BoxDef, state: BoxState, cast: Person[]): Promise<BoxView> {
	const v = c.get("viewer");
	const base = card(c, row, def, state, cast);
	const out: BoxView = { ...base, version: row.version, past: [] };
	if (base.canPlay) {
		out.past = def.layers.slice(0, base.opened).map((l, i) => ({ title: l.title, rewardText: l.rewardText, gave: state.layers[i]?.gave ?? [] }));
		if (row.solved_at) out.inside = row.inside;
		const layer = def.layers[row.layer];
		const ls = state.layers[row.layer];
		if (!row.solved_at && layer && ls) {
			const kind = KINDS[layer.kind];
			const met = await metNow(c, row, layer, ls, cast);
			const locked = ls.play === undefined && met.some((m) => !m);
			const now = Date.now();
			out.current = {
				title: layer.title,
				intro: layer.intro,
				kind: layer.kind,
				kindName: kind?.name ?? "A puzzle",
				requirements: layer.requirements.map((r, i): RequirementView => ({ type: r.type, clue: r.clue || REQUIREMENT_HINTS[r.type], met: ls.play !== undefined || met[i]! })),
				locked,
				hints: ls.hints,
				hintDays: layer.hintDays,
				jammedFor: Math.max(0, ls.jamUntil - now),
				triesLeft: layer.jam.tries > 0 ? layer.jam.tries - (ls.wrong % layer.jam.tries) : null,
			};
			if (!locked && kind) out.current.view = kind.show(layer.config, ls.play ?? kind.start(layer.config));
		}
	}
	if (v.isDm) out.dm = { def, inside: row.inside, dmNotes: row.dm_notes, answers: def.layers.map((l) => KINDS[l.kind]?.answer(l.config) ?? "") };
	return out;
}

/** Writes a box back, but only if nobody else has since. */
async function save(c: Ctx, row: BoxRow, state: BoxState, version: number | undefined): Promise<void> {
	const stale = "The box changed a moment ago. It has been reloaded.";
	if (version !== undefined && version !== row.version) throw new HttpError(409, stale);
	const changed = await run(
		c.env.DB,
		"UPDATE puzzle_boxes SET state = ?, layer = ?, solved_at = ?, holder = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
		JSON.stringify(state),
		row.layer,
		row.solved_at,
		row.holder,
		Date.now(),
		row.id,
		row.version,
	);
	if (!changed) throw new HttpError(409, stale);
	row.version += 1;
}

/**
 * Who a box's costs and rewards fall to: the character holding it, or, for a box in the
 * stash, whichever of their characters the player says is working on it. The DM working
 * on a stash box with no character named sends its rewards to the stash.
 */
async function actor(c: Ctx, row: BoxRow, cast: Person[], characterId: string | undefined): Promise<{ target: Target; character: CharacterRow | null }> {
	const id = row.holder !== STASH ? row.holder : characterId;
	if (!id || !cast.some((p) => p.id === id)) {
		if (c.get("viewer").isDm) return { target: { campaignId: cid(c), characterId: null, userId: null, name: "The party" }, character: null };
		throw badRequest("Choose which of your characters is working on it.");
	}
	const ch = await loadCharacter(c, id);
	if (row.holder === STASH && !mayPlay(c, ch)) throw forbidden("That is not your character.");
	return { target: { campaignId: cid(c), characterId: ch.id, userId: ch.owner_id, name: ch.name }, character: ch };
}

/** Opens the current layer: its reward is given, and the next layer (or the inside of the box) is reached. */
async function openLayer(c: Ctx, row: BoxRow, def: BoxDef, state: BoxState, target: Target): Promise<string[]> {
	const layer = def.layers[row.layer]!;
	const ls = state.layers[row.layer]!;
	const res = await applyEffects(c, target, layer.reward, serverDice);
	ls.solved = true;
	ls.gave = res.lines;
	row.layer += 1;
	const last = row.layer >= def.layers.length;
	if (last) row.solved_at = Date.now();
	await logEvent(c, {
		campaignId: cid(c),
		kind: last ? "puzzle.opened" : "puzzle.layer",
		summary: last ? `${row.name} is open.${res.lines.length ? ` (${res.lines.join(", ")})` : ""}` : `A layer of ${row.name} gave way.${res.lines.length ? ` (${res.lines.join(", ")})` : ""}`,
		audience: row.holder === STASH || !target.userId ? "party" : target.userId,
		data: { boxId: row.id },
	});
	return res.lines;
}

// ---------- reading ----------

puzzlesApi.get("/puzzles", async (c) => {
	const v = c.get("viewer");
	const cast = await people(c);
	const rows = await all<BoxRow>(c.env.DB, "SELECT * FROM puzzle_boxes WHERE campaign_id = ? ORDER BY created_at DESC", cid(c));
	const out: PuzzlesView = {
		boxes: rows
			.filter((r) => v.isDm || r.holder)
			.map((r) => {
				const def = JSON.parse(r.def) as BoxDef;
				return card(c, r, def, reviveState(r.state, def), cast);
			}),
	};
	if (v.isDm) out.characters = cast.map((p) => ({ id: p.id, name: p.name }));
	return c.json(out);
});

puzzlesApi.get("/puzzles/:bid", async (c) => {
	const { row, def, state, cast } = await load(c);
	return c.json(await view(c, row, def, state, cast));
});

// ---------- the DM's editor ----------

const clue = z.string().max(300).default("");
const requirementSchema: z.ZodType<Requirement> = z.discriminatedUnion("type", [
	z.object({ type: z.literal("item"), itemId: z.string().min(1).max(40), consume: z.boolean().default(true), clue }),
	z.object({ type: z.literal("lore"), entryId: z.string().min(1).max(40), clue }),
	z.object({ type: z.literal("hex"), mapId: z.string().min(1).max(40), col: z.number().int().min(0).max(200), row: z.number().int().min(0).max(200), clue }),
	z.object({ type: z.literal("word"), words: z.array(z.string().trim().min(1).max(60)).min(1).max(8), clue }),
	z.object({ type: z.literal("date"), day: z.number().int().min(0).max(10_000_000), clue }),
	z.object({ type: z.literal("partner"), clue }),
]) as z.ZodType<Requirement>;

const layerSchema = z.object({
	title: z.string().trim().max(80).default(""),
	intro: z.string().max(4000).default(""),
	kind: z.string().max(20),
	config: z.unknown(),
	requirements: z.array(requirementSchema).max(6).default([]),
	reward: effectsSchema.default([]),
	rewardText: z.string().max(2000).default(""),
	hints: z.array(z.string().trim().min(1).max(500)).max(8).default([]),
	hintDays: z.number().int().min(0).max(30).default(1),
	jam: z.object({ tries: z.number().int().min(0).max(50), minutes: z.number().int().min(1).max(1440) }).default({ tries: 0, minutes: 10 }),
});
const boxSchema = z.object({
	name: z.string().trim().min(1).max(80),
	description: z.string().max(2000).default(""),
	inside: z.string().max(8000).default(""),
	dmNotes: z.string().max(8000).default(""),
	layers: z.array(layerSchema).min(1).max(8),
});

/** Each kind checks and tidies its own settings; a layer that would be unsolvable is refused here. */
function checkedLayers(layers: z.infer<typeof layerSchema>[]): Layer[] {
	return layers.map((l, i) => {
		const kind = KINDS[l.kind];
		if (!kind) throw badRequest(`Layer ${i + 1}: there is no such kind of puzzle.`);
		const config = kind.check(l.config);
		if (typeof config === "string") throw badRequest(`Layer ${i + 1}: ${config}`);
		return { ...l, config };
	});
}

puzzlesApi.post("/puzzles", async (c) => {
	requireDm(c);
	const body = await readBody(c, boxSchema);
	const def: BoxDef = { layers: checkedLayers(body.layers) };
	const id = newId();
	const now = Date.now();
	await run(c.env.DB, "INSERT INTO puzzle_boxes (id, campaign_id, name, description, inside, dm_notes, def, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", id, cid(c), body.name, body.description, body.inside, body.dmNotes, JSON.stringify(def), now, now);
	return c.json({ id });
});

puzzlesApi.patch("/puzzles/:bid", async (c) => {
	requireDm(c);
	const { row, state } = await load(c);
	const body = await readBody(c, boxSchema);
	const def: BoxDef = { layers: checkedLayers(body.layers) };
	// Layers already opened stay open; a layer still shut starts again, since its puzzle may have changed.
	let open = 0;
	while (open < def.layers.length && open < row.layer && state.layers[open]?.solved) open++;
	const next: BoxState = { layers: def.layers.map((l, i) => (i < open ? { ...blankLayerState(l), ...state.layers[i]! } : blankLayerState(l))) };
	const solvedAt = open >= def.layers.length ? (row.solved_at ?? Date.now()) : null;
	await run(
		c.env.DB,
		"UPDATE puzzle_boxes SET name = ?, description = ?, inside = ?, dm_notes = ?, def = ?, state = ?, layer = ?, solved_at = ?, version = version + 1, updated_at = ? WHERE id = ?",
		body.name,
		body.description,
		body.inside,
		body.dmNotes,
		JSON.stringify(def),
		JSON.stringify(next),
		Math.min(open, def.layers.length),
		solvedAt,
		Date.now(),
		row.id,
	);
	return c.json({ ok: true });
});

puzzlesApi.delete("/puzzles/:bid", async (c) => {
	requireDm(c);
	const { row } = await load(c);
	await run(c.env.DB, "DELETE FROM puzzle_boxes WHERE id = ?", row.id);
	await logEvent(c, { campaignId: cid(c), kind: "puzzle.removed", summary: `The puzzle box ${row.name} was removed.` });
	return c.json({ ok: true });
});

// A simple box in two clicks: one layer, made by the kind's own generator.
const MATERIALS = ["Brass", "Blackwood", "Bone", "Copper", "Smoked-glass", "Iron", "Ivory", "Tarnished silver"];
const SHAPES = ["puzzle box", "casket", "cylinder", "reliquary", "strongbox", "cube"];
const LOOKS: Record<string, string> = {
	riddle: "Fine letters are etched round the lid, worn smooth where other fingers have traced them.",
	sequence: "A row of studs runs along one face, each stamped with a different symbol.",
	lattice: "One face is a grid of small runes. Some of them glow.",
	rings: "Rings of symbols are set one inside the other under a small notch, and each of them turns.",
};

puzzlesApi.post("/puzzles/generate", async (c) => {
	requireDm(c);
	const body = await readBody(
		c,
		z.object({
			kind: z.string().max(20).default(""),
			level: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1),
			to: z.string().max(40).nullable().default(null),
			name: z.string().trim().max(80).default(""),
			gold: z.number().int().min(0).max(1_000_000).default(0),
			itemId: z.string().max(40).default(""),
		}),
	);
	const kind = body.kind ? KINDS[body.kind] : KIND_LIST[serverDice.d(KIND_LIST.length) - 1];
	if (!kind) throw badRequest("There is no such kind of puzzle.");
	if (body.to && body.to !== STASH) await loadCharacter(c, body.to);
	const config = kind.check(kind.generate(body.level, serverDice));
	if (typeof config === "string") throw badRequest("That puzzle could not be made. Try again.");
	const reward: Effect[] = [];
	if (body.gold) reward.push({ type: "gold", amount: String(body.gold) });
	if (body.itemId) reward.push({ type: "item", itemId: body.itemId, qty: "1" });
	const guess = kind.id === "riddle" || kind.id === "sequence";
	const layer: Layer = {
		title: "",
		intro: LOOKS[kind.id] ?? "",
		kind: kind.id,
		config,
		requirements: [],
		reward,
		rewardText: "Something inside lets go, and the lid lifts.",
		hints: [],
		hintDays: 1,
		jam: { tries: guess ? (kind.id === "riddle" ? 5 : 10) : 0, minutes: 10 },
	};
	const name = body.name || `${MATERIALS[serverDice.d(MATERIALS.length) - 1]} ${SHAPES[serverDice.d(SHAPES.length) - 1]}`;
	const id = newId();
	const now = Date.now();
	await run(
		c.env.DB,
		"INSERT INTO puzzle_boxes (id, campaign_id, name, description, def, holder, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
		id,
		cid(c),
		name,
		`A small ${name.toLowerCase()}, heavier than it looks.`,
		JSON.stringify({ layers: [layer] } satisfies BoxDef),
		body.to,
		now,
		now,
	);
	if (body.to) await announce(c, id, name, body.to);
	return c.json({ id, name });
});

// A ready-made puzzle for one layer of the editor. The generators stay on the server so that no browser carries their answers.
puzzlesApi.post("/puzzles/sample", async (c) => {
	requireDm(c);
	const body = await readBody(c, z.object({ kind: z.string().max(20), level: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(1) }));
	const kind = KINDS[body.kind];
	if (!kind) throw badRequest("There is no such kind of puzzle.");
	return c.json({ config: kind.generate(body.level, serverDice) });
});

async function announce(c: Ctx, boxId: string, name: string, to: string): Promise<void> {
	const ch = to === STASH ? null : await first<{ name: string; owner_id: string }>(c.env.DB, "SELECT name, owner_id FROM characters WHERE id = ? AND campaign_id = ?", to, cid(c));
	await logEvent(c, { campaignId: cid(c), kind: "puzzle.given", summary: ch ? `${ch.name} now holds a puzzle box: ${name}.` : `A puzzle box was put in the party's stash: ${name}.`, audience: ch ? ch.owner_id : "party", data: { boxId } });
}

// ---------- changing hands ----------

puzzlesApi.post("/puzzles/:bid/give", async (c) => {
	const { row, state, cast } = await load(c);
	const v = c.get("viewer");
	const body = await readBody(c, z.object({ to: z.string().max(40).nullable() }));
	const mine = cast.find((p) => p.id === row.holder)?.owner_id === v.userId && v.role !== "spectator";
	// Its holder may pass it on; from the stash, a player may take it for a character of their own.
	const taking = row.holder === STASH && !!body.to && body.to !== STASH && cast.find((p) => p.id === body.to)?.owner_id === v.userId && v.role !== "spectator";
	if (!v.isDm && !mine && !taking) throw forbidden("Only whoever holds a box, or the DM, can hand it on.");
	if (body.to === null && !v.isDm) throw forbidden("Only the DM can take a box out of play.");
	if (body.to && body.to !== STASH && !cast.some((p) => p.id === body.to)) throw badRequest("No such character.");
	if (body.to === row.holder) return c.json({ ok: true });
	row.holder = body.to;
	await save(c, row, state, undefined);
	if (body.to) await announce(c, row.id, row.name, body.to);
	return c.json({ ok: true });
});

// ---------- working on it ----------

/** The layer being worked on, for someone allowed to work on it. */
function workable(c: Ctx, row: BoxRow, def: BoxDef, state: BoxState, cast: Person[]): { layer: Layer; ls: LayerState } {
	if (!canPlay(c, row, cast)) throw forbidden("Only whoever holds this box can work on it.");
	const layer = def.layers[row.layer];
	const ls = state.layers[row.layer];
	if (row.solved_at || !layer || !ls) throw badRequest("This box is already open.");
	return { layer, ls };
}

puzzlesApi.post("/puzzles/:bid/move", async (c) => {
	const { row, def, state, cast } = await load(c);
	const body = await readBody(c, z.object({ version: z.number().int(), move: z.unknown(), characterId: z.string().optional() }));
	const { layer, ls } = workable(c, row, def, state, cast);
	const kind = KINDS[layer.kind];
	if (!kind) throw badRequest("This layer's puzzle is of a kind that no longer exists. Ask your DM.");
	if (ls.play === undefined && (await metNow(c, row, layer, ls, cast)).some((m) => !m)) throw badRequest("This layer is still held shut.");
	const now = Date.now();
	if (ls.jamUntil > now) throw badRequest(`The mechanism has seized. It should loosen in about ${Math.ceil((ls.jamUntil - now) / 60_000)} minute${ls.jamUntil - now > 60_000 ? "s" : ""}.`);
	const res = kind.move(layer.config, ls.play ?? kind.start(layer.config), body.move);
	if (typeof res === "string") throw badRequest(res);
	ls.play = res.state;
	let say = res.say ?? "";
	if (res.wrong) {
		ls.wrong += 1;
		if (layer.jam.tries > 0 && ls.wrong % layer.jam.tries === 0) {
			ls.jamUntil = now + layer.jam.minutes * 60_000;
			say += ` Something inside catches: the mechanism has seized for ${layer.jam.minutes} minute${layer.jam.minutes === 1 ? "" : "s"}.`;
		}
	}
	let gave: string[] = [];
	if (res.solved) gave = await openLayer(c, row, def, state, (await actor(c, row, cast, body.characterId)).target);
	await save(c, row, state, body.version);
	return c.json({ say, solved: res.solved, gave, box: await view(c, row, def, state, cast) });
});

// Meeting something a layer needs: fitting an item, or saying a word. The DM may simply declare any of them met.
puzzlesApi.post("/puzzles/:bid/fit", async (c) => {
	const { row, def, state, cast } = await load(c);
	const body = await readBody(c, z.object({ version: z.number().int(), index: z.number().int().min(0).max(5), itemId: z.string().optional(), word: z.string().max(100).optional(), force: z.boolean().default(false), characterId: z.string().optional() }));
	const { layer, ls } = workable(c, row, def, state, cast);
	const need = layer.requirements[body.index];
	if (!need) throw badRequest("This layer needs no such thing.");
	let ok = false;
	let say = "";
	if (body.force) {
		requireDm(c);
		ok = true;
	} else if (need.type === "item") {
		const who = await actor(c, row, cast, body.characterId);
		const from = who.target.characterId ?? STASH;
		const have = body.itemId ? ((await first<{ qty: number }>(c.env.DB, "SELECT qty FROM inventory WHERE campaign_id = ? AND holder = ? AND item_id = ?", cid(c), from, body.itemId))?.qty ?? 0) : 0;
		if (!body.itemId || have < 1) throw badRequest("Choose something you are carrying.");
		ok = body.itemId === need.itemId;
		if (ok && need.consume) await changeItem(c, cid(c), from, need.itemId, -1);
		say = ok ? (need.consume ? "It fits, and the box closes round it." : "It fits.") : "It does not fit.";
	} else if (need.type === "word") {
		ok = need.words.some((w) => sameWord(w, body.word ?? ""));
		say = ok ? "Something inside answers." : "Nothing happens.";
	} else throw badRequest("That is not something you can simply do.");
	if (ok) {
		ls.met[body.index] = true;
		await save(c, row, state, body.version);
	}
	return c.json({ ok, say, box: await view(c, row, def, state, cast) });
});

// A second character lends a hand. Anyone in the party may, for a box they can see.
puzzlesApi.post("/puzzles/:bid/hand", async (c) => {
	const { row, def, state, cast } = await load(c);
	const body = await readBody(c, z.object({ characterId: z.string() }));
	const helper = await loadCharacter(c, body.characterId);
	if (!mayPlay(c, helper)) throw forbidden("That is not your character.");
	if (helper.id === row.holder) throw badRequest("It needs someone other than whoever is holding it.");
	const layer = def.layers[row.layer];
	const ls = state.layers[row.layer];
	const at = layer && ls && !row.solved_at ? layer.requirements.findIndex((r, i) => r.type === "partner" && !ls.met[i]) : -1;
	if (at < 0 || !ls) throw badRequest("This box is not waiting for a second pair of hands.");
	ls.met[at] = true;
	ls.helper = helper.id;
	await save(c, row, state, undefined);
	const holder = cast.find((p) => p.id === row.holder);
	await logEvent(c, { campaignId: cid(c), kind: "puzzle.hand", summary: `${helper.name} lent a hand with ${row.name}.`, audience: holder ? holder.owner_id : "party", data: { boxId: row.id } });
	return c.json({ ok: true });
});

// A hint: the DM's own, in order, then the puzzle's. It costs the layer's price in downtime days unless the DM gives it.
puzzlesApi.post("/puzzles/:bid/hint", async (c) => {
	const { row, def, state, cast } = await load(c);
	const body = await readBody(c, z.object({ version: z.number().int(), free: z.boolean().default(false), characterId: z.string().optional() }));
	const { layer, ls } = workable(c, row, def, state, cast);
	if (body.free) requireDm(c);
	const kind = KINDS[layer.kind];
	const n = ls.hints.length;
	let text = layer.hints[n];
	if (!text) {
		// The puzzle's own hints speak of how it stands, so there is none until it can be seen.
		if (!kind || (ls.play === undefined && (await metNow(c, row, layer, ls, cast)).some((m) => !m))) throw badRequest("There is nothing more to learn about it until it is unlocked.");
		text = kind.hint(layer.config, ls.play ?? kind.start(layer.config), n - layer.hints.length);
	}
	if (ls.hints.length >= 12) throw badRequest("There is nothing more to learn by staring at it.");
	if (!body.free && layer.hintDays > 0) {
		const who = await actor(c, row, cast, body.characterId);
		if (who.character) {
			if (who.character.days < layer.hintDays) throw badRequest(`Studying it takes ${layer.hintDays} downtime day${layer.hintDays === 1 ? "" : "s"} and ${who.character.name} has ${who.character.days}.`);
			const delta = await changeDays(c, cid(c), who.character.id, -layer.hintDays);
			await writeLedger(c, { character: who.character, title: `Studied a puzzle box: ${row.name}`, detail: { lines: ["Learned something about how it works."], applied: [{ type: "days", characterId: who.character.id, delta }] } });
		}
	}
	ls.hints.push(text);
	await save(c, row, state, body.version);
	return c.json({ hint: text, box: await view(c, row, def, state, cast) });
});

// The DM's hand on a stuck box: free a seized lock, set the layer back to its start, or simply open it.
puzzlesApi.post("/puzzles/:bid/nudge", async (c) => {
	requireDm(c);
	const { row, def, state, cast } = await load(c);
	const body = await readBody(c, z.object({ action: z.enum(["open", "unjam", "reset"]) }));
	const { layer, ls } = workable(c, row, def, state, cast);
	if (body.action === "unjam") {
		ls.jamUntil = 0;
		ls.wrong = 0;
	} else if (body.action === "reset") {
		Object.assign(ls, blankLayerState(layer), { hints: ls.hints });
		delete ls.play;
	} else {
		const holder = cast.find((p) => p.id === row.holder);
		await openLayer(c, row, def, state, { campaignId: cid(c), characterId: holder?.id ?? null, userId: holder?.owner_id ?? null, name: holder?.name ?? "The party" });
	}
	await save(c, row, state, undefined);
	return c.json({ box: await view(c, row, def, state, cast) });
});
