// A rune lattice: a square grid of runes, some lit. Pressing one flips it and the runes
// beside it. The box opens when every rune is dark.

import { type Kind, isInt, isObject } from "./kind.ts";

export interface LatticeConfig {
	size: number;
	/** The cells lit at the start, counted row by row from 0. */
	lit: number[];
}
export interface LatticeState {
	lit: number[];
	moves: number;
}

/** The cells a press flips: itself and its neighbours up, down, left and right. */
export function reach(size: number, cell: number): number[] {
	const r = Math.floor(cell / size);
	const col = cell % size;
	const out = [cell];
	if (r > 0) out.push(cell - size);
	if (r < size - 1) out.push(cell + size);
	if (col > 0) out.push(cell - 1);
	if (col < size - 1) out.push(cell + 1);
	return out;
}

export function press(size: number, lit: number[], cell: number): number[] {
	const set = new Set(lit);
	for (const x of reach(size, cell)) {
		if (set.has(x)) set.delete(x);
		else set.add(x);
	}
	return [...set].sort((a, b) => a - b);
}

/**
 * The presses that turn every rune dark, or null when no presses can. Each cell is an
 * equation over "pressed or not" (pressing twice is the same as not pressing), solved by
 * elimination. Rows are kept as bit masks; a grid is at most 6 by 6, so 37 bits each.
 */
export function solve(size: number, lit: number[]): number[] | null {
	const n = size * size;
	const rows: bigint[] = [];
	for (let cell = 0; cell < n; cell++) {
		let row = 0n;
		// Pressing x flips this cell exactly when this cell is within x's reach, which is the same as x within its reach.
		for (const x of reach(size, cell)) row |= 1n << BigInt(x);
		if (lit.includes(cell)) row |= 1n << BigInt(n);
		rows.push(row);
	}
	const pivotOf: number[] = [];
	let r = 0;
	for (let col = 0; col < n && r < n; col++) {
		const bit = 1n << BigInt(col);
		const p = rows.findIndex((row, i) => i >= r && (row & bit) !== 0n);
		if (p < 0) continue;
		[rows[r], rows[p]] = [rows[p]!, rows[r]!];
		for (let i = 0; i < n; i++) if (i !== r && (rows[i]! & bit) !== 0n) rows[i] = rows[i]! ^ rows[r]!;
		pivotOf[r] = col;
		r++;
	}
	const answerBit = 1n << BigInt(n);
	// A row that says "nothing pressed, yet a rune is lit" cannot be satisfied.
	for (let i = r; i < n; i++) if (rows[i] === answerBit) return null;
	const out: number[] = [];
	for (let i = 0; i < r; i++) if ((rows[i]! & answerBit) !== 0n) out.push(pivotOf[i]!);
	return out.sort((a, b) => a - b);
}

export const lattice: Kind<LatticeConfig, LatticeState> = {
	id: "lattice",
	name: "Rune lattice",
	blurb: "A grid of runes. Pressing one flips it and its neighbours; all must go dark.",
	check(raw) {
		if (!isObject(raw)) return "The lattice's settings are missing.";
		if (!isInt(raw.size, 3, 6)) return "A lattice is between 3 and 6 runes on a side.";
		const size = raw.size;
		const lit = [...new Set(Array.isArray(raw.lit) ? raw.lit : [])].filter((x): x is number => isInt(x, 0, size * size - 1)).sort((a, b) => a - b);
		if (lit.length === 0) return "Light at least one rune, or the lattice starts solved.";
		if (!solve(size, lit)) return "That pattern cannot be turned dark. Set it up by pressing runes, and it always can.";
		return { size, lit };
	},
	start: (config) => ({ lit: config.lit, moves: 0 }),
	show: (config, state) => ({ size: config.size, lit: state.lit, moves: state.moves }),
	move(config, state, move) {
		if (isObject(move) && move.reset === true) return { state: { lit: config.lit, moves: 0 }, solved: false, say: "The runes flicker back to where they began." };
		if (!isObject(move) || !isInt(move.cell, 0, config.size * config.size - 1)) return "Press one of the runes.";
		const lit = press(config.size, state.lit, move.cell);
		return { state: { lit, moves: state.moves + 1 }, solved: lit.length === 0, say: lit.length === 0 ? "The last rune goes dark." : undefined };
	},
	hint(config, state, n) {
		const answer = solve(config.size, state.lit) ?? [];
		if (answer.length === 0) return "Every rune is already dark.";
		const cell = answer[n % answer.length]!;
		return `As it stands now, the rune in row ${Math.floor(cell / config.size) + 1}, column ${(cell % config.size) + 1} must be pressed. (${answer.length} presses would finish it.)`;
	},
	generate(level, rng) {
		const [size, presses] = ([[3, 3], [4, 5], [5, 8]] as const)[level - 1]!;
		for (;;) {
			let lit: number[] = [];
			const cells = new Set<number>();
			while (cells.size < presses) cells.add(rng.d(size * size) - 1);
			for (const cell of cells) lit = press(size, lit, cell);
			if (lit.length) return { size, lit };
		}
	},
	answer: (config) =>
		(solve(config.size, config.lit) ?? [])
			.map((cell) => `row ${Math.floor(cell / config.size) + 1} column ${(cell % config.size) + 1}`)
			.join("; "),
};
