// Downtime as data. An activity says where it is offered, what it costs, what is rolled
// and what each result does; a recipe says what makes what. The functions here are pure:
// the server calls them with real dice, the tests with loaded ones.

import { type Effect, type Rng, facilityName, pickWeighted } from "../../shared/effects.ts";
import { terrainById } from "../../shared/types.ts";
import type { PendingSheet, Sheet } from "../characters/rules.ts";
import type { Gate } from "../factions/rules.ts";

/** How a check came out. A margin of five either way is a clear win or a mess. */
export type Band = "bad" | "fail" | "success" | "great";
export const BANDS: Array<{ id: Band; name: string }> = [
	{ id: "great", name: "Great success (beat it by 5 or more)" },
	{ id: "success", name: "Success" },
	{ id: "fail", name: "Failure" },
	{ id: "bad", name: "Bad failure (missed by 5 or more)" },
];
export const BAND_NAMES: Record<Band, string> = { great: "Great success", success: "Success", fail: "Failure", bad: "Bad failure" };

export interface Outcome {
	id: string;
	/** For a check: which result this is. */
	band: Band | null;
	/** For a table: how likely this row is. */
	weight: number;
	/** The DM's name for it, shown on the ruling buttons. */
	label: string;
	/** The story the player reads. */
	text: string;
	effects: Effect[];
}

export type Roll =
	/** Nothing is rolled: the one outcome always happens. */
	| { type: "none" }
	/** d20 plus a bonus against a difficulty. `options` are the skills and tools allowed; none listed means any. */
	| { type: "check"; options: string[]; dc: number }
	/** One outcome picked by weight. */
	| { type: "table" };

export type ActivityKind = "forage" | "craft" | "network" | "research" | "work" | "other";
export const ACTIVITY_KINDS: Array<{ id: ActivityKind; name: string; glyph: string }> = [
	{ id: "forage", name: "Foraging", glyph: "♣" },
	{ id: "network", name: "Talking to people", glyph: "☾" },
	{ id: "research", name: "Research (reveals library entries)", glyph: "✦" },
	{ id: "work", name: "Work", glyph: "♦" },
	{ id: "other", name: "Something else", glyph: "★" },
];

export interface Activity {
	kind: ActivityKind;
	/** What the player reads before choosing it. */
	summary: string;
	/** Where it can be done. Empty lists mean anywhere. */
	where: { terrains: string[]; facilities: string[] };
	cost: { days: number; gold: number; items: Array<{ itemId: string; qty: number }> };
	roll: Roll;
	/** "auto": the server applies the result. "dm": the DM gets a card and picks the outcome. */
	settle: "auto" | "dm";
	/** May be done several times in one go. */
	repeat: boolean;
	outcomes: Outcome[];
	/** A rank with a faction that the character must hold. None: open to anyone. */
	gate?: Gate | null;
}

export interface Recipe {
	/** What it makes, and how many. */
	itemId: string;
	qty: number;
	ingredients: Array<{ itemId: string; qty: number }>;
	/** A tool the maker must be able to use, by the ruleset's id. Empty: none. */
	tool: string;
	/** A facility that must be to hand. Empty: none. */
	facility: string;
	days: number;
	gold: number;
	note: string;
}

/** Where the party is, as far as downtime cares. */
export interface Where {
	/** Null when the DM has not put the party on a map. */
	terrain: string | null;
	facilities: string[];
	/** In words, built only from what the party has found. */
	label: string;
}

/** Why an activity cannot be done here, or null when it can. */
export function whyNotHere(where: { terrains: string[]; facilities: string[] }, at: Where): string | null {
	if (where.terrains.length && (!at.terrain || !where.terrains.includes(at.terrain))) {
		return `Only in ${where.terrains.map((t) => terrainById(t).name.toLowerCase()).join(", ")}.`;
	}
	const missing = where.facilities.filter((f) => !at.facilities.includes(f));
	if (missing.length) return `Needs ${missing.map((f) => `a ${facilityName(f).toLowerCase()}`).join(" and ")} where the party is.`;
	return null;
}

export interface CheckRoll {
	die: number;
	bonus: number;
	total: number;
	dc: number;
	/** The skill or tool rolled with. */
	with: string;
	band: Band;
}

export function bandOf(total: number, dc: number): Band {
	const margin = total - dc;
	if (margin >= 5) return "great";
	if (margin >= 0) return "success";
	if (margin > -5) return "fail";
	return "bad";
}

export function rollCheck(dc: number, bonus: number, withId: string, rng: Rng): CheckRoll {
	const die = rng.d(20);
	const total = die + bonus;
	return { die, bonus, total, dc, with: withId, band: bandOf(total, dc) };
}

/** The outcome for a band. An activity that does not tell great from good, or bad from poor, uses the nearer one. */
export function outcomeFor(outcomes: Outcome[], band: Band): Outcome | null {
	const by = (b: Band): Outcome | undefined => outcomes.find((o) => o.band === b);
	if (band === "great") return by("great") ?? by("success") ?? null;
	if (band === "bad") return by("bad") ?? by("fail") ?? null;
	return by(band) ?? null;
}

/** What happens on one go at an activity, before any effect is applied. */
export function resolve(activity: Activity, bonus: number, withId: string, rng: Rng, dc?: number): { roll: CheckRoll | null; outcome: Outcome | null } {
	if (activity.roll.type === "check") {
		const roll = rollCheck(dc ?? activity.roll.dc, bonus, withId, rng);
		return { roll, outcome: outcomeFor(activity.outcomes, roll.band) };
	}
	if (activity.roll.type === "table") return { roll: null, outcome: pickWeighted(activity.outcomes, rng) };
	return { roll: null, outcome: activity.outcomes[0] ?? null };
}

// ---------- what the browser is sent ----------

export interface ActivityView {
	id: string;
	name: string;
	kind: ActivityKind;
	summary: string;
	cost: { days: number; gold: number; items: Array<{ itemId: string; name: string; qty: number }> };
	/** Skills and tools that may be rolled; empty with `rolls` true means any. */
	options: string[];
	rolls: boolean;
	dmCall: boolean;
	repeat: boolean;
	/** Null when it can be done where the party is. */
	blocked: string | null;
	/** The standing it asks for, in words: "Trusted with the Assayers' Guild". */
	needs: string | null;
	enabled: boolean;
	/** DM only: the whole definition, for the editor. */
	def?: Activity;
}

export interface RecipeView {
	id: string;
	name: string;
	known: boolean;
	makes: { itemId: string; name: string; qty: number };
	ingredients: Array<{ itemId: string; name: string; qty: number }>;
	tool: string;
	facility: string;
	days: number;
	gold: number;
	note: string;
	blocked: string | null;
}

export interface ProjectView {
	id: string;
	name: string;
	characterId: string;
	characterName: string;
	daysDone: number;
	daysNeeded: number;
	status: "active" | "done" | "dropped";
	blocked: string | null;
}

export interface LogDetail {
	times?: number;
	/** One per go. */
	rolls?: Array<CheckRoll | null>;
	stories?: string[];
	lines?: string[];
	story?: string;
	/** While waiting on the DM: the outcomes they may choose from. */
	choices?: Array<{ id: string; label: string }>;
	/** Research: the entry being looked into. */
	target?: { entryId: string; title: string };
}

export interface LogView {
	id: string;
	characterId: string;
	characterName: string;
	title: string;
	status: "done" | "waiting" | "undone" | "refused";
	intent: string;
	detail: LogDetail;
	createdAt: number;
}

export interface DowntimeView {
	date: string;
	season: string;
	where: Where;
	activities: ActivityView[];
	recipes: RecipeView[];
	projects: ProjectView[];
	log: LogView[];
	/** Library entries the viewer knows, for research. */
	entries: Array<{ id: string; title: string }>;
}

/** Everything waiting on the DM. */
export interface InboxView {
	sheets: Array<{ characterId: string; name: string; ownerName: string; class: string; level: number; sheet: Sheet; pending: PendingSheet }>;
	rulings: LogView[];
	bastions: Array<{ id: string; name: string; ownerName: string }>;
	/** Clocks that have filled. */
	clocks: Array<{ id: string; name: string; note: string }>;
	count: number;
}

export const blankActivity = (): Activity => ({
	kind: "other",
	summary: "",
	where: { terrains: [], facilities: [] },
	cost: { days: 1, gold: 0, items: [] },
	roll: { type: "check", options: [], dc: 12 },
	settle: "auto",
	repeat: false,
	gate: null,
	outcomes: [
		{ id: "o1", band: "success", weight: 1, label: "Success", text: "", effects: [] },
		{ id: "o2", band: "fail", weight: 1, label: "Failure", text: "", effects: [] },
	],
});

export const blankRecipe = (): Recipe => ({ itemId: "", qty: 1, ingredients: [], tool: "", facility: "", days: 1, gold: 0, note: "" });
