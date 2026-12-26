// Hex maths. Hexes are stored as (col, row) "offset" coordinates, which is how a
// rectangular map is naturally numbered. Odd rows are shoved right on a pointy-top
// map and odd columns shoved down on a flat-top one. Neighbours and distances are
// worked out in axial coordinates.

export type Orientation = "pointy" | "flat";

/** Where the grid sits on the picture: `size` is centre to corner, the origin is the centre of hex (0,0). */
export interface Grid {
	size: number;
	originX: number;
	originY: number;
}

export interface Cell {
	col: number;
	row: number;
}

const SQ3 = Math.sqrt(3);

export function defaultGrid(orientation: Orientation, size = 40): Grid {
	return orientation === "pointy"
		? { size, originX: (SQ3 * size) / 2, originY: size }
		: { size, originX: size, originY: (SQ3 * size) / 2 };
}

export function hexCenter(col: number, row: number, o: Orientation, g: Grid): { x: number; y: number } {
	if (o === "pointy") {
		return { x: g.originX + SQ3 * g.size * (col + 0.5 * (row & 1)), y: g.originY + 1.5 * g.size * row };
	}
	return { x: g.originX + 1.5 * g.size * col, y: g.originY + SQ3 * g.size * (row + 0.5 * (col & 1)) };
}

/** Corner points of a hex centred on (0,0). */
export function hexCorners(o: Orientation, size: number): Array<[number, number]> {
	const out: Array<[number, number]> = [];
	for (let i = 0; i < 6; i++) {
		const a = ((60 * i - (o === "pointy" ? 90 : 0)) * Math.PI) / 180;
		out.push([size * Math.cos(a), size * Math.sin(a)]);
	}
	return out;
}

/** Width and height of one hex's bounding box. */
export function hexBox(o: Orientation, size: number): { w: number; h: number } {
	return o === "pointy" ? { w: SQ3 * size, h: 2 * size } : { w: 2 * size, h: SQ3 * size };
}

export function toAxial(col: number, row: number, o: Orientation): { q: number; r: number } {
	return o === "pointy" ? { q: col - (row - (row & 1)) / 2, r: row } : { q: col, r: row - (col - (col & 1)) / 2 };
}

export function fromAxial(q: number, r: number, o: Orientation): Cell {
	return o === "pointy" ? { col: q + (r - (r & 1)) / 2, row: r } : { col: q, row: r + (q - (q & 1)) / 2 };
}

const DIRS: Array<[number, number]> = [
	[1, 0],
	[1, -1],
	[0, -1],
	[-1, 0],
	[-1, 1],
	[0, 1],
];

/**
 * The side of a hex that faces each neighbour, in the same order as `neighbors`:
 * its two corner points and its middle, for a hex centred on (0,0).
 */
export function hexSides(o: Orientation, size: number): Array<{ a: [number, number]; b: [number, number]; mid: [number, number] }> {
	const corners = hexCorners(o, size);
	return DIRS.map(([dq, dr]) => {
		// Where that neighbour's centre lies, then the two corners nearest to it.
		const nx = o === "pointy" ? SQ3 * (dq + dr / 2) : 1.5 * dq;
		const ny = o === "pointy" ? 1.5 * dr : SQ3 * (dr + dq / 2);
		const near = corners
			.map((p, i) => ({ i, d: (p[0] / size - nx) ** 2 + (p[1] / size - ny) ** 2 }))
			.sort((x, y) => x.d - y.d)
			.slice(0, 2)
			.sort((x, y) => x.i - y.i);
		const a = corners[near[0]!.i]!;
		const b = corners[near[1]!.i]!;
		return { a, b, mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] };
	});
}

export function neighbors(col: number, row: number, o: Orientation): Cell[] {
	const a = toAxial(col, row, o);
	return DIRS.map(([dq, dr]) => fromAxial(a.q + dq, a.r + dr, o));
}

export function distance(a: Cell, b: Cell, o: Orientation): number {
	const p = toAxial(a.col, a.row, o);
	const q = toAxial(b.col, b.row, o);
	const dq = p.q - q.q;
	const dr = p.r - q.r;
	return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** The hex that contains a point of the picture. */
export function pixelToHex(x: number, y: number, o: Orientation, g: Grid): Cell {
	const px = (x - g.originX) / g.size;
	const py = (y - g.originY) / g.size;
	const fq = o === "pointy" ? (SQ3 / 3) * px - py / 3 : (2 / 3) * px;
	const fr = o === "pointy" ? (2 / 3) * py : -px / 3 + (SQ3 / 3) * py;
	// "+ 0" turns a rounded -0 into 0.
	let q = Math.round(fq) + 0;
	let r = Math.round(fr) + 0;
	const s = Math.round(-fq - fr);
	const dq = Math.abs(q - fq);
	const dr = Math.abs(r - fr);
	const ds = Math.abs(s + fq + fr);
	if (dq > dr && dq > ds) q = -r - s;
	else if (dr > ds) r = -q - s;
	return fromAxial(q, r, o);
}

/** The rectangle that holds a whole cols x rows map. */
export function mapBounds(cols: number, rows: number, o: Orientation, g: Grid): { x: number; y: number; w: number; h: number } {
	const box = hexBox(o, g.size);
	const first = hexCenter(0, 0, o, g);
	const x0 = first.x - box.w / 2;
	const y0 = first.y - box.h / 2;
	let x1: number;
	let y1: number;
	if (o === "pointy") {
		x1 = hexCenter(cols - 1, rows > 1 ? 1 : 0, o, g).x + box.w / 2;
		y1 = hexCenter(0, rows - 1, o, g).y + box.h / 2;
	} else {
		x1 = hexCenter(cols - 1, 0, o, g).x + box.w / 2;
		y1 = hexCenter(cols > 1 ? 1 : 0, rows - 1, o, g).y + box.h / 2;
	}
	return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const cellKey = (col: number, row: number): string => `${col},${row}`;
