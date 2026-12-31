// Puzzle boxes. A box is a stack of layers; each layer has a puzzle, things that may be
// needed before it can even be tried, and a reward. What the DM wrote (answers included)
// stays on the server; the shapes at the bottom of this file are what a browser is sent.

import type { Effect } from "../../shared/effects.ts";

/** Something a layer needs before its puzzle can be tried. `clue` is all the player is told. */
export type Requirement =
	/** An item fitted into the box. */
	| { type: "item"; itemId: string; consume: boolean; clue: string }
	/** Something the party must have learned: any stage of a library entry. */
	| { type: "lore"; entryId: string; clue: string }
	/** A hex someone must have visited. */
	| { type: "hex"; mapId: string; col: number; row: number; clue: string }
	/** A word learned at the table. */
	| { type: "word"; words: string[]; clue: string }
	/** A day on the campaign calendar that must have come. */
	| { type: "date"; day: number; clue: string }
	/** A second character must lend a hand. */
	| { type: "partner"; clue: string };

export type RequirementType = Requirement["type"];

/** What a player is told a locked layer wants when the DM has written no clue. */
export const REQUIREMENT_HINTS: Record<RequirementType, string> = {
	item: "Something must be fitted into it.",
	lore: "It answers only to someone who knows a certain thing.",
	hex: "It will not open for anyone who has not been to a certain place.",
	word: "It is waiting for a word.",
	date: "It is not yet time.",
	partner: "It needs a second pair of hands.",
};
export const REQUIREMENT_NAMES: Record<RequirementType, string> = {
	item: "An item to fit",
	lore: "Something the party knows",
	hex: "A hex someone has visited",
	word: "A word learned at the table",
	date: "A day on the calendar",
	partner: "A second character's help",
};

export interface Layer {
	title: string;
	/** What the player reads on reaching this layer. */
	intro: string;
	kind: string;
	/** The puzzle's own settings, answer included. Each kind checks its own. */
	config: unknown;
	requirements: Requirement[];
	reward: Effect[];
	/** What the player reads when the layer opens. */
	rewardText: string;
	/** Hints in the DM's words, given in order. When they run out the puzzle offers its own. */
	hints: string[];
	/** What studying the box for a hint costs, in downtime days. */
	hintDays: number;
	/** A lock that takes guesses seizes for `minutes` after every `tries` wrong ones. 0 tries: never. */
	jam: { tries: number; minutes: number };
}

export interface BoxDef {
	layers: Layer[];
}

export interface LayerState {
	/** Requirements met by something the player did (an item fitted, a word said, a hand lent). */
	met: boolean[];
	/** The character who lent a hand. */
	helper?: string;
	/** The puzzle's own state. Empty until the layer is unlocked. */
	play?: unknown;
	wrong: number;
	jamUntil: number;
	hints: string[];
	solved: boolean;
	/** What opening it gave, for the box's record. */
	gave?: string[];
}
export interface BoxState {
	layers: LayerState[];
}

export const blankLayerState = (layer: Layer): LayerState => ({ met: layer.requirements.map(() => false), wrong: 0, jamUntil: 0, hints: [], solved: false });

export function reviveState(json: string, def: BoxDef): BoxState {
	let s: Partial<BoxState> = {};
	try {
		s = JSON.parse(json || "{}") as Partial<BoxState>;
	} catch {
		// start afresh
	}
	return { layers: def.layers.map((l, i) => ({ ...blankLayerState(l), ...(s.layers?.[i] ?? {}) })) };
}

/** The kinds of puzzle, for menus. The rules of each live in ./kinds, on the server's side. */
export const KIND_NAMES: Array<{ id: string; name: string; blurb: string; guesses: boolean }> = [
	{ id: "riddle", name: "Riddle or word lock", blurb: "The box asks something and wants a word back. You may accept several spellings.", guesses: true },
	{ id: "sequence", name: "Sequence lock", blurb: "Studs to press in the right order. Each try tells the player how close they came.", guesses: true },
	{ id: "lattice", name: "Rune lattice", blurb: "A grid of runes. Pressing one flips it and its neighbours; all must go dark.", guesses: false },
	{ id: "rings", name: "Ring lock", blurb: "Rings of symbols to turn until they line up. Some rings drag others round with them.", guesses: false },
];

export const blankLayer = (): Layer => ({ title: "", intro: "", kind: "riddle", config: { prompt: "", answers: [] }, requirements: [], reward: [], rewardText: "", hints: [], hintDays: 1, jam: { tries: 0, minutes: 10 } });

// ---------- what the browser is sent ----------

export interface RequirementView {
	type: RequirementType;
	clue: string;
	met: boolean;
}

/** A box as anyone at the table may see it: that it exists, who has it and how far it is open. */
export interface BoxCard {
	id: string;
	name: string;
	description: string;
	holderId: string | null;
	holderName: string;
	layers: number;
	opened: number;
	solved: boolean;
	/** You may work on it. */
	canPlay: boolean;
	/** Its current layer is waiting for a second character, and one of yours could be it. */
	wantsHand: boolean;
}

export interface BoxView extends BoxCard {
	version: number;
	/** Layers already opened, oldest first. */
	past: Array<{ title: string; rewardText: string; gave: string[] }>;
	/** The layer being worked on. Missing once the box is open, or for someone who may not work on it. */
	current?: {
		title: string;
		intro: string;
		kind: string;
		kindName: string;
		requirements: RequirementView[];
		locked: boolean;
		/** What the puzzle looks like now. Missing while locked. */
		view?: unknown;
		hints: string[];
		hintDays: number;
		/** Milliseconds until a seized lock loosens. */
		jammedFor: number;
		/** Wrong guesses left before it seizes, or null when it never does. */
		triesLeft: number | null;
	};
	/** What is inside, once every layer is open. */
	inside?: string;
	/** DM only. */
	dm?: { def: BoxDef; inside: string; dmNotes: string; answers: string[] };
}

export interface PuzzlesView {
	boxes: BoxCard[];
	/** DM only: who a box can be handed to. */
	characters?: Array<{ id: string; name: string }>;
}

/** Whether a word matches: case, spaces and punctuation do not matter. */
export const sameWord = (a: string, b: string): boolean => a.toLowerCase().replace(/[^a-z0-9]+/g, "") === b.toLowerCase().replace(/[^a-z0-9]+/g, "") && a.trim() !== "";
