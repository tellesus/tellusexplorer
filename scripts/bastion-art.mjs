// The picture list for bastion facilities: one top-down room per facility per size it can be.
//
//   node scripts/bastion-art.mjs                 writes scripts/sources/bastion-art-prompts.json
//   node scripts/bastion-art.mjs --import <dir>  turns downloaded pictures in <dir> into
//                                                public/bastion/<key>-<size>.webp and rewrites
//                                                src/content/bastion-art.json (what exists)
//
// Each prompt starts "Tile 017R." so a downloaded file can be matched back to its room:
// the number is the row below, the letter the size (C cramped, R roomy, V vast).

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

// key, name, sizes it can be, what is in the room, and optionally what bounds it instead of walls.
const INDOOR = "Thick stone and timber walls run along all four edges of the image, with one wooden door in the middle of the bottom wall.";
const OUTDOOR = "A low stone wall runs along all four edges of the image, with one gate in the middle of the bottom edge; inside it is open to the sky.";

/** @type {Array<[string, string, string, string, string?]>} */
export const ROOMS = [
	// Dungeon Master's Guide
	["arcane-study", "Arcane Study", "R", "writing desks with open spellbooks, tall bookshelves along the walls, a chalk magic circle on the floor, a crystal ball, candles, scroll racks, a deep blue rug"],
	["archive", "Archive", "RV", "rows of tall shelves packed with books, map cabinets with wide flat drawers, scroll cubbies, a reading table with a lamp, a rolling ladder"],
	["armory", "Armory", "R", "racks of swords, spears and crossbows along the walls, suits of armour on stands, a wall of shields, iron-bound chests, a bench with a whetstone"],
	["barrack", "Barrack", "RV", "rows of bunk beds with footlockers, a weapon rack by the door, a long table with benches, an iron stove"],
	["demiplane", "Demiplane", "V", "an otherworldly bare stone chamber, glowing arcane runes circling the floor, one shimmering magical door, faint violet light", "The stone floor ends at all four edges of the image in a thin rim of stars and void, with one glowing door in the middle of the bottom edge."],
	["gaming-hall", "Gaming Hall", "V", "card tables with green felt, dice tables, a chessboard table, dartboards on the wall, a wheel of fortune, a small bar with bottles, chandelier light"],
	["garden", "Garden", "RV", "neat planted beds of flowers, herbs and vegetables, gravel paths in a cross, a small stone fountain in the centre, trellises, a bench", OUTDOOR],
	["greenhouse", "Greenhouse", "R", "raised planters of exotic plants and softly glowing fungi, fruit trees in pots, copper watering pipes, a potting bench, seen through a faint iron-and-glass roof lattice"],
	["guildhall", "Guildhall", "V", "a long council table with many chairs, guild banners, a raised dais with the guildmaster's chair, trophy cases, a great fireplace, a patterned carpet runner"],
	["laboratory", "Laboratory", "R", "alchemy benches crowded with glass flasks, retorts and bubbling alembics, a brick furnace, shelves of jars, a copper still, a stained stone floor"],
	["library", "Library", "R", "tall bookshelves forming aisles, reading desks with lamps, comfortable armchairs, a globe, a rolling ladder, a patterned rug"],
	["meditation-chamber", "Meditation Chamber", "C", "a single woven mat with cushions, an incense burner, a little rock garden of raked sand, candles, a bonsai tree"],
	["menagerie", "Menagerie", "V", "four large iron-barred animal enclosures with straw, rocks and water troughs, a keeper's aisle down the middle, feed barrels"],
	["observatory", "Observatory", "R", "a great brass telescope on a round rotating platform, star charts on tables, a brass orrery, gears and cranks, a ring of the open dome above"],
	["pub", "Pub", "RV", "a long wooden bar with stools and kegs behind it, round tables with chairs, a stone hearth, a tiny stage, barrels, mugs"],
	["reliquary", "Reliquary", "C", "a central pedestal holding a softly glowing holy relic under glass, wall niches with sacred objects, candles, warding sigils inlaid in the floor, a heavy iron door"],
	["sacristy", "Sacristy", "R", "vestment wardrobes, a table with chalices and holy water fonts, shelves of candles and incense, a wash basin, sacred symbols"],
	["sanctuary", "Sanctuary", "R", "an altar with a holy icon at the top end, rows of wooden pews, votive candle stands, coloured light from stained glass on the floor, a carpet runner"],
	["sanctum", "Sanctum", "R", "a round pool of softly glowing water in the centre, cushioned resting beds, white pillars, potted lilies, soft golden light"],
	["scriptorium", "Scriptorium", "R", "rows of slanted writing desks with parchment, inkwells and quills, shelves of scrolls, a book press, racks of drying pages"],
	["smithy", "Smithy", "R", "a blazing brick forge with bellows, an anvil, a quench trough, racks of hammers and tongs, a grindstone, stacks of iron bars, a coal bin"],
	["stable", "Stable", "RV", "horse stalls with straw bedding along two walls, a central aisle, hay bales, saddle racks, water troughs, tack on hooks"],
	["storehouse", "Storehouse", "R", "stacked wooden crates, barrels, sacks of grain, shelves of trade goods, a hand cart, a ledger desk, cool dim light"],
	["teleportation-circle", "Teleportation Circle", "R", "a large glowing circle of intricate arcane runes inlaid in the stone floor, four rune-carved pillars at the corners, blue-white magical light"],
	["theater", "Theater", "V", "a raised wooden stage with red curtains at the top end, rows of audience benches, costume racks and props behind the stage, footlights"],
	["training-area", "Training Area", "V", "a sand-floored sparring ring, straw training dummies, archery targets, weapon racks, a climbing frame, a water barrel", OUTDOOR],
	["trophy-room", "Trophy Room", "R", "glass display cases, mounted monster heads on plaques along the walls, a dragon skull centrepiece, weapon displays, a bearskin rug"],
	["war-room", "War Room", "V", "a huge central map table with miniature armies and flags, chairs around it, wall maps, banners, weapon stands, candelabra"],
	["workshop", "Workshop", "RV", "sturdy workbenches each with different craft tools: a loom, a carpenter's bench with saws, a potter's wheel, a leatherworking table, a tinker's bench with gears"],
	// Forgotten Realms
	["amethyst-dragon-den", "Amethyst Dragon Den", "V", "a deep clear pool glowing violet, clusters of amethyst crystal growing from a rocky cave floor, a wide flat sunning rock, scattered gems", "Rough cave walls run along all four edges of the image, with one arched opening in the middle of the bottom edge."],
	["cult-of-the-dragon-archive", "Cult of the Dragon Archive", "RV", "dark shelves of dragon lore, dragon skulls and bones on display, a lectern with an open tome, scale-patterned banners, purple candles, a floor mosaic of a coiled dragon"],
	["emerald-enclave-grove", "Emerald Enclave Grove", "V", "ancient trees seen from above, a clear spring-fed pond, a ring of mossy standing stones, ferns and wildflowers, a winding stream", "A living hedge and low mossy wall run along all four edges of the image, with one wooden gate in the middle of the bottom edge; inside it is open to the sky."],
	["harper-hideout", "Harper Hideout", "R", "a trapdoor to a tunnel in the floor, two bunks, a table with maps and coded letters, a wardrobe of disguises, a harp, a hidden weapons cache, lantern light"],
	["lords-alliance-noble-residence", "Lords' Alliance Noble Residence", "V", "a four-poster bed, fine carpets, a marble fireplace, a dining table set with silver, sofas, a writing desk, potted palms, gilded details"],
	["order-of-the-gauntlet-tournament-field", "Order of the Gauntlet Tournament Field", "V", "a jousting lane with a central tilt rail on sand and grass, striped pavilion tents, spectator stands along one side, heraldic banners, a weapons rack", OUTDOOR],
	["red-wizard-necropolis", "Red Wizard Necropolis", "R", "rows of stone sarcophagi, burial niches in the walls, a ritual circle glowing red, braziers of green flame, skulls, red banners"],
	["zhentarim-travel-station", "Zhentarim Travel Station", "V", "four large animal stalls with straw, two parked covered wagons, stacked travel supplies and crates, a farrier's corner, water troughs, a waybill desk"],
	// Eberron
	["artificers-forge", "Artificer's Forge", "R", "a magical forge burning with blue flame, benches covered in half-built wands and gadgets, glowing crystal shards in racks, brass tools, schematics"],
	["construct-forge", "Construct Forge", "V", "a great cradle holding a half-assembled metal golem, channels of molten metal in the floor, gantry cranes, racks of mechanical limbs, glowing rune plates"],
	["dragonmark-outpost", "Dragonmark Outpost", "R", "a reception counter, a large heraldic sigil mosaic on the floor, desks with ledgers, a banner, brass message tubes, a strongbox, waiting benches"],
	["inquisitives-agency", "Inquisitive's Agency", "R", "a big desk with case files and a magnifying glass, an evidence board with pinned notes and string, filing cabinets, a secretary's desk, a coat rack, a worn rug"],
	["kundarak-vault", "Kundarak Vault", "C", "a massive round vault door, walls lined with safe-deposit drawers, coin chests and stacked gold bars, glowing ward runes"],
	["lyrandar-helm", "Lyrandar Helm", "C", "a ship's wheel on a raised dais inside a ring of swirling blue wind energy, brass instruments, navigation charts"],
	["manifest-zone", "Manifest Zone", "V", "a swirling many-coloured rift of planar energy in the centre of the floor, crystal growths, floating motes of light, strange otherworldly plants along the edges"],
	["museum", "Museum", "RV", "display plinths with relics under glass, a great fossil skeleton centrepiece, statues, framed artefacts, velvet rope barriers, a polished marble floor"],
	["navigators-helm", "Navigator's Helm", "C", "a wooden ship's wheel, a brass compass binnacle, a chart table with maps and dividers, a spyglass, lanterns, coils of rope"],
	["orien-helm", "Orien Helm", "C", "a conductor's control console with crackling lightning stones, brass levers, a glowing blue stone ring set in the floor, pressure gauges"],
	// Ravenloft
	["ancient-altar", "Ancient Altar", "C", "a stained ancient stone altar, offering bowls, dripping black candles, eldritch carvings on the floor, creeping mist"],
	["cabinet-of-curiosities", "Cabinet of Curiosities", "C", "glass cabinets of strange specimens in jars, stuffed oddities, antique curios on shelves, a velvet armchair, a patterned rug"],
	["infirmary", "Infirmary", "RV", "rows of clean cot beds with white sheets, folding privacy screens, a medicine cabinet, a surgeon's table with instruments, wash basins, racks of drying herbs"],
	["lightning-generator", "Lightning Generator", "R", "towering copper coils crackling with electric arcs, a central capacitor sphere, huge switches and levers, cables across the floor, glass insulators"],
	["liminal-space", "Liminal Space", "V", "an impossible shadowy room: an open closet door leading into endless darkness, doors hanging in the air, staircases going nowhere, pale eerie mist", "The floor fades into black shadow at all four edges of the image."],
	["rookery", "Rookery", "C", "wooden perches and nesting boxes with several ravens seen from above, scattered black feathers, message scroll cubbies, a feed bin"],
	["seance-parlor", "Séance Parlor", "C", "a round table draped in dark cloth with a crystal ball and spirit board, six chairs, candles, heavy purple curtains, ghostly wisps of mist"],
	["spirit-vault", "Spirit Vault", "R", "eerie old portraits on the walls, cursed relics chained on pedestals, salt circles and glowing warding glyphs on the floor, iron bars"],
	// Arcana Unleashed
	["circus-tent", "Circus Tent", "V", "a central sawdust ring, tiered spectator benches around it, trapeze rigging and ropes, juggling props, a ringmaster's podium", "Striped red-and-gold tent canvas runs along all four edges of the image, with one tent flap opening in the middle of the bottom edge."],
	["entertainment-salon", "Entertainment Salon", "R", "reclining velvet couches, a polished bar with bottles, a grand piano, low tables, potted ferns, plush carpet, golden lamplight"],
	["geothermal-vent", "Geothermal Vent", "R", "a glowing volcanic fissure in a rocky floor venting steam, copper pipes and brass valves leading away, a steam turbine, pressure gauges, warm orange glow"],
	["heist-planning-chamber", "Heist Planning Chamber", "RV", "a big table with a miniature model of a building and floor plans, a wall of blueprints and pinned notes, lockpicking practice boards, safes, a rack of disguises"],
	["lighthouse", "Lighthouse", "R", "a round lantern room with a great brass-and-crystal lamp lens in the centre, a ring walkway with a railing, a spiral stair hatch", "A round tower wall fits inside the square, with rocks and breaking waves in the four corners and one door at the bottom."],
	["morgue", "Morgue", "CR", "cold stone slabs with sheet-covered shapes, a wall of body drawers, an embalming table with instruments, a drain in the tiled floor, jars, cold blue light"],
	["planar-gateway", "Planar Gateway", "R", "a great inscribed stone archway in the centre holding a swirling portal of shimmering light, a rune circle on the floor, crystal focusing pylons, steps up to the arch"],
	["soup-kitchen", "Soup Kitchen", "R", "huge steaming cauldrons on stoves, a serving counter with stacked bowls, long tables with benches, sacks of vegetables, bread baskets"],
	["transmutation-vat", "Transmutation Vat", "CR", "a big copper vat of bubbling iridescent liquid, pipes and valves, a step-up platform, glowing runes on the vat, shelves of ingredients"],
	// The six basic rooms, each in all three sizes
	["bedroom", "Bedroom", "CRV", "a bed with a quilt, a wardrobe, a nightstand with a candle, a rug, a clothes chest"],
	["dining-room", "Dining Room", "CRV", "a dining table set with plates and candles, chairs, a sideboard, a fireplace"],
	["parlor", "Parlor", "CRV", "sofas and armchairs around a low table, a fireplace, a bookshelf, a rug, a small game table"],
	["courtyard", "Courtyard", "CRV", "flagstone paving, a stone well or fountain, potted trees, benches, climbing ivy", OUTDOOR],
	["kitchen", "Kitchen", "CRV", "a cooking hearth and iron stove, a preparation table with vegetables, hanging pots and pans, pantry shelves, barrels, a water pump"],
	["storage", "Storage", "CRV", "crates, barrels, sacks, shelves of supplies, a ladder, a few cobwebs"],
];

const SIZE = {
	C: { id: "cramped", word: "tiny, cramped", note: "The room is only ten feet across: just the few most important of these things fit, packed in tight and drawn large." },
	R: { id: "roomy", word: "medium-sized", note: "The room is twenty feet across and comfortably furnished." },
	V: { id: "vast", word: "grand, spacious", note: "The room is a great hall thirty feet across: many of these furnishings, drawn smaller, with open floor between them." },
};

export function prompts() {
	const out = [];
	ROOMS.forEach(([key, name, sizes, look, bounds], i) => {
		for (const s of sizes) {
			const code = `${String(i + 1).padStart(3, "0")}${s}`;
			out.push({
				code,
				key,
				size: SIZE[s].id,
				file: `${key}-${SIZE[s].id}.webp`,
				prompt:
					`Tile ${code}. Top-down view from directly overhead, flat and orthographic with no perspective: one square room of a fantasy stronghold, ` +
					`painted like a detailed hand-painted RPG battle-map tile. It is a ${SIZE[s].word} ${name}: ${look}. ${SIZE[s].note} ${bounds ?? INDOOR} ` +
					`Warm lantern light, rich colour, crisp readable shapes, western frontier high-fantasy style with small brass steampunk touches. ` +
					`The room fills the whole square image edge to edge. No people, no text, no letters, no numbers, no labels, no grid lines, no outside scenery, no border.`,
			});
		}
	});
	return out;
}

const args = process.argv.slice(2);
if (args[0] === "--import") {
	const from = args[1];
	if (!from || !existsSync(from)) throw new Error("Give the folder the pictures were downloaded to.");
	const { default: sharp } = await import("sharp");
	const want = new Map(prompts().map((p) => [p.code, p]));
	const outDir = join(root, "public", "bastion");
	mkdirSync(outDir, { recursive: true });
	let made = 0;
	// Newest last, so a second try at a room replaces the first.
	for (const f of readdirSync(from).sort()) {
		const m = /Tile[ _](\d{3}[CRV])/.exec(f);
		const p = m && want.get(m[1]);
		if (!p || !/\.(png|jpe?g|webp)$/i.test(f)) continue;
		await sharp(join(from, f)).resize(640, 640, { fit: "cover" }).webp({ quality: 80 }).toFile(join(outDir, p.file));
		made++;
	}
	const have = readdirSync(outDir)
		.filter((f) => f.endsWith(".webp"))
		.map((f) => f.replace(/\.webp$/, ""))
		.sort();
	writeFileSync(join(root, "src", "content", "bastion-art.json"), `${JSON.stringify(have, null, "\t")}\n`);
	const missing = [...want.values()].filter((p) => !have.includes(p.file.replace(/\.webp$/, ""))).map((p) => p.code);
	console.log(`${made} pictures converted; ${have.length} of ${want.size} rooms have art.${missing.length ? ` Missing: ${missing.join(" ")}` : ""}`);
} else {
	const list = prompts();
	const out = join(root, "scripts", "sources", "bastion-art-prompts.json");
	writeFileSync(out, `${JSON.stringify(list, null, "\t")}\n`);
	if (!existsSync(join(root, "src", "content", "bastion-art.json"))) writeFileSync(join(root, "src", "content", "bastion-art.json"), "[]\n");
	console.log(`${list.length} pictures listed in ${out}`);
	void readFileSync;
}
