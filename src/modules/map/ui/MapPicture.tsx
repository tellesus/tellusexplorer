// The DM's tool for putting a picture under a hex map: choose the picture, line the
// grid up over it, then cut it into one small slice per hex. Players are only ever
// sent the slices of hexes they have sighted, so the full picture cannot be peeked at.

import { type ReactNode, useEffect, useMemo, useState } from "react";
import { usePanZoom } from "./usePanZoom.ts";
import { type Grid, type Orientation, hexBox, hexCenter, hexCorners } from "../../../shared/hex.ts";
import type { MapView } from "../../../shared/types.ts";
import { api, sendForm } from "../../../web/api.ts";
import { ErrorLine, Field, Modal, useAction } from "../../../web/ui.tsx";

const SQ3 = Math.sqrt(3);

function loadImage(src: string): Promise<HTMLImageElement> {
	return new Promise((resolve, reject) => {
		const img = new Image();
		img.onload = () => resolve(img);
		img.onerror = () => reject(new Error("That picture could not be opened."));
		img.src = src;
	});
}

/** A grid of cols x rows hexes that just covers a picture, edge to edge. */
function fitGrid(w: number, h: number, cols: number, o: Orientation): { grid: Grid; rows: number } {
	if (o === "pointy") {
		const size = w / (SQ3 * (cols + 0.5));
		return { grid: { size, originX: (SQ3 * size) / 2, originY: size }, rows: Math.max(1, Math.round((h - 0.5 * size) / (1.5 * size))) };
	}
	const size = w / (1.5 * cols + 0.5);
	return { grid: { size, originX: size, originY: (SQ3 * size) / 2 }, rows: Math.max(1, Math.round((h - (SQ3 * size) / 2) / (SQ3 * size))) };
}

const blobOf = (canvas: HTMLCanvasElement): Promise<Blob> => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not cut the picture."))), "image/webp", 0.85));

async function sliceAndUpload(img: HTMLImageElement, o: Orientation, grid: Grid, cols: number, rows: number, url: string, version: number, onProgress: (done: number, total: number) => void): Promise<void> {
	const box = hexBox(o, grid.size);
	const tw = box.w + 2;
	const th = box.h + 2;
	const scale = Math.min(1, 256 / Math.max(tw, th));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.ceil(tw * scale));
	canvas.height = Math.max(1, Math.ceil(th * scale));
	const ctx = canvas.getContext("2d")!;
	const cells: Array<{ col: number; row: number; sx: number; sy: number }> = [];
	for (let row = 0; row < rows; row++) {
		for (let col = 0; col < cols; col++) {
			const c = hexCenter(col, row, o, grid);
			const sx = c.x - tw / 2;
			const sy = c.y - th / 2;
			// A hex that lies wholly off the picture has no slice.
			if (sx + tw <= 0 || sy + th <= 0 || sx >= img.naturalWidth || sy >= img.naturalHeight) continue;
			cells.push({ col, row, sx, sy });
		}
	}
	let form = new FormData();
	let inForm = 0;
	const flush = async (): Promise<void> => {
		if (!inForm) return;
		form.set("version", String(version));
		await sendForm(url, form);
		form = new FormData();
		inForm = 0;
	};
	for (let i = 0; i < cells.length; i++) {
		const c = cells[i]!;
		ctx.clearRect(0, 0, canvas.width, canvas.height);
		ctx.drawImage(img, c.sx, c.sy, tw, th, 0, 0, canvas.width, canvas.height);
		form.set(`t_${c.col}_${c.row}`, await blobOf(canvas), "t.webp");
		if (++inForm >= 24) await flush();
		if (i % 12 === 0) onProgress(i, cells.length);
	}
	await flush();
	onProgress(cells.length, cells.length);
}

export function MapPictureModal(props: { map: MapView; base: string; onClose: () => void; onDone: () => Promise<void> }): ReactNode {
	const { map, base } = props;
	const [file, setFile] = useState<File | null>(null);
	const [img, setImg] = useState<HTMLImageElement | null>(null);
	const [src, setSrc] = useState<string | null>(null);
	const [orientation, setOrientation] = useState<Orientation>(map.orientation);
	const [cols, setCols] = useState(map.cols ?? 20);
	const [rows, setRows] = useState(map.rows ?? 14);
	const [grid, setGrid] = useState<Grid>(map.grid);
	const [progress, setProgress] = useState<string | null>(null);
	const act = useAction();

	// Start from the picture already on the map, if there is one.
	useEffect(() => {
		if (!map.image?.fileId) return;
		const url = `${base}/files/${map.image.fileId}`;
		loadImage(url)
			.then((i) => {
				setImg(i);
				setSrc(url);
			})
			.catch(() => undefined);
	}, [map.image?.fileId, base]);

	const choose = async (f: File | undefined): Promise<void> => {
		if (!f) return;
		const url = URL.createObjectURL(f);
		const i = await loadImage(url);
		setFile(f);
		setImg(i);
		setSrc(url);
		const fitted = fitGrid(i.naturalWidth, i.naturalHeight, cols, orientation);
		setGrid(fitted.grid);
		setRows(fitted.rows);
	};

	const refit = (nextCols = cols, o = orientation): void => {
		if (!img) return;
		const fitted = fitGrid(img.naturalWidth, img.naturalHeight, nextCols, o);
		setGrid(fitted.grid);
		setRows(fitted.rows);
	};

	const w = img?.naturalWidth ?? 1200;
	const h = img?.naturalHeight ?? 800;
	const pz = usePanZoom({ x: 0, y: 0, w, h }, `${src}`);
	const outline = useMemo(() => {
		const corners = hexCorners(orientation, grid.size);
		let d = "";
		const max = Math.min(cols * rows, 8000);
		for (let i = 0; i < max; i++) {
			const c = hexCenter(i % cols, Math.floor(i / cols), orientation, grid);
			d += corners.map(([x, y], j) => `${j ? "L" : "M"}${(c.x + x).toFixed(1)} ${(c.y + y).toFixed(1)}`).join("") + "Z";
		}
		return d;
	}, [orientation, grid, cols, rows]);

	const num = (value: number, set: (n: number) => void, step = 1, min = -5000): ReactNode => (
		<input type="number" value={Number.isFinite(value) ? Math.round(value * 100) / 100 : 0} step={step} min={min} onChange={(e) => set(Number(e.target.value))} />
	);

	const save = (): void =>
		void act.run(async () => {
			if (!img) throw new Error("Choose a picture first.");
			let fileId = map.image?.fileId;
			if (file) {
				setProgress("Sending the picture…");
				const form = new FormData();
				form.set("file", file);
				form.set("purpose", "map-source");
				fileId = (await sendForm<{ id: string }>(`${base}/files`, form)).id;
			}
			if (!fileId) throw new Error("Choose a picture first.");
			await api("PATCH", `${base}/maps/${map.id}`, { cols, rows, orientation, grid, image: { fileId, w: img.naturalWidth, h: img.naturalHeight } });
			const { version } = await api<{ version: number }>("POST", `${base}/maps/${map.id}/tiles/begin`);
			await sliceAndUpload(img, orientation, grid, cols, rows, `${base}/maps/${map.id}/tiles`, version, (done, total) => setProgress(`Cutting the picture into hexes: ${done} of ${total}`));
			setProgress(null);
			await props.onDone();
			props.onClose();
		}).then(() => setProgress(null));

	return (
		<Modal title="Map picture" onClose={props.onClose} wide>
			<div className="picture-tool">
				<div className="picture-controls">
					<p className="muted small">Choose your map, then set how many hexes cross it. Nudge the grid until it sits over the hexes drawn on your picture, if it has any.</p>
					<Field label="Picture" hint="PNG, JPEG or WebP, up to 30 MB.">
						<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => void choose(e.target.files?.[0]).catch((err) => window.alert(String(err.message ?? err)))} />
					</Field>
					<div className="two">
						<Field label="Hexes across">
							{num(
								cols,
								(n) => {
									const c = Math.max(1, Math.min(120, Math.round(n)));
									setCols(c);
									refit(c);
								},
								1,
								1,
							)}
						</Field>
						<Field label="Hexes down">{num(rows, (n) => setRows(Math.max(1, Math.min(120, Math.round(n)))), 1, 1)}</Field>
					</div>
					<Field label="Hexes point">
						<select
							value={orientation}
							onChange={(e) => {
								const o = e.target.value as Orientation;
								setOrientation(o);
								refit(cols, o);
							}}
						>
							<option value="pointy">Up (rows run straight across)</option>
							<option value="flat">Sideways (columns run straight down)</option>
						</select>
					</Field>
					<Field label="Hex size" hint="Centre to corner, in the picture's own pixels.">
						{num(grid.size, (n) => setGrid({ ...grid, size: Math.max(2, n) }), 0.5, 2)}
					</Field>
					<div className="two">
						<Field label="Shift right">{num(grid.originX, (n) => setGrid({ ...grid, originX: n }))}</Field>
						<Field label="Shift down">{num(grid.originY, (n) => setGrid({ ...grid, originY: n }))}</Field>
					</div>
					<button onClick={() => refit()} disabled={!img}>
						Fit the grid to the picture
					</button>
					<button className="primary" onClick={save} disabled={act.busy || !img}>
						Save and cut into hexes
					</button>
					{progress && <p className="note">{progress}</p>}
					<ErrorLine error={act.error} />
				</div>
				<svg ref={pz.ref} className="map-svg picture-preview" {...pz.handlers}>
					<g transform={pz.transform}>
						<rect x={0} y={0} width={w} height={h} className="pin-blank" />
						{src && <image href={src} x={0} y={0} width={w} height={h} preserveAspectRatio="none" />}
						<path d={outline} className="grid-outline" strokeWidth={1.5 / pz.view.k} />
					</g>
				</svg>
			</div>
		</Modal>
	);
}
