// What every kind of puzzle supplies. The rules here run on the server, which is the
// only place a puzzle's answer exists; `show` builds what the player's browser is sent.

import type { Rng } from "../../../shared/effects.ts";

export interface MoveResult<S> {
	state: S;
	solved: boolean;
	/** A wrong guess: counts towards the lock jamming. */
	wrong?: boolean;
	/** A line for the player about what just happened. */
	say?: string;
}

export interface Kind<C = any, S = any> {
	id: string;
	name: string;
	/** One line for the DM choosing a kind. */
	blurb: string;
	/** Checks what the DM's editor sent. Returns the tidied settings, or a sentence saying what is wrong. */
	check: (raw: unknown) => C | string;
	/** Where the puzzle stands before anyone touches it. */
	start: (config: C) => S;
	/** What the player sees. Never the answer. */
	show: (config: C, state: S) => unknown;
	/** One move. A sentence back means the move made no sense and nothing changed. */
	move: (config: C, state: S, move: unknown) => MoveResult<S> | string;
	/** The n-th hint (counted from 0) when the DM has not written their own. */
	hint: (config: C, state: S, n: number) => string;
	/** A ready-made puzzle: 1 is easy, 3 is hard. */
	generate: (level: 1 | 2 | 3, rng: Rng) => C;
	/** The answer in words, for the DM. */
	answer: (config: C) => string;
}

/** The symbols puzzles are drawn with. Plain glyphs only, so they look the same everywhere. */
export const GLYPHS = [
	{ mark: "☉", name: "Sun" },
	{ mark: "☾", name: "Moon" },
	{ mark: "★", name: "Star" },
	{ mark: "▲", name: "Peak" },
	{ mark: "≈", name: "Wave" },
	{ mark: "♜", name: "Tower" },
	{ mark: "♣", name: "Tree" },
	{ mark: "♦", name: "Gem" },
	{ mark: "†", name: "Blade" },
	{ mark: "✦", name: "Spark" },
	{ mark: "♞", name: "Horse" },
	{ mark: "♠", name: "Spade" },
] as const;

export const isObject = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null && !Array.isArray(x);
export const isInt = (x: unknown, min: number, max: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= min && x <= max;
export const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth"];

/** A shuffled copy. */
export function shuffled<T>(list: T[], rng: Rng): T[] {
	const out = [...list];
	for (let i = out.length - 1; i > 0; i--) {
		const j = rng.d(i + 1) - 1;
		[out[i], out[j]] = [out[j]!, out[i]!];
	}
	return out;
}
