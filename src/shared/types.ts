// The shapes the server sends to the browser. A player's copy of each shape simply
// lacks the fields they may not see: the server leaves them out, the browser never hides them.

import type { Grid, Orientation } from "./hex.ts";

export type Role = "owner" | "dm" | "player" | "spectator";
export const isDmRole = (r: Role): boolean => r === "owner" || r === "dm";

/** How well the party knows a hex. */
export const HEX_STAGES = ["Hidden", "Rumoured", "Sighted", "Visited", "Explored"] as const;
export const HEX = { hidden: 0, rumoured: 1, sighted: 2, visited: 3, explored: 4 } as const;

/** How well the party knows a place inside a hex or on a picture map. */
export const PLACE_STAGES = ["Hidden", "Rumoured", "Found", "Cleared"] as const;
export const PLACE = { hidden: 0, rumoured: 1, found: 2, cleared: 3 } as const;

export const PLACE_KINDS = [
	{ id: "feature", name: "Feature", hint: "Something to find in the wilds: a spring, a wreck, a shrine." },
	{ id: "site", name: "Site", hint: "A simple place: one card, perhaps a short delve." },
	{ id: "location", name: "Location", hint: "A whole place with its own map." },
] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number]["id"];

export interface Terrain {
	id: string;
	name: string;
	color: string;
	glyph: string;
}

/** Starting terrain list. Kept as data so a campaign can bring its own later. */
export const TERRAINS: Terrain[] = [
	{ id: "unknown", name: "Unmarked", color: "#3a3631", glyph: "" },
	{ id: "plains", name: "Plains", color: "#9aa65a", glyph: "" },
	{ id: "farmland", name: "Farmland", color: "#b9b25f", glyph: "≡" },
	{ id: "forest", name: "Forest", color: "#4f7a45", glyph: "♣" },
	{ id: "deepforest", name: "Deep forest", color: "#2f5536", glyph: "♣" },
	{ id: "jungle", name: "Jungle", color: "#3d7d58", glyph: "❦" },
	{ id: "hills", name: "Hills", color: "#a08a5a", glyph: "∩" },
	{ id: "mountains", name: "Mountains", color: "#857f78", glyph: "▲" },
	{ id: "desert", name: "Desert", color: "#d6b877", glyph: "" },
	{ id: "dunes", name: "Dunes", color: "#c9a765", glyph: "∿" },
	{ id: "scrub", name: "Scrubland", color: "#b3a66a", glyph: "⁖" },
	{ id: "badlands", name: "Badlands", color: "#a8684a", glyph: "⋰" },
	{ id: "mesa", name: "Mesa", color: "#b9794f", glyph: "⊓" },
	{ id: "rock", name: "Bare rock", color: "#8d7f70", glyph: "" },
	{ id: "ruins", name: "Ruins", color: "#8a8577", glyph: "∏" },
	{ id: "swamp", name: "Swamp", color: "#5c6b4d", glyph: "⌇" },
	{ id: "tundra", name: "Tundra", color: "#b9c4c4", glyph: "" },
	{ id: "volcanic", name: "Volcanic", color: "#5a3a36", glyph: "▲" },
	{ id: "coast", name: "Coast", color: "#8fb3a8", glyph: "" },
	{ id: "water", name: "Water", color: "#4d7ea0", glyph: "≈" },
	{ id: "deepwater", name: "Deep water", color: "#335c80", glyph: "≈" },
	{ id: "settled", name: "Settled land", color: "#b08e72", glyph: "⌂" },
	{ id: "underground", name: "Underground", color: "#4a4353", glyph: "" },
];
export const terrainById = (id: string | undefined): Terrain => TERRAINS.find((t) => t.id === id) ?? TERRAINS[0]!;

/** What can run through a hex. Each is one letter in a hex's `paths`. */
export const PATHS = [
	{ id: "r", name: "Road" },
	{ id: "t", name: "Trail" },
	{ id: "w", name: "River" },
] as const;
export type PathId = (typeof PATHS)[number]["id"];

/** How high a hex sits. 0 is the ordinary ground; a cliff is drawn wherever two heights meet. */
export const LEVELS = [
	{ level: -2, name: "Depths" },
	{ level: -1, name: "Sunken" },
	{ level: 0, name: "Ground" },
	{ level: 1, name: "Raised" },
] as const;
export const MIN_LEVEL = -2;
export const MAX_LEVEL = 1;

export interface User {
	id: string;
	name: string;
	avatarUrl: string | null;
}

export interface MeResponse {
	user: User | null;
	devLogin: boolean;
	discord: boolean;
}

export interface CampaignSummary {
	id: string;
	name: string;
	tagline: string;
	role: Role;
}

export interface Member {
	userId: string;
	name: string;
	role: Role;
	avatarUrl: string | null;
}

export interface GameSession {
	id: string;
	number: number;
	title: string;
	startedAt: number;
	endedAt: number | null;
}

export interface CampaignDetail extends CampaignSummary {
	/** The role you really hold, whatever you are previewing as. */
	realRole: Role;
	ruleset: string;
	rulesetOverrides: unknown;
	members: Member[];
	currentSession: GameSession | null;
	sessions: GameSession[];
}

export interface Invite {
	code: string;
	role: Role;
	uses: number;
	maxUses: number | null;
	expiresAt: number | null;
	createdAt: number;
}

export interface EventView {
	id: number;
	kind: string;
	summary: string;
	actor: string | null;
	sessionNumber: number | null;
	audience: string;
	createdAt: number;
}

export interface HexView {
	col: number;
	row: number;
	stage: number;
	terrain?: string;
	/** Height above (or below) the ordinary ground. Left out when 0. */
	level?: number;
	/** Letters from PATHS for what runs through the hex. Left out when nothing does. */
	paths?: string;
	name?: string;
	text?: string;
	/** As typed, for the DM's editor. `text` has its library links resolved. */
	rawText?: string;
	dmNotes?: string;
	tile?: boolean;
}

export interface PlaceView {
	id: string;
	col: number | null;
	row: number | null;
	x: number | null;
	y: number | null;
	kind: PlaceKind;
	stage: number;
	name: string;
	icon: string;
	summary?: string;
	rumour?: string;
	/** As typed, for the DM's editor. */
	rawSummary?: string;
	rawRumour?: string;
	dmNotes?: string;
	childMapId?: string | null;
	artFileId?: string | null;
	/** What the place offers for downtime (ids from FACILITIES). Known once the place is found. */
	facilities?: string[];
}

export interface NoteView {
	id: string;
	col: number | null;
	row: number | null;
	text: string;
	shared: boolean;
	author: string;
	mine: boolean;
}

export interface MapSummary {
	id: string;
	name: string;
	kind: "hex" | "pin";
	/** The place that opens onto this map, when it is a map inside another. */
	parent: { mapId: string; placeId: string; placeName: string } | null;
}

export interface MapView extends MapSummary {
	orientation: Orientation;
	grid: Grid;
	/** Only the DM is told how big the world is. */
	cols?: number;
	rows?: number;
	image: { w: number; h: number; fileId?: string } | null;
	tilesVersion: number;
	/** A sound to play while this map is open. */
	ambienceFileId?: string;
	party: { col: number | null; row: number | null; placeId: string | null } | null;
	hexes: HexView[];
	places: PlaceView[];
	notes: NoteView[];
	/** Bastions standing on this map that the viewer may know of. */
	bastions: BastionMark[];
}

/** A bastion as the map shows it: a keep in a hex that opens the bastion itself. */
export interface BastionMark {
	id: string;
	name: string;
	ownerName: string;
	col: number;
	row: number;
	/** Not yet approved: only its owner and the DM are sent these. */
	proposed: boolean;
	mine: boolean;
}

export const LORE_CATEGORIES = ["People", "Places", "Factions", "Gods", "History", "Creatures", "Items", "Rumours", "Other"] as const;

export interface LoreStageView {
	id: string;
	ord: number;
	label: string;
	body: string;
	/** DM only: who this stage has been revealed to ("party" or a user id). */
	audiences?: string[];
	/** DM only: how hard research finds this stage. Not set: only the DM reveals it. */
	researchDc?: number | null;
	/** Player only: true when only you (and the DM) know this. */
	secret?: boolean;
	revealedAt?: number;
}

export interface LoreEntryView {
	id: string;
	title: string;
	category: string;
	tags: string[];
	isRumour: boolean;
	rumourState: "unconfirmed" | "confirmed" | "debunked";
	artFileId: string | null;
	dmNotes?: string;
	stages: LoreStageView[];
	isNew?: boolean;
	updatedAt: number;
}

export interface JournalView {
	id: string;
	kind: "recap" | "note";
	title: string;
	body: string;
	/** As typed, sent only to someone who may edit the entry. */
	rawBody?: string;
	author: string;
	mine: boolean;
	shared: boolean;
	sessionNumber: number | null;
	createdAt: number;
	updatedAt: number;
}
