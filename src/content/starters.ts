// Ready-made starting regions: a map with its land, roads and places, what the party
// knows on day one, and a library to go with it. A DM brings one into a campaign and
// then owns every part of it.

import type { Pack } from "./packs.ts";
import nightbloom from "./nightbloom.json";

export interface Starter {
	id: string;
	name: string;
	description: string;
	map: { name: string; cols: number; rows: number; orientation: string; ambience?: string };
	/** Terrain ids by the letter that stands for them in `terrain`. */
	legend: Record<string, string>;
	/** One string per row, one letter per hex. */
	terrain: string[];
	/** One string per row, one digit per hex: the height plus 2. */
	level: string[];
	/** [col, row, letters]: the roads, trails and rivers. */
	paths: Array<[number, number, string]>;
	named: Array<[number, number, string]>;
	/** [col, row, text]: notes for the DM. */
	notes: Array<[number, number, string]>;
	/** [col, row, stage]: what the party knows at the start. */
	known: Array<[number, number, number]>;
	party: [number, number] | null;
	places: Array<{ col: number; row: number; kind: string; name: string; icon: string; stage: number; summary: string; rumour: string; dmNotes: string; art?: string; facilities?: string[] }>;
	lore: Pack;
}

export const STARTERS: Record<string, Starter> = { nightbloom: nightbloom as unknown as Starter };
