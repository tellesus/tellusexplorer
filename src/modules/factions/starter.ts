// Two example factions with the work they offer, so a DM can see how standing, ranks,
// contacts and heat fit together before writing their own. Everything here is the DM's
// to rename, retune or delete; the names and numbers are ours, not from any rulebook.
// Factions and people are named by a short key and swapped for real ids when brought in.

import type { Effect } from "../../shared/effects.ts";
import type { Activity, Outcome } from "../downtime/rules.ts";
import type { Rank } from "./rules.ts";

export interface StarterFaction {
	key: string;
	name: string;
	kind: string;
	summary: string;
	dmNotes: string;
	ranks: Rank[];
	/** The party has heard of it from the start. */
	known: boolean;
}
export const STARTER_FACTIONS: StarterFaction[] = [
	{
		key: "guild",
		name: "The Makers' Guild",
		kind: "Guild",
		summary: "Smiths, tinkers, masons and wrights who have agreed what a day's work is worth. Members get first call on the workshops, and a seat when prices are set.",
		dmNotes: "An example guild. Standing is earned by steady work; rank opens better-paid commissions.",
		ranks: [
			{ name: "Journeyman", at: 2 },
			{ name: "Guildsman", at: 6 },
			{ name: "Master", at: 14 },
		],
		known: true,
	},
	{
		key: "crew",
		name: "The Lamplighters",
		kind: "Crew",
		summary: "They do light the lamps. They also know which doors are left unbarred, who is away from home, and what anything is worth to someone who will not ask where it came from.",
		dmNotes: "An example thieves' crew, unknown to the party until someone finds a way in (the contact below, or standing earned). Its jobs pay better than honest work and bring heat.",
		ranks: [
			{ name: "Lookout", at: 1 },
			{ name: "Hand", at: 5 },
			{ name: "Wick", at: 12 },
		],
		known: false,
	},
];

export interface StarterContact {
	key: string;
	faction: string;
	name: string;
	role: string;
	note: string;
	dmNotes: string;
}
export const STARTER_CONTACTS: StarterContact[] = [
	{ key: "warden", faction: "guild", name: "Hesta Brask", role: "guild warden", note: "Keeps the guild's roll and hands out its commissions. Fair, and slow to forget a botched job.", dmNotes: "" },
	{ key: "fence", faction: "crew", name: "Nib", role: "lamp-trimmer", note: "Buys what cannot be sold in daylight, at a third of its worth.", dmNotes: "Knowing Nib is the way into the Lamplighters." },
];

const out = (id: string, band: Outcome["band"], text: string, effects: Effect[] = []): Outcome => ({ id, band, label: "", text, effects, weight: 1 });
const rep = (factionId: string, amount: string): Effect => ({ type: "rep", factionId, amount });
const gold = (amount: string): Effect => ({ type: "gold", amount });
const heat = (amount: string): Effect => ({ type: "heat", amount });

export interface StarterJob {
	name: string;
	def: Activity;
}
/** `factionId` in a gate or an effect, and `contactId`, hold a key from the lists above. */
export const STARTER_JOBS: StarterJob[] = [
	{
		name: "Guild work",
		def: {
			kind: "work",
			summary: "Put in a day at the guild's benches. The pay is modest; the wardens notice who turns up.",
			where: { terrains: [], facilities: ["guildhall"] },
			cost: { days: 1, gold: 0, items: [] },
			roll: { type: "check", options: [], dc: 11 },
			settle: "auto",
			repeat: true,
			gate: null,
			outcomes: [
				out("g", "great", "Clean work, done early. The warden makes a mark by your name.", [gold("2d4+2"), rep("guild", "2")]),
				out("s", "success", "A fair day's work for a fair day's pay.", [gold("1d4+1"), rep("guild", "1")]),
				out("f", "fail", "Slow going. You are paid for half a day.", [gold("1")]),
				out("b", "bad", "You spoil a piece, and the cost of it comes out of your purse.", [gold("-2"), rep("guild", "-1")]),
			],
		},
	},
	{
		name: "Guild commission",
		def: {
			kind: "work",
			summary: "Take one of the commissions the guild keeps for its own: three days on a piece someone is paying well for.",
			where: { terrains: [], facilities: ["guildhall"] },
			cost: { days: 3, gold: 0, items: [] },
			roll: { type: "check", options: [], dc: 14 },
			settle: "auto",
			repeat: false,
			gate: { factionId: "guild", rank: 1 },
			outcomes: [
				out("g", "great", "The buyer is delighted and says so to anyone who will listen.", [gold("6d6"), rep("guild", "3")]),
				out("s", "success", "Delivered as agreed.", [gold("4d6"), rep("guild", "2")]),
				out("f", "fail", "It will do, the buyer says, and pays accordingly.", [gold("2d6")]),
				out("b", "bad", "The buyer sends it back. The guild makes good the loss and remembers who caused it.", [rep("guild", "-2")]),
			],
		},
	},
	{
		name: "Ask around after the Lamplighters",
		def: {
			kind: "network",
			summary: "Someone in this town moves goods after dark. Buy a few drinks and find out who.",
			where: { terrains: [], facilities: ["tavern"] },
			cost: { days: 1, gold: 2, items: [] },
			roll: { type: "check", options: ["persuasion", "deception", "insight", "investigation"], dc: 13 },
			settle: "auto",
			repeat: false,
			gate: null,
			outcomes: [
				out("s", "success", "A name, and a time to be standing under a certain lamp.", [{ type: "contact", contactId: "fence" }, rep("crew", "1")]),
				out("f", "fail", "Nobody knows anything, and they all know you were asking."),
				out("b", "bad", "You asked the wrong person. Word gets round that someone is sniffing about.", [heat("1")]),
			],
		},
	},
	{
		name: "A quiet job",
		def: {
			kind: "work",
			summary: "The Lamplighters have a door that needs opening or a crate that needs to go astray. It pays far better than honest work, and somebody always notices.",
			where: { terrains: [], facilities: ["tavern"] },
			cost: { days: 2, gold: 0, items: [] },
			roll: { type: "check", options: ["stealth", "sleight-of-hand", "deception", "thieves-tools"], dc: 14 },
			settle: "auto",
			repeat: false,
			gate: { factionId: "crew", rank: 0 },
			outcomes: [
				out("g", "great", "In and out, and nobody the wiser.", [gold("6d6+10"), rep("crew", "2")]),
				out("s", "success", "Done, though you were seen leaving.", [gold("4d6+5"), rep("crew", "1"), heat("1")]),
				out("f", "fail", "It goes wrong and you get out with nothing but your skin.", [heat("2")]),
				out("b", "bad", "The watch has your description, and the crew is not pleased.", [heat("3"), rep("crew", "-1"), { type: "note", text: "A quiet job went badly: the watch has a description." }]),
			],
		},
	},
	{
		name: "Lie low",
		def: {
			kind: "other",
			summary: "Stay indoors, change your coat, let the talk die down.",
			where: { terrains: [], facilities: [] },
			cost: { days: 2, gold: 1, items: [] },
			roll: { type: "none" },
			settle: "auto",
			repeat: true,
			gate: null,
			outcomes: [out("o", null, "The streets find something else to talk about.", [heat("-1")])],
		},
	},
];
