// Factions: guilds, temples, courts and crews. Each character has a reputation with each
// one, which earns ranks; the party comes to know people there; and risky work draws
// heat. Pure functions and the shapes the browser is sent.

export interface Rank {
	name: string;
	/** The reputation it is reached at. */
	at: number;
}

export const DEFAULT_RANKS: Rank[] = [
	{ name: "Known", at: 1 },
	{ name: "Trusted", at: 5 },
	{ name: "Sworn", at: 12 },
	{ name: "Inner circle", at: 25 },
];

export const FACTION_KINDS = ["Guild", "Temple", "Court", "Crew", "Company", "Order", "Other"];

export function reviveRanks(json: string | null | undefined): Rank[] {
	try {
		const list = JSON.parse(json || "[]") as Rank[];
		return Array.isArray(list)
			? list
					.filter((r) => r && typeof r.name === "string" && Number.isFinite(r.at))
					.map((r) => ({ name: r.name, at: Math.floor(r.at) }))
					.sort((a, b) => a.at - b.at)
			: [];
	} catch {
		return [];
	}
}

/** Which rank a reputation has reached: its place in the list, or -1 for none yet. */
export function rankIndex(ranks: Rank[], rep: number): number {
	let at = -1;
	ranks.forEach((r, i) => {
		if (rep >= r.at) at = i;
	});
	return at;
}
export const rankName = (ranks: Rank[], rep: number): string => ranks[rankIndex(ranks, rep)]?.name ?? (rep < 0 ? "Unwelcome" : "A stranger");

export const HEAT_MAX = 20;
/** Heat in words. The DM is told each time a character climbs into a new band. */
export const HEAT_BANDS = [
	{ at: 0, name: "Unnoticed" },
	{ at: 1, name: "Whispered about" },
	{ at: 4, name: "Watched" },
	{ at: 8, name: "Hunted" },
	{ at: 12, name: "Burned" },
];
export function heatBand(heat: number): number {
	let at = 0;
	HEAT_BANDS.forEach((b, i) => {
		if (heat >= b.at) at = i;
	});
	return at;
}
export const heatName = (heat: number): string => HEAT_BANDS[heatBand(heat)]!.name;

/** What an activity may ask of the character doing it. `rank` is a place in the faction's list of ranks. */
export interface Gate {
	factionId: string;
	rank: number;
}

// ---------- what the browser is sent ----------

export interface ContactView {
	id: string;
	factionId: string | null;
	name: string;
	role: string;
	note: string;
	known: boolean;
	dmNotes?: string;
}
export interface StandingView {
	characterId: string;
	characterName: string;
	rep: number;
	rank: string;
	/** The next rank up, if there is one. */
	next: Rank | null;
}
export interface FactionView {
	id: string;
	name: string;
	kind: string;
	summary: string;
	ranks: Rank[];
	known: boolean;
	/** The viewer's own characters; every character, for the DM. */
	standing: StandingView[];
	contacts: ContactView[];
	dmNotes?: string;
	/** The summary as written, for the DM's editor: `summary` has its library links resolved. */
	rawSummary?: string;
}
export interface HeatView {
	characterId: string;
	characterName: string;
	heat: number;
	band: string;
}
export interface FactionsView {
	factions: FactionView[];
	/** People the party knows who belong to no faction. */
	loose: ContactView[];
	heat: HeatView[];
}
