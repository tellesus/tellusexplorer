// Builds src/content/nightbloom.json: the starting region of The Nightbloom Saga
// (the Mithril Path, Blue Bend and a Grand Fissure) and its library, from the DM's
// two handouts in scripts/sources/nightbloom, word for word.
//
// Usage: node scripts/make-nightbloom.mjs [--show]
//
// The land is laid out by rule from a fixed seed, so running this again gives the same
// map. Change the numbers below and run it again to reshape the region.
import { readFileSync, writeFileSync } from "node:fs";

const COLS = 72;
const ROWS = 56;
const BEND_ROW = 28;

// ---------- hex helpers (pointy hexes, odd rows shoved right, as in src/shared/hex.ts) ----------
const X = (c, r) => c + 0.5 * (r & 1);
const Y = (r) => r * 0.866;
const toAxial = (c, r) => ({ q: c - (r - (r & 1)) / 2, r });
const fromAxial = (q, r) => ({ col: q + (r - (r & 1)) / 2, row: r });
const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
const around = (c, r) => { const a = toAxial(c, r); return DIRS.map(([dq, dr]) => fromAxial(a.q + dq, a.r + dr)); };
const dist = (a, b) => { const p = toAxial(a.col, a.row), q = toAxial(b.col, b.row); const dq = p.q - q.q, dr = p.r - q.r; return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2; };
const inMap = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS;
const key = (c, r) => `${c},${r}`;

// ---------- noise ----------
const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177; h = h ^ (h >>> 16); return (h >>> 0) / 4294967296; };
const smooth = (t) => t * t * (3 - 2 * t);
function noise(x, y, s) {
	const xi = Math.floor(x), yi = Math.floor(y), tx = smooth(x - xi), ty = smooth(y - yi);
	const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
	return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
}
/** Layered noise, -1 to 1. */
const fbm = (x, y, s) => (noise(x, y, s) * 0.55 + noise(x * 2.1, y * 2.1, s + 7) * 0.3 + noise(x * 4.3, y * 4.3, s + 13) * 0.15) * 2 - 1;

// ---------- the shape of the fissure ----------
const yBend = Y(BEND_ROW);
/** The west wall. It bites west into a bay beside Blue Bend, which is the bend the road goes round. */
const rimWest = (y) => 16 + 3 * fbm(0.5, y * 0.075, 1) + 1.1 * fbm(4.2, y * 0.33, 2) - 4.6 * Math.exp(-(((y - yBend) / 3.2) ** 2));
/** The east wall. The fissure pinches in toward the north and south edges of the map. */
const rimEast = (y) => 51 + 4 * fbm(2.5, y * 0.07, 3) + 1.4 * fbm(7.7, y * 0.3, 4) - 7 * Math.exp(-((y / 9) ** 2)) - 4 * Math.exp(-(((y - Y(ROWS - 1)) / 7) ** 2));
/** The west wall with its nooks ironed out: the line the road keeps to. */
const rimWestSmooth = (y) => { let t = 0, n = 0; for (let d = -7; d <= 7; d += 0.5) { const w = Math.exp(-((d / 4) ** 2)); t += w * rimWest(y + d); n += w; } return t / n; };

// Side canyons: [x0, y0, x1, y1, half width]. Short on the west, so none reaches the road.
const CANYONS = [
	[rimWest(Y(9)) + 0.5, Y(9), rimWest(Y(9)) - 2.6, Y(8), 0.75],
	[rimWest(Y(44)) + 0.5, Y(44), rimWest(Y(44)) - 2.4, Y(45.5), 0.75],
	[rimEast(Y(16)) - 0.5, Y(16), rimEast(Y(16)) + 8, Y(13), 1.0],
	[rimEast(Y(33)) - 0.5, Y(33), rimEast(Y(33)) + 10, Y(36.5), 1.15],
	[rimEast(Y(46)) - 0.5, Y(46), rimEast(Y(46)) + 6, Y(44.5), 0.85],
];
// Pillars of the old ground left standing in the fissure: [x, y, radius].
const PILLARS = [[31, Y(13), 1.5], [42, Y(41), 1.9], [36.5, Y(25), 1.1]];
const segDist = (px, py, [x0, y0, x1, y1]) => { const dx = x1 - x0, dy = y1 - y0; const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / (dx * dx + dy * dy))); return Math.hypot(px - x0 - t * dx, py - y0 - t * dy); };

function sunken(c, r) {
	const x = X(c, r), y = Y(r);
	if (PILLARS.some(([px, py, rad]) => Math.hypot(x - px, y - py) < rad)) return false;
	if (x > rimWest(y) && x < rimEast(y)) return true;
	return CANYONS.some((cn) => segDist(x, y, cn) < cn[4]);
}

// ---------- lay out the land ----------
const cells = new Map();
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) cells.set(key(c, r), { col: c, row: r, level: sunken(c, r) ? -1 : 0, terrain: "plains", paths: "" });
const at = (c, r) => cells.get(key(c, r));
/** Beside the fissure wall: on the rim looking down, or on the floor looking up. */
const nearWall = (cell) => around(cell.col, cell.row).some((n) => inMap(n.col, n.row) && at(n.col, n.row).level < 0 !== cell.level < 0);
const onPillar = (cell) => PILLARS.some(([px, py, rad]) => Math.hypot(X(cell.col, cell.row) - px, Y(cell.row) - py) < rad);

/** Walk from hex to hex toward each waypoint in turn, taking the neighbour that gets closest. */
function walk(points) {
	const out = [{ col: points[0][0], row: points[0][1] }];
	for (const [tc, tr] of points.slice(1)) {
		const target = { col: tc, row: tr };
		let here = out[out.length - 1];
		let guard = 400;
		while (dist(here, target) > 0 && guard-- > 0) {
			const next = around(here.col, here.row)
				.filter((n) => inMap(n.col, n.row))
				.sort((a, b) => dist(a, target) - dist(b, target) || Math.hypot(X(a.col, a.row) - X(tc, tr), Y(a.row) - Y(tr)) - Math.hypot(X(b.col, b.row) - X(tc, tr), Y(b.row) - Y(tr)))[0];
			out.push(next);
			here = next;
		}
	}
	return out;
}
const lay = (path, letter) => { for (const p of path) { const cell = at(p.col, p.row); if (!cell.paths.includes(letter)) cell.paths += letter; } };

// The Mithril Path: down the west side, a few miles back from the rim.
const roadCol = (r) => Math.round(rimWestSmooth(Y(r)) - 4.8 + 1.5 * fbm(1.1, r * 0.11, 21) - 0.5 * (r & 1));
const roadPoints = [];
for (let r = 0; r < ROWS; r += 4) roadPoints.push([roadCol(r), r]);
roadPoints.push([roadCol(ROWS - 1), ROWS - 1]);
const bend = { col: roadCol(BEND_ROW), row: BEND_ROW };
const road = walk(roadPoints);
lay(road, "r");

// The Descalator: on the rim where the bay comes closest to Blue Bend.
let lip = null;
for (let c = bend.col + 1; c < COLS; c++) if (at(c, BEND_ROW).level < 0) { lip = { col: c - 1, row: BEND_ROW }; break; }
const landing = { col: lip.col + 1, row: lip.row };
lay(walk([[bend.col, bend.row], [lip.col, lip.row], [landing.col, landing.row]]), "r");

// Water. A creek comes out of the western hills, bends round Blue Bend and falls into the fissure.
// A river runs the length of the fissure floor, through a lake.
const midFloor = (r, lean) => { const y = Y(r); return Math.round(rimWest(y) + (rimEast(y) - rimWest(y)) * lean - 0.5 * (r & 1)); };
const lake = { col: midFloor(39, 0.3), row: 39 };
const creek = walk([[0, BEND_ROW - 6], [bend.col - 4, BEND_ROW - 4], [bend.col, BEND_ROW - 1], [bend.col + 1, BEND_ROW - 1], [lip.col + 1, BEND_ROW - 2], [midFloor(BEND_ROW + 2, 0.24), BEND_ROW + 2]]);
const riverPoints = [[midFloor(0, 0.45), 0], [midFloor(8, 0.33), 8], [midFloor(17, 0.42), 17], [midFloor(BEND_ROW + 2, 0.24), BEND_ROW + 2], [lake.col, lake.row], [midFloor(48, 0.4), 48], [midFloor(ROWS - 1, 0.5), ROWS - 1]];
lay(creek, "w");
lay(walk(riverPoints), "w");

// Ruins on the fissure floor: [how far across (0 west wall, 1 east wall), row, size]. Placeholders for the DM.
const RUINS = [[0.2, 12, 1.5], [0.68, 19, 1.9], [0.5, 30, 2.2], [0.82, 35, 1.4], [0.18, 46, 1.6], [0.62, 50, 1.7]];
const ruinAt = RUINS.map(([lean, r, size]) => ({ col: midFloor(r, lean), row: r, size }));

for (const cell of cells.values()) {
	const { col: c, row: r } = cell;
	const x = X(c, r), y = Y(r);
	const n1 = fbm(x * 0.11, y * 0.11, 31), n2 = fbm(x * 0.23, y * 0.23, 32), n3 = fbm(x * 0.5, y * 0.5, 33);
	if (cell.level < 0) {
		// The fissure floor: thick forest, scree under the walls, wet ground by the water.
		const wet = cell.paths.includes("w") || around(c, r).some((n) => inMap(n.col, n.row) && at(n.col, n.row).paths.includes("w"));
		cell.terrain = n1 > 0.08 ? "deepforest" : n1 > -0.3 ? "forest" : "jungle";
		if (wet && n2 > -0.1) cell.terrain = "jungle";
		if (n2 > 0.42 && n3 > 0) cell.terrain = "plains";
		if (nearWall(cell) && n3 > -0.35) cell.terrain = "rock";
		const dl = Math.hypot(x - X(lake.col, lake.row), y - Y(lake.row));
		if (dl < 2.9 + 0.8 * n3) cell.terrain = dl < 1.5 ? "deepwater" : "water";
		else if (dl < 4.2 + 0.8 * n3 && n2 > -0.2) cell.terrain = "swamp";
		for (const ru of ruinAt) if (Math.hypot(x - X(ru.col, ru.row), y - Y(ru.row)) < ru.size + 0.7 * n3 && !["water", "deepwater"].includes(cell.terrain)) cell.terrain = "ruins";
	} else if (x < rimWest(y) + 2) {
		// West of the fissure: open range rising to hills.
		const west = 6.5 + 3 * n1 - x;
		cell.terrain = west > 4.2 ? "mountains" : west > 0 ? "hills" : n2 > 0.22 ? "scrub" : n2 < -0.38 ? "badlands" : "plains";
		if (x > 9 && n1 > 0.3 && n3 > 0.1) cell.terrain = "forest";
		if (nearWall(cell) && n3 > -0.5) cell.terrain = "rock";
	} else {
		// East of the fissure (and the pillars inside it): dry broken country.
		const top = n1 > 0.4 && x > rimEast(y) + 2.5 && !nearWall(cell);
		cell.terrain = top ? "mesa" : n1 > 0.3 ? "rock" : n2 > 0.25 ? "desert" : n2 < -0.3 ? "scrub" : "badlands";
		if (top) cell.level = 1;
		if (nearWall(cell) && n3 > -0.5) cell.terrain = "rock";
		if (onPillar(cell)) cell.terrain = nearWall(cell) ? "rock" : "mesa";
	}
}
// Blue Bend and its fields.
for (const cell of cells.values()) {
	const d = dist(cell, bend);
	if (cell.level === 0 && d > 0 && d <= 2 && X(cell.col, cell.row) <= X(bend.col, bend.row) + 0.6 && cell.terrain !== "rock") cell.terrain = "farmland";
}
at(bend.col, bend.row).terrain = "settled";
at(lip.col, lip.row).terrain = "rock";

// ---------- what the party knows on day one ----------
const stage = new Map();
const raise = (c, r, s) => { if (inMap(c, r)) stage.set(key(c, r), Math.max(stage.get(key(c, r)) ?? 0, s)); };
for (const p of road) { raise(p.col, p.row, 2); for (const n of around(p.col, p.row)) raise(n.col, n.row, 2); }
for (const cell of cells.values()) if (dist(cell, bend) <= 2) raise(cell.col, cell.row, 2);
raise(lip.col, lip.row, 2);
raise(bend.col, bend.row, 3);

// ---------- the library, from the handouts ----------
const read = (name) => readFileSync(new URL(`./sources/nightbloom/${name}.txt`, import.meta.url), "utf8").replace(/\r\n/g, "\n").split("\n").map((l) => l.trim());
const NOTE = "From your player handout, unchanged.";
const entries = [];

const history = read("history").filter(Boolean).slice(1);
if (history.length !== 17) throw new Error(`expected 17 paragraphs of history, found ${history.length}`);
const part = (label, ...idx) => ({ label, body: idx.map((i) => history[i]).join("\n\n") });
entries.push({
	title: "A Brief History of Tellus",
	category: "History",
	tags: ["Tellus", "history"],
	dmNotes: `${NOTE} Each part is its own stage, so it can be hidden or shown a piece at a time.`,
	stages: [
		part("The Old Empire", 0, 1),
		part("The Cataclysm", 2, 3, 4, 5),
		part("The Second Founding", 6, 7),
		part("The War for All", 8),
		part("The Vir", 9, 10, 11),
		part("Four decades of peace", 12),
		part("The Grand Fissures", 13),
		part("The death of the Emperor", 14, 15),
		part("Blue Bend and the Mithril Path", 16),
	],
});

const guide = read("bluebend");
const line = (starts) => { const l = guide.find((g) => g.startsWith(starts)); if (!l) throw new Error(`Blue Bend guide: no line starting "${starts}"`); return l; };
const after = (starts, n) => { const i = guide.findIndex((g) => g.startsWith(starts)); if (i < 0) throw new Error(`Blue Bend guide: no line starting "${starts}"`); return guide.slice(i + 1).filter(Boolean).slice(0, n); };
const place = (title, tags, body) => entries.push({ title, category: "Places", tags: ["Blue Bend", ...tags], dmNotes: NOTE, ...(title === "Blue Bend" ? { art: "blue-bend.webp" } : {}), stages: [{ label: "", body }] });

place("Blue Bend", ["town"], `${line("A small town")}\n\nPlaces to stay: [[Blue Bend Bunkhouse]], [[Facilitated Rest]], [[Sarravel’s Inn]], [[The Riftview]].\n\nIn town: [[Ruold’s Forgeworks]], [[Belle’s Apothecary and Potions]], [[Blue Bend Adventurer’s Guild]], [[Temple Row]].`);
for (const [starts, title, comfort] of [["Blue Bend Bunkhouse", "Blue Bend Bunkhouse", "Poor"], ["Facilitated Rest", "Facilitated Rest", "Modest"], ["Sarravel’s Inn", "Sarravel’s Inn", "Comfortable"], ["The Riftview", "The Riftview", "Wealthy"]]) {
	const [cost, sign, owner, about] = after(starts, 4);
	place(title, ["lodging"], `${comfort} lodging.\n${cost}\n${sign}\n${owner}\n\n${about}`);
}
place("Ruold’s Forgeworks", ["smith"], after("Ruold’s Forgeworks", 2).join("\n\n"));
const brews = after("Special Brews Menu", 4).map((b) => `- ${b.replace(/^\d+\.\s*/, "")}`).join("\n");
place("Belle’s Apothecary and Potions", ["potions"], `${after("Belle’s Apothecary and Potions", 2).join("\n\n")}\n\n# Special Brews Menu\n\n${brews}`);
const guild = after("Blue Bend Adventurer’s Guild", 6);
place("Blue Bend Adventurer’s Guild", ["guild"], `${guild[0]}\n\n${guild[1]}\n\n${guild.slice(2).map((g) => `- ${g.replace(/^\d+\.\s*/, "")}`).join("\n")}`);

const GODS = ["Bastion", "Celenthia", "Lady Ashel", "The Tempest", "Bureaos", "Garandos", "Ragna", "Thea", "Pavellion", "Randall"];
const SILENT = ["Primus", "The Pyrnemos"];
place("Temple Row", ["temples"], `${after("Temple Row", 1)[0]}\n\n${GODS.map((g) => `- [[${g}]]`).join("\n")}\n\n${line("Gods that do not have followers")} ${SILENT.map((g) => `[[${g}]]`).join(", ")}.`);
for (const g of [...GODS, ...SILENT]) {
	const l = line(`${g} – `);
	entries.push({ title: g, category: "Gods", tags: ["gods", ...(SILENT.includes(g) ? ["no followers"] : ["Temple Row"])], dmNotes: NOTE, stages: [{ label: "", body: l.slice(g.length + 3) }] });
}

// ---------- places on the map ----------
const places = [
	{ col: bend.col, row: bend.row, kind: "location", name: "Blue Bend", icon: "⌂", stage: 2, art: "blue-bend.webp", facilities: ["tavern", "library", "temple", "guildhall", "smithy", "apothecary"], summary: `${line("A small town")}\n\nSee [[Blue Bend]] in the library for where to stay and what is in town.`, rumour: "", dmNotes: "" },
	{
		col: lip.col,
		row: lip.row,
		kind: "site",
		name: "The Descalator",
		icon: "♜",
		stage: 1,
		art: "descalator.webp",
		summary: "A great open-air platform, run by the Empire, that is raised and lowered between the rim and the floor of the fissure. It is the one easy way down, and the one easy way back. Imperial banners fly over the works, bearing the Empire's sign: an open hand turned upside down, its fingers pointing to the ground.",
		rumour: "They say the Empire runs a platform at the rim that lowers folk into the fissure and brings them up again.",
		dmNotes: "Written from your description. The hex east of this one is its landing on the fissure floor.",
	},
	{
		col: landing.col,
		row: landing.row,
		kind: "feature",
		name: "The Landing",
		icon: "▲",
		stage: 0,
		art: "fissure-floor.webp",
		summary: "The foot of the Descalator, where the platform sets down on the floor of the fissure. The forest begins a stone's throw away.",
		rumour: "",
		dmNotes: "A placeholder with a picture of the fissure floor, hidden until you reveal it. Rename or delete it freely.",
	},
];
const named = [
	[bend.col, bend.row, "Blue Bend"],
	[road[0].col, road[0].row, "To Tol’lok"],
	[road[road.length - 1].col, road[road.length - 1].row, "To Anzioc"],
];
const notes = [
	[landing.col, landing.row, "The foot of the Descalator."],
	...ruinAt.map((ru) => [ru.col, ru.row, "Ruins. A placeholder: nothing is written here yet."]),
];

// ---------- write it out, packed small ----------
const TERRAINS = [...new Set([...cells.values()].map((c) => c.terrain))].sort();
const letter = (t) => String.fromCharCode(97 + TERRAINS.indexOf(t));
const rowsOf = (fn) => Array.from({ length: ROWS }, (_, r) => Array.from({ length: COLS }, (_, c) => fn(at(c, r))).join(""));
const out = {
	id: "nightbloom",
	name: "The Nightbloom Saga: Blue Bend and the Grand Fissure",
	description: "The Mithril Path, Blue Bend, the Descalator and a Grand Fissure with its forests and ruins, with the history of Tellus and the Blue Bend guide in the library.",
	map: { name: "The Mithril Path and the Grand Fissure", cols: COLS, rows: ROWS, orientation: "pointy", ambience: "ambience.mp3" },
	legend: Object.fromEntries(TERRAINS.map((t) => [letter(t), t])),
	/** One string per row, one letter per hex. */
	terrain: rowsOf((c) => letter(c.terrain)),
	/** One string per row, one digit per hex: the height plus 2. */
	level: rowsOf((c) => String(c.level + 2)),
	paths: [...cells.values()].filter((c) => c.paths).map((c) => [c.col, c.row, c.paths]),
	named,
	notes,
	/** What the party knows at the start: [col, row, stage]. */
	known: [...stage].map(([k, s]) => [...k.split(",").map(Number), s]),
	party: [bend.col, bend.row],
	places,
	lore: { name: "The Nightbloom Saga", description: "The history of Tellus and the Blue Bend guide, from your handouts.", entries },
};
writeFileSync(new URL("../src/content/nightbloom.json", import.meta.url), `${JSON.stringify(out)}\n`);

const count = {};
for (const c of cells.values()) count[c.terrain] = (count[c.terrain] ?? 0) + 1;
const low = [...cells.values()].filter((c) => c.level < 0).length;
console.log(`${COLS} x ${ROWS} = ${cells.size} hexes; ${low} on the fissure floor (${Math.round((100 * low) / cells.size)}%); road ${road.length} hexes; Blue Bend at ${bend.col},${bend.row}; Descalator at ${lip.col},${lip.row}; ${entries.length} library entries`);
console.log(count);
if (process.argv.includes("--show")) {
	const sym = { plains: ".", scrub: ",", hills: "n", mountains: "^", badlands: "%", mesa: "M", desert: ":", rock: "#", forest: "f", deepforest: "F", jungle: "j", swamp: "s", water: "~", deepwater: "=", ruins: "R", farmland: "+", settled: "B" };
	for (let r = 0; r < ROWS; r++) {
		let s = r & 1 ? " " : "";
		for (let c = 0; c < COLS; c++) { const cell = at(c, r); const ch = cell.paths.includes("r") ? "|" : cell.paths.includes("w") ? "w" : sym[cell.terrain] ?? "?"; s += (cell.level > 0 ? ch.toUpperCase() : ch) + " "; }
		console.log(s);
	}
}
