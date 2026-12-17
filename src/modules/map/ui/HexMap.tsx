// Draws a hex map. The same component serves the DM (the whole grid, every hex's
// stage shown as a veil) and the players (only what they have found, with fog around it).

import { type ReactNode, memo, useCallback, useMemo, useRef } from "react";
import { type Box, type PanZoom } from "./usePanZoom.ts";
import { type Cell, cellKey, hexBox, hexCenter, hexCorners, mapBounds, neighbors } from "../../../shared/hex.ts";
import { HEX, type HexView, type MapView, PLACE, type PlaceView, terrainById } from "../../../shared/types.ts";

export interface Pending {
	terrain?: string;
	stage?: number;
}

export const hexLabel = (col: number, row: number): string => `${String(col + 1).padStart(2, "0")}${String(row + 1).padStart(2, "0")}`;

/** Every cell that gets drawn: for the DM the whole grid, for a player what they know plus a ring of fog. */
export function cellsToDraw(map: MapView, isDm: boolean): Array<{ col: number; row: number; hex: HexView | null; fog: boolean }> {
	const known = new Map(map.hexes.map((h) => [cellKey(h.col, h.row), h]));
	const out: Array<{ col: number; row: number; hex: HexView | null; fog: boolean }> = [];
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

interface CellProps {
	col: number;
	row: number;
	cx: number;
	cy: number;
	size: number;
	points: string;
	hex: HexView | null;
	fog: boolean;
	isDm: boolean;
	hasPicture: boolean;
	tileHref: string | null;
	tileW: number;
	tileH: number;
	places: PlaceView[];
	party: boolean;
	notes: number;
	selected: boolean;
	pending: Pending | undefined;
	onPick: (col: number, row: number) => void;
}

// How dark the DM's view draws a hex at each stage, so what the party has not seen is plain at a glance.
const VEIL = [0.5, 0.36, 0.18, 0, 0];

const HexCell = memo(function HexCell(p: CellProps): ReactNode {
	const stage = p.pending?.stage ?? p.hex?.stage ?? 0;
	const terrain = terrainById(p.pending?.terrain ?? p.hex?.terrain);
	const s = p.size;
	if (p.fog) {
		return (
			<g transform={`translate(${p.cx} ${p.cy})`} className="hex fog">
				<polygon points={p.points} />
			</g>
		);
	}
	const seesGround = p.isDm || stage >= HEX.sighted;
	const fill = !seesGround ? "var(--hex-dark)" : p.hasPicture && !p.pending?.terrain ? (p.isDm ? "transparent" : "var(--hex-dark)") : terrain.color;
	const veil = p.isDm ? VEIL[stage]! : stage === HEX.sighted ? 0.25 : 0;
	const shownPlaces = p.places.slice(0, 3);
	return (
		<g transform={`translate(${p.cx} ${p.cy})`} className={`hex${p.selected ? " selected" : ""}`} onClick={() => p.onPick(p.col, p.row)}>
			<polygon points={p.points} fill={fill} className="ground" />
			{p.tileHref && seesGround && <image href={p.tileHref} x={-p.tileW / 2} y={-p.tileH / 2} width={p.tileW} height={p.tileH} preserveAspectRatio="none" clipPath="url(#hexclip)" />}
			{seesGround && !p.hasPicture && terrain.glyph && (
				<text className="glyph" fontSize={s * 0.5} y={s * 0.16}>
					{terrain.glyph}
				</text>
			)}
			{veil > 0 && <polygon points={p.points} className="veil" opacity={veil} />}
			{!seesGround && (
				<text className="rumour-mark" fontSize={s * 0.7} y={s * 0.24}>
					?
				</text>
			)}
			{p.isDm && stage === HEX.rumoured && (
				<text className="stage-mark" fontSize={s * 0.3} x={s * 0.5} y={-s * 0.42}>
					?
				</text>
			)}
			{stage === HEX.explored && <circle className="explored-mark" r={s * 0.07} cx={s * 0.5} cy={-s * 0.5} />}
			{p.hex?.name && (
				<text className="hex-name" fontSize={s * 0.2} y={s * 0.62}>
					{p.hex.name.length > 16 ? `${p.hex.name.slice(0, 15)}…` : p.hex.name}
				</text>
			)}
			{shownPlaces.map((pl, i) => {
				const x = (i - (shownPlaces.length - 1) / 2) * s * 0.52;
				const rumoured = pl.stage === PLACE.rumoured && !p.isDm;
				return (
					<g key={pl.id} transform={`translate(${x} ${-s * 0.3})`} className={`place-mark stage-${pl.stage}${pl.kind === "location" ? " location" : ""}`}>
						<circle r={s * 0.22} />
						<text fontSize={s * 0.26} y={s * 0.09}>
							{rumoured ? "?" : pl.icon || pl.name.slice(0, 1).toUpperCase()}
						</text>
					</g>
				);
			})}
			{p.party && (
				<g className="party-mark" transform={`translate(0 ${s * 0.18})`}>
					<circle r={s * 0.24} />
					<text fontSize={s * 0.3} y={s * 0.1}>
						⚑
					</text>
				</g>
			)}
			{p.notes > 0 && <circle className="note-mark" r={s * 0.08} cx={-s * 0.5} cy={-s * 0.5} />}
			<polygon points={p.points} className="edge" />
		</g>
	);
});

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
	const points = useMemo(() => corners.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" "), [corners]);
	// The clip is a hair larger than the hex so neighbouring slices meet without a seam.
	const clipPoints = useMemo(() => corners.map(([x, y]) => `${(x * 1.02).toFixed(2)},${(y * 1.02).toFixed(2)}`).join(" "), [corners]);
	const box = hexBox(map.orientation, size);
	const cells = useMemo(() => cellsToDraw(map, isDm), [map, isDm]);
	const placesAt = useMemo(() => {
		const m = new Map<string, PlaceView[]>();
		for (const p of map.places) {
			if (p.col === null || p.row === null) continue;
			const k = cellKey(p.col, p.row);
			m.set(k, [...(m.get(k) ?? []), p]);
		}
		return m;
	}, [map.places]);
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

	return (
		<svg ref={pz.ref} className={`map-svg${props.brushing ? " brushing" : ""}`} {...pz.handlers} onContextMenu={(e) => e.preventDefault()}>
			<defs>
				<clipPath id="hexclip">
					<polygon points={clipPoints} />
				</clipPath>
			</defs>
			<g transform={pz.transform}>
				{dmPicture && map.image && <image href={dmPicture} x={0} y={0} width={map.image.w} height={map.image.h} preserveAspectRatio="none" />}
				{cells.map((c) => {
					const k = cellKey(c.col, c.row);
					const center = hexCenter(c.col, c.row, map.orientation, map.grid);
					return (
						<HexCell
							key={k}
							col={c.col}
							row={c.row}
							cx={center.x}
							cy={center.y}
							size={size}
							points={points}
							hex={c.hex}
							fog={c.fog}
							isDm={isDm}
							hasPicture={hasPicture}
							tileHref={!isDm && c.hex?.tile ? `${props.base}/maps/${map.id}/tiles/${map.tilesVersion}/${c.col}/${c.row}` : null}
							tileW={box.w + 2}
							tileH={box.h + 2}
							places={placesAt.get(k) ?? NONE}
							party={!!map.party && map.party.col === c.col && map.party.row === c.row}
							notes={notesAt.get(k) ?? 0}
							selected={props.selected?.col === c.col && props.selected?.row === c.row}
							pending={props.pending.get(k)}
							onPick={onPick}
						/>
					);
				})}
			</g>
		</svg>
	);
}
