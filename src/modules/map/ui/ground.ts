// What the ground of a hex looks like: its flat colour, its painted picture when the terrain
// has one, and the wash laid over either for height and for what the party has not seen.
//
// The pictures are in public/hexes; scripts/hex-art.mjs makes them and lists what exists.

import artCount from "../../../content/hex-art.json";
import { HEX, type HexView, type Terrain, terrainById } from "../../../shared/types.ts";

/** A change brushed on but not yet saved. */
export interface Pending {
	terrain?: string;
	stage?: number;
	level?: number;
	/** A path letter being brushed on, or "" for paths being rubbed out. */
	path?: string;
}

// How dark the DM's view draws a hex at each stage, so what the party has not seen is plain at a glance.
const VEIL = [0.5, 0.36, 0.18, 0, 0];

export interface Look {
	stage: number;
	terrain: Terrain;
	level: number;
	/** False for a hex the party has only heard of: it is drawn dark, with a question mark. */
	seesGround: boolean;
	/** How far the hex is dimmed, 0 to 1. */
	veil: number;
	/** True when the terrain is what shows; false where the map's own picture shows instead. */
	painted: boolean;
}

export function lookOf(hex: HexView | null, pending: Pending | undefined, isDm: boolean, hasPicture: boolean): Look {
	const stage = pending?.stage ?? hex?.stage ?? 0;
	return {
		stage,
		terrain: terrainById(pending?.terrain ?? hex?.terrain),
		level: hex?.level ?? 0,
		seesGround: isDm || stage >= HEX.sighted,
		veil: isDm ? VEIL[stage]! : stage === HEX.sighted ? 0.25 : 0,
		painted: !hasPicture || !!pending?.terrain,
	};
}

// ---------- colour ----------

type Rgb = [number, number, number];
const rgbOf = (hex: string): Rgb => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
const mix = (c: Rgb, to: Rgb, t: number): Rgb => [c[0] + (to[0] - c[0]) * t, c[1] + (to[1] - c[1]) * t, c[2] + (to[2] - c[2]) * t];
const DARK: Rgb = [8, 7, 6];
const DEEP: Rgb = [22, 30, 28];
const HIGH: Rgb = [255, 244, 222];
const groundCache = new Map<string, string>();

/**
 * The colour of a hex's ground: its terrain, a touch lighter or darker from hex to hex so
 * wide country does not look flat, cooler and darker below ground level, and dimmed by the veil.
 */
export function groundColor(base: string, col: number, row: number, level: number, veil: number): string {
	const grain = ((col * 73856093) ^ (row * 19349663)) >>> 0;
	const shade = grain % 5;
	const key = `${base}|${shade}|${level}|${veil}`;
	let out = groundCache.get(key);
	if (!out) {
		let c = rgbOf(base);
		c = shade < 2 ? mix(c, DARK, 0.035 * (2 - shade)) : mix(c, HIGH, 0.03 * (shade - 2));
		if (level < 0) c = mix(c, DEEP, Math.min(0.34, 0.17 * -level));
		if (level > 0) c = mix(c, HIGH, 0.1);
		if (veil > 0) c = mix(c, DARK, veil);
		out = `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;
		groundCache.set(key, out);
	}
	return out;
}

export interface Shade {
	fill: string;
	opacity: number;
}
const shadeCache = new Map<string, Shade | null>();

/**
 * What `groundColor` does to a flat colour, as one wash to lay over a painted hex:
 * cool and dark below ground level, a little light above it, and the veil over all.
 */
export function shadeOver(level: number, veil: number): Shade | null {
	const key = `${level}|${veil}`;
	let out = shadeCache.get(key);
	if (out === undefined) {
		const tone = level < 0 ? DEEP : HIGH;
		const a = level < 0 ? Math.min(0.34, 0.17 * -level) : level > 0 ? 0.1 : 0;
		const t = 1 - (1 - a) * (1 - veil);
		if (t <= 0) out = null;
		else {
			const c = [0, 1, 2].map((i) => Math.round((tone[i]! * a * (1 - veil) + DARK[i]! * veil) / t));
			out = { fill: `rgb(${c[0]},${c[1]},${c[2]})`, opacity: Number(t.toFixed(3)) };
		}
		shadeCache.set(key, out);
	}
	return out;
}

// ---------- painted ground ----------

const COUNT: Record<string, number> = artCount;

export interface HexArt {
	href: string;
	/** Drawn mirrored, so three pictures of a terrain do the work of six. */
	flip: boolean;
}

export const hasHexArt = (terrain: string): boolean => (COUNT[terrain] ?? 0) > 0;

/** One picture of a terrain, to stand for it in a list. */
export const hexArtSample = (terrain: string): string | null => (hasHexArt(terrain) ? `/hexes/${terrain}-1.webp` : null);

/** The picture for one hex. The same hex always gets the same one; its neighbours get others. */
export function hexArtAt(terrain: string, col: number, row: number): HexArt | null {
	const n = COUNT[terrain] ?? 0;
	if (n === 0) return null;
	let h = (Math.imul(col + 1, 73856093) ^ Math.imul(row + 1, 19349663)) >>> 0;
	h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
	h ^= h >>> 13;
	return { href: `/hexes/${terrain}-${((h >>> 4) % n) + 1}.webp`, flip: (h & 1) === 1 };
}
