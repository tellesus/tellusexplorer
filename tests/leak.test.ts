// The leak test. It builds a campaign in which every piece of text is a unique marker,
// each with a list of who may see it, then reads everything each person can ask the
// server for. A marker in the wrong hands fails the test, and so does a marker missing
// from the right ones. The requests go through the real Worker and a real database.

import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { blankActivity } from "../src/modules/downtime/rules.ts";
import { type Client, ok, signIn, tinyPng } from "./helpers.ts";

type Who = { ana?: boolean; bo?: boolean; dm?: boolean };
const marks = new Map<string, Required<Who>>();
let counter = 0;
/** A marker: text nobody would write by accident. By default the DM sees it and the players do not. */
function mark(label: string, who: Who = {}): string {
	const tag = `ZZ${label}${++counter}ZZ`;
	marks.set(tag, { ana: !!who.ana, bo: !!who.bo, dm: who.dm ?? true });
	return tag;
}
const BOTH = { ana: true, bo: true };

let dm: Client;
let ana: Client;
let bo: Client;
let base = "";
let world = "";
let town = "";
let vault = "";
let rumouredKid = "";
const lore: Record<string, { id: string; stages: string[] }> = {};
const files: Record<string, string> = {};

async function upload(purpose: string): Promise<string> {
	const form = new FormData();
	form.set("file", tinyPng());
	form.set("purpose", purpose);
	const r = await dm.form(`${base}/files`, form);
	expect(r.status).toBe(200);
	return r.json.id;
}

async function addLore(key: string, body: Record<string, unknown>): Promise<void> {
	const { id } = await ok(dm, "POST", `${base}/lore`, body);
	const all = (await dm.get(`${base}/lore`)).json.entries as Array<{ id: string; stages: Array<{ id: string }> }>;
	lore[key] = { id, stages: all.find((e) => e.id === id)!.stages.map((s) => s.id) };
}

beforeAll(async () => {
	dm = await signIn("Dee Em");
	ana = await signIn("Ana");
	bo = await signIn("Bo");
	const camp = await ok(dm, "POST", "/api/campaigns", { name: "Leak test" });
	base = `/api/campaigns/${camp.id}`;
	const invite = await ok(dm, "POST", `${base}/invites`, { role: "player" });
	await ok(ana, "POST", `/api/invites/${invite.code}/accept`, {});
	await ok(bo, "POST", `/api/invites/${invite.code}/accept`, {});
	await ok(dm, "POST", `${base}/sessions/start`, { title: "The first night" });

	// Two library entries that text all over the campaign links to: nobody but the DM knows B, and only Ana knows C.
	const titleB = mark("loreBtitle");
	const titleC = mark("loreCtitle", { ana: true });
	const links = ` see [[${titleB}]] and [[${titleC}]]`;

	// ----- the world map: row 0 holds one hex at each stage of discovery -----
	world = (await ok(dm, "POST", `${base}/maps`, { name: mark("worldname", BOTH), kind: "hex", cols: 6, rows: 5 })).id;
	const hexes = [];
	for (let stage = 0; stage <= 4; stage++) {
		hexes.push({
			col: stage,
			row: 0,
			terrain: mark(`ter${stage}`, stage >= 2 ? BOTH : {}),
			name: mark(`hexname${stage}`, stage >= 1 ? BOTH : {}),
			text: mark(`hextext${stage}`, stage >= 3 ? BOTH : {}) + links,
			dmNotes: mark(`hexdm${stage}`),
		});
	}
	// Written but never revealed at all.
	hexes.push({ col: 5, row: 4, terrain: mark("terdark"), name: mark("hexnamedark"), text: mark("hextextdark"), dmNotes: mark("hexdmdark") });
	// Hexes that places will drag into view (see below).
	hexes.push({ col: 0, row: 1, terrain: mark("terrum"), name: mark("hexnamerum", BOTH), text: mark("hextextrum"), dmNotes: mark("hexdmrum") });
	hexes.push({ col: 1, row: 1, terrain: mark("terfound", BOTH), name: mark("hexnamefound", BOTH), text: mark("hextextfound", BOTH), dmNotes: mark("hexdmfound") });
	await ok(dm, "PUT", `${base}/maps/${world}/hexes`, { hexes });
	for (let stage = 1; stage <= 4; stage++) await ok(dm, "POST", `${base}/maps/${world}/reveal`, { cells: [{ col: stage, row: 0 }], stage });

	files.hiddenTile = "0/0";
	files.sightedTile = "2/0";
	const { version } = await ok(dm, "POST", `${base}/maps/${world}/tiles/begin`);
	const tiles = new FormData();
	tiles.set("version", String(version));
	tiles.set("t_0_0", tinyPng());
	tiles.set("t_2_0", tinyPng());
	expect((await dm.form(`${base}/maps/${world}/tiles`, tiles)).json.stored).toBe(2);
	files.version = String(version);

	// ----- places -----
	const place = async (stage: number, at: { col: number; row: number }, kind: string, label: string, seen: { name?: boolean; summary?: boolean; rumour?: boolean }, art?: string) => {
		const { id } = await ok(dm, "POST", `${base}/maps/${world}/places`, {
			kind,
			...at,
			name: mark(`${label}name`, seen.name ? BOTH : {}),
			summary: mark(`${label}summary`, seen.summary ? BOTH : {}) + links,
			rumour: mark(`${label}rumour`, seen.rumour ? BOTH : {}) + links,
			dmNotes: mark(`${label}dm`),
			artFileId: art ?? null,
		});
		if (stage > 0) await ok(dm, "POST", `${base}/places/${id}/stage`, { stage });
		return id as string;
	};
	files.hiddenPlaceArt = await upload("place-art");
	files.foundPlaceArt = await upload("place-art");
	await place(0, { col: 3, row: 0 }, "feature", "placehidden", {}, files.hiddenPlaceArt);
	await place(1, { col: 0, row: 1 }, "site", "placerum", { rumour: true });
	await place(2, { col: 1, row: 1 }, "site", "placefound", { name: true, summary: true }, files.foundPlaceArt);
	const townPlace = await place(2, { col: 2, row: 1 }, "location", "townplace", { name: true, summary: true });
	const vaultPlace = await place(0, { col: 3, row: 1 }, "location", "vaultplace", {});
	const rumouredPlace = await place(1, { col: 4, row: 1 }, "location", "rumkidplace", { rumour: true });

	// A found location's own map can be opened; what is hidden on it stays hidden.
	town = (await ok(dm, "POST", `${base}/maps`, { name: mark("townname", BOTH), kind: "pin", parentPlaceId: townPlace })).id;
	files.townImage = await upload("map-image");
	await ok(dm, "PATCH", `${base}/maps/${town}`, { image: { fileId: files.townImage, w: 800, h: 600 } });
	const pin = async (stage: number, label: string, seen: boolean) => {
		const { id } = await ok(dm, "POST", `${base}/maps/${town}/places`, { kind: "feature", x: 0.5, y: 0.5, name: mark(`${label}name`, seen ? BOTH : {}), summary: mark(`${label}summary`, seen ? BOTH : {}), dmNotes: mark(`${label}dm`) });
		if (stage > 0) await ok(dm, "POST", `${base}/places/${id}/stage`, { stage });
	};
	await pin(0, "pinhidden", false);
	await pin(2, "pinfound", true);

	// Maps behind a hidden place and behind a merely rumoured one do not exist for players,
	// even though hexes inside them are marked explored.
	for (const [parent, label] of [
		[vaultPlace, "vault"],
		[rumouredPlace, "rumkid"],
	] as const) {
		const id = (await ok(dm, "POST", `${base}/maps`, { name: mark(`${label}mapname`), kind: "hex", cols: 3, rows: 3, parentPlaceId: parent })).id;
		await ok(dm, "PUT", `${base}/maps/${id}/hexes`, { hexes: [{ col: 0, row: 0, name: mark(`${label}hexname`), text: mark(`${label}hextext`), terrain: mark(`${label}ter`) }] });
		await ok(dm, "POST", `${base}/maps/${id}/reveal`, { cells: [{ col: 0, row: 0 }], stage: 4 });
		if (label === "vault") vault = id;
		else rumouredKid = id;
	}
	// The world map's wide picture belongs to the DM alone.
	files.worldSource = await upload("map-source");
	await ok(dm, "PATCH", `${base}/maps/${world}`, { image: { fileId: files.worldSource, w: 1200, h: 900 } });

	// ----- map notes -----
	await ok(ana, "POST", `${base}/maps/${world}/notes`, { col: 2, row: 0, text: mark("ananoteprivate", { ana: true, dm: false }), shared: false });
	await ok(bo, "POST", `${base}/maps/${world}/notes`, { col: 2, row: 0, text: mark("bonoteshared", BOTH), shared: true });

	// ----- lore -----
	files.loreArtA = await upload("lore-art");
	files.loreArtB = await upload("lore-art");
	await addLore("A", {
		title: mark("loreAtitle", BOTH),
		tags: [mark("tagA", BOTH)],
		dmNotes: mark("loreAdm"),
		artFileId: files.loreArtA,
		stages: [
			{ label: mark("loreAlabel1", BOTH), body: mark("loreAbody1", BOTH) + links },
			{ label: mark("loreAlabel2", { ana: true }), body: mark("loreAbody2", { ana: true }) },
			{ label: mark("loreAlabel3"), body: mark("loreAbody3") },
		],
	});
	await addLore("B", { title: titleB, tags: [mark("tagB")], dmNotes: mark("loreBdm"), artFileId: files.loreArtB, stages: [{ label: "", body: mark("loreBbody") }] });
	await addLore("C", { title: titleC, tags: [mark("tagC", { ana: true })], stages: [{ label: "", body: mark("loreCbody", { ana: true }) }] });
	await ok(dm, "POST", `${base}/lore/${lore.A!.id}/reveal`, { stageId: lore.A!.stages[0], audience: "party" });
	await ok(dm, "POST", `${base}/lore/${lore.A!.id}/reveal`, { stageId: lore.A!.stages[1], audience: ana.userId });
	await ok(dm, "POST", `${base}/lore/${lore.C!.id}/reveal`, { stageId: lore.C!.stages[0], audience: ana.userId });

	// ----- the living world: factions, people, clocks, leads -----
	const knownFaction = (await ok(dm, "POST", `${base}/factions`, { name: mark("factionname", BOTH), summary: mark("factionsummary", BOTH) + links, dmNotes: mark("factiondm"), known: true })).id;
	const hiddenFaction = (await ok(dm, "POST", `${base}/factions`, { name: mark("hiddenfaction"), summary: mark("hiddenfactionsummary"), dmNotes: mark("hiddenfactiondm"), ranks: [{ name: mark("hiddenrank"), at: 1 }] })).id;
	await ok(dm, "POST", `${base}/contacts`, { name: mark("contactname", BOTH), role: mark("contactrole", BOTH), note: mark("contactnote", BOTH), dmNotes: mark("contactdm"), factionId: knownFaction, known: true });
	await ok(dm, "POST", `${base}/contacts`, { name: mark("unmetcontact"), note: mark("unmetnote"), dmNotes: mark("unmetdm"), factionId: knownFaction });
	// Someone the party knows, from a faction it does not: the person is known, where they belong is not.
	await ok(dm, "POST", `${base}/contacts`, { name: mark("loosecontact", BOTH), dmNotes: mark("loosedm"), factionId: hiddenFaction, known: true });
	await ok(dm, "POST", `${base}/clocks`, { name: mark("clockname", BOTH), note: mark("clocknote", BOTH), dmNotes: mark("clockdm"), size: 4, visible: true });
	await ok(dm, "POST", `${base}/clocks`, { name: mark("hiddenclock"), note: mark("hiddenclocknote"), dmNotes: mark("hiddenclockdm"), size: 4, everyDays: 1 });
	// Written by the DM: whoever writes a lead is sent their own words back to edit, links and all.
	await ok(dm, "POST", `${base}/leads`, { title: mark("leadtitle", BOTH), note: mark("leadnote", BOTH) + links });
	// Work for a faction nobody has heard of is not offered, by name or otherwise.
	await ok(dm, "POST", `${base}/activities`, { name: mark("hiddenwork"), def: { ...blankActivity(), summary: mark("hiddenworksummary"), gate: { factionId: hiddenFaction, rank: 0 } } });
	await ok(dm, "POST", `${base}/activities`, { name: mark("openwork", BOTH), def: { ...blankActivity(), summary: mark("openworksummary", BOTH), gate: { factionId: knownFaction, rank: 0 } } });
	// The hidden clock fills as days pass; only the DM hears of it.
	await ok(dm, "POST", `${base}/calendar/advance`, { days: 5 });

	// ----- journal -----
	await ok(ana, "POST", `${base}/journal`, { title: mark("anajournaltitle", { ana: true, dm: false }), body: mark("anajournal", { ana: true, dm: false }), shared: false });
	await ok(bo, "POST", `${base}/journal`, { body: mark("bojournal", BOTH), shared: true });
	await ok(dm, "POST", `${base}/sessions/end`, { recap: mark("recap", BOTH) + links });
});

/** Everything a person can read: every list, and every map whether or not they should be able to open it. */
async function everything(c: Client, headers?: Record<string, string>): Promise<string> {
	const paths = ["", "/events", "/maps", "/lore", "/journal", "/factions", "/clocks", "/board", "/downtime", "/party", "/inbox", "/discord", `/maps/${world}`, `/maps/${town}`, `/maps/${vault}`, `/maps/${rumouredKid}`];
	let out = "";
	for (const p of paths) {
		const r = await c.get(`${base}${p}`, headers);
		if (r.status === 200) out += `\n${r.text}`;
	}
	return out;
}

function check(dump: string, who: "ana" | "bo" | "dm"): void {
	const leaked: string[] = [];
	const missing: string[] = [];
	for (const [tag, allowed] of marks) {
		const there = dump.includes(tag);
		if (there && !allowed[who]) leaked.push(tag);
		if (!there && allowed[who]) missing.push(tag);
	}
	expect({ who, leaked, missing }).toEqual({ who, leaked: [], missing: [] });
}

describe("nothing hidden reaches a player", () => {
	it("sets up a campaign with plenty of secrets", () => {
		expect(marks.size).toBeGreaterThan(80);
	});

	it("shows Bo exactly what the party has found", async () => check(await everything(bo), "bo"));
	it("shows Ana the same, plus her own secrets", async () => check(await everything(ana), "ana"));
	it("shows the DM everything except players' private notes", async () => check(await everything(dm), "dm"));

	it("blanks links to lore a reader has not found", async () => {
		const forBo = (await bo.get(`${base}/lore`)).json.entries;
		expect(forBo).toHaveLength(1);
		expect(forBo[0].stages).toHaveLength(1);
		expect(forBo[0].stages[0].body).toMatch(/see \[\[\?\]\] and \[\[\?\]\]$/);
		const forAna = (await ana.get(`${base}/lore`)).json.entries;
		expect(forAna).toHaveLength(2);
		const a = forAna.find((e: any) => e.id === lore.A!.id);
		expect(a.stages).toHaveLength(2);
		expect(a.stages[0].body).toContain(`[[#${lore.C!.id}|`);
		expect(a.stages[0].body).toContain("[[?]]");
		expect(a.stages[1].secret).toBe(true);
		expect(a.stages[0].secret).toBeUndefined();
	});

	it("blanks the same links in hexes, places and the journal", async () => {
		const read = async (c: Client) => {
			const map = (await c.get(`${base}/maps/${world}`)).json;
			const journal = (await c.get(`${base}/journal`)).json.entries;
			return {
				hex: map.hexes.find((h: any) => h.col === 4 && h.row === 0),
				found: map.places.find((p: any) => p.col === 1 && p.row === 1),
				rumoured: map.places.find((p: any) => p.col === 0 && p.row === 1),
				recap: journal.find((j: any) => j.kind === "recap"),
			};
		};
		const forBo = await read(bo);
		for (const text of [forBo.hex.text, forBo.found.summary, forBo.rumoured.rumour, forBo.recap.body]) expect(text).toMatch(/ see \[\[\?\]\] and \[\[\?\]\]$/);
		expect(forBo.hex.rawText).toBeUndefined();
		expect(forBo.found.rawSummary).toBeUndefined();
		expect(forBo.recap.rawBody).toBeUndefined();
		const forAna = await read(ana);
		for (const text of [forAna.hex.text, forAna.found.summary, forAna.rumoured.rumour, forAna.recap.body]) {
			expect(text).toContain(" see [[?]] and [[#" + lore.C!.id + "|");
		}
		const forDm = await read(dm);
		expect(forDm.hex.text).toContain("[[#" + lore.B!.id + "|");
		expect(forDm.hex.rawText).toMatch(/ see \[\[ZZloreBtitle\d+ZZ\]\] and \[\[ZZloreCtitle\d+ZZ\]\]$/);
		expect(forDm.found.rawSummary).toContain("[[ZZloreBtitle");
		expect(forDm.recap.rawBody).toContain("[[ZZloreBtitle");
	});

	it("does not tell players how big the world is, nor where its picture is kept", async () => {
		const m = (await bo.get(`${base}/maps/${world}`)).json;
		expect(m.cols).toBeUndefined();
		expect(m.rows).toBeUndefined();
		expect(m.image).toEqual({ w: 1200, h: 900 });
		expect((await dm.get(`${base}/maps/${world}`)).json.image.fileId).toBe(files.worldSource);
		// A picture map is shown whole once it can be opened.
		expect((await bo.get(`${base}/maps/${town}`)).json.image.fileId).toBe(files.townImage);
	});

	it("treats maps behind unfound places as not existing", async () => {
		for (const id of [vault, rumouredKid]) {
			expect((await bo.get(`${base}/maps/${id}`)).status).toBe(404);
			expect((await bo.raw(`${base}/maps/${id}/tiles/1/0/0`)).status).toBe(404);
		}
		const listed = (await bo.get(`${base}/maps`)).json.maps.map((m: any) => m.id);
		expect(listed.sort()).toEqual([world, town].sort());
	});

	it("hands out pictures only for what has been found", async () => {
		const status = async (c: Client, path: string) => (await c.raw(`${base}${path}`)).status;
		expect(await status(bo, `/maps/${world}/tiles/${files.version}/${files.sightedTile}`)).toBe(200);
		expect(await status(bo, `/maps/${world}/tiles/${files.version}/${files.hiddenTile}`)).toBe(404);
		expect(await status(dm, `/maps/${world}/tiles/${files.version}/${files.hiddenTile}`)).toBe(200);
		expect(await status(bo, `/files/${files.foundPlaceArt}`)).toBe(200);
		expect(await status(bo, `/files/${files.hiddenPlaceArt}`)).toBe(404);
		expect(await status(bo, `/files/${files.loreArtA}`)).toBe(200);
		expect(await status(bo, `/files/${files.loreArtB}`)).toBe(404);
		expect(await status(bo, `/files/${files.townImage}`)).toBe(200);
		expect(await status(bo, `/files/${files.worldSource}`)).toBe(404);
		expect(await status(dm, `/files/${files.worldSource}`)).toBe(200);
	});

	it("lets the DM preview exactly what a player sees", async () => {
		const asBo = { "X-View-As": bo.userId };
		for (const p of ["/lore", `/maps/${world}`, `/maps/${town}`, "/journal", "/maps"]) {
			expect((await dm.get(`${base}${p}`, asBo)).json).toEqual((await bo.get(`${base}${p}`)).json);
		}
		expect((await dm.get(`${base}/maps/${vault}`, asBo)).status).toBe(404);
		check(await everything(dm, asBo), "bo");
		// "The party" is what everyone knows: no one's private things.
		const party = await everything(dm, { "X-View-As": "party" });
		for (const [tag, allowed] of marks) if (party.includes(tag)) expect(allowed.ana && allowed.bo, tag).toBe(true);
	});

	it("ignores a player who asks to preview as someone else", async () => {
		check(await everything(bo, { "X-View-As": ana.userId }), "bo");
	});

	it("moves a secret to the party when its holder shares it", async () => {
		expect((await bo.send("POST", `${base}/lore/${lore.A!.id}/share`, { stageId: lore.A!.stages[1] })).status).toBe(404);
		await ok(ana, "POST", `${base}/lore/${lore.A!.id}/share`, { stageId: lore.A!.stages[1] });
		const a = (await bo.get(`${base}/lore`)).json.entries[0];
		expect(a.stages).toHaveLength(2);
		expect(a.stages[1].secret).toBeUndefined();
	});

	it("keeps the local-only login off any real address", async () => {
		const res = await exports.default.fetch("https://tellus.example.com/api/auth/dev", { method: "POST", headers: { "X-TX": "1", "Content-Type": "application/json" }, body: JSON.stringify({ name: "Mallory" }) });
		expect(res.status).toBe(404);
		const me = await (await exports.default.fetch("https://tellus.example.com/api/me")).json();
		expect(me).toEqual({ user: null, devLogin: false, discord: false });
	});
});
