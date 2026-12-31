// What the browser is sent about the "Where next?" board.

export interface LeadView {
	/** 'lead:ID', 'lore:ENTRY' or 'place:ID'. */
	key: string;
	source: "lead" | "rumour" | "place";
	title: string;
	note: string;
	/** The note as written, sent to whoever may edit it: `note` has its library links resolved. */
	rawNote?: string;
	/** Where it leads in the app: a library entry, or a map with a hex picked out. */
	link: { to: "library"; id: string } | { to: "map"; id: string; hex: string | null } | null;
	/** Who wrote it, for a lead written by hand. */
	by: string | null;
	/** The viewer may edit it or cross it off. */
	mine: boolean;
	/** Known to one player alone (the DM sees whose). */
	secret: string | null;
	interested: string[];
	iAmIn: boolean;
	done: boolean;
}
export interface BoardView {
	leads: LeadView[];
	/** Hand-written leads that were crossed off, newest first. */
	done: LeadView[];
}
