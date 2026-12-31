// Effects: the short list of things that can change a campaign. A downtime result, a
// puzzle box's reward and the DM's own grant button all say what they do with these, so
// there is one place that applies them, logs them and can undo them (src/worker/effects.ts).

/** Dice the server rolls. Tests swap in their own. */
export interface Rng {
	/** A whole number from 1 to n. */
	d: (n: number) => number;
}

export type Effect =
	/** Gold pieces to (or, with a minus, from) the character. `amount` is dice: "10", "2d6", "-5". */
	| { type: "gold"; amount: string }
	/** Downtime days. */
	| { type: "days"; amount: string }
	/** Some of one item. A minus takes them away. */
	| { type: "item"; itemId: string; qty: string }
	/** `picks` draws from a weighted table of items. */
	| { type: "loot"; picks: number; rows: Array<{ itemId: string; qty: string; weight: number }> }
	/** A stage of a library entry: to the whole party, or (secret) to this character's player alone. */
	| { type: "lore"; stageId: string; secret: boolean }
	/** A rumour from the library that the party has not heard yet, picked at random. */
	| { type: "rumour" }
	/** What the party knows of one hex rises to this stage. */
	| { type: "hex"; mapId: string; col: number; row: number; stage: number }
	/** The party learns a recipe. */
	| { type: "recipe"; recipeId: string }
	/** A puzzle box the DM has made and not yet handed out. */
	| { type: "box"; boxId: string }
	/** Reputation with a faction, for the character. A minus loses standing. */
	| { type: "rep"; factionId: string; amount: string }
	/** Unwelcome attention on the character. A minus lets it cool. */
	| { type: "heat"; amount: string }
	/** The party comes to know someone the DM has written up. */
	| { type: "contact"; contactId: string }
	/** Fills (or, with a minus, empties) segments of a clock. */
	| { type: "clock"; clockId: string; amount: string }
	/** A line for the DM's eyes: a complication to pick up later. */
	| { type: "note"; text: string };

export type EffectType = Effect["type"];

export const EFFECT_NAMES: Record<EffectType, string> = {
	gold: "Gold",
	days: "Downtime days",
	item: "An item",
	loot: "Items from a table",
	lore: "A library entry",
	rumour: "A rumour from the library",
	hex: "A hex on the map",
	recipe: "A recipe",
	box: "A puzzle box",
	rep: "Reputation with a faction",
	heat: "Heat",
	contact: "A contact",
	clock: "Ticks of a clock",
	note: "A note to the DM",
};

/** What actually changed, kept so that it can be put back. */
export type Applied =
	| { type: "gold"; holder: string; delta: number }
	| { type: "days"; characterId: string; delta: number }
	| { type: "item"; holder: string; itemId: string; delta: number; name: string }
	| { type: "lore"; stageId: string; audience: string; title: string }
	| { type: "hex"; mapId: string; col: number; row: number; from: number; to: number }
	| { type: "recipe"; recipeId: string; name: string }
	| { type: "box"; boxId: string; name: string }
	| { type: "project"; projectId: string; days: number; started: boolean; finished: boolean }
	| { type: "rep"; factionId: string; characterId: string; delta: number }
	| { type: "heat"; characterId: string; delta: number }
	| { type: "contact"; contactId: string; name: string }
	| { type: "clock"; clockId: string; delta: number; name: string }
	| { type: "note"; text: string };

const DICE = /^\s*(-)?\s*(?:(\d{0,2})d(\d{1,3})|(\d{1,6}))\s*(?:([+-])\s*(\d{1,6}))?\s*$/i;

/** "3", "2d6", "d20+2", "-1d4". Anything else is not dice. */
export const validDice = (expr: string): boolean => DICE.test(expr);

export function rollDice(expr: string, rng: Rng): number {
	const m = DICE.exec(expr);
	if (!m) return 0;
	let total = 0;
	if (m[3]) {
		const count = Math.max(1, Math.min(40, Number(m[2] || 1)));
		const sides = Math.max(1, Number(m[3]));
		for (let i = 0; i < count; i++) total += rng.d(sides);
	} else total = Number(m[4]);
	if (m[6]) total += (m[5] === "-" ? -1 : 1) * Number(m[6]);
	return m[1] ? -total : total;
}

/** One row of a weighted table. */
export function pickWeighted<T extends { weight: number }>(rows: T[], rng: Rng): T | null {
	const total = rows.reduce((n, r) => n + Math.max(0, r.weight), 0);
	if (total <= 0) return null;
	let at = rng.d(total);
	for (const r of rows) {
		at -= Math.max(0, r.weight);
		if (at <= 0) return r;
	}
	return rows[rows.length - 1] ?? null;
}

/** What a settlement can offer. Activities and recipes may ask for one. */
export const FACILITIES = [
	{ id: "market", name: "Market" },
	{ id: "tavern", name: "Tavern" },
	{ id: "library", name: "Library" },
	{ id: "temple", name: "Temple" },
	{ id: "guildhall", name: "Guild hall" },
	{ id: "workshop", name: "Workshop" },
	{ id: "smithy", name: "Smithy" },
	{ id: "apothecary", name: "Apothecary" },
] as const;
export const facilityName = (id: string): string => FACILITIES.find((f) => f.id === id)?.name ?? id;
export const splitList = (text: string): string[] =>
	text
		.split(",")
		.map((s) => s.trim())
		.filter(Boolean);
