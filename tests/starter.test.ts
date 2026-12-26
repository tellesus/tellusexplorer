// The ready-made Nightbloom region: it arrives whole for the DM, and a player is sent
// only the part the party starts out knowing. Also the height and roads of a hex, which
// follow the same rule as its terrain.

import { beforeAll, describe, expect, it } from "vite-plus/test";
import { STARTERS } from "../src/content/starters.ts";
import { type Client, ok, signIn, tinyPng } from "./helpers.ts";

let dm: Client;
let player: Client;
let base = "";
let mapId = "";
let attach: Array<{ kind: string; id: string; file: string }> = [];
const region = STARTERS.nightbloom!;
const total = region.map.cols * region.map.rows;

beforeAll(async () => {
	dm = await signIn("Region DM");
	player = await signIn("Region player");
	const camp = await ok(dm, "POST", "/api/campaigns", { name: "Region test" });
	base = `/api/campaigns/${camp.id}`;
	await ok(player, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "player" })).code}/accept`, {});
	const made = await ok(dm, "POST", `${base}/starters/nightbloom`);
	mapId = made.mapId;
	attach = made.attach;
});

describe("the Nightbloom region", () => {
	it("gives the DM the whole map: land, heights, roads and places", async () => {
		const map = (await dm.get(`${base}/maps/${mapId}`)).json;
		expect(map.cols).toBe(region.map.cols);
		expect(map.hexes.length).toBe(total);
		const low = map.hexes.filter((h: any) => h.level < 0).length;
		expect(low).toBeGreaterThan(total * 0.3);
		expect(map.hexes.filter((h: any) => h.paths?.includes("r")).length).toBeGreaterThan(region.map.rows);
		expect(map.hexes.some((h: any) => h.terrain === "ruins")).toBe(true);
		expect(map.places.map((p: any) => p.name).sort()).toEqual(["Blue Bend", "The Descalator", "The Landing"]);
		const bend = map.places.find((p: any) => p.name === "Blue Bend");
		expect(map.party).toEqual({ col: bend.col, row: bend.row, placeId: null });
	});

	it("sends a player only what the party knows at the start", async () => {
		const res = await player.get(`${base}/maps/${mapId}`);
		const map = res.json;
		expect(map.cols).toBeUndefined();
		expect(map.hexes.length).toBeGreaterThan(50);
		expect(map.hexes.length).toBeLessThan(total / 10);
		expect(map.hexes.every((h: any) => h.stage > 0)).toBe(true);
		// Nothing from the fissure floor beyond the foot of the Descalator has been seen, so no ruins and no DM notes.
		expect(res.text).not.toContain("ruins");
		expect(res.text).not.toContain("placeholder");
		expect(res.text).not.toContain("dmNotes");
		// The Descalator is only a rumour: its place has no name yet.
		const names = map.places.map((p: any) => p.name);
		expect(names).toContain("Blue Bend");
		expect(names).not.toContain("The Descalator");
		expect(res.text).not.toContain("Descalator");
		expect(map.places.find((p: any) => p.name === "").rumour).toContain("platform");
	});

	it("puts the handouts in the library, already shown to the party", async () => {
		const lore = (await player.get(`${base}/lore`)).json;
		const titles = lore.entries.map((e: any) => e.title);
		expect(titles).toContain("A Brief History of Tellus");
		expect(titles).toContain("Belle’s Apothecary and Potions");
		expect(titles).toContain("Randall");
		expect(lore.entries.length).toBe(region.lore.entries.length);
		const row = lore.entries.find((e: any) => e.title === "Temple Row");
		expect(row.stages[0].body).toContain("[[#");
		expect(row.stages[0].body).not.toContain("[[?]]");
	});

	it("will not be brought in twice, and not by a player", async () => {
		expect((await dm.send("POST", `${base}/starters/nightbloom`)).status).toBe(400);
		expect((await player.send("POST", `${base}/starters/nightbloom`)).status).toBe(403);
		expect((await player.get(`${base}/starters`)).status).toBe(403);
	});
});

describe("the region's pictures and music", () => {
	const sound = (): File => new File([new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0])], "a.mp3", { type: "audio/mpeg" });
	const upload = async (file: File, purpose: string): Promise<{ status: number; json: any }> => {
		const form = new FormData();
		form.set("file", file);
		form.set("purpose", purpose);
		return dm.form(`${base}/files`, form);
	};

	it("lists what to hang where: music on the map, art on places and the library", () => {
		expect(attach.filter((a) => a.kind === "ambience")).toEqual([{ kind: "ambience", id: mapId, file: "ambience.mp3" }]);
		expect(attach.filter((a) => a.kind === "place").map((a) => a.file).sort()).toEqual(["blue-bend.webp", "descalator.webp", "fissure-floor.webp"]);
		expect(attach.some((a) => a.kind === "lore" && a.file === "blue-bend.webp")).toBe(true);
	});

	it("takes sound only as map music, and pictures only as pictures", async () => {
		expect((await upload(sound(), "place-art")).status).toBe(400);
		expect((await upload(tinyPng(), "map-ambience")).status).toBe(400);
	});

	it("plays the map's music to anyone who can open the map", async () => {
		const up = await upload(sound(), "map-ambience");
		expect(up.status).toBe(200);
		expect((await player.raw(`${base}/files/${up.json.id}`)).status).toBe(404);
		await ok(dm, "POST", `${base}/starters/nightbloom/attach`, { kind: "ambience", id: mapId, fileId: up.json.id });
		expect((await player.get(`${base}/maps/${mapId}`)).json.ambienceFileId).toBe(up.json.id);
		const heard = await player.raw(`${base}/files/${up.json.id}`);
		expect(heard.status).toBe(200);
		expect(heard.headers.get("Content-Type")).toBe("audio/mpeg");
		await heard.arrayBuffer();
		await ok(dm, "PATCH", `${base}/maps/${mapId}`, { ambience: null });
		expect((await player.get(`${base}/maps/${mapId}`)).json.ambienceFileId).toBeUndefined();
	});

	it("shows a place's picture only once the place is found", async () => {
		const up = await upload(tinyPng(), "place-art");
		const lift = attach.find((a) => a.file === "descalator.webp")!;
		await ok(dm, "POST", `${base}/starters/nightbloom/attach`, { kind: "place", id: lift.id, fileId: up.json.id });
		const seen = (await player.get(`${base}/maps/${mapId}`)).json.places.find((p: any) => p.id === lift.id);
		expect(seen.artFileId).toBeUndefined();
		expect((await player.raw(`${base}/files/${up.json.id}`)).status).toBe(404);
	});

	it("will not hang a picture where music goes, nor let a player hang anything", async () => {
		const up = await upload(tinyPng(), "place-art");
		expect((await dm.send("POST", `${base}/starters/nightbloom/attach`, { kind: "ambience", id: mapId, fileId: up.json.id })).status).toBe(400);
		expect((await player.send("POST", `${base}/starters/nightbloom/attach`, { kind: "place", id: attach[1]!.id, fileId: up.json.id })).status).toBe(403);
	});
});

describe("height and roads", () => {
	it("are told to a player from Sighted on, like terrain", async () => {
		const id = (await ok(dm, "POST", `${base}/maps`, { name: "Heights", kind: "hex", cols: 3, rows: 1 })).id;
		await ok(dm, "PUT", `${base}/maps/${id}/hexes`, { hexes: [0, 1, 2].map((col) => ({ col, row: 0, terrain: "forest", level: -1, paths: "rw" })) });
		await ok(dm, "POST", `${base}/maps/${id}/reveal`, { cells: [{ col: 1, row: 0 }], stage: 1 });
		await ok(dm, "POST", `${base}/maps/${id}/reveal`, { cells: [{ col: 2, row: 0 }], stage: 2 });
		const hexes = (await player.get(`${base}/maps/${id}`)).json.hexes;
		expect(hexes.find((h: any) => h.col === 0)).toBeUndefined();
		expect(hexes.find((h: any) => h.col === 1)).toEqual({ col: 1, row: 0, stage: 1 });
		expect(hexes.find((h: any) => h.col === 2)).toEqual({ col: 2, row: 0, stage: 2, terrain: "forest", level: -1, paths: "rw" });
		// Painting terrain later leaves the height and the road alone.
		await ok(dm, "PUT", `${base}/maps/${id}/hexes`, { hexes: [{ col: 2, row: 0, terrain: "ruins" }] });
		const again = (await dm.get(`${base}/maps/${id}`)).json.hexes.find((h: any) => h.col === 2);
		expect(again).toMatchObject({ terrain: "ruins", level: -1, paths: "rw" });
		expect((await dm.send("PUT", `${base}/maps/${id}/hexes`, { hexes: [{ col: 0, row: 0, paths: "xyz" }] })).status).toBe(400);
		expect((await dm.send("PUT", `${base}/maps/${id}/hexes`, { hexes: [{ col: 0, row: 0, level: 9 }] })).status).toBe(400);
	});
});
