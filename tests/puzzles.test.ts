// Puzzle boxes: each kind of puzzle on its own, then boxes handed out in a campaign and
// worked on through the real Worker, where the answers must never reach a player.

import { beforeAll, describe, expect, it } from "vite-plus/test";
import type { Rng } from "../src/shared/effects.ts";
import { KIND_LIST } from "../src/modules/puzzles/kinds/index.ts";
import { type LatticeConfig, lattice, press, solve } from "../src/modules/puzzles/kinds/lattice.ts";
import { plain, riddle } from "../src/modules/puzzles/kinds/riddle.ts";
import { type RingsConfig, aligned, path, rings, turn } from "../src/modules/puzzles/kinds/rings.ts";
import { score, sequence } from "../src/modules/puzzles/kinds/sequence.ts";
import { KIND_NAMES } from "../src/modules/puzzles/rules.ts";
import { type Client, ok, signIn } from "./helpers.ts";

/** Dice that are the same every run. */
function seeded(seed: number): Rng {
	let s = seed;
	return {
		d: (n) => {
			s = (s * 1103515245 + 12345) % 2147483648;
			return 1 + (Math.floor(s / 65536) % n);
		},
	};
}

describe("every kind of puzzle", () => {
	it("makes puzzles at each difficulty that pass its own check", () => {
		for (const kind of KIND_LIST) {
			for (const level of [1, 2, 3] as const) {
				for (let seed = 1; seed <= 25; seed++) {
					const made = kind.generate(level, seeded(seed * 7 + level));
					expect(typeof kind.check(made), `${kind.id} level ${level} seed ${seed}`).toBe("object");
					expect(kind.answer(made)).not.toBe("");
				}
			}
		}
	});

	it("is named the same in the menus as in its rules", () => {
		expect(KIND_NAMES.map((k) => [k.id, k.name, k.blurb])).toEqual(KIND_LIST.map((k) => [k.id, k.name, k.blurb]));
	});

	it("refuses settings that make no sense", () => {
		for (const kind of KIND_LIST) for (const bad of [null, {}, "x", { size: 99 }, { symbols: 2, code: [0] }]) expect(typeof kind.check(bad), kind.id).toBe("string");
	});
});

describe("a riddle", () => {
	const config = riddle.check({ prompt: "What runs?", answers: ["River", "the stream"] }) as { prompt: string; answers: string[] };

	it("takes any accepted answer, however it is typed", () => {
		expect(plain("  The RIVER! ")).toBe("river");
		for (const said of ["river", "A river.", "Stream", "the  stream"]) expect(riddle.move(config, { tries: 0 }, { answer: said })).toMatchObject({ solved: true });
		expect(riddle.move(config, { tries: 2 }, { answer: "road" })).toMatchObject({ solved: false, wrong: true, state: { tries: 3 } });
		expect(typeof riddle.move(config, { tries: 0 }, { answer: "  " })).toBe("string");
	});

	it("shows the question and never the answer", () => {
		const shown = JSON.stringify(riddle.show(config, { tries: 1 })).toLowerCase();
		expect(shown).toContain("what runs?");
		expect(shown).not.toContain("river");
		expect(shown).not.toContain("stream");
		expect(riddle.hint(config, { tries: 0 }, 0)).toBe("The answer has 5 letters.");
		expect(riddle.hint(config, { tries: 0 }, 1)).toContain("R");
	});
});

describe("a sequence lock", () => {
	it("scores a try the way a code-breaker expects", () => {
		expect(score([0, 1, 2, 3], [0, 1, 2, 3])).toEqual({ exact: 4, near: 0 });
		expect(score([0, 1, 2, 3], [3, 2, 1, 0])).toEqual({ exact: 0, near: 4 });
		expect(score([0, 0, 1, 2], [0, 1, 0, 0])).toEqual({ exact: 1, near: 2 });
		expect(score([1, 1, 1], [2, 2, 2])).toEqual({ exact: 0, near: 0 });
	});

	it("opens on the right presses and keeps the code to itself", () => {
		const config = { symbols: 5, code: [4, 2, 2] };
		const miss = sequence.move(config, sequence.start(config), { guess: [4, 0, 0] });
		expect(miss).toMatchObject({ solved: false, wrong: true });
		expect(typeof sequence.move(config, sequence.start(config), { guess: [4, 2] })).toBe("string");
		expect(typeof sequence.move(config, sequence.start(config), { guess: [4, 2, 9] })).toBe("string");
		expect(sequence.move(config, sequence.start(config), { guess: [4, 2, 2] })).toMatchObject({ solved: true });
		expect(Object.keys(sequence.show(config, sequence.start(config)) as object)).toEqual(["symbols", "length", "guesses"]);
	});
});

describe("a rune lattice", () => {
	it("is solved by the presses the solver finds", () => {
		for (let seed = 1; seed <= 40; seed++) {
			const config = lattice.generate(((seed % 3) + 1) as 1 | 2 | 3, seeded(seed));
			let lit = config.lit;
			for (const cell of solve(config.size, lit)!) lit = press(config.size, lit, cell);
			expect(lit, `seed ${seed}`).toEqual([]);
		}
	});

	it("knows a pattern that can never go dark, and refuses it", () => {
		// On a 4 by 4 grid, a single lit corner is one of those.
		expect(solve(4, [0])).toBeNull();
		expect(typeof lattice.check({ size: 4, lit: [0] })).toBe("string");
		expect(typeof lattice.check({ size: 3, lit: [] })).toBe("string");
	});

	it("plays move by move and can be put back to the start", () => {
		const config = lattice.check({ size: 3, lit: press(3, press(3, [], 4), 0) }) as LatticeConfig;
		let state = lattice.start(config);
		const a = lattice.move(config, state, { cell: 0 });
		if (typeof a === "string") throw new Error(a);
		expect(a).toMatchObject({ solved: false, state: { moves: 1 } });
		state = a.state;
		expect(lattice.move(config, state, { reset: true })).toMatchObject({ state: { lit: config.lit, moves: 0 } });
		expect(lattice.move(config, state, { cell: 4 })).toMatchObject({ solved: true });
		expect(typeof lattice.move(config, state, { cell: 9 })).toBe("string");
		expect(lattice.hint(config, lattice.start(config), 0)).toContain("row");
	});
});

describe("a ring lock", () => {
	const config = rings.check({ sectors: 4, rings: [[0, 1, 2, 3], [4, 5, 6, 7]], links: [[0, 1], [0, 0]], start: [1, 3], showKey: true }) as RingsConfig;

	it("drags geared rings along", () => {
		expect(turn(config, [0, 0], 0, 1)).toEqual([1, 1]);
		expect(turn(config, [0, 0], 1, 1)).toEqual([0, 1]);
		expect(turn(config, [3, 0], 0, 1)).toEqual([0, 1]);
		expect(aligned(config, [0, 0])).toBe(true);
		expect(aligned(config, [0, 2])).toBe(false);
	});

	it("can always be opened by the path the solver finds", () => {
		for (let seed = 1; seed <= 30; seed++) {
			const made = rings.generate(((seed % 3) + 1) as 1 | 2 | 3, seeded(seed));
			let rot = made.start;
			for (const [ring, dir] of path(made, rot)!) rot = turn(made, rot, ring, dir);
			expect(aligned(made, rot), `seed ${seed}`).toBe(true);
		}
	});

	it("does not tell the player which rings are geared, nor (when hidden) what belongs under the notch", () => {
		expect(Object.keys(rings.show(config, rings.start(config)) as object)).not.toContain("links");
		const hidden = { ...config, showKey: false };
		expect((rings.show(hidden, rings.start(hidden)) as { key: unknown }).key).toBeNull();
		// Hidden: lining them up is not enough; the latch must be tried, and a wrong try counts.
		expect(rings.move(hidden, { rot: [1, 0], moves: 0 }, { latch: true })).toMatchObject({ solved: false, wrong: true });
		expect(rings.move(hidden, { rot: [0, 0], moves: 0 }, { latch: true })).toMatchObject({ solved: true });
		expect(rings.move(config, { rot: [0, 1], moves: 0 }, { ring: 1, dir: -1 })).toMatchObject({ solved: true });
	});

	it("refuses a lock that starts open", () => {
		expect(typeof rings.check({ sectors: 4, rings: [[0, 1, 2, 3], [4, 5, 6, 7]], links: [], start: [0, 0] })).toBe("string");
	});
});

// ---------- a campaign ----------

let dm: Client;
let ana: Client;
let bo: Client;
let watcher: Client;
let base = "";
let anaChar = "";
let boChar = "";
let gem = "";
let pebble = "";
let box = "";

const SECRETS = ["ZZriddleanswerZZ", "ZZsecretwordZZ", "ZZboxnotesZZ", "ZZinsideZZ", "ZZlayertworewardZZ"];
const get = async (who: Client, id = box): Promise<any> => (await who.get(`${base}/puzzles/${id}`)).json;
const gold = async (who: Client, id: string): Promise<number> => (await who.get(`${base}/party`)).json.characters.find((ch: any) => ch.id === id).full.gold;
const days = async (who: Client, id: string): Promise<number> => (await who.get(`${base}/party`)).json.characters.find((ch: any) => ch.id === id).full.days;

beforeAll(async () => {
	dm = await signIn("Puzzle DM");
	ana = await signIn("Puzzle Ana");
	bo = await signIn("Puzzle Bo");
	watcher = await signIn("Puzzle Watcher");
	base = `/api/campaigns/${(await ok(dm, "POST", "/api/campaigns", { name: "Puzzle test" })).id}`;
	const invite = (await ok(dm, "POST", `${base}/invites`, { role: "player" })).code;
	await ok(ana, "POST", `/api/invites/${invite}/accept`, {});
	await ok(bo, "POST", `/api/invites/${invite}/accept`, {});
	await ok(watcher, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "spectator" })).code}/accept`, {});
	anaChar = (await ok(ana, "POST", `${base}/characters`, { name: "Fahar" })).id;
	boChar = (await ok(bo, "POST", `${base}/characters`, { name: "Brunn" })).id;
	gem = (await ok(dm, "POST", `${base}/items`, { name: "Cold gem" })).id;
	pebble = (await ok(dm, "POST", `${base}/items`, { name: "Pebble" })).id;
	await ok(dm, "POST", `${base}/characters/${anaChar}/grant`, { effects: [{ type: "item", itemId: gem, qty: "1" }, { type: "item", itemId: pebble, qty: "1" }] });
});

describe("a box the DM builds", () => {
	it("is checked layer by layer, and does not exist for players until handed out", async () => {
		const layers = [
			{
				title: "The lid",
				intro: "Letters round the rim.",
				kind: "riddle",
				config: { prompt: "What am I?", answers: ["ZZriddleanswerZZ"] },
				requirements: [{ type: "item", itemId: gem, consume: true, clue: "A six-sided socket, cold to the touch." }, { type: "word", words: ["ZZsecretwordZZ"], clue: "" }],
				reward: [{ type: "gold", amount: "25" }],
				rewardText: "The lid turns.",
				hints: ["Think of the mill."],
				hintDays: 2,
				jam: { tries: 2, minutes: 30 },
			},
			{ title: "The heart", intro: "A grid of runes.", kind: "lattice", config: { size: 3, lit: press(3, [], 4) }, reward: [{ type: "gold", amount: "5" }], rewardText: "ZZlayertworewardZZ" },
		];
		expect((await dm.send("POST", `${base}/puzzles`, { name: "Bad", layers: [{ kind: "lattice", config: { size: 4, lit: [0] } }] })).json.error).toContain("Layer 1");
		expect((await dm.send("POST", `${base}/puzzles`, { name: "Bad", layers: [{ kind: "nonsense", config: {} }] })).status).toBe(400);
		expect((await ana.send("POST", `${base}/puzzles`, { name: "Mine", layers })).status).toBe(403);
		box = (await ok(dm, "POST", `${base}/puzzles`, { name: "The Miller's Box", description: "Brass, and heavy.", inside: "ZZinsideZZ", dmNotes: "ZZboxnotesZZ", layers })).id;
		expect((await ana.get(`${base}/puzzles/${box}`)).status).toBe(404);
		expect((await ana.get(`${base}/puzzles`)).json.boxes).toEqual([]);
		expect((await dm.get(`${base}/puzzles`)).json.boxes[0]).toMatchObject({ name: "The Miller's Box", holderName: "Not handed out", layers: 2, opened: 0 });
		expect((await get(dm)).dm.answers[0]).toBe("ZZriddleanswerZZ");
	});

	it("can be worked on only by whoever holds it", async () => {
		expect((await ana.send("POST", `${base}/puzzles/${box}/give`, { to: anaChar })).status).toBe(404);
		await ok(dm, "POST", `${base}/puzzles/${box}/give`, { to: anaChar });
		expect(await get(ana)).toMatchObject({ canPlay: true, holderName: "Fahar", current: { title: "The lid", locked: true } });
		const asBo = await get(bo);
		expect(asBo).toMatchObject({ canPlay: false, name: "The Miller's Box", description: "Brass, and heavy." });
		expect(asBo.current).toBeUndefined();
		const v = (await get(ana)).version;
		expect((await bo.send("POST", `${base}/puzzles/${box}/move`, { version: v, move: { answer: "x" } })).status).toBe(403);
		expect((await watcher.send("POST", `${base}/puzzles/${box}/move`, { version: v, move: { answer: "x" } })).status).toBe(403);
		expect((await bo.send("POST", `${base}/puzzles/${box}/hint`, { version: v })).status).toBe(403);
		expect((await ana.send("POST", `${base}/puzzles/${box}/nudge`, { action: "open" })).status).toBe(403);
	});

	it("stays shut until what it needs is met, and says only what the DM wrote", async () => {
		let b = await get(ana);
		expect(b.current.view).toBeUndefined();
		expect(b.current.requirements).toEqual([
			{ type: "item", clue: "A six-sided socket, cold to the touch.", met: false },
			{ type: "word", clue: "It is waiting for a word.", met: false },
		]);
		expect((await ana.send("POST", `${base}/puzzles/${box}/move`, { version: b.version, move: { answer: "ZZriddleanswerZZ" } })).status).toBe(400);

		const wrong = await ok(ana, "POST", `${base}/puzzles/${box}/fit`, { version: b.version, index: 0, itemId: pebble });
		expect(wrong).toMatchObject({ ok: false, say: "It does not fit." });
		expect((await ana.send("POST", `${base}/puzzles/${box}/fit`, { version: b.version, index: 0, itemId: "nothing" })).status).toBe(400);
		const right = await ok(ana, "POST", `${base}/puzzles/${box}/fit`, { version: b.version, index: 0, itemId: gem });
		expect(right.ok).toBe(true);
		// The gem is gone; the pebble that did not fit is still in the pack.
		const pack = (await ana.get(`${base}/party`)).json.characters.find((ch: any) => ch.id === anaChar).full.items.map((i: any) => i.name);
		expect(pack).toEqual(["Pebble"]);

		b = right.box;
		expect((await ok(ana, "POST", `${base}/puzzles/${box}/fit`, { version: b.version, index: 1, word: "open sesame" })).ok).toBe(false);
		// A stale copy is refused rather than overwriting.
		expect((await ana.send("POST", `${base}/puzzles/${box}/fit`, { version: b.version - 1, index: 1, word: "zzSecretWordzz" })).status).toBe(409);
		b = (await ok(ana, "POST", `${base}/puzzles/${box}/fit`, { version: b.version, index: 1, word: " zzSecretWordzz! " })).box;
		expect(b.current).toMatchObject({ locked: false, view: { prompt: "What am I?", tries: 0 }, triesLeft: 2 });
	});

	it("seizes after too many wrong guesses, until it loosens or the DM frees it", async () => {
		let b = await get(ana);
		const first = await ok(ana, "POST", `${base}/puzzles/${box}/move`, { version: b.version, move: { answer: "a guess" } });
		expect(first).toMatchObject({ solved: false, box: { current: { triesLeft: 1, jammedFor: 0 } } });
		const second = await ok(ana, "POST", `${base}/puzzles/${box}/move`, { version: first.box.version, move: { answer: "another" } });
		expect(second.say).toContain("seized");
		expect(second.box.current.jammedFor).toBeGreaterThan(29 * 60_000);
		b = second.box;
		const shut = await ana.send("POST", `${base}/puzzles/${box}/move`, { version: b.version, move: { answer: "ZZriddleanswerZZ" } });
		expect(shut.status).toBe(400);
		expect(shut.json.error).toContain("seized");
		await ok(dm, "POST", `${base}/puzzles/${box}/nudge`, { action: "unjam" });
		expect((await get(ana)).current).toMatchObject({ jammedFor: 0, triesLeft: 2 });
	});

	it("sells hints for downtime days, the DM's own first", async () => {
		let b = await get(ana);
		const poor = await ana.send("POST", `${base}/puzzles/${box}/hint`, { version: b.version });
		expect(poor.status).toBe(400);
		expect(poor.json.error).toContain("2 downtime days");
		expect((await ana.send("POST", `${base}/puzzles/${box}/hint`, { version: b.version, free: true })).status).toBe(403);
		await ok(dm, "POST", `${base}/characters/award`, { days: 5 });
		const one = await ok(ana, "POST", `${base}/puzzles/${box}/hint`, { version: b.version });
		expect(one.hint).toBe("Think of the mill.");
		expect(await days(ana, anaChar)).toBe(3);
		// The DM's hints have run out: the puzzle gives its own. This one is the DM's gift.
		b = (await ok(dm, "POST", `${base}/puzzles/${box}/hint`, { version: one.box.version, free: true })).box;
		expect(b.current.hints).toEqual(["Think of the mill.", "The answer has 16 letters."]);
		expect(await days(ana, anaChar)).toBe(3);
	});

	it("gives each layer's reward as it opens, and what is inside at the end", async () => {
		const before = await gold(ana, anaChar);
		let b = await get(ana);
		const opened = await ok(ana, "POST", `${base}/puzzles/${box}/move`, { version: b.version, move: { answer: "zzriddleanswerzz" } });
		expect(opened).toMatchObject({ solved: true, gave: ["+25 GP"] });
		expect(await gold(ana, anaChar)).toBe(before + 25);
		b = opened.box;
		expect(b).toMatchObject({ opened: 1, solved: false, past: [{ title: "The lid", rewardText: "The lid turns.", gave: ["+25 GP"] }], current: { title: "The heart", kind: "lattice", locked: false, view: { size: 3, lit: [1, 3, 4, 5, 7] } } });
		expect(b.inside).toBeUndefined();
		// One press off the middle, then the reset, then the press that finishes it.
		b = (await ok(ana, "POST", `${base}/puzzles/${box}/move`, { version: b.version, move: { cell: 0 } })).box;
		expect(b.current.view.moves).toBe(1);
		b = (await ok(ana, "POST", `${base}/puzzles/${box}/move`, { version: b.version, move: { reset: true } })).box;
		const done = await ok(ana, "POST", `${base}/puzzles/${box}/move`, { version: b.version, move: { cell: 4 } });
		expect(done.box).toMatchObject({ solved: true, opened: 2, inside: "ZZinsideZZ" });
		expect(done.box.current).toBeUndefined();
		expect(await gold(ana, anaChar)).toBe(before + 30);
		expect((await ana.send("POST", `${base}/puzzles/${box}/move`, { version: done.box.version, move: { cell: 4 } })).status).toBe(400);
	});
});

describe("what never reaches a player", () => {
	it("is the answers, the DM's notes, and what is inside a box still shut", async () => {
		// A second box like the first, freshly handed over and untouched.
		const made = await ok(dm, "POST", `${base}/puzzles`, {
			name: "The Twin",
			inside: "ZZinsideZZ",
			dmNotes: "ZZboxnotesZZ",
			layers: [
				{ kind: "riddle", config: { prompt: "What am I?", answers: ["ZZriddleanswerZZ"] }, requirements: [{ type: "word", words: ["ZZsecretwordZZ"], clue: "" }], rewardText: "ZZlayertworewardZZ", hints: ["ZZriddleanswerZZ is not the hint"] },
				{ kind: "sequence", config: { symbols: 4, code: [3, 1, 2] }, rewardText: "ZZlayertworewardZZ" },
			],
		});
		await ok(dm, "POST", `${base}/puzzles/${made.id}/give`, { to: anaChar });
		for (const who of [ana, bo, watcher]) {
			const seen = [(await who.get(`${base}/puzzles`)).text, (await who.get(`${base}/puzzles/${made.id}`)).text, (await who.get(`${base}/party`)).text, (await who.get(`${base}/events`)).text].join("\n");
			for (const secret of SECRETS) expect(seen, `${who.name} / ${secret}`).not.toContain(secret);
			expect(seen).not.toContain('"code"');
			expect(seen).not.toContain('"answers"');
		}
		const asDm = (await dm.get(`${base}/puzzles/${made.id}`)).text;
		for (const secret of SECRETS) expect(asDm).toContain(secret);
		// The DM's preview as a player is held to the same.
		const preview = (await dm.get(`${base}/puzzles/${made.id}`, { "X-View-As": ana.userId })).text;
		for (const secret of SECRETS) expect(preview).not.toContain(secret);
		expect((await dm.get(`${base}/puzzles/${made.id}`, { "X-View-As": ana.userId })).json.canPlay).toBe(true);
	});
});

describe("boxes in the party", () => {
	it("can need a second pair of hands", async () => {
		const made = await ok(dm, "POST", `${base}/puzzles`, { name: "Two-handed", layers: [{ kind: "riddle", config: { prompt: "?", answers: ["yes"] }, requirements: [{ type: "partner", clue: "Two catches, an arm's length apart." }] }] });
		await ok(dm, "POST", `${base}/puzzles/${made.id}/give`, { to: anaChar });
		expect((await ana.get(`${base}/puzzles`)).json.boxes.find((b: any) => b.id === made.id)).toMatchObject({ wantsHand: false, canPlay: true });
		expect((await bo.get(`${base}/puzzles`)).json.boxes.find((b: any) => b.id === made.id)).toMatchObject({ wantsHand: true, canPlay: false });
		expect((await ana.send("POST", `${base}/puzzles/${made.id}/hand`, { characterId: anaChar })).status).toBe(400);
		expect((await bo.send("POST", `${base}/puzzles/${made.id}/hand`, { characterId: anaChar })).status).toBe(403);
		await ok(bo, "POST", `${base}/puzzles/${made.id}/hand`, { characterId: boChar });
		expect((await get(ana, made.id)).current).toMatchObject({ locked: false, requirements: [{ type: "partner", met: true }] });
		expect((await bo.send("POST", `${base}/puzzles/${made.id}/hand`, { characterId: boChar })).status).toBe(400);
	});

	it("change hands, and in the stash belong to everyone", async () => {
		const made = await ok(dm, "POST", `${base}/puzzles/generate`, { kind: "riddle", level: 1, to: anaChar, gold: 7 });
		expect(made.name).not.toBe("");
		expect((await bo.send("POST", `${base}/puzzles/${made.id}/give`, { to: boChar })).status).toBe(403);
		expect((await ana.send("POST", `${base}/puzzles/${made.id}/give`, { to: null })).status).toBe(403);
		await ok(ana, "POST", `${base}/puzzles/${made.id}/give`, { to: "stash" });
		expect(await get(bo, made.id)).toMatchObject({ canPlay: true, holderName: "The party's stash" });
		// From the stash, whoever solves it says which of their characters is at work, and that one is paid.
		const answer = (await get(dm, made.id)).dm.def.layers[0].config.answers[0];
		const b = await get(bo, made.id);
		expect((await bo.send("POST", `${base}/puzzles/${made.id}/move`, { version: b.version, move: { answer } })).status).toBe(400);
		expect((await bo.send("POST", `${base}/puzzles/${made.id}/move`, { version: b.version, move: { answer }, characterId: anaChar })).status).toBe(403);
		const before = await gold(bo, boChar);
		expect(await ok(bo, "POST", `${base}/puzzles/${made.id}/move`, { version: b.version, move: { answer }, characterId: boChar })).toMatchObject({ solved: true, gave: ["+7 GP"] });
		expect(await gold(bo, boChar)).toBe(before + 7);
		await ok(bo, "POST", `${base}/puzzles/${made.id}/give`, { to: boChar });
		expect((await get(ana, made.id)).holderName).toBe("Brunn");
	});

	it("can be made in one go at any difficulty, of any kind", async () => {
		for (const kind of ["riddle", "sequence", "lattice", "rings", ""]) {
			for (const level of [1, 2, 3]) {
				const made = await dm.send("POST", `${base}/puzzles/generate`, { kind, level, to: "stash" });
				expect(made.status, `${kind} ${level}`).toBe(200);
				expect((await get(ana, made.json.id)).current.view).toBeDefined();
			}
		}
		expect((await ana.send("POST", `${base}/puzzles/generate`, { level: 1 })).status).toBe(403);
		expect((await ana.send("POST", `${base}/puzzles/sample`, { kind: "riddle" })).status).toBe(403);
		expect((await ok(dm, "POST", `${base}/puzzles/sample`, { kind: "rings", level: 2 })).config.rings.length).toBe(3);
	});

	it("can be opened, reset or edited by the DM", async () => {
		const made = await ok(dm, "POST", `${base}/puzzles/generate`, { kind: "lattice", level: 2, to: anaChar, gold: 3 });
		let b = await get(ana, made.id);
		const start = b.current.view.lit;
		b = (await ok(ana, "POST", `${base}/puzzles/${made.id}/move`, { version: b.version, move: { cell: 0 } })).box;
		expect(b.current.view.lit).not.toEqual(start);
		await ok(dm, "POST", `${base}/puzzles/${made.id}/nudge`, { action: "reset" });
		expect((await get(ana, made.id)).current.view).toMatchObject({ lit: start, moves: 0 });
		const before = await gold(ana, anaChar);
		expect((await ok(dm, "POST", `${base}/puzzles/${made.id}/nudge`, { action: "open" })).box).toMatchObject({ solved: true });
		expect(await gold(ana, anaChar)).toBe(before + 3);

		// Editing a box keeps the layers already open and starts the others again.
		const def = (await get(dm, box)).dm.def;
		await ok(dm, "PATCH", `${base}/puzzles/${box}`, { name: "The Miller's Box", layers: [...def.layers, { kind: "riddle", config: { prompt: "One more?", answers: ["yes"] } }] });
		expect(await get(ana, box)).toMatchObject({ layers: 3, opened: 2, solved: false, current: { view: { prompt: "One more?" } } });
		await ok(dm, "DELETE", `${base}/puzzles/${made.id}`);
		expect((await ana.get(`${base}/puzzles/${made.id}`)).status).toBe(404);
	});

	it("go to the stash when their holder leaves", async () => {
		await ok(ana, "DELETE", `${base}/characters/${anaChar}`);
		expect((await get(bo, box)).holderName).toBe("The party's stash");
	});
});
