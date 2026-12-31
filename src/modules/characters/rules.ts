// Characters as the browser is sent them. Everyone at the table sees a character's
// card; the sheet, purse and pack go only to its player and the DM.

import type { Calendar } from "../../shared/calendar.ts";

export interface Sheet {
	/** Bonus to each skill, by the ruleset's skill id. One not listed rolls at +0. */
	skills: Record<string, number>;
	/** Tools the character can use, with the bonus to rolls with each. */
	tools: Record<string, number>;
	languages: string;
}

/** What a player has asked to change and the DM has not yet approved. */
export interface PendingSheet {
	class?: string;
	level?: number;
	skills?: Record<string, number>;
	tools?: Record<string, number>;
}

export interface Held {
	itemId: string;
	name: string;
	kind: string;
	description: string;
	value: number;
	qty: number;
}

export interface CharacterView {
	id: string;
	name: string;
	class: string;
	level: number;
	portraitFileId: string | null;
	ownerId: string;
	ownerName: string;
	mine: boolean;
	/** Sent only to the character's player and the DM. */
	full?: {
		sheet: Sheet;
		notes: string;
		gold: number;
		days: number;
		items: Held[];
		pending: PendingSheet | null;
	};
}

export interface ItemView {
	id: string;
	name: string;
	kind: string;
	description: string;
	dmNotes: string;
	value: number;
}

export interface PartyView {
	day: number;
	date: string;
	season: string;
	calendar: Calendar;
	characters: CharacterView[];
	stash: { gold: number; items: Held[] };
	/** DM only: every item that exists, held or not. */
	catalog?: ItemView[];
}

export const ITEM_KINDS = ["Gear", "Ingredient", "Consumable", "Treasure", "Key", "Curio"] as const;

export const emptySheet = (): Sheet => ({ skills: {}, tools: {}, languages: "" });

export function reviveSheet(json: string | null | undefined): Sheet {
	try {
		const s = JSON.parse(json || "{}") as Partial<Sheet>;
		return { skills: s.skills ?? {}, tools: s.tools ?? {}, languages: s.languages ?? "" };
	} catch {
		return emptySheet();
	}
}

/** The bonus a character rolls with: a skill or a tool, +0 for anything they have not written down. */
export const bonusFor = (sheet: Sheet, id: string): number => sheet.skills[id] ?? sheet.tools[id] ?? 0;

export const showBonus = (n: number): string => (n >= 0 ? `+${n}` : `−${-n}`);
