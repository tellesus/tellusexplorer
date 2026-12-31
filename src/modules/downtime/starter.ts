// A starter set of downtime: things to gather, a handful of activities and a few
// recipes, so a new campaign has something to do with its days at once. Everything here
// is the DM's to rename, retune or delete; numbers are our own, not from any rulebook.
// Items are named by a short key here and swapped for real ids when the set is brought in.

import type { Effect } from "../../shared/effects.ts";
import type { Activity, Outcome, Recipe } from "./rules.ts";

export interface StarterItem {
	key: string;
	name: string;
	kind: string;
	description: string;
	value: number;
}

export const STARTER_ITEMS: StarterItem[] = [
	{ key: "moss", name: "Healing moss", kind: "Ingredient", description: "A soft grey-green moss that grows on the shaded side of old trees. Pressed on a wound, it slows the bleeding.", value: 2 },
	{ key: "bitterroot", name: "Bitterroot", kind: "Ingredient", description: "A knotted root, foul on the tongue. Boiled down, it draws poison out.", value: 3 },
	{ key: "nightcap", name: "Nightcap mushroom", kind: "Ingredient", description: "A dark, bell-shaped mushroom that glows very faintly once the sun is down.", value: 4 },
	{ key: "resin", name: "Ironbark resin", kind: "Ingredient", description: "Amber sap that sets as hard as horn. Tinkers use it to seal and to glue.", value: 4 },
	{ key: "sage", name: "Dust sage", kind: "Ingredient", description: "Silver-leaved scrub with a sharp, clean smell. Burned, it keeps biting flies away.", value: 2 },
	{ key: "cactus", name: "Cactus pulp", kind: "Ingredient", description: "The wet heart of a barrel cactus. It keeps, and it soothes burns.", value: 2 },
	{ key: "sunpetal", name: "Sunpetal", kind: "Ingredient", description: "A small flower, yellow as brass, that only opens at noon.", value: 5 },
	{ key: "scrap", name: "Old-world scrap", kind: "Ingredient", description: "Gears, plates and lengths of wire from before the fall. Most of it still shines under the dust.", value: 5 },
	{ key: "spring", name: "Coiled spring", kind: "Ingredient", description: "A spring of old steel that has kept its temper. Hard to make, easy to use.", value: 8 },
	{ key: "draught", name: "Healing draught", kind: "Consumable", description: "A bitter green tonic in a stoppered bottle. It closes wounds faster than rest alone.", value: 40 },
	{ key: "antidote", name: "Bitterroot antidote", kind: "Consumable", description: "A thick black syrup. A spoonful steadies someone who has been poisoned.", value: 40 },
	{ key: "smoke", name: "Sage smoke bundle", kind: "Consumable", description: "A tight bundle of dust sage. Lit, it smoulders for an hour and nothing with wings will come near.", value: 6 },
	{ key: "lockpick", name: "Clockwork pick", kind: "Gear", description: "A hand-wound pick that feels out a lock by itself. It is good for a few locks before the spring tires.", value: 60 },
	{ key: "lantern", name: "Nightcap lantern", kind: "Gear", description: "A glass bulb of resin with nightcap spores set inside. It gives a dim blue light and needs no flame.", value: 25 },
];

const loot = (picks: number, rows: Array<[string, string, number]>): Effect => ({ type: "loot", picks, rows: rows.map(([itemId, qty, weight]) => ({ itemId, qty, weight })) });
const out = (id: string, band: Outcome["band"], label: string, text: string, effects: Effect[] = [], weight = 1): Outcome => ({ id, band, label, text, effects, weight });

const WOODS: Array<[string, string, number]> = [
	["moss", "1d2", 4],
	["bitterroot", "1", 3],
	["nightcap", "1", 2],
	["resin", "1", 1],
];
const DRY: Array<[string, string, number]> = [
	["sage", "1d2", 4],
	["cactus", "1d2", 3],
	["sunpetal", "1", 2],
];
const RUINS: Array<[string, string, number]> = [
	["scrap", "1d3", 5],
	["spring", "1", 2],
	["resin", "1", 1],
];

export const STARTER_ACTIVITIES: Array<{ name: string; def: Activity }> = [
	{
		name: "Forage in the woods",
		def: {
			kind: "forage",
			summary: "A day among the trees looking for what heals, what glues and what glows.",
			where: { terrains: ["forest", "deepforest", "jungle", "swamp"], facilities: [] },
			cost: { days: 1, gold: 0, items: [] },
			roll: { type: "check", options: ["survival", "nature"], dc: 12 },
			settle: "auto",
			repeat: true,
			outcomes: [
				out("great", "great", "A fine haul", "You find a stand nobody has picked over and fill your satchel.", [loot(2, WOODS)]),
				out("success", "success", "Something useful", "It takes most of the day, but you come back with something worth having.", [loot(1, WOODS)]),
				out("fail", "fail", "Nothing", "Plenty of green, none of it any use."),
				out("bad", "bad", "Lost", "You lose the trail and spend the night finding it again.", [{ type: "note", text: "got lost foraging. Did anything see them?" }]),
			],
		},
	},
	{
		name: "Forage in dry country",
		def: {
			kind: "forage",
			summary: "A day walking the scrub and the washes, where little grows and all of it is tough.",
			where: { terrains: ["desert", "dunes", "scrub", "badlands", "mesa", "plains", "hills"], facilities: [] },
			cost: { days: 1, gold: 0, items: [] },
			roll: { type: "check", options: ["survival", "nature"], dc: 13 },
			settle: "auto",
			repeat: true,
			outcomes: [
				out("great", "great", "A fine haul", "A wash that still holds a little water, and everything that grows by it.", [loot(2, DRY)]),
				out("success", "success", "Something useful", "Slim pickings, but pickings.", [loot(1, DRY)]),
				out("fail", "fail", "Nothing", "Dust, thorns and a long walk back."),
			],
		},
	},
	{
		name: "Pick through the ruins",
		def: {
			kind: "forage",
			summary: "A day turning over old stone for the metal the builders left behind.",
			where: { terrains: ["ruins", "underground"], facilities: [] },
			cost: { days: 1, gold: 0, items: [] },
			roll: { type: "check", options: ["investigation", "perception"], dc: 13 },
			settle: "auto",
			repeat: true,
			outcomes: [
				out("great", "great", "A sealed room", "Behind a fallen lintel, a room nobody has opened since it was shut.", [loot(2, RUINS), { type: "gold", amount: "2d6" }]),
				out("success", "success", "Salvage", "Under the dust, something that still turns.", [loot(1, RUINS)]),
				out("fail", "fail", "Nothing", "Others have been here first, and long ago."),
				out("bad", "bad", "Noticed", "You find nothing. Something, you think, found you.", [{ type: "note", text: "was noticed while picking through ruins." }]),
			],
		},
	},
	{
		name: "Ask around",
		def: {
			kind: "network",
			summary: "An evening buying drinks and listening. People talk; some of it is even true.",
			where: { terrains: [], facilities: ["tavern"] },
			cost: { days: 1, gold: 3, items: [] },
			roll: { type: "check", options: ["persuasion", "insight", "deception"], dc: 12 },
			settle: "auto",
			repeat: false,
			outcomes: [
				out("great", "great", "Loose tongues", "By the end of the night you have heard more than you paid for.", [{ type: "rumour" }, { type: "rumour" }]),
				out("success", "success", "A rumour", "Someone leans in and tells you what they heard.", [{ type: "rumour" }]),
				out("fail", "fail", "Nothing", "Weather, prices and somebody's cousin. Nothing you can use."),
				out("bad", "bad", "Fleeced", "You wake with a sore head and a lighter purse.", [{ type: "gold", amount: "-1d6" }]),
			],
		},
	},
	{
		name: "Research in the library",
		def: {
			kind: "research",
			summary: "A day with the books, looking into something from your own library. If there is more to learn about it, and you are sharp enough, you learn it.",
			where: { terrains: [], facilities: ["library"] },
			cost: { days: 1, gold: 1, items: [] },
			roll: { type: "check", options: ["investigation", "history", "arcana", "religion"], dc: 14 },
			settle: "auto",
			repeat: false,
			outcomes: [
				out("success", "success", "A find", "Between two duller pages, exactly what you were looking for."),
				out("fail", "fail", "Nothing yet", "The answer may be here, but you did not find it today."),
			],
		},
	},
	{
		name: "Work for wages",
		def: {
			kind: "work",
			summary: "Honest work by the day: hauling, guarding, scribing, whatever is going. There is only work where there are people.",
			where: { terrains: ["settled", "farmland"], facilities: [] },
			cost: { days: 1, gold: 0, items: [] },
			roll: { type: "none" },
			settle: "auto",
			repeat: true,
			outcomes: [out("pay", null, "Paid", "A day's work for a day's pay.", [{ type: "gold", amount: "2" }])],
		},
	},
	{
		name: "Something else",
		def: {
			kind: "other",
			summary: "Anything not on this list. Say what you are trying to do and how; your DM decides how it turns out.",
			where: { terrains: [], facilities: [] },
			cost: { days: 1, gold: 0, items: [] },
			roll: { type: "check", options: [], dc: 12 },
			settle: "dm",
			repeat: false,
			outcomes: [out("well", "success", "It goes well", "It goes the way you hoped."), out("mixed", null, "Mixed results", "It works, after a fashion."), out("badly", "fail", "It goes badly", "It does not go the way you hoped.")],
		},
	},
];

export const STARTER_RECIPES: Array<{ name: string; known: boolean; def: Recipe }> = [
	{
		name: "Healing draught",
		known: true,
		def: { itemId: "draught", qty: 1, ingredients: [{ itemId: "moss", qty: 2 }, { itemId: "sunpetal", qty: 1 }], tool: "herbalism-kit", facility: "", days: 2, gold: 5, note: "Steeped, strained and left a night to settle." },
	},
	{
		name: "Bitterroot antidote",
		known: true,
		def: { itemId: "antidote", qty: 1, ingredients: [{ itemId: "bitterroot", qty: 2 }, { itemId: "cactus", qty: 1 }], tool: "alchemist-s-supplies", facility: "", days: 2, gold: 5, note: "Boiled down until it will not pour." },
	},
	{
		name: "Sage smoke bundle",
		known: true,
		def: { itemId: "smoke", qty: 2, ingredients: [{ itemId: "sage", qty: 2 }], tool: "", facility: "", days: 1, gold: 0, note: "Anyone with twine and patience can make these." },
	},
	{
		name: "Clockwork pick",
		known: false,
		def: { itemId: "lockpick", qty: 1, ingredients: [{ itemId: "scrap", qty: 3 }, { itemId: "spring", qty: 1 }, { itemId: "resin", qty: 1 }], tool: "tinker-s-tools", facility: "workshop", days: 4, gold: 10, note: "Fine work: it needs a proper bench." },
	},
	{
		name: "Nightcap lantern",
		known: false,
		def: { itemId: "lantern", qty: 1, ingredients: [{ itemId: "nightcap", qty: 2 }, { itemId: "resin", qty: 2 }], tool: "glassblower-s-tools", facility: "", days: 3, gold: 5, note: "The spores must be sealed in while the resin is still warm." },
	},
];
