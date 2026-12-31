// Bastions: the typed way in to the Bastionmaker engine, plus what this app adds on top.
// A bastion is one plain object. Every change to it is an "action" applied by `apply`,
// which runs the same in the browser (so the screen answers at once) and on the server
// (which has the last word). Anything with dice in it happens only on the server.

import artList from "../../content/bastion-art.json";
import * as D from "./data.ts";
import * as E from "./engine.ts";

// ---------- shapes ----------

export type Space = "Cramped" | "Roomy" | "Vast";
export const SPACES: Space[] = ["Cramped", "Roomy", "Vast"];
/** A facility stands on a square of 5-foot squares: 2 x 2, 4 x 4 or 6 x 6. */
export const SIDE: Record<Space, number> = { Cramped: 2, Roomy: 4, Vast: 6 };

export interface Ask {
	k: string;
	label: string;
	num?: boolean;
	choices?: string[];
}
export interface OrderOption {
	order: string;
	name: string;
	text: string;
	days: number;
	cost: number;
	fx: string;
	minLevel?: number;
	ask?: Ask[];
	pick?: Array<{ name: string; size?: string; cost?: number; days?: number }>;
	pickCustom?: boolean;
}
export interface ConfigDef {
	k: string;
	label: string;
	count: number;
	vastCount?: number;
	repeat?: boolean;
	choices: string[];
}
export interface FacilityDef {
	key: string;
	name: string;
	src: string;
	level: number;
	space: Space;
	hirelings: number;
	prereq: Array<string | string[]>;
	options: OrderOption[];
	passives: Array<{ name: string; text: string }>;
	desc: string;
	config?: ConfigDef[];
	enlarge?: { to: Space; cost: number; text: string; hirelings?: number };
	multiple?: boolean;
	houses?: number;
	housesVast?: number;
	capacity?: number;
	capacityVast?: number;
	occupantKind?: "creature" | "construct" | "entity" | "animal";
	lieutenants?: boolean;
	alwaysHaunted?: boolean;
	/** Takes up no room, so it never stands on the plan. */
	noMap?: boolean;
}

export interface Occupant {
	id: string;
	name: string;
	size?: string;
	defender?: boolean;
}
export interface ActiveOrder {
	opt: number;
	order: string;
	name: string;
	daysLeft: number;
	total: number;
	cost: number;
	what: string;
}
export interface Special {
	id: string;
	key: string;
	label: string;
	enlarged: boolean;
	haunted: boolean;
	config: Record<string, string[]>;
	hirelings: string[];
	order: ActiveOrder | null;
	offline: number;
	defenders?: number;
	occupants?: Occupant[];
	lieutenants?: number;
	stocked?: boolean;
}
export interface Basic {
	id: string;
	type: string;
	space: Space;
	label: string;
	build?: { kind: "add" | "enlarge"; to?: Space; daysLeft: number };
}
export interface Placement {
	x: number;
	y: number;
	/** Which floor. */
	f: number;
	/** Quarter turns, 0 to 3. */
	r: number;
}
export interface LogLine {
	t: number;
	d: number;
	k: string;
	m: string;
}
export type Pending = { type: "criminal"; specId: string; bribe: number } | { type: "opportunity" } | { type: "aid" } | { type: "chooseEvent"; rolls: number[] };

export interface Bastion {
	v: number;
	name: string;
	player: string;
	character: string;
	level: number;
	traits: Record<string, boolean>;
	memberships: string[];
	gold: number;
	settings: { turnDays: number; haunted: boolean };
	turn: number;
	day: number;
	basics: Basic[];
	specials: Special[];
	extraDefenders: number;
	walls: { built: number; queue: Array<{ squares: number; daysLeft: number }>; enclosed: boolean };
	inventory: Array<{ id: string; text: string }>;
	effects: Array<{ id: string; text: string; expires: number }>;
	flags: Record<string, unknown>;
	notes: string;
	log: LogLine[];
	pending: Pending | null;
	plan: { w: number; h: number; floors: string[]; placed: Record<string, Placement> };
}

export interface TurnPlan {
	mode: "orders" | "maintain";
	days?: number;
	orders?: Record<string, { opt: number | ""; input?: Record<string, string | number> }>;
}
export interface Rng {
	d: (n: number) => number;
}

// ---------- the book ----------

export const FACILITIES = D.FACILITIES as FacilityDef[];
export const FACILITY_BY_KEY = D.FACILITY_BY_KEY as Record<string, FacilityDef>;
export const SOURCES = D.SOURCES as Record<string, string>;
export const TRAITS = D.TRAITS as Record<string, string>;
export const MEMBERSHIPS = D.MEMBERSHIPS as Record<string, string>;
export const BASIC_TYPES = D.BASIC_TYPES as string[];
export const BASIC_ADD = D.BASIC_ADD as Record<Space, { cost: number; days: number }>;
export const BASIC_ENLARGE = D.BASIC_ENLARGE as Partial<Record<Space, { to: Space; cost: number; days: number }>>;
export const WALL = D.WALL as { cost: number; days: number };
export const SLOT_LEVELS = [5, 9, 13, 17];

export const newBastion = (init: Partial<Bastion> = {}): Bastion => E.newBastion(init) as Bastion;
export const defOf = (s: Special): FacilityDef => E.defOf(s) as FacilityDef;
export const specName = (s: Special): string => E.specName(s) as string;
export const specSpace = (s: Special): Space => E.specSpace(s) as Space;
export const hirelingCount = (s: Special): number => E.hirelingCount(s) as number;
export const housingCap = (s: Special): number => E.housingCap(s) as number;
export const configCount = (s: Special, c: ConfigDef): number => E.configCount(s, c) as number;
export const slotsForLevel = (level: number): number => E.slotsForLevel(level) as number;
export const blockers = (b: Bastion, def: FacilityDef): string[] => E.blockers(b, def) as string[];
export const prereqText = (def: FacilityDef): string => E.prereqText(def) as string;
export const defenderCount = (b: Bastion): number => E.defenderCount(b) as number;
export const canOrder = (b: Bastion, s: Special): string => E.canOrder(b, s) as string;
export const optionsFor = (b: Bastion, s: Special): Array<OrderOption & { i: number; locked: string }> => E.optionsFor(b, s);
export const orderCost = (b: Bastion, s: Special, o: OrderOption, input: Record<string, string | number> = {}): number => E.orderCost(b, s, o, input) as number;
export const orderDays = (o: OrderOption, input: Record<string, string | number> = {}): number => E.orderDays(o, input) as number;
export const eventName = (roll: number): string => E.eventName(roll) as string;
export const takeTurn = (b: Bastion, plan: TurnPlan, rng: Rng): string[] => E.takeTurn(b, plan, rng) as string[];
export const resolvePending = (b: Bastion, choice: string | number, rng: Rng): string[] => E.resolvePending(b, choice, rng) as string[];

export interface BastionSummary {
	character: string;
	level: number;
	turn: number;
	day: number;
	gold: number;
	defenders: number;
	specials: string[];
	basics: number;
	pending: boolean;
}
export function summary(b: Bastion): BastionSummary {
	return { character: b.character, level: b.level, turn: b.turn, day: b.day, gold: b.gold, defenders: defenderCount(b), specials: b.specials.map((s) => defOf(s)?.name).filter(Boolean), basics: b.basics.length, pending: !!b.pending };
}

// ---------- pictures ----------

const ART = new Set(artList as string[]);
const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** The picture for a facility at a size, or the nearest size that has one, or null (the room is then drawn plainly). */
export function artFor(key: string, space: Space): string | null {
	for (const s of [space, "Roomy", "Vast", "Cramped"] as Space[]) {
		const name = `${slug(key)}-${s.toLowerCase()}`;
		if (ART.has(name)) return `/bastion/${name}.webp`;
	}
	return null;
}
export const basicArtKey = (type: string): string => slug(type);

// ---------- the plan (where things stand) ----------

/** One thing that can stand on the plan. */
export interface Piece {
	id: string;
	kind: "special" | "basic";
	name: string;
	/** What it is, for its picture: a facility key or a basic room's type. */
	art: string;
	space: Space;
	side: number;
	building: number;
	spec?: Special;
	basic?: Basic;
}
export function pieces(b: Bastion): Piece[] {
	const out: Piece[] = [];
	for (const f of b.basics) out.push({ id: f.id, kind: "basic", name: f.label || f.type, art: basicArtKey(f.type), space: f.space, side: SIDE[f.space], building: f.build?.daysLeft ?? 0, basic: f });
	for (const s of b.specials) {
		const def = defOf(s);
		if (!def || def.noMap) continue;
		const space = specSpace(s);
		out.push({ id: s.id, kind: "special", name: specName(s), art: s.key, space, side: SIDE[space], building: 0, spec: s });
	}
	return out;
}
export const pieceById = (b: Bastion, id: string): Piece | undefined => pieces(b).find((p) => p.id === id);

/** Why a square of this size cannot stand at this spot (empty = it can). `except` is the piece being moved. */
export function areaProblem(b: Bastion, side: number, at: { x: number; y: number; f: number }, except?: string, all: Piece[] = pieces(b)): string {
	if (!Number.isInteger(at.x) || !Number.isInteger(at.y) || !Number.isInteger(at.f)) return "That is not on the grid.";
	if (at.f < 0 || at.f >= b.plan.floors.length) return "No such floor.";
	if (at.x < 0 || at.y < 0 || at.x + side > b.plan.w || at.y + side > b.plan.h) return "That is off the edge of the grounds.";
	for (const other of all) {
		if (other.id === except) continue;
		const o = b.plan.placed[other.id];
		if (!o || o.f !== at.f) continue;
		if (at.x < o.x + other.side && o.x < at.x + side && at.y < o.y + other.side && o.y < at.y + side) return `${other.name} is in the way.`;
	}
	return "";
}

/** Why a piece cannot stand at this spot (empty = it can). */
export function placeProblem(b: Bastion, id: string, at: { x: number; y: number; f: number }, all: Piece[] = pieces(b)): string {
	const me = all.find((p) => p.id === id);
	if (!me) return "No such facility.";
	return areaProblem(b, me.side, at, id, all);
}

/** The first free spot for a piece on a floor, scanning from the middle outwards; null if the floor is full. */
export function freeSpot(b: Bastion, id: string, f = 0): { x: number; y: number; f: number } | null {
	const all = pieces(b);
	const me = all.find((p) => p.id === id);
	if (!me) return null;
	const cx = Math.floor((b.plan.w - me.side) / 2);
	const cy = Math.floor((b.plan.h - me.side) / 2);
	let best: { x: number; y: number; f: number } | null = null;
	let bestD = Infinity;
	for (let y = 0; y + me.side <= b.plan.h; y++) {
		for (let x = 0; x + me.side <= b.plan.w; x++) {
			const d = Math.abs(x - cx) + Math.abs(y - cy);
			if (d < bestD && !placeProblem(b, id, { x, y, f }, all)) {
				best = { x, y, f };
				bestD = d;
			}
		}
	}
	return best;
}

/** After a facility grows, it stays if it still fits and goes back to the tray if not. */
function refit(b: Bastion, id: string): void {
	const at = b.plan.placed[id];
	if (at && placeProblem(b, id, at)) delete b.plan.placed[id];
}

// ---------- actions ----------

export type Action =
	| { type: "set"; name?: string; character?: string; level?: number; notes?: string; haunted?: boolean; turnDays?: number }
	| { type: "trait"; k: string; on: boolean }
	| { type: "membership"; k: string; on: boolean }
	| { type: "gold"; amount: number; why?: string }
	| { type: "addSpecial"; key: string; id?: string; at?: Placement; force?: boolean }
	| { type: "removeSpecial"; id: string }
	| { type: "enlargeSpecial"; id: string }
	| { type: "special"; id: string; label?: string; defenders?: number; lieutenants?: number; stocked?: boolean; haunted?: boolean }
	| { type: "hireling"; id: string; i: number; name: string }
	| { type: "config"; id: string; k: string; i: number; value: string }
	| { type: "addOccupant"; id: string; name: string; size?: string }
	| { type: "rmOccupant"; id: string; oid: string }
	| { type: "occupantDefender"; id: string; oid: string; on: boolean }
	| { type: "cancelOrder"; id: string }
	| { type: "addBasic"; kind: string; space: Space; id?: string; at?: Placement; free?: boolean }
	| { type: "enlargeBasic"; id: string }
	| { type: "removeBasic"; id: string }
	| { type: "basic"; id: string; kind?: string; label?: string }
	| { type: "walls"; squares: number }
	| { type: "enclosed"; on: boolean }
	| { type: "place"; id: string; x: number; y: number; f: number; r: number }
	| { type: "unplace"; id: string }
	| { type: "addFloor"; name: string }
	| { type: "renameFloor"; f: number; name: string }
	| { type: "removeFloor"; f: number }
	| { type: "rmItem"; id: string }
	| { type: "rmEffect"; id: string }
	| { type: "note"; text: string };

const text = (s: unknown, max: number): string => String(s ?? "").trim().slice(0, max);
const whole = (n: unknown, lo: number, hi: number): number => Math.min(hi, Math.max(lo, Math.floor(Number(n) || 0)));
const quiet: Rng = { d: (n) => Math.ceil(n / 2) };

/**
 * Make one change. Returns "" when it is done, or the reason it cannot be. `isDm` lifts
 * the limits a DM may waive (slots, prerequisites, free building, hauntings). `rng` is
 * only used for the one roll in building (whether a new facility in a haunted bastion is
 * haunted); the browser passes none and the server's answer replaces its guess.
 */
export function apply(b: Bastion, a: Action, who: { isDm: boolean }, rng: Rng = quiet): string {
	const spec = (id: string): Special | undefined => b.specials.find((s) => s.id === id);
	const basic = (id: string): Basic | undefined => b.basics.find((f) => f.id === id);
	const placeNew = (id: string, at: Placement | undefined): void => {
		const spot = at && !placeProblem(b, id, at) ? at : null;
		if (spot) b.plan.placed[id] = { x: spot.x, y: spot.y, f: spot.f, r: whole(spot.r, 0, 3) };
	};
	switch (a.type) {
		case "set": {
			if (a.name !== undefined) b.name = text(a.name, 80) || b.name;
			if (a.character !== undefined) b.character = text(a.character, 80);
			if (a.level !== undefined) b.level = whole(a.level, 1, 20);
			if (a.notes !== undefined) b.notes = String(a.notes).slice(0, 8000);
			if (a.haunted !== undefined) {
				if (!who.isDm) return "Only the DM decides whether a bastion is haunted.";
				b.settings.haunted = !!a.haunted;
			}
			if (a.turnDays !== undefined) b.settings.turnDays = whole(a.turnDays, 1, 60);
			return "";
		}
		case "trait":
			if (!(a.k in TRAITS)) return "No such trait.";
			if (a.on) b.traits[a.k] = true;
			else delete b.traits[a.k];
			return "";
		case "membership":
			if (!(a.k in MEMBERSHIPS)) return "No such group.";
			b.memberships = b.memberships.filter((m) => m !== a.k);
			if (a.on) b.memberships.push(a.k);
			return "";
		case "gold": {
			const amount = Math.round(Number(a.amount) || 0);
			if (!amount) return "Say how much.";
			b.gold += amount;
			E.addLog(b, "gold", `${amount > 0 ? "Paid in" : "Taken out"}: ${Math.abs(amount)} GP${a.why ? ` (${text(a.why, 120)})` : ""}.`);
			return "";
		}
		case "addSpecial": {
			const def = FACILITY_BY_KEY[a.key];
			if (!def) return "No such facility.";
			const waive = who.isDm && a.force;
			if (!waive) {
				if (b.specials.length >= slotsForLevel(b.level)) return b.level < 5 ? "Special facilities start at level 5." : `A level ${b.level} character has room for ${slotsForLevel(b.level)} special facilities.`;
				const why = blockers(b, def);
				if (why.length) return `${def.name}: ${why.join("; ")}.`;
			}
			if (a.id && (spec(a.id) || basic(a.id))) return "That is already built.";
			const s = E.addSpecial(b, a.key, rng) as Special;
			if (a.id) s.id = text(a.id, 16);
			placeNew(s.id, a.at);
			return "";
		}
		case "removeSpecial":
			if (!spec(a.id)) return "No such facility.";
			E.removeSpecial(b, a.id);
			return "";
		case "enlargeSpecial": {
			const s = spec(a.id);
			const e = s && defOf(s).enlarge;
			if (!s || !e) return "That facility cannot be enlarged.";
			if (s.enlarged) return "It is already enlarged.";
			if (b.gold < e.cost && !who.isDm) return `Enlarging costs ${e.cost} GP and the treasury holds ${b.gold}.`;
			E.enlargeSpecial(b, a.id);
			refit(b, a.id);
			return "";
		}
		case "special": {
			const s = spec(a.id);
			if (!s) return "No such facility.";
			if (a.label !== undefined) s.label = text(a.label, 60);
			if (a.defenders !== undefined) s.defenders = whole(a.defenders, 0, housingCap(s));
			if (a.lieutenants !== undefined && defOf(s).lieutenants) s.lieutenants = whole(a.lieutenants, 0, 10);
			if (a.stocked !== undefined && s.key === "armory") s.stocked = !!a.stocked;
			if (a.haunted !== undefined) {
				if (!who.isDm) return "Only the DM can lift or lay a haunting.";
				if (!defOf(s).alwaysHaunted) s.haunted = !!a.haunted;
			}
			return "";
		}
		case "hireling": {
			const s = spec(a.id);
			if (!s) return "No such facility.";
			const i = whole(a.i, 0, 11);
			if (i >= hirelingCount(s)) return "That facility has fewer hirelings.";
			s.hirelings[i] = text(a.name, 120);
			return "";
		}
		case "config": {
			const s = spec(a.id);
			const c = s && defOf(s).config?.find((x) => x.k === a.k);
			if (!s || !c) return "Nothing to choose there.";
			const i = whole(a.i, 0, configCount(s, c) - 1);
			if (a.value && !c.choices.includes(a.value)) return "That is not one of the choices.";
			const list = (s.config[a.k] ??= []);
			if (a.value && !c.repeat && list.some((v, j) => v === a.value && j !== i)) return "That one is already chosen.";
			list[i] = a.value;
			return "";
		}
		case "addOccupant": {
			const s = spec(a.id);
			if (!s || !defOf(s).occupantKind) return "Nothing lives there.";
			const name = text(a.name, 80);
			if (!name) return "Give it a name.";
			(s.occupants ??= []).push({ id: E.uid(), name, size: text(a.size, 20), defender: true });
			return "";
		}
		case "rmOccupant": {
			const s = spec(a.id);
			if (!s?.occupants) return "Nothing lives there.";
			s.occupants = s.occupants.filter((o) => o.id !== a.oid);
			return "";
		}
		case "occupantDefender": {
			const o = spec(a.id)?.occupants?.find((x) => x.id === a.oid);
			if (!o) return "No such creature.";
			o.defender = !!a.on;
			return "";
		}
		case "cancelOrder": {
			const s = spec(a.id);
			if (!s?.order) return "It has no order to cancel.";
			E.addLog(b, "order", `${specName(s)}: cancelled ${s.order.order}: ${s.order.name}.`);
			s.order = null;
			return "";
		}
		case "addBasic": {
			if (!BASIC_TYPES.includes(a.kind)) return "No such room.";
			if (!SPACES.includes(a.space)) return "No such size.";
			if (b.basics.length >= 40) return "That is a great many rooms. Remove one first.";
			if (a.id && (spec(a.id) || basic(a.id))) return "That is already built.";
			const cost = BASIC_ADD[a.space].cost;
			if (a.free) {
				if (!who.isDm) return "Only the DM can add a room for free.";
				b.basics.push({ id: E.uid(), type: a.kind, space: a.space, label: "" });
				E.addLog(b, "build", `Added a ${a.space} ${a.kind} (granted).`);
			} else {
				if (b.gold < cost && !who.isDm) return `A ${a.space} ${a.kind} costs ${cost} GP and the treasury holds ${b.gold}.`;
				E.addBasic(b, a.kind, a.space);
			}
			const made = b.basics[b.basics.length - 1]!;
			if (a.id) made.id = text(a.id, 16);
			placeNew(made.id, a.at);
			return "";
		}
		case "enlargeBasic": {
			const f = basic(a.id);
			const c = f && BASIC_ENLARGE[f.space];
			if (!f || !c) return "That room cannot grow any further.";
			if (f.build) return "It is still being built.";
			if (b.gold < c.cost && !who.isDm) return `Enlarging costs ${c.cost} GP and the treasury holds ${b.gold}.`;
			E.enlargeBasic(b, a.id);
			return "";
		}
		case "removeBasic":
			if (!basic(a.id)) return "No such room.";
			E.removeBasic(b, a.id);
			return "";
		case "basic": {
			const f = basic(a.id);
			if (!f) return "No such room.";
			if (a.kind !== undefined) {
				if (!BASIC_TYPES.includes(a.kind)) return "No such room.";
				f.type = a.kind;
			}
			if (a.label !== undefined) f.label = text(a.label, 60);
			return "";
		}
		case "walls": {
			const squares = whole(a.squares, 1, 400);
			const cost = squares * WALL.cost;
			if (b.gold < cost && !who.isDm) return `${squares} squares of wall cost ${cost} GP and the treasury holds ${b.gold}.`;
			E.buildWalls(b, squares);
			return "";
		}
		case "enclosed":
			b.walls.enclosed = !!a.on;
			return "";
		case "place": {
			const at = { x: a.x, y: a.y, f: a.f };
			const why = placeProblem(b, a.id, at);
			if (why) return why;
			b.plan.placed[a.id] = { ...at, r: whole(a.r, 0, 3) };
			return "";
		}
		case "unplace":
			delete b.plan.placed[a.id];
			return "";
		case "addFloor":
			if (b.plan.floors.length >= 6) return "Six floors is the most a bastion can have here.";
			b.plan.floors.push(text(a.name, 40) || `Floor ${b.plan.floors.length + 1}`);
			return "";
		case "renameFloor":
			if (!b.plan.floors[a.f]) return "No such floor.";
			b.plan.floors[a.f] = text(a.name, 40) || b.plan.floors[a.f]!;
			return "";
		case "removeFloor": {
			if (!b.plan.floors[a.f] || b.plan.floors.length < 2) return "A bastion keeps at least one floor.";
			if (Object.values(b.plan.placed).some((p) => p.f === a.f)) return "Move the facilities off that floor first.";
			b.plan.floors.splice(a.f, 1);
			for (const p of Object.values(b.plan.placed)) if (p.f > a.f) p.f--;
			return "";
		}
		case "rmItem":
			b.inventory = b.inventory.filter((i) => i.id !== a.id);
			return "";
		case "rmEffect":
			b.effects = b.effects.filter((e) => e.id !== a.id);
			return "";
		case "note": {
			const t = text(a.text, 400);
			if (!t) return "Write something first.";
			E.addLog(b, "note", t);
			return "";
		}
	}
}

/** Read a stored bastion, filling in anything an older save lacks. */
export function revive(json: string): Bastion {
	const raw = JSON.parse(json) as Partial<Bastion>;
	const b = { ...newBastion(), ...raw } as Bastion;
	b.plan = { ...newBastion().plan, ...(raw.plan ?? {}) };
	return b;
}

/** A fresh bastion with its two free rooms already standing in the middle of the grounds. */
export function starterBastion(init: Partial<Bastion>): Bastion {
	const b = newBastion(init);
	const [bed, kitchen] = b.basics;
	const cx = Math.floor(b.plan.w / 2);
	const cy = Math.floor(b.plan.h / 2);
	if (kitchen) b.plan.placed[kitchen.id] = { x: cx - 2, y: cy - 2, f: 0, r: 0 };
	if (bed) b.plan.placed[bed.id] = { x: cx + 2, y: cy, f: 0, r: 0 };
	return b;
}

// ---------- bringing one in from Bastionmaker ----------

/**
 * A bastion as Bastionmaker saved it. That is the stand-alone builder this module grew
 * from: the same rules and the same data, except that its map was painted one square at
 * a time (`map`), where here each facility stands on the plan as a whole room.
 */
export interface OldSave extends Partial<Omit<Bastion, "plan">> {
	plan?: unknown;
	map?: { floors?: Array<{ name?: string; cells?: Record<string, string> }> };
}

/**
 * Turn a Bastionmaker save into a bastion for here. Everything but the map is kept as it
 * was. Each facility is stood where its painted squares began, if it fits there; anything
 * that was never painted, or would overlap, takes the nearest free spot instead. Painted
 * walls are not kept (the count of walls built is).
 */
export function fromBastionmaker(raw: OldSave): Bastion {
	const { map, plan: _plan, ...rest } = raw;
	const fresh = newBastion();
	const b = { ...fresh, ...rest, plan: fresh.plan } as Bastion;
	const floors = (map?.floors ?? []).slice(0, 6);
	if (floors.length) b.plan.floors = floors.map((f, i) => text(f.name, 40) || (i === 0 ? "Ground floor" : `Floor ${i + 1}`));
	const all = pieces(b);
	// Where each facility's painted squares began: the top left of the first floor it appears on.
	const painted = new Map<string, { x: number; y: number; f: number }>();
	floors.forEach((floor, f) => {
		const here = new Map<string, { x: number; y: number; f: number }>();
		for (const [key, id] of Object.entries(floor.cells ?? {})) {
			const [x, y] = key.split(",").map(Number);
			if (painted.has(id) || !Number.isInteger(x) || !Number.isInteger(y)) continue;
			const at = here.get(id);
			here.set(id, at ? { x: Math.min(at.x, x!), y: Math.min(at.y, y!), f } : { x: x!, y: y!, f });
		}
		for (const [id, at] of here) painted.set(id, at);
	});
	for (const p of all) {
		const at = painted.get(p.id);
		if (!at) continue;
		const spot = { x: Math.max(0, Math.min(at.x, b.plan.w - p.side)), y: Math.max(0, Math.min(at.y, b.plan.h - p.side)), f: at.f };
		if (!placeProblem(b, p.id, spot)) b.plan.placed[p.id] = { ...spot, r: 0 };
	}
	for (const p of all) {
		if (b.plan.placed[p.id]) continue;
		const spot = freeSpot(b, p.id, painted.get(p.id)?.f ?? 0);
		if (spot) b.plan.placed[p.id] = { ...spot, r: 0 };
	}
	return b;
}

// ---------- what the server sends ----------

export type BastionStatus = "proposed" | "approved" | "returned";
export interface BastionCard {
	id: string;
	name: string;
	status: BastionStatus;
	ownerId: string;
	ownerName: string;
	pitch: string;
	artFileId: string | null;
	summary: BastionSummary;
	turnsWaiting: number;
	mine: boolean;
	/** Where it stands on the campaign's maps, when it has been marked and the viewer knows that ground. */
	at: BastionAt | null;
	/** An offer to hand it to someone else. Only its owner, the person it is offered to and the DM are told. */
	offer: BastionOffer | null;
}
export interface BastionOffer {
	toId: string;
	toName: string;
	note: string;
	/** A bastion of theirs asked for in return: the two swap owners. */
	want: { id: string; name: string } | null;
	/** It is offered to you. */
	toMe: boolean;
}
export interface BastionAt {
	mapId: string;
	mapName: string;
	col: number;
	row: number;
}
export interface BastionList {
	/** How many bastion turns the DM has called so far. */
	turn: number;
	bastions: BastionCard[];
}
export interface BastionView extends Omit<BastionCard, "summary"> {
	dmNote: string;
	/** May change it: the owner, or the DM. */
	canEdit: boolean;
	version: number;
	data: Bastion;
}
