// Draws a hex map. The same component serves the DM (the whole grid, every hex's
// stage shown as a veil) and the players (only what they have found, with fog around it).
//
// A big map has thousands of hexes, so only the ones on screen are drawn, and when the
// map is zoomed far out each hex is drawn plainly: ground, cliffs and roads, no lettering.

import { type ReactNode, memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { groundColor, hasHexArt, lookOf, type Pending } from "./ground.ts";
import { HexGround } from "./HexGround.tsx";
import { type Box, type PanZoom } from "./usePanZoom.ts";
import { type Cell, cellKey, hexBox, hexCenter, hexCorners, hexSides, mapBounds, neighbors } from "../../../shared/hex.ts";
import { type BastionMark, HEX, type HexView, type MapView, PLACE, type PlaceView } from "../../../shared/types.ts";

export type { Pending };

export const hexLabel = (col: number, row: number): string => `${String(col + 1).padStart(2, "0")}${String(row + 1).padStart(2, "0")}`;

interface DrawCell {
	col: number;
	row: number;
	hex: HexView | null;
	fog: boolean;
}

/** Every cell that gets drawn: for the DM the whole grid, for a player what they know plus a ring of fog. */
export function cellsToDraw(map: MapView, isDm: boolean): DrawCell[] {
	const known = new Map(map.hexes.map((h) => [cellKey(h.col, h.row), h]));
	const out: DrawCell[] = [];
	if (isDm && map.cols && map.rows) {
		for (let row = 0; row < map.rows; row++) for (let col = 0; col < map.cols; col++) out.push({ col, row, hex: known.get(cellKey(col, row)) ?? null, fog: false });
		return out;
	}
	const fog = new Set<string>();
	for (const h of map.hexes) {
		out.push({ col: h.col, row: h.row, hex: h, fog: false });
		for (const n of neighbors(h.col, h.row, map.orientation)) {
			const k = cellKey(n.col, n.row);
			if (n.col < 0 || n.row < 0 || known.has(k) || fog.has(k)) continue;
			fog.add(k);
			out.push({ col: n.col, row: n.row, hex: null, fog: true });
		}
	}
	return out;
}

export function boundsOf(map: MapView, isDm: boolean): Box {
	if (isDm && map.cols && map.rows) {
		const b = mapBounds(map.cols, map.rows, map.orientation, map.grid);
		if (!map.image) return b;
		const x0 = Math.min(b.x, 0);
		const y0 = Math.min(b.y, 0);
		return { x: x0, y: y0, w: Math.max(b.x + b.w, map.image.w) - x0, h: Math.max(b.y + b.h, map.image.h) - y0 };
	}
	const cells = cellsToDraw(map, false);
	const box = hexBox(map.orientation, map.grid.size);
	if (cells.length === 0) return { x: 0, y: 0, w: box.w * 6, h: box.h * 4 };
	let x0 = Infinity;
	let y0 = Infinity;
	let x1 = -Infinity;
	let y1 = -Infinity;
	for (const c of cells) {
		const p = hexCenter(c.col, c.row, map.orientation, map.grid);
		x0 = Math.min(x0, p.x - box.w / 2);
		y0 = Math.min(y0, p.y - box.h / 2);
		x1 = Math.max(x1, p.x + box.w / 2);
		y1 = Math.max(y1, p.y + box.h / 2);
	}
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---------- what a hex needs to know about its neighbours ----------

/** Bits 0 to 5 are the six sides, in the order of `neighbors`. Bit 6 on a path means it runs through this hex. */
interface Around {
	/** Sides where the land drops away: this hex is the top of a cliff. */
	rim: number;
	/** Sides where the land rises: this hex lies at the foot of a cliff. */
	wall: number;
	road: number;
	trail: number;
	river: number;
}
const NOTHING: Around = { rim: 0, wall: 0, road: 0, trail: 0, river: 0 };
const HERE = 64;

function lookAround(map: MapView, isDm: boolean): Map<string, Around> {
	const byKey = new Map(map.hexes.map((h) => [cellKey(h.col, h.row), h]));
	const cols = map.cols ?? 0;
	const rows = map.rows ?? 0;
	/** The height of a hex, or undefined where the viewer does not know the ground. */
	const levelAt = (col: number, row: number): number | undefined => {
		const h = byKey.get(cellKey(col, row));
		if (isDm) return col >= 0 && row >= 0 && col < cols && row < rows ? (h?.level ?? 0) : undefined;
		return h && h.terrain !== undefined ? (h.level ?? 0) : undefined;
	};
	const out = new Map<string, Around>();
	const visit = (col: number, row: number, h: HexView | undefined): void => {
		const level = levelAt(col, row);
		if (level === undefined) return;
		const paths = h?.paths ?? "";
		const around = neighbors(col, row, map.orientation);
		let rim = 0;
		let wall = 0;
		let road = paths.includes("r") ? HERE : 0;
		let trail = paths.includes("t") ? HERE : 0;
		let river = paths.includes("w") ? HERE : 0;
		for (let i = 0; i < 6; i++) {
			const n = around[i]!;
			const other = levelAt(n.col, n.row);
			if (other === undefined) continue;
			if (other < level) rim |= 1 << i;
			if (other > level) wall |= 1 << i;
			if (!paths) continue;
			const theirs = byKey.get(cellKey(n.col, n.row))?.paths ?? "";
			if (road && theirs.includes("r")) road |= 1 << i;
			if (trail && theirs.includes("t")) trail |= 1 << i;
			if (river && theirs.includes("w")) river |= 1 << i;
		}
		if (rim || wall || road || trail || river) out.set(cellKey(col, row), { rim, wall, road, trail, river });
	};
	if (isDm) {
		// Unmarked hexes sit at ground level, so a cliff can border one that has never been painted.
		const seen = new Set<string>();
		for (const h of map.hexes) {
			if (!h.level && !h.paths) continue;
			visit(h.col, h.row, h);
			seen.add(cellKey(h.col, h.row));
			if (!h.level) continue;
			for (const n of neighbors(h.col, h.row, map.orientation)) {
				const k = cellKey(n.col, n.row);
				if (seen.has(k)) continue;
				seen.add(k);
				visit(n.col, n.row, byKey.get(k));
			}
		}
	} else {
		for (const h of map.hexes) visit(h.col, h.row, h);
	}
	return out;
}

// ---------- one hex ----------

interface Geo {
	size: number;
	points: string;
	sides: ReturnType<typeof hexSides>;
}

const f = (n: number): string => n.toFixed(1);

/** The sides of a hex picked out by a mask, as one path. */
function sidesPath(geo: Geo, mask: number): string {
	let d = "";
	for (let i = 0; i < 6; i++) if (mask & (1 << i)) d += `M${f(geo.sides[i]!.a[0])} ${f(geo.sides[i]!.a[1])}L${f(geo.sides[i]!.b[0])} ${f(geo.sides[i]!.b[1])}`;
	return d;
}

/** A road, trail or river through a hex: out to the middle of each side it carries on across. */
function pathThrough(geo: Geo, mask: number): string {
	const out: Array<[number, number]> = [];
	for (let i = 0; i < 6; i++) if (mask & (1 << i)) out.push(geo.sides[i]!.mid);
	if (out.length === 0) {
		const r = geo.size * 0.16;
		return `M${f(-r)} 0L${f(r)} 0`;
	}
	// Straight through or round a bend: one smooth curve by way of the middle.
	if (out.length === 2) return `M${f(out[0]![0])} ${f(out[0]![1])}Q0 0 ${f(out[1]![0])} ${f(out[1]![1])}`;
	return out.map((p) => `M0 0L${f(p[0])} ${f(p[1])}`).join("");
}

/** A bastion's keep, drawn about seven units wide around its own middle: walls, a gate, and a pennant. */
export const KEEP_WALLS = "M-3 3.4V-1.6H-3.7V-3.8H-2.3V-2.8H-0.75V-3.8H0.75V-2.8H2.3V-3.8H3.7V-1.6H3V3.4Z";
export const KEEP_GATE = "M-0.9 3.4V1.6A0.9 0.9 0 0 1 0.9 1.6V3.4Z";
export const KEEP_FLAG = "M0 -2.8V-6.2L2.4 -5.3L0 -4.4";

interface CellProps extends Around {
	col: number;
	row: number;
	cx: number;
	cy: number;
	geo: Geo;
	hex: HexView | null;
	fog: boolean;
	isDm: boolean;
	far: boolean;
	/** Not far out, but hexes are still small on screen: a bastion's keep is drawn larger so it can be found. */
	small: boolean;
	hasPicture: boolean;
	tileHref: string | null;
	tileW: number;
	tileH: number;
	places: PlaceView[];
	bastions: BastionMark[];
	party: boolean;
	notes: number;
	selected: boolean;
	pending: Pending | undefined;
	onPick: (col: number, row: number) => void;
}

const HexCell = memo(function HexCell(p: CellProps): ReactNode {
	const { stage, terrain, level, seesGround, veil, painted } = lookOf(p.hex, p.pending, p.isDm, p.hasPicture);
	const s = p.geo.size;
	const points = p.geo.points;
	if (p.fog) {
		return (
			<g transform={`translate(${p.cx} ${p.cy})`} className="hex fog">
				<polygon points={points} />
			</g>
		);
	}
	// Painted ground is drawn on the canvas underneath, so here the hex is left clear to show it.
	const art = seesGround && !p.hasPicture && hasHexArt(terrain.id);
	const fill = !seesGround ? "var(--hex-dark)" : art ? "transparent" : painted ? groundColor(terrain.color, p.col, p.row, level, veil) : p.isDm ? "transparent" : "var(--hex-dark)";
	const shownPlaces = p.places.slice(0, 3);
	const brushed = p.pending && (p.pending.level !== undefined || p.pending.path !== undefined);
	return (
		<g transform={`translate(${p.cx} ${p.cy})`} className={`hex${p.selected ? " selected" : ""}`} onClick={() => p.onPick(p.col, p.row)}>
			<polygon points={points} fill={fill} className="ground" />
			{p.tileHref && seesGround && <image href={p.tileHref} x={-p.tileW / 2} y={-p.tileH / 2} width={p.tileW} height={p.tileH} preserveAspectRatio="none" clipPath="url(#hexclip)" />}
			{!p.far && !art && seesGround && !p.hasPicture && terrain.glyph && (
				<text className="glyph" fontSize={s * 0.5} y={s * 0.16}>
					{terrain.glyph}
				</text>
			)}
			{seesGround && (p.wall > 0 || p.rim > 0) && (
				<g clipPath="url(#hexclip)" className="cliff">
					{p.wall > 0 && <path d={sidesPath(p.geo, p.wall)} className="cliff-shade" strokeWidth={s * 0.62} />}
					{p.wall > 0 && <path d={sidesPath(p.geo, p.wall)} className="cliff-foot" strokeWidth={s * 0.16} />}
					{p.rim > 0 && <path d={sidesPath(p.geo, p.rim)} className="cliff-rim" strokeWidth={s * 0.2} />}
				</g>
			)}
			{seesGround && p.river > 0 && (
				<>
					<path d={pathThrough(p.geo, p.river)} className="river-bank" strokeWidth={s * 0.3} />
					<path d={pathThrough(p.geo, p.river)} className="river" strokeWidth={s * 0.18} />
				</>
			)}
			{seesGround && p.trail > 0 && <path d={pathThrough(p.geo, p.trail)} className="trail" strokeWidth={s * 0.09} strokeDasharray={`${f(s * 0.16)} ${f(s * 0.14)}`} />}
			{seesGround && p.road > 0 && (
				<>
					<path d={pathThrough(p.geo, p.road)} className="road-edge" strokeWidth={s * 0.26} />
					<path d={pathThrough(p.geo, p.road)} className="road" strokeWidth={s * 0.15} />
				</>
			)}
			{veil > 0 && !painted && <polygon points={points} className="veil" opacity={veil} />}
			{brushed && <polygon points={points} className="brushed" />}
			{!seesGround && (
				<text className="rumour-mark" fontSize={s * 0.7} y={s * 0.24}>
					?
				</text>
			)}
			{!p.far && p.isDm && stage === HEX.rumoured && (
				<text className="stage-mark" fontSize={s * 0.3} x={s * 0.5} y={-s * 0.42}>
					?
				</text>
			)}
			{!p.far && stage === HEX.explored && <circle className="explored-mark" r={s * 0.07} cx={s * 0.5} cy={-s * 0.5} />}
			{!p.far && p.hex?.name && (
				<text className="hex-name" fontSize={s * 0.2} y={s * 0.62}>
					{p.hex.name.length > 16 ? `${p.hex.name.slice(0, 15)}…` : p.hex.name}
				</text>
			)}
			{shownPlaces.map((pl, i) => {
				// Far out, a place is a dot big enough to find again.
				const scale = p.far ? 2.2 : 1;
				const x = (i - (shownPlaces.length - 1) / 2) * s * 0.52 * scale;
				const rumoured = pl.stage === PLACE.rumoured && !p.isDm;
				return (
					<g key={pl.id} transform={`translate(${x} ${p.far ? 0 : -s * 0.3}) scale(${scale})`} className={`place-mark stage-${pl.stage}${pl.kind === "location" ? " location" : ""}`}>
						<circle r={s * 0.22} />
						<text fontSize={s * 0.26} y={s * 0.09}>
							{rumoured ? "?" : pl.icon || pl.name.slice(0, 1).toUpperCase()}
						</text>
					</g>
				);
			})}
			{p.party && (
				<g className="party-mark" transform={`translate(0 ${p.far ? 0 : s * 0.18}) scale(${p.far ? 2.6 : 1})`}>
					<circle r={s * 0.24} />
					<text fontSize={s * 0.3} y={s * 0.1}>
						⚑
					</text>
				</g>
			)}
			{p.bastions.length > 0 &&
				(() => {
					const first = p.bastions[0]!;
					const big = p.far ? 2.2 : p.small ? 1.6 : 1;
					// Beside the party's flag when both stand in the hex.
					const x = p.party ? s * 0.46 * big : 0;
					const cls = `bastion-mark${p.bastions.some((b) => b.mine) ? " mine" : ""}${p.bastions.every((b) => b.proposed) ? " proposed" : ""}`;
					return (
						<g className={cls} transform={`translate(${f(x)} ${f(p.far ? 0 : s * 0.26)}) scale(${f(big)})`}>
							<title>{p.bastions.map((b) => b.name).join(", ")}</title>
							<g transform={`scale(${(s * 0.07).toFixed(3)})`}>
								<path className="keep-flag" d={KEEP_FLAG} />
								<path className="keep-walls" d={KEEP_WALLS} />
								<path className="keep-gate" d={KEEP_GATE} />
							</g>
							{p.bastions.length > 1 && (
								<text className="keep-count" fontSize={s * 0.2} x={s * 0.3} y={-s * 0.1}>
									{p.bastions.length}
								</text>
							)}
							{!p.far && !p.small && p.bastions.length === 1 && !p.hex?.name && (
								<text className="keep-name" fontSize={s * 0.17} y={s * 0.4}>
									{first.name.length > 18 ? `${first.name.slice(0, 17)}…` : first.name}
								</text>
							)}
						</g>
					);
				})()}
			{!p.far && p.notes > 0 && <circle className="note-mark" r={s * 0.08} cx={-s * 0.5} cy={-s * 0.5} />}
			{(!p.far || p.selected) && <polygon points={points} className="edge" />}
		</g>
	);
});

// ---------- the whole map ----------

/** Below this many screen pixels from centre to corner, a hex is drawn plainly. */
const FAR_BELOW = 11;
/** Below this, a hex is still drawn in full but its markers need help to be seen. */
const SMALL_BELOW = 26;
/** The drawn area is rounded out to blocks of this many hexes, so a small move redraws nothing. */
const BLOCK = 6;

export function HexMap(props: {
	map: MapView;
	isDm: boolean;
	base: string;
	pz: PanZoom;
	selected: Cell | null;
	pending: Map<string, Pending>;
	brushing: boolean;
	onPick: (col: number, row: number) => void;
}): ReactNode {
	const { map, isDm, pz } = props;
	const size = map.grid.size;
	const corners = useMemo(() => hexCorners(map.orientation, size), [map.orientation, size]);
	const geo: Geo = useMemo(
		() => ({ size, points: corners.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" "), sides: hexSides(map.orientation, size) }),
		[corners, map.orientation, size],
	);
	// The clip is a hair larger than the hex so neighbouring slices meet without a seam.
	const clipPoints = useMemo(() => corners.map(([x, y]) => `${(x * 1.02).toFixed(2)},${(y * 1.02).toFixed(2)}`).join(" "), [corners]);
	const box = hexBox(map.orientation, size);
	const cells = useMemo(() => cellsToDraw(map, isDm), [map, isDm]);
	const around = useMemo(() => lookAround(map, isDm), [map, isDm]);
	const placesAt = useMemo(() => {
		const m = new Map<string, PlaceView[]>();
		for (const p of map.places) {
			if (p.col === null || p.row === null) continue;
			const k = cellKey(p.col, p.row);
			m.set(k, [...(m.get(k) ?? []), p]);
		}
		return m;
	}, [map.places]);
	const bastionsAt = useMemo(() => {
		const m = new Map<string, BastionMark[]>();
		for (const b of map.bastions) m.set(cellKey(b.col, b.row), [...(m.get(cellKey(b.col, b.row)) ?? []), b]);
		return m;
	}, [map.bastions]);
	const notesAt = useMemo(() => {
		const m = new Map<string, number>();
		for (const n of map.notes) if (n.col !== null && n.row !== null) m.set(cellKey(n.col, n.row), (m.get(cellKey(n.col, n.row)) ?? 0) + 1);
		return m;
	}, [map.notes]);
	const hasPicture = !!map.image;
	const dmPicture = isDm && map.image?.fileId ? `${props.base}/files/${map.image.fileId}` : null;
	// One unchanging function for every cell, so a cell is redrawn only when its own data changes.
	const latest = useRef({ pick: props.onPick, wasDrag: pz.wasDrag });
	latest.current = { pick: props.onPick, wasDrag: pz.wasDrag };
	const onPick = useCallback((col: number, row: number): void => {
		if (!latest.current.wasDrag()) latest.current.pick(col, row);
	}, []);
	const NONE: PlaceView[] = useMemo(() => [], []);
	const NO_BASTIONS: BastionMark[] = useMemo(() => [], []);

	// How much of the map is on screen.
	const [port, setPort] = useState({ w: 0, h: 0 });
	useLayoutEffect(() => {
		const el = pz.ref.current;
		if (!el) return;
		const measure = (): void => {
			const r = el.getBoundingClientRect();
			setPort((p) => (p.w === r.width && p.h === r.height ? p : { w: r.width, h: r.height }));
		};
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(el);
		return () => watch.disconnect();
	}, [pz.ref]);

	const k = pz.view.k;
	const far = size * k < FAR_BELOW;
	const small = !far && size * k < SMALL_BELOW;
	const pointy = map.orientation === "pointy";
	const colStep = (pointy ? Math.sqrt(3) : 1.5) * size;
	const rowStep = (pointy ? 1.5 : Math.sqrt(3)) * size;
	const snap = (n: number, up: boolean): number => (up ? Math.ceil(n / BLOCK) : Math.floor(n / BLOCK)) * BLOCK;
	const c0 = snap((pz.view.x - map.grid.originX) / colStep - 2, false);
	const c1 = snap((pz.view.x + port.w / k - map.grid.originX) / colStep + 2, true);
	const r0 = snap((pz.view.y - map.grid.originY) / rowStep - 2, false);
	const r1 = snap((pz.view.y + port.h / k - map.grid.originY) / rowStep + 2, true);

	const partyCol = map.party?.col ?? null;
	const partyRow = map.party?.row ?? null;
	const selCol = props.selected?.col ?? null;
	const selRow = props.selected?.row ?? null;
	const pending = props.pending;
	const tileBase = `${props.base}/maps/${map.id}/tiles/${map.tilesVersion}`;

	// Built again only when what is on screen changes, not on every step of a drag.
	const drawn = useMemo(() => {
		if (port.w === 0) return null;
		const out: ReactNode[] = [];
		for (const c of cells) {
			if (c.col < c0 || c.col > c1 || c.row < r0 || c.row > r1) continue;
			const key = cellKey(c.col, c.row);
			const center = hexCenter(c.col, c.row, map.orientation, map.grid);
			const a = around.get(key) ?? NOTHING;
			out.push(
				<HexCell
					key={key}
					col={c.col}
					row={c.row}
					cx={center.x}
					cy={center.y}
					geo={geo}
					hex={c.hex}
					fog={c.fog}
					isDm={isDm}
					far={far}
					small={small}
					hasPicture={hasPicture}
					tileHref={!isDm && c.hex?.tile ? `${tileBase}/${c.col}/${c.row}` : null}
					tileW={box.w + 2}
					tileH={box.h + 2}
					places={placesAt.get(key) ?? NONE}
					bastions={bastionsAt.get(key) ?? NO_BASTIONS}
					party={partyCol === c.col && partyRow === c.row}
					notes={notesAt.get(key) ?? 0}
					selected={selCol === c.col && selRow === c.row}
					pending={pending.get(key)}
					onPick={onPick}
					rim={a.rim}
					wall={a.wall}
					road={a.road}
					trail={a.trail}
					river={a.river}
				/>,
			);
		}
		return out;
	}, [cells, around, c0, c1, r0, r1, far, small, port.w, geo, isDm, hasPicture, tileBase, box.w, box.h, placesAt, bastionsAt, NO_BASTIONS, notesAt, partyCol, partyRow, selCol, selRow, pending, onPick, NONE, map.orientation, map.grid]);

	return (
		<>
			<HexGround map={map} cells={cells} isDm={isDm} pending={pending} view={pz.view} port={port} />
			<svg ref={pz.ref} className={`map-svg${props.brushing ? " brushing" : ""}${far ? " far" : ""}`} {...pz.handlers} onContextMenu={(e) => e.preventDefault()}>
				<defs>
					<clipPath id="hexclip">
						<polygon points={clipPoints} />
					</clipPath>
				</defs>
				<g transform={pz.transform}>
					{dmPicture && map.image && <image href={dmPicture} x={0} y={0} width={map.image.w} height={map.image.h} preserveAspectRatio="none" />}
					{drawn}
				</g>
			</svg>
		</>
	);
}
