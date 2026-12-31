// A riddle or word lock: the box wants a word. Several spellings can be accepted.

import { type Kind, isObject } from "./kind.ts";

export interface RiddleConfig {
	prompt: string;
	answers: string[];
}
export interface RiddleState {
	tries: number;
}

/** "The River!" and "river" are the same answer. */
export const plain = (s: string): string =>
	s
		.toLowerCase()
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.replace(/[^a-z0-9]+/g, " ")
		.trim()
		.replace(/^(a|an|the) /, "");

// Old riddles of the kind told round any fire, in our own wording.
const POOL: Array<[1 | 2 | 3, string, string[]]> = [
	[1, "I have a face and two hands, but no arms and no legs. What am I?", ["clock", "watch", "timepiece"]],
	[1, "The more of me you take, the more you leave behind. What am I?", ["footsteps", "steps", "footprints"]],
	[1, "I have teeth, yet I never bite. What am I?", ["comb", "saw", "gear", "cog"]],
	[1, "I am full of holes, and still I hold water. What am I?", ["sponge"]],
	[2, "I speak without a mouth and answer without ears. I live where the walls stand far apart. What am I?", ["echo"]],
	[2, "Feed me and I live. Give me drink and I die. What am I?", ["fire", "flame"]],
	[2, "I have cities but no houses, rivers but no water, forests but no trees. What am I?", ["map", "chart"]],
	[2, "I run but never walk, I have a mouth but never speak, I have a bed but never sleep. What am I?", ["river", "stream"]],
	[3, "Who makes me has no wish for me. Who buys me has no use for me. Who uses me never knows it. What am I?", ["coffin", "casket"]],
	[3, "At dawn I lie stretched at your feet. All day I follow you. At noon I all but vanish. What am I?", ["shadow"]],
	[3, "The more there is of me, the less you see. What am I?", ["darkness", "dark", "fog", "mist", "night"]],
	[3, "I am lit each night without a flame, and put out each morning though no one touched me. What am I?", ["stars", "star", "the stars"]],
];

export const riddle: Kind<RiddleConfig, RiddleState> = {
	id: "riddle",
	name: "Riddle or word lock",
	blurb: "The box asks something and wants a word back. You may accept several spellings.",
	check(raw) {
		if (!isObject(raw)) return "The riddle's settings are missing.";
		const prompt = typeof raw.prompt === "string" ? raw.prompt.trim().slice(0, 2000) : "";
		const answers = (Array.isArray(raw.answers) ? raw.answers : []).filter((a): a is string => typeof a === "string" && plain(a) !== "").map((a) => a.trim().slice(0, 80));
		if (!prompt) return "Write what the box asks.";
		if (answers.length === 0) return "Give at least one answer the box accepts.";
		return { prompt, answers: answers.slice(0, 12) };
	},
	start: () => ({ tries: 0 }),
	show: (config, state) => ({ prompt: config.prompt, tries: state.tries }),
	move(config, state, move) {
		const said = isObject(move) && typeof move.answer === "string" ? plain(move.answer.slice(0, 200)) : "";
		if (!said) return "Say something.";
		const right = config.answers.some((a) => plain(a) === said);
		return right ? { state, solved: true, say: "Something inside gives way." } : { state: { tries: state.tries + 1 }, solved: false, wrong: true, say: "Nothing happens." };
	},
	hint(config, _state, n) {
		const word = plain(config.answers[0] ?? "");
		const letters = word.replace(/ /g, "");
		if (n === 0) return word.includes(" ") ? `The answer is ${word.split(" ").length} words.` : `The answer has ${letters.length} letters.`;
		if (n === 1) return `It begins with "${letters[0]!.toUpperCase()}".`;
		if (n === 2) return `It ends with "${letters[letters.length - 1]!.toUpperCase()}".`;
		// After that: every other letter.
		return `It reads: ${[...word].map((ch, i) => (ch === " " ? "  " : i % 2 === 0 ? ch.toUpperCase() : "_")).join(" ")}`;
	},
	generate(level, rng) {
		const pool = POOL.filter((p) => p[0] === level);
		const [, prompt, answers] = pool[rng.d(pool.length) - 1]!;
		return { prompt, answers };
	},
	answer: (config) => config.answers.join(" / "),
};
