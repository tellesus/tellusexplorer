// A sequence lock: studs to press in the right order. After each try the box shows how
// many were the right symbol in the right place, and how many were right but misplaced.

import { GLYPHS, type Kind, ORDINALS, isInt, isObject } from "./kind.ts";

export interface SequenceConfig {
	/** How many different symbols the studs carry. */
	symbols: number;
	/** The order to press them in: indexes into GLYPHS. */
	code: number[];
}
export interface SequenceState {
	guesses: Array<{ g: number[]; exact: number; near: number }>;
}

export function score(code: number[], guess: number[]): { exact: number; near: number } {
	let exact = 0;
	const left: number[] = [];
	const spare: number[] = [];
	code.forEach((c, i) => {
		if (guess[i] === c) exact++;
		else {
			left.push(c);
			spare.push(guess[i]!);
		}
	});
	let near = 0;
	for (const g of spare) {
		const at = left.indexOf(g);
		if (at >= 0) {
			near++;
			left.splice(at, 1);
		}
	}
	return { exact, near };
}

export const sequence: Kind<SequenceConfig, SequenceState> = {
	id: "sequence",
	name: "Sequence lock",
	blurb: "Studs to press in the right order. Each try tells the player how close they came.",
	check(raw) {
		if (!isObject(raw)) return "The lock's settings are missing.";
		if (!isInt(raw.symbols, 3, 8)) return "A sequence lock has between 3 and 8 different symbols.";
		const code = Array.isArray(raw.code) ? raw.code : [];
		if (code.length < 3 || code.length > 6) return "The sequence is between 3 and 6 presses long.";
		if (!code.every((x) => isInt(x, 0, (raw.symbols as number) - 1))) return "The sequence uses a symbol the lock does not have.";
		return { symbols: raw.symbols, code: code as number[] };
	},
	start: () => ({ guesses: [] }),
	show: (config, state) => ({ symbols: config.symbols, length: config.code.length, guesses: state.guesses }),
	move(config, state, move) {
		const g = isObject(move) && Array.isArray(move.guess) ? move.guess : null;
		if (!g || g.length !== config.code.length || !g.every((x) => isInt(x, 0, config.symbols - 1))) return `Press ${config.code.length} studs.`;
		const s = score(config.code, g as number[]);
		const guesses = [...state.guesses, { g: g as number[], ...s }].slice(-12);
		if (s.exact === config.code.length) return { state: { guesses }, solved: true, say: "The studs sink home and stay down." };
		return { state: { guesses }, solved: false, wrong: true, say: `${s.exact} in the right place, ${s.near} right but out of place.` };
	},
	hint: (config, _state, n) => {
		const at = n % config.code.length;
		return `The ${ORDINALS[at]} press is the ${GLYPHS[config.code[at]!]!.name}.`;
	},
	generate(level, rng) {
		const [symbols, length] = ([[4, 3], [6, 4], [8, 5]] as const)[level - 1]!;
		return { symbols, code: Array.from({ length }, () => rng.d(symbols) - 1) };
	},
	answer: (config) => config.code.map((i) => GLYPHS[i]!.name).join(", "),
};
