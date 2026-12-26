// Painted ground for the hex map: one small picture per terrain, in a few variations.
//
//   node scripts/hex-art.mjs                 writes scripts/sources/hex-art-prompts.json
//   node scripts/hex-art.mjs --import <dir>  cuts the sheets in <dir> (hex-sheet-1.png, ...) into
//                                            public/hexes/<terrain>-<n>.webp and rewrites
//                                            src/content/hex-art.json (how many each terrain has)
//
// A sheet is one wide picture of fifteen pointy-top hexagons on white: five columns, each a
// terrain, three variations down each column. The tiles are found by their white surround, so
// they need not sit on an exact grid.

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * Terrain id and what to paint, column by column, sheet by sheet. A terrain may come up twice
 * for more variety. A column with no id was painted but is not used: the second sheet came out
 * with a strip of sky in its mountains, badlands, mesas and deserts, so those were painted again.
 */
export const SHEETS = [
	[
		["forest", "temperate forest, clumps of leafy green trees"],
		["deepforest", "deep ancient forest, very dense, dark towering trees"],
		["jungle", "lush jungle with palms, giant ferns and vines in bright tropical greens"],
		["plains", "open grassy plains, golden-green prairie with a few tufts and wildflowers"],
		["hills", "rolling grassy hills with a few boulders"],
	],
	[
		[null, "high rocky mountains, grey craggy peaks with a little snow"],
		["rock", "bare rock, flat cracked grey-brown stone ground with scattered rubble and slabs, no plants"],
		[null, "badlands, eroded red-orange clay gullies and ridges, dry and barren"],
		[null, "mesa country, flat-topped red sandstone buttes rising from dry ground"],
		[null, "sandy desert, flat pale golden sand with a few stones and a cactus or dry bush"],
	],
	[
		["scrub", "dry scrubland, pale dusty ground dotted with sagebrush, thorn bushes and dry grass"],
		["dunes", "sand dunes, big rippled golden dunes with sharp wind-blown crests"],
		["ruins", "ancient ruins, broken stone walls, toppled columns and cracked paving half buried in weeds"],
		["farmland", "farmland, a patchwork of ploughed fields, green crops and golden wheat with hedgerows"],
		["swamp", "swamp, murky green pools, reeds, mossy hummocks and a few twisted dead trees"],
	],
	[
		["water", "shallow water, clear blue-green lake water with gentle ripples"],
		["deepwater", "deep water, dark blue sea with white-capped waves"],
		["coast", "coast, pale sandy shallows with sandbars, shells and small rocks in turquoise water"],
		["tundra", "tundra, frozen pale ground with patches of snow, frost-grey moss and bare stones"],
		["volcanic", "volcanic land, black basalt with glowing orange lava cracks and wisps of smoke"],
	],
	[
		["settled", "settled land, a small frontier town of timber houses with shingle roofs around a dusty square"],
		["underground", "underground cavern floor, dark violet-grey stone with stalagmites and a few glowing mushrooms"],
		["forest", "temperate forest, clumps of leafy green trees, with a small clearing"],
		["badlands", "badlands, eroded red-orange clay gullies and ridges, dry and barren, seen from above"],
		["rock", "bare rock, flat cracked grey-brown stone ground with scattered rubble and slabs, no plants"],
	],
	[
		["mountains", "high rocky mountains from above, grey craggy peaks and ridges with a little snow"],
		["mesa", "mesa country from above, flat-topped red sandstone buttes and cliffs standing on dry red ground"],
		["desert", "sandy desert from above, flat pale golden sand with a few stones, a cactus or a dry bush"],
		["hills", "rolling grassy hills from above with a few boulders"],
		["deepforest", "deep ancient forest from above, a dense dark canopy of towering trees"],
	],
];

const STYLE =
	"Style: hand-painted illustrated fantasy map tiles, the land seen from high above at a slight angle like a classic illustrated adventure map, " +
	"rich warm colour, bold simple shapes that still read when the tile is tiny, soft shading, sunlit from the upper left, a western-frontier high-fantasy mood. " +
	"Each tile's ground or water fills its whole hexagon right out to the edges: no sky and no horizon. No outlines or borders around the hexagons, no drop shadows, no text, no letters, no numbers, no labels, no people.";

export function prompts() {
	return SHEETS.map((cols, i) => ({
		file: `hex-sheet-${i + 1}.png`,
		prompt:
			"Create an image, wide landscape format: a sprite sheet of 15 separate hexagon map tiles for a fantasy hex-crawl overland map, on a plain flat pure white background. " +
			"The tiles are pointy-top regular hexagons (a point at the top and bottom, straight vertical sides at left and right), all exactly the same size, " +
			"arranged in a tidy grid of 5 columns and 3 rows with a clear white gap between every tile; they do not touch or interlock. " +
			"Each column is one kind of terrain, and the three tiles in a column are three different variations of that terrain. " +
			`${cols.map(([, look], c) => `Column ${c + 1}: ${look}.`).join(" ")} ${STYLE}`,
	}));
}

// A tile as it is saved. Its hexagon touches all four edges: points at top and bottom.
const W = 224;
const H = 258;
/** How much of a found hexagon is thrown away all round, to lose the soft painted edge. */
const TRIM = 0.035;
const COLS = 5;
const ROWS = 3;

/** The boxes of the things standing on the white of a sheet, biggest first. */
async function findTiles(sharp, file) {
	const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
	const { width: w, height: h } = info;
	const white = (i) => data[i * 3] >= 236 && data[i * 3 + 1] >= 236 && data[i * 3 + 2] >= 236;
	// 0 not looked at, 1 the white around the tiles, 2 part of a tile.
	const mark = new Uint8Array(w * h);
	const stack = [];
	const flood = (start, isIn, as) => {
		let x0 = w;
		let y0 = h;
		let x1 = 0;
		let y1 = 0;
		let area = 0;
		stack.push(start);
		mark[start] = as;
		while (stack.length) {
			const i = stack.pop();
			const x = i % w;
			const y = (i - x) / w;
			area++;
			if (x < x0) x0 = x;
			if (x > x1) x1 = x;
			if (y < y0) y0 = y;
			if (y > y1) y1 = y;
			for (const n of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) {
				if (n < 0 || mark[n] || !isIn(n)) continue;
				mark[n] = as;
				stack.push(n);
			}
		}
		return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area };
	};
	// The white is whatever white can be reached from the edge of the sheet, so snow inside a tile stays part of it.
	for (let x = 0; x < w; x++) for (const i of [x, (h - 1) * w + x]) if (!mark[i] && white(i)) flood(i, white, 1);
	for (let y = 0; y < h; y++) for (const i of [y * w, y * w + w - 1]) if (!mark[i] && white(i)) flood(i, white, 1);
	const found = [];
	for (let i = 0; i < w * h; i++) {
		if (mark[i]) continue;
		const box = flood(i, (n) => !(white(n) && mark[n] === 1) && mark[n] !== 1, 2);
		if (box.w > w / 12 && box.h > h / 8) found.push(box);
	}
	return found.sort((a, b) => b.area - a.area);
}

const args = process.argv.slice(2);
if (args[0] === "--import") {
	const from = args[1];
	if (!from || !existsSync(from)) throw new Error("Give the folder the sheets were downloaded to.");
	const { default: sharp } = await import("sharp");
	const outDir = join(root, "public", "hexes");
	rmSync(outDir, { recursive: true, force: true });
	mkdirSync(outDir, { recursive: true });
	const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><polygon points="${W / 2},0 ${W},${H / 4} ${W},${(H * 3) / 4} ${W / 2},${H} 0,${(H * 3) / 4} 0,${H / 4}" fill="#fff"/></svg>`);
	const count = {};
	for (const f of readdirSync(from).sort()) {
		const m = /hex-sheet-(\d+)\.png$/i.exec(f);
		const cols = m && SHEETS[Number(m[1]) - 1];
		if (!cols) continue;
		const tiles = (await findTiles(sharp, join(from, f))).slice(0, COLS * ROWS);
		if (tiles.length !== COLS * ROWS) throw new Error(`${f}: found ${tiles.length} tiles, not ${COLS * ROWS}.`);
		// Left to right gives the columns; top to bottom inside each gives the variations.
		tiles.sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
		for (let c = 0; c < COLS; c++) {
			const id = cols[c][0];
			if (!id) continue;
			const column = tiles.slice(c * ROWS, c * ROWS + ROWS).sort((a, b) => a.y - b.y);
			for (const t of column) {
				const n = (count[id] = (count[id] ?? 0) + 1);
				const dx = Math.round(t.w * TRIM);
				const dy = Math.round(t.h * TRIM);
				await sharp(join(from, f))
					.extract({ left: t.x + dx, top: t.y + dy, width: t.w - 2 * dx, height: t.h - 2 * dy })
					.resize(W, H, { fit: "fill" })
					.ensureAlpha()
					.composite([{ input: mask, blend: "dest-in" }])
					.webp({ quality: 82, alphaQuality: 90 })
					.toFile(join(outDir, `${id}-${n}.webp`));
			}
		}
		const shape = tiles.map((t) => (t.w / t.h).toFixed(2));
		console.log(`${f}: ${cols.map((c) => c[0] ?? "(not used)").join(", ")} (tiles about ${tiles[0].w}x${tiles[0].h}, width to height ${Math.min(...shape)} to ${Math.max(...shape)})`);
	}
	const sorted = Object.fromEntries(Object.entries(count).sort(([a], [b]) => a.localeCompare(b)));
	writeFileSync(join(root, "src", "content", "hex-art.json"), `${JSON.stringify(sorted, null, "\t")}\n`);
	console.log(`${Object.values(count).reduce((a, b) => a + b, 0)} tiles for ${Object.keys(count).length} terrains.`);
} else {
	const out = join(root, "scripts", "sources", "hex-art-prompts.json");
	writeFileSync(out, `${JSON.stringify(prompts(), null, "\t")}\n`);
	console.log(`${SHEETS.length} sheets listed in ${out}`);
}
