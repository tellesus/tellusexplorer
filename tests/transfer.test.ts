// A campaign out to a file and back: a blank copy for a new group, a full backup, the
// pictures that follow, and deleting a campaign. Above all: nothing in a file can reach
// a campaign that already exists.

import { beforeAll, describe, expect, it } from "vite-plus/test";
import { type Activity, blankActivity } from "../src/modules/downtime/rules.ts";
import { EXPORT_FORMAT } from "../src/shared/transfer.ts";
import { type Client, ok, signIn, tinyPng } from "./helpers.ts";

let dm: Client;
let ana: Client;
let stranger: Client;
let base = "";
let cid = "";
let file: any;
const made: Record<string, string> = {};

const get = async (who: Client, b: string, path: string): Promise<any> => (await who.get(`${b}${path}`)).json;
const upload = async (who: Client, b: string, purpose: string): Promise<string> => {
	const form = new FormData();
	form.set("file", tinyPng());
	form.set("purpose", purpose);
	return (await who.form(`${b}/files`, form)).json.id;
};
const bringIn = async (who: Client, body: Record<string, unknown>): Promise<{ status: number; json: any }> => who.send("POST", "/api/import", body);

beforeAll(async () => {
	dm = await signIn("Transfer DM");
	ana = await signIn("Transfer Ana");
	stranger = await signIn("Transfer Stranger");
	cid = (await ok(dm, "POST", "/api/campaigns", { name: "The Original", tagline: "As it was" })).id;
	base = `/api/campaigns/${cid}`;
	await ok(ana, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "player" })).code}/accept`, {});
	await ok(dm, "POST", `${base}/sessions/start`, { title: "First night" });

	// A map with a painted hex, a place with a picture, a map inside the place, and the party standing on it.
	made.map = (await ok(dm, "POST", `${base}/maps`, { name: "The Reach", kind: "hex", cols: 4, rows: 4 })).id;
	await ok(dm, "PUT", `${base}/maps/${made.map}/hexes`, { hexes: [{ col: 1, row: 1, terrain: "forest", name: "Greywood", playerText: "Tall pines.", dmNotes: "ZZhexsecretZZ" }] });
	made.art = await upload(dm, base, "place-art");
	made.place = (await ok(dm, "POST", `${base}/maps/${made.map}/places`, { kind: "location", name: "Blue Bend", col: 1, row: 1, summary: "A river town.", dmNotes: "ZZplacesecretZZ", artFileId: made.art })).id;
	await ok(dm, "POST", `${base}/places/${made.place}/stage`, { stage: 2 });
	await ok(dm, "POST", `${base}/maps/${made.map}/party`, { at: { col: 1, row: 1 }, reveal: true });

	// Lore, part of it told.
	made.lore = (await ok(dm, "POST", `${base}/lore`, { title: "The Empire", stages: [{ label: "", body: "Its sign is a hand, fingers down." }, { label: "The truth", body: "ZZloresecretZZ" }] })).id;
	const stage = (await get(dm, base, "/lore")).entries.find((e: any) => e.id === made.lore).stages[0].id;
	await ok(dm, "POST", `${base}/lore/${made.lore}/reveal`, { stageId: stage, audience: "party" });

	// A faction, someone in it, a clock, an item, and work that touches all four.
	made.faction = (await ok(dm, "POST", `${base}/factions`, { name: "The Wardens", known: true })).id;
	made.contact = (await ok(dm, "POST", `${base}/contacts`, { name: "Hesta", factionId: made.faction })).id;
	made.clock = (await ok(dm, "POST", `${base}/clocks`, { name: "The thaw", size: 4, visible: true })).id;
	made.item = (await ok(dm, "POST", `${base}/items`, { name: "Ration", kind: "Consumable" })).id;
	const def: Activity = {
		...blankActivity(),
		roll: { type: "none" },
		gate: { factionId: made.faction, rank: 0 },
		outcomes: [{ id: "o", band: null, weight: 1, label: "", text: "Done.", effects: [{ type: "item", itemId: made.item, qty: "2" }, { type: "rep", factionId: made.faction, amount: "1" }, { type: "contact", contactId: made.contact }, { type: "clock", clockId: made.clock, amount: "1" }] }],
	};
	made.activity = (await ok(dm, "POST", `${base}/activities`, { name: "Patrol", def })).id;

	// What happened in play: a character who did the work, a journal note, a lead someone wants.
	made.char = (await ok(ana, "POST", `${base}/characters`, { name: "Fahar" })).id;
	await ok(dm, "POST", `${base}/characters/award`, { days: 5 });
	await ok(dm, "POST", `${base}/factions/${made.faction}/standing`, { characterId: made.char, rep: 1 });
	await ok(ana, "POST", `${base}/downtime/do`, { characterId: made.char, activityId: made.activity });
	await ok(ana, "POST", `${base}/journal`, { body: "We reached Blue Bend.", shared: true });
	made.lead = (await ok(ana, "POST", `${base}/leads`, { title: "Ask about the hand" })).id;
	await ok(ana, "POST", `${base}/board/interest`, { key: `lead:${made.lead}`, on: true });
	await ok(dm, "POST", `${base}/calendar/advance`, { days: 3 });

	const res = await dm.get(`${base}/export`);
	expect(res.status).toBe(200);
	file = res.json;
});

describe("the file", () => {
	it("is the DM's alone, and holds every table but no keys", async () => {
		expect((await ana.get(`${base}/export`)).status).toBe(403);
		expect(file.format).toBe(EXPORT_FORMAT);
		for (const t of ["members", "maps", "hexes", "hex_state", "places", "place_state", "lore_entries", "lore_stages", "lore_reveals", "journal", "characters", "items", "inventory", "activities", "factions", "standing", "contacts", "clocks", "leads", "lead_votes", "events", "files", "game_sessions", "downtime_log"])
			expect(file[t].length, t).toBeGreaterThan(0);
		expect(file.invites).toBeUndefined();
		expect(file.campaign.discord_webhook).toBe("");
	});
});

describe("a blank copy for a new group", () => {
	let copy = "";
	let b = "";

	it("makes a new campaign owned by whoever brought the file, with no one else in it", async () => {
		const res = await bringIn(stranger, { mode: "template", name: "A New Table", data: file });
		expect(res.status).toBe(200);
		copy = res.json.id;
		b = `/api/campaigns/${copy}`;
		expect(copy).not.toBe(cid);
		const camp = await get(stranger, b, "");
		expect(camp).toMatchObject({ name: "A New Table", tagline: "As it was", role: "owner", currentSession: null, sessions: [] });
		expect(camp.members.map((m: any) => m.name)).toEqual(["Transfer Stranger"]);
		expect((await dm.get(b)).status).toBe(404);
		expect((await ana.get(b)).status).toBe(404);
	});

	it("keeps what the DM wrote, under new ids, with its secrets", async () => {
		const maps = (await get(stranger, b, "/maps")).maps;
		expect(maps.map((m: any) => m.name)).toEqual(["The Reach"]);
		expect(maps[0].id).not.toBe(made.map);
		const map = await get(stranger, b, `/maps/${maps[0].id}`);
		expect(map.hexes.find((h: any) => h.col === 1 && h.row === 1)).toMatchObject({ terrain: "forest", name: "Greywood", dmNotes: "ZZhexsecretZZ" });
		expect(map.places).toHaveLength(1);
		expect(map.places[0]).toMatchObject({ name: "Blue Bend", dmNotes: "ZZplacesecretZZ" });
		expect(map.places[0].id).not.toBe(made.place);
		const lore = (await get(stranger, b, "/lore")).entries;
		expect(lore.map((e: any) => e.title)).toEqual(["The Empire"]);
		expect(lore[0].stages.map((s: any) => s.body)).toEqual(["Its sign is a hand, fingers down.", "ZZloresecretZZ"]);
	});

	it("re-points everything that named something else in the campaign", async () => {
		const factions = (await get(stranger, b, "/factions")).factions;
		const clocks = (await get(stranger, b, "/clocks")).clocks;
		const down = await get(stranger, b, "/downtime");
		const catalog = (await get(stranger, b, "/party")).catalog;
		const patrol = down.activities.find((a: any) => a.name === "Patrol");
		const effects = patrol.def.outcomes[0].effects;
		expect(patrol.def.gate.factionId).toBe(factions[0].id);
		expect(effects.find((e: any) => e.type === "rep").factionId).toBe(factions[0].id);
		expect(effects.find((e: any) => e.type === "contact").contactId).toBe(factions[0].contacts[0].id);
		expect(effects.find((e: any) => e.type === "clock").clockId).toBe(clocks[0].id);
		expect(effects.find((e: any) => e.type === "item").itemId).toBe(catalog.find((i: any) => i.name === "Ration").id);
		for (const old of Object.values(made)) expect(JSON.stringify([factions, clocks, down])).not.toContain(old);
		expect(catalog.map((i: any) => i.name)).toEqual(["Ration"]);
	});

	it("forgets everything that happened in play", async () => {
		expect((await get(stranger, b, "/party")).characters).toEqual([]);
		expect((await get(stranger, b, "/journal")).entries).toEqual([]);
		expect((await get(stranger, b, "/board")).leads.filter((l: any) => l.source === "lead")).toEqual([]);
		const factions = (await get(stranger, b, "/factions")).factions;
		expect(factions[0]).toMatchObject({ known: false, standing: [] });
		expect(factions[0].contacts[0].known).toBe(false);
		expect((await get(stranger, b, "/clocks")).clocks[0]).toMatchObject({ name: "The thaw", filled: 0, visible: false });
		expect((await get(stranger, b, "/party")).day ?? 0).toBe(0);
		// As a player would see it: nothing explored, nothing found, nothing told.
		const maps = (await get(stranger, b, "/maps")).maps;
		const seen = await stranger.get(`${b}/maps/${maps[0].id}`, { "X-View-As": "party" });
		expect(seen.json.places).toEqual([]);
		expect(seen.json.party).toBeFalsy();
		expect(seen.text).not.toContain("Greywood");
		expect((await stranger.get(`${b}/lore`, { "X-View-As": "party" })).json.entries).toEqual([]);
		expect((await get(stranger, b, "/events")).events.map((e: any) => e.summary)).toEqual(["A New Table begins."]);
	});

	it("leaves pictures behind unless they are sent along", async () => {
		const maps = (await get(stranger, b, "/maps")).maps;
		expect((await get(stranger, b, `/maps/${maps[0].id}`)).places[0].artFileId ?? null).toBeNull();
	});

	it("leaves the original exactly as it was", async () => {
		expect((await get(dm, base, "/party")).characters.map((ch: any) => ch.name)).toEqual(["Fahar"]);
		expect((await get(dm, base, `/maps/${made.map}`)).places.map((p: any) => p.id)).toEqual([made.place]);
		expect((await get(dm, base, "")).members).toHaveLength(2);
	});
});

describe("a backup, brought back", () => {
	let back = "";
	let b = "";

	it("restores everything, and seats again the people who already share a table with you", async () => {
		const res = await bringIn(dm, { mode: "backup", data: file });
		expect(res.status).toBe(200);
		back = res.json.id;
		b = `/api/campaigns/${back}`;
		const camp = await get(dm, b, "");
		expect(camp).toMatchObject({ name: "The Original", role: "owner" });
		expect(camp.members.map((m: any) => [m.name, m.role])).toEqual([["Transfer DM", "owner"], ["Transfer Ana", "player"]]);
		expect(camp.currentSession).toMatchObject({ number: 1, title: "First night" });
		expect((await get(ana, b, "")).role).toBe("player");
	});

	it("gives everyone back what was theirs", async () => {
		const sheet = (await get(ana, b, "/party")).characters[0];
		expect(sheet).toMatchObject({ name: "Fahar", mine: true });
		expect(sheet.id).not.toBe(made.char);
		expect(sheet.full.items.map((i: any) => [i.name, i.qty])).toEqual([["Ration", 2]]);
		const factions = (await get(ana, b, "/factions")).factions;
		expect(factions[0].standing[0]).toMatchObject({ characterName: "Fahar", rep: 2 });
		expect(factions[0].contacts.map((p: any) => p.name)).toEqual(["Hesta"]);
		expect((await get(ana, b, "/clocks")).clocks[0].filled).toBe(1);
		const lead = (await get(ana, b, "/board")).leads.find((l: any) => l.title === "Ask about the hand");
		expect(lead).toMatchObject({ mine: true, iAmIn: true, interested: ["Transfer Ana"] });
		expect((await get(ana, b, "/journal")).entries.map((j: any) => j.body)).toEqual(["We reached Blue Bend."]);
		// What the party had found is still found, and what it had not is still hidden.
		const maps = (await get(ana, b, "/maps")).maps;
		const map = await ana.get(`${b}/maps/${maps[0].id}`);
		expect(map.json.places.map((p: any) => p.name)).toEqual(["Blue Bend"]);
		expect(map.text).not.toContain("ZZ");
		const lore = await ana.get(`${b}/lore`);
		expect(lore.json.entries[0].stages.map((s: any) => s.body)).toEqual(["Its sign is a hand, fingers down."]);
		expect(lore.text).not.toContain("ZZ");
		expect((await get(dm, b, "/events")).events.some((e: any) => e.summary.startsWith("3 days pass"))).toBe(true);
	});

	it("does not seat people the importer shares no table with, and turns strangers to this site into the importer", async () => {
		const res = await bringIn(stranger, { mode: "backup", name: "Somebody else's copy", data: file });
		const b2 = `/api/campaigns/${res.json.id}`;
		expect((await get(stranger, b2, "")).members.map((m: any) => m.name)).toEqual(["Transfer Stranger"]);
		expect((await ana.get(b2)).status).toBe(404);
		expect((await get(stranger, b2, "/party")).characters.map((ch: any) => ch.name)).toEqual(["Fahar"]);

		// The same file as another site would see it: none of its people exist here.
		const text = JSON.stringify(file).replaceAll(dm.userId, "zzzzzzzzzzzzz1").replaceAll(ana.userId, "zzzzzzzzzzzzz2");
		const far = await bringIn(stranger, { mode: "backup", name: "From far away", data: JSON.parse(text) });
		expect(far.status).toBe(200);
		const b3 = `/api/campaigns/${far.json.id}`;
		expect((await get(stranger, b3, "/party")).characters[0]).toMatchObject({ name: "Fahar", mine: true });
		expect((await get(stranger, b3, "/journal")).entries[0]).toMatchObject({ mine: true });
	});
});

describe("a file that has been tampered with", () => {
	it("is refused when it is not ours, or its ids are not ids", async () => {
		expect((await bringIn(stranger, { mode: "backup", data: { ...file, format: "something-else/9" } })).status).toBe(400);
		expect((await bringIn(stranger, { mode: "backup", data: { format: EXPORT_FORMAT } })).status).toBe(400);
		expect((await bringIn(stranger, { mode: "backup", data: { ...file, maps: [{ ...file.maps[0], id: "'; DROP TABLE maps; --" }] } })).status).toBe(400);
		expect((await bringIn(stranger, { mode: "backup", data: { ...file, maps: [file.maps[0], file.maps[0]] } })).status).toBe(400);
		expect((await bringIn(stranger, { mode: "backup", data: { ...file, places: [{ ...file.places[0], name: { nested: true } }] } })).status).toBe(400);
		expect((await stranger.raw("/api/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status).toBe(403);
	});

	it("cannot plant anything in a campaign that already exists", async () => {
		const before = JSON.stringify([await get(dm, base, `/maps/${made.map}`), await get(dm, base, "/lore"), await get(dm, base, "/party"), await get(dm, base, "")]);
		const evil = {
			...file,
			// Rows that claim to belong to the original campaign, or hang off its map, its lore and its character.
			maps: [],
			places: [{ ...file.places[0], id: "aaaaaaaaaaaaaa", campaign_id: cid, map_id: made.map, name: "Planted" }],
			hexes: [{ ...file.hexes[0], map_id: made.map, name: "Planted" }],
			hex_state: [{ map_id: made.map, col: 3, row: 3, stage: 4 }],
			lore_entries: [],
			lore_stages: [{ ...file.lore_stages[0], id: "bbbbbbbbbbbbbb", body: "Planted" }],
			lore_reveals: [{ ...file.lore_reveals[0] }],
			members: [{ campaign_id: cid, user_id: stranger.userId, role: "owner", display_name: "Planted", joined_at: 1 }],
			items: [{ ...file.items[0], id: "cccccccccccccc", campaign_id: cid, name: "Planted" }],
			inventory: [{ campaign_id: cid, holder: made.char, item_id: made.item, qty: 99 }],
			standing: [{ faction_id: made.faction, character_id: made.char, rep: 99 }],
			unknown_table: [{ id: "x" }],
			users: [{ id: "dddddddddddddd", discord_id: "1", name: "Planted", created_at: 1 }],
		};
		const res = await bringIn(stranger, { mode: "backup", name: "Evil", data: evil });
		expect(res.status).toBe(200);
		expect((await stranger.get(base)).status).toBe(404);
		const after = JSON.stringify([await get(dm, base, `/maps/${made.map}`), await get(dm, base, "/lore"), await get(dm, base, "/party"), await get(dm, base, "")]);
		expect(after).toBe(before);
		expect(after).not.toContain("Planted");
		// The one row that was honestly the file's own arrived, in the new campaign.
		const b2 = `/api/campaigns/${res.json.id}`;
		expect((await get(stranger, b2, "/party")).catalog.map((i: any) => i.name)).toEqual(["Planted"]);
		expect((await get(stranger, b2, "/maps")).maps).toEqual([]);
	});
});

describe("pictures", () => {
	let b = "";
	let ids: Record<string, string> = {};
	const png = async (): Promise<ArrayBuffer> => tinyPng().arrayBuffer();
	const put = (who: Client, path: string, type: string, body: ArrayBuffer): Promise<Response> => who.raw(path, { method: "PUT", headers: { "X-TX": "1", "Content-Type": type }, body });

	it("follow an import one at a time, each into the row that was waiting for it", async () => {
		const second = await upload(dm, base, "lore-art");
		await ok(dm, "PATCH", `${base}/lore/${made.lore}`, { title: "The Empire", artFileId: second, stages: (await get(dm, base, "/lore")).entries[0].stages.map((s: any) => ({ id: s.id, label: s.label, body: s.rawBody ?? s.body })) });
		const withArt = (await dm.get(`${base}/export`)).json;
		const res = await bringIn(dm, { mode: "backup", name: "With pictures", pictures: true, data: withArt });
		expect(res.status).toBe(200);
		b = `/api/campaigns/${res.json.id}`;
		ids = res.json.files;
		expect(Object.keys(ids).sort()).toEqual([made.art, second].sort());
		expect(Object.keys(res.json.maps)).toEqual([made.map]);
		const newArt = ids[made.art]!;
		// Nothing is there until it is sent.
		expect((await dm.raw(`${b}/files/${newArt}`)).status).toBe(404);
		expect((await put(ana, `${b}/files/${newArt}`, "image/png", await png())).status).toBe(403);
		expect((await put(dm, `${b}/files/${newArt}`, "image/jpeg", await png())).status).toBe(400);
		expect((await put(dm, `${b}/files/${made.art}`, "image/png", await png())).status).toBe(404);
		expect((await put(dm, `${b}/files/${newArt}`, "image/png", await png())).status).toBe(200);
		expect((await put(dm, `${b}/files/${newArt}`, "image/png", await png())).status).toBe(400);
		const got = await dm.raw(`${b}/files/${newArt}`);
		expect(got.status).toBe(200);
		expect((await got.arrayBuffer()).byteLength).toBe((await png()).byteLength);
	});

	it("are forgotten where the body never arrived, so nothing points at a missing picture", async () => {
		expect((await ana.send("POST", `${b}/files/tidy`, {})).status).toBe(403);
		expect(await ok(dm, "POST", `${b}/files/tidy`, {})).toEqual({ kept: 1, missing: 1 });
		const maps = (await get(dm, b, "/maps")).maps;
		expect((await get(dm, b, `/maps/${maps[0].id}`)).places[0].artFileId).toBe(ids[made.art]);
		expect((await get(dm, b, "/lore")).entries[0].artFileId ?? null).toBeNull();
		expect(await ok(dm, "POST", `${b}/files/tidy`, {})).toEqual({ kept: 1, missing: 0 });
	});

	it("go when the campaign is deleted, which only its owner can do, by name", async () => {
		const art = ids[made.art]!;
		expect((await ana.send("DELETE", b, { name: "With pictures" })).status).toBe(403);
		expect((await dm.send("DELETE", b, { name: "wrong" })).status).toBe(400);
		expect((await dm.send("DELETE", b, { name: "With pictures" })).status).toBe(200);
		expect((await dm.get(b)).status).toBe(404);
		expect((await get(dm, "", "/api/campaigns")).campaigns.some((c2: any) => c2.name === "With pictures")).toBe(false);
		expect((await dm.raw(`${b}/files/${art}`)).status).toBe(404);
		// The original, and its picture, are untouched.
		expect((await dm.raw(`${base}/files/${made.art}`)).status).toBe(200);
		expect((await get(dm, base, "/party")).characters).toHaveLength(1);
	});
});
