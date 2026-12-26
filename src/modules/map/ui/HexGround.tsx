// The painted ground of a hex map, drawn on a canvas that lies under the map's SVG.
//
// A screenful can be a couple of thousand hexes, each with its own little picture. As SVG
// images those made dragging the map slow; a canvas draws them all in a few milliseconds,
// which also lets the whole map stay painted however far out it is.

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cellKey, hexBox, hexCenter, hexCorners, type Orientation } from "../../../shared/hex.ts";
import type { HexView, MapView } from "../../../shared/types.ts";
import { groundColor, hexArtAt, lookOf, type Pending, shadeOver } from "./ground.ts";
import type { View } from "./usePanZoom.ts";

interface Picture {
	/** The picture at full size, shaped to the map's kind of hex. */
	big: CanvasImageSource;
	/** A third the size, for when hexes are drawn small: shrinking the big one each time shimmers. */
	small: CanvasImageSource;
}

const pictures = new Map<string, Picture | "loading" | "failed">();
const waiting = new Set<() => void>();

/** The pictures are painted as pointy-top hexes. A flat-top map takes the flat-top hex that fits inside one. */
function shape(img: HTMLImageElement, o: Orientation): Picture {
	const w = img.naturalWidth;
	const h = img.naturalHeight;
	let big: CanvasImageSource = img;
	let bw = w;
	let bh = h;
	if (o === "flat") {
		bh = Math.round(h * 0.75);
		const c = document.createElement("canvas");
		c.width = bw;
		c.height = bh;
		const ctx = c.getContext("2d")!;
		ctx.beginPath();
		[
			[0, 0.5],
			[0.25, 0],
			[0.75, 0],
			[1, 0.5],
			[0.75, 1],
			[0.25, 1],
		].forEach(([x, y], i) => (i ? ctx.lineTo(x! * bw, y! * bh) : ctx.moveTo(x! * bw, y! * bh)));
		ctx.clip();
		ctx.drawImage(img, 0, (h - bh) / 2, w, bh, 0, 0, bw, bh);
		big = c;
	}
	const small = document.createElement("canvas");
	small.width = Math.round(bw / 3);
	small.height = Math.round(bh / 3);
	const sctx = small.getContext("2d")!;
	sctx.imageSmoothingQuality = "high";
	sctx.drawImage(big, 0, 0, small.width, small.height);
	return { big, small };
}

/** A picture if it has arrived; otherwise it is sent for, and everyone waiting is told when it comes. */
function pictureOf(href: string, o: Orientation): Picture | null {
	const key = `${o}|${href}`;
	const have = pictures.get(key);
	if (have) return typeof have === "string" ? null : have;
	pictures.set(key, "loading");
	const img = new Image();
	img.onload = () => {
		pictures.set(key, shape(img, o));
		for (const tell of waiting) tell();
	};
	img.onerror = () => pictures.set(key, "failed");
	img.src = href;
	return null;
}

export interface GroundCell {
	col: number;
	row: number;
	hex: HexView | null;
	fog: boolean;
}

export function HexGround(props: { map: MapView; cells: GroundCell[]; isDm: boolean; pending: Map<string, Pending>; view: View; port: { w: number; h: number } }): ReactNode {
	const { map, cells, isDm, pending, view, port } = props;
	const ref = useRef<HTMLCanvasElement | null>(null);
	// Counts pictures arriving, so the ground is drawn again with them.
	const [arrived, setArrived] = useState(0);
	useEffect(() => {
		let asked = 0;
		const tell = (): void => {
			if (!asked) asked = requestAnimationFrame(() => ((asked = 0), setArrived((n) => n + 1)));
		};
		waiting.add(tell);
		return () => {
			waiting.delete(tell);
			if (asked) cancelAnimationFrame(asked);
		};
	}, []);

	useLayoutEffect(() => {
		const canvas = ref.current;
		if (!canvas || port.w === 0) return;
		const dpr = Math.min(window.devicePixelRatio || 1, 2);
		const w = Math.round(port.w * dpr);
		const h = Math.round(port.h * dpr);
		if (canvas.width !== w || canvas.height !== h) {
			canvas.width = w;
			canvas.height = h;
		}
		const ctx = canvas.getContext("2d")!;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.clearRect(0, 0, w, h);
		if (map.image) return;

		const o = map.orientation;
		const k = view.k * dpr;
		const box = hexBox(o, map.grid.size);
		// A hair larger than the hex, so neighbours overlap instead of leaving a seam.
		const tw = box.w * k * 1.03 + 0.5;
		const th = box.h * k * 1.03 + 0.5;
		const corners = hexCorners(o, map.grid.size * k);
		const hexPath = (x: number, y: number): void => {
			ctx.moveTo(x + corners[0]![0], y + corners[0]![1]);
			for (let i = 1; i < 6; i++) ctx.lineTo(x + corners[i]![0], y + corners[i]![1]);
			ctx.closePath();
		};
		const useSmall = tw < 80;
		const shades = new Map<string, { fill: string; opacity: number; at: number[] }>();
		const plain = new Map<string, number[]>();

		for (const c of cells) {
			if (c.fog) continue;
			const p = hexCenter(c.col, c.row, o, map.grid);
			const x = (p.x - view.x) * k;
			const y = (p.y - view.y) * k;
			if (x < -tw || y < -th || x > w + tw || y > h + th) continue;
			const look = lookOf(c.hex, pending.get(cellKey(c.col, c.row)), isDm, false);
			if (!look.seesGround) continue;
			const art = hexArtAt(look.terrain.id, c.col, c.row);
			if (!art) continue;
			const pic = pictureOf(art.href, o);
			if (!pic) {
				// Until its picture arrives a hex wears its flat colour, as it always did.
				const fill = groundColor(look.terrain.color, c.col, c.row, look.level, look.veil);
				const at = plain.get(fill);
				if (at) at.push(x, y);
				else plain.set(fill, [x, y]);
				continue;
			}
			if (art.flip) ctx.setTransform(-1, 0, 0, 1, 2 * x, 0);
			else ctx.setTransform(1, 0, 0, 1, 0, 0);
			ctx.drawImage(useSmall ? pic.small : pic.big, x - tw / 2, y - th / 2, tw, th);
			const shade = shadeOver(look.level, look.veil);
			if (!shade) continue;
			const key = `${shade.fill}|${shade.opacity}`;
			const group = shades.get(key);
			if (group) group.at.push(x, y);
			else shades.set(key, { ...shade, at: [x, y] });
		}

		// One path for all the hexes that take the same wash, so the edges between them do not show.
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		for (const [fill, at] of plain) {
			ctx.fillStyle = fill;
			ctx.beginPath();
			for (let i = 0; i < at.length; i += 2) hexPath(at[i]!, at[i + 1]!);
			ctx.fill();
		}
		for (const g of shades.values()) {
			ctx.fillStyle = g.fill;
			ctx.globalAlpha = g.opacity;
			ctx.beginPath();
			for (let i = 0; i < g.at.length; i += 2) hexPath(g.at[i]!, g.at[i + 1]!);
			ctx.fill();
		}
		ctx.globalAlpha = 1;
	}, [map.image, map.orientation, map.grid, cells, isDm, pending, view, port, arrived]);

	return <canvas ref={ref} className="map-ground" />;
}
