// What a player may be told about a hex or a place. These are the only functions that
// build a player's copy of map data, so the leak test and the routes share them.

import { splitList } from "../../shared/effects.ts";
import { HEX, PLACE, type HexView, type PlaceKind, type PlaceView } from "../../shared/types.ts";

export interface HexRow {
	col: number;
	row: number;
	terrain: string | null;
	level?: number | null;
	paths?: string | null;
	name: string | null;
	player_text: string | null;
	dm_notes: string | null;
	stage: number | null;
	has_tile: number | null;
}

export function dmHexView(h: HexRow): HexView {
	const v: HexView = { col: h.col, row: h.row, stage: h.stage ?? 0, terrain: h.terrain ?? "unknown" };
	if (h.level) v.level = h.level;
	if (h.paths) v.paths = h.paths;
	if (h.name) v.name = h.name;
	if (h.player_text) v.text = h.player_text;
	if (h.dm_notes) v.dmNotes = h.dm_notes;
	if (h.has_tile) v.tile = true;
	return v;
}

/**
 * Hidden: nothing at all. Rumoured: where it is, and its name if it has one.
 * Sighted: the terrain, its height, what runs through it, and the picture. Visited and Explored: the description too.
 */
export function playerHexView(h: HexRow): HexView | null {
	const stage = h.stage ?? 0;
	if (stage <= HEX.hidden) return null;
	const v: HexView = { col: h.col, row: h.row, stage };
	if (h.name) v.name = h.name;
	if (stage >= HEX.sighted) {
		v.terrain = h.terrain ?? "unknown";
		if (h.level) v.level = h.level;
		if (h.paths) v.paths = h.paths;
		if (h.has_tile) v.tile = true;
	}
	if (stage >= HEX.visited && h.player_text) v.text = h.player_text;
	return v;
}

export interface PlaceRow {
	id: string;
	map_id: string;
	col: number | null;
	row: number | null;
	x: number | null;
	y: number | null;
	kind: string;
	name: string;
	icon: string;
	summary: string;
	rumour_text: string;
	dm_notes: string;
	child_map_id: string | null;
	art_file_id: string | null;
	facilities?: string;
	stage: number | null;
}

export function dmPlaceView(p: PlaceRow): PlaceView {
	return {
		id: p.id,
		col: p.col,
		row: p.row,
		x: p.x,
		y: p.y,
		kind: p.kind as PlaceKind,
		stage: p.stage ?? 0,
		name: p.name,
		icon: p.icon,
		summary: p.summary,
		rumour: p.rumour_text,
		dmNotes: p.dm_notes,
		childMapId: p.child_map_id,
		artFileId: p.art_file_id,
		facilities: splitList(p.facilities ?? ""),
	};
}

/**
 * Hidden: nothing. Rumoured: a "?" where it lies, with the rumour the DM wrote and no name.
 * Found and Cleared: its name, description, picture and the way in to its own map.
 */
export function playerPlaceView(p: PlaceRow): PlaceView | null {
	const stage = p.stage ?? 0;
	if (stage <= PLACE.hidden) return null;
	const base = { id: p.id, col: p.col, row: p.row, x: p.x, y: p.y, kind: p.kind as PlaceKind, stage };
	if (stage === PLACE.rumoured) return { ...base, name: "", icon: "?", rumour: p.rumour_text };
	return { ...base, name: p.name, icon: p.icon, summary: p.summary, childMapId: p.child_map_id, artFileId: p.art_file_id, facilities: splitList(p.facilities ?? "") };
}

/** A player may open a map inside another only once the place that leads to it is found. */
export const placeOpensMap = (stage: number | null): boolean => (stage ?? 0) >= PLACE.found;

/** Revealing a place drags its hex out of the dark: a rumour marks the hex, a find means someone went there. */
export function hexStageForPlace(placeStage: number): number {
	if (placeStage >= PLACE.found) return HEX.visited;
	if (placeStage >= PLACE.rumoured) return HEX.rumoured;
	return HEX.hidden;
}
