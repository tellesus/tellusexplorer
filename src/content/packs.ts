// Ready-made sets of lore a DM can bring into a campaign. Everything arrives
// unrevealed, and is the DM's to edit.

import tellus from "./tellus.json";

export interface PackEntry {
	title: string;
	category: string;
	tags: string[];
	dmNotes?: string;
	/** A picture that ships with the site, for the entry's art. */
	art?: string;
	stages: Array<{ label: string; body: string }>;
}
export interface Pack {
	name: string;
	description: string;
	entries: PackEntry[];
}

export const PACKS: Record<string, Pack> = { tellus: tellus as Pack };
