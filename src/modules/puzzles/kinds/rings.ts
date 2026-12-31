// A ring lock: rings of symbols, one inside the other, to be turned until the right
// symbol of each sits under the notch. Some rings are geared together, so turning one
// drags another along; working out which is the puzzle.

import { GLYPHS, type Kind, ORDINALS, isInt, isObject, shuffled } from "./kind.ts";

export interface RingsConfig {
	/** How many symbols round each ring. */
	sectors: number;
	/** For each ring, outermost first, its symbols in order (indexes into GLYPHS). The first is the one that belongs under the notch. */
	rings: number[][];
	/** links[a][b]: how far ring b moves when ring a is turned one step (-1, 0 or 1). */
	links: number[][];
	/** How far each ring is turned at the start, in steps clockwise. */
	start: number[];
	/** Shown: the box shows which symbols belong under the notch and opens by itself. Hidden: the player must learn them elsewhere and try the latch. */
	showKey: boolean;
}
export interface RingsState {
	rot: number[];
	moves: number;
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** The symbol of a ring now under the notch. Turning a ring clockwise by one brings the symbol before it round. */
export const under = (ring: number[], rot: number): number => ring[mod(-rot, ring.length)]!;
export const aligned = (config: RingsConfig, rot: number[]): boolean => config.rings.every((ring, i) => under(ring, rot[i]!) === ring[0]);

export function turn(config: RingsConfig, rot: number[], ring: number, dir: number): number[] {
	return rot.map((r, i) => mod(r + (i === ring ? dir : dir * (config.links[ring]?.[i] ?? 0)), config.sectors));
}

/** The fewest turns that open the lock from here, as [ring, direction] pairs, or null when none can. */
export function path(config: RingsConfig, from: number[]): Array<[number, number]> | null {
	const key = (rot: number[]): string => rot.join(",");
	const seen = new Map<string, { prev: string | null; step: [number, number] | null }>([[key(from), { prev: null, step: null }]]);
	const queue: number[][] = [from];
	for (let at = 0; at < queue.length; at++) {
		const rot = queue[at]!;
		if (aligned(config, rot)) {
			const steps: Array<[number, number]> = [];
			for (let k: string | null = key(rot); k; k = seen.get(k)!.prev) {
				const s = seen.get(k)!.step;
				if (s) steps.unshift(s);
			}
			return steps;
		}
		for (let ring = 0; ring < config.rings.length; ring++) {
			for (const dir of [1, -1]) {
				const next = turn(config, rot, ring, dir);
				if (seen.has(key(next))) continue;
				seen.set(key(next), { prev: key(rot), step: [ring, dir] });
				queue.push(next);
			}
		}
	}
	return null;
}

export const rings: Kind<RingsConfig, RingsState> = {
	id: "rings",
	name: "Ring lock",
	blurb: "Rings of symbols to turn until they line up. Some rings drag others round with them.",
	check(raw) {
		if (!isObject(raw)) return "The lock's settings are missing.";
		if (!isInt(raw.sectors, 4, 10)) return "Each ring carries between 4 and 10 symbols.";
		const sectors = raw.sectors;
		const list = Array.isArray(raw.rings) ? raw.rings : [];
		if (list.length < 2 || list.length > 4) return "A ring lock has between 2 and 4 rings.";
		if (!list.every((r) => Array.isArray(r) && r.length === sectors && r.every((g) => isInt(g, 0, GLYPHS.length - 1)))) return "Every ring needs one symbol in each place.";
		const n = list.length;
		const links = Array.from({ length: n }, (_, a) => Array.from({ length: n }, (_, b) => (a !== b && Array.isArray(raw.links) && Array.isArray(raw.links[a]) && isInt(raw.links[a][b], -1, 1) ? (raw.links[a][b] as number) : 0)));
		const start = Array.from({ length: n }, (_, i) => (Array.isArray(raw.start) && isInt(raw.start[i], 0, sectors - 1) ? (raw.start[i] as number) : 0));
		const config: RingsConfig = { sectors, rings: list as number[][], links, start, showKey: raw.showKey !== false };
		if (aligned(config, start)) return "The rings start lined up. Turn some of them first.";
		if (!path(config, start)) return "With those gears, the rings can never be lined up from where they start.";
		return config;
	},
	start: (config) => ({ rot: config.start, moves: 0 }),
	// Which rings are geared together is not sent: that is for the player to find by turning them.
	show: (config, state) => ({ sectors: config.sectors, rings: config.rings, rot: state.rot, moves: state.moves, key: config.showKey ? config.rings.map((r) => r[0]) : null }),
	move(config, state, move) {
		if (!isObject(move)) return "Turn one of the rings.";
		if (move.reset === true) return { state: { rot: config.start, moves: 0 }, solved: false, say: "The rings spin back to where they began." };
		if (move.latch === true) {
			if (config.showKey) return "The lock opens by itself when the rings line up.";
			return aligned(config, state.rot) ? { state, solved: true, say: "The latch lifts." } : { state, solved: false, wrong: true, say: "The latch does not move." };
		}
		if (!isInt(move.ring, 0, config.rings.length - 1) || (move.dir !== 1 && move.dir !== -1)) return "Turn one of the rings.";
		const rot = turn(config, state.rot, move.ring, move.dir);
		const solved = config.showKey && aligned(config, rot);
		return { state: { rot, moves: state.moves + 1 }, solved, say: solved ? "The rings line up and something inside lets go." : undefined };
	},
	hint(config, state, n) {
		const steps = path(config, state.rot) ?? [];
		if (steps.length === 0) return config.showKey ? "The rings are already lined up." : "The rings are lined up. Try the latch.";
		if (n === 0) return `From where the rings stand now, ${steps.length} turn${steps.length === 1 ? "" : "s"} would line them up.`;
		const [ring, dir] = steps[0]!;
		return `From where the rings stand now, turn the ${ORDINALS[ring]} ring (counting from the outside) one step ${dir === 1 ? "clockwise" : "anticlockwise"}.`;
	},
	generate(level, rng) {
		const [count, sectors, gears, turns] = ([[3, 6, 1, 5], [3, 8, 2, 8], [4, 8, 4, 12]] as const)[level - 1]!;
		const symbols = GLYPHS.map((_, i) => i);
		const ringList = Array.from({ length: count }, () => shuffled(symbols, rng).slice(0, sectors));
		for (;;) {
			const links = Array.from({ length: count }, () => Array.from({ length: count }, () => 0));
			for (let placed = 0; placed < gears; ) {
				const a = rng.d(count) - 1;
				const b = rng.d(count) - 1;
				if (a === b || links[a]![b] !== 0) continue;
				links[a]![b] = rng.d(2) === 1 ? 1 : -1;
				placed++;
			}
			const config: RingsConfig = { sectors, rings: ringList, links, start: ringList.map(() => 0), showKey: true };
			let rot = config.start;
			for (let i = 0; i < turns; i++) rot = turn(config, rot, rng.d(count) - 1, rng.d(2) === 1 ? 1 : -1);
			// Scrambled by turning, so it can always be turned back; but it must not start solved.
			if (!aligned(config, rot)) return { ...config, start: rot };
		}
	},
	answer(config) {
		const steps = path(config, config.start) ?? [];
		const want = config.rings.map((r) => GLYPHS[r[0]!]!.name).join(", ");
		return `Under the notch, from the outside in: ${want}. Shortest way: ${steps.map(([ring, dir]) => `${ORDINALS[ring]} ${dir === 1 ? "clockwise" : "anticlockwise"}`).join(", ")}.`;
	},
};
