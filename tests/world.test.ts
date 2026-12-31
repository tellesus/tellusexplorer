// The living world: factions, standing, contacts and heat; work that asks for a rank;
// clocks that count the days; and the "Where next?" board. Played through the real Worker.

import { beforeAll, describe, expect, it } from "vite-plus/test";
import { type Activity, blankActivity } from "../src/modules/downtime/rules.ts";
import { DEFAULT_RANKS, heatBand, heatName, rankIndex, rankName, reviveRanks } from "../src/modules/factions/rules.ts";
import { type Client, ok, signIn } from "./helpers.ts";

let dm: Client;
let ana: Client;
let bo: Client;
let watcher: Client;
let base = "";
let anaChar = "";
let boChar = "";
let mapId = "";

const get = async (who: Client, path: string): Promise<any> => (await who.get(`${base}${path}`)).json;
const grant = (id: string, effects: unknown[]): Promise<any> => ok(dm, "POST", `${base}/characters/${id}/grant`, { effects });
const events = async (who: Client): Promise<string[]> => (await get(who, "/events")).events.map((e: any) => e.summary);

beforeAll(async () => {
	dm = await signIn("World DM");
	ana = await signIn("World Ana");
	bo = await signIn("World Bo");
	watcher = await signIn("World Watcher");
	base = `/api/campaigns/${(await ok(dm, "POST", "/api/campaigns", { name: "World test" })).id}`;
	const invite = (await ok(dm, "POST", `${base}/invites`, { role: "player" })).code;
	await ok(ana, "POST", `/api/invites/${invite}/accept`, {});
	await ok(bo, "POST", `/api/invites/${invite}/accept`, {});
	await ok(watcher, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "spectator" })).code}/accept`, {});
	anaChar = (await ok(ana, "POST", `${base}/characters`, { name: "Fahar" })).id;
	boChar = (await ok(bo, "POST", `${base}/characters`, { name: "Brunn" })).id;
	await ok(dm, "POST", `${base}/characters/award`, { days: 20 });
	mapId = (await ok(dm, "POST", `${base}/maps`, { name: "World", kind: "hex", cols: 4, rows: 4 })).id;
});

describe("ranks and heat, as rules", () => {
	it("names the rank a reputation has reached", () => {
		expect(rankIndex(DEFAULT_RANKS, 0)).toBe(-1);
		expect(rankName(DEFAULT_RANKS, 0)).toBe("A stranger");
		expect(rankName(DEFAULT_RANKS, -3)).toBe("Unwelcome");
		expect(rankName(DEFAULT_RANKS, 5)).toBe("Trusted");
		expect(rankName(DEFAULT_RANKS, 11)).toBe("Trusted");
		expect(rankName(DEFAULT_RANKS, 400)).toBe("Inner circle");
		expect(reviveRanks("not json")).toEqual([]);
		expect(reviveRanks(JSON.stringify([{ name: "B", at: 9 }, { name: "A", at: 2 }, { nonsense: true }])).map((r) => r.name)).toEqual(["A", "B"]);
	});
	it("puts heat into bands", () => {
		expect(heatName(0)).toBe("Unnoticed");
		expect(heatName(3)).toBe("Whispered about");
		expect(heatName(4)).toBe("Watched");
		expect(heatBand(20)).toBe(4);
	});
});

describe("factions", () => {
	let guild = "";
	let crew = "";
	let fence = "";

	it("are the DM's to write, and unknown to the party until the DM says", async () => {
		expect((await ana.send("POST", `${base}/factions`, { name: "Mine" })).status).toBe(403);
		guild = (await ok(dm, "POST", `${base}/factions`, { name: "Assayers' Guild", kind: "Guild", summary: "They weigh the ore.", dmNotes: "ZZguildsecretZZ" })).id;
		crew = (await ok(dm, "POST", `${base}/factions`, { name: "The Quiet Hand", kind: "Crew", summary: "ZZcrewsummaryZZ", ranks: [{ name: "Runner", at: 2 }, { name: "Knife", at: 6 }] })).id;
		fence = (await ok(dm, "POST", `${base}/contacts`, { name: "Old Marrow", role: "fence", note: "Buys anything.", dmNotes: "ZZfencesecretZZ", factionId: crew })).id;
		expect((await get(ana, "/factions")).factions).toEqual([]);
		expect((await get(dm, "/factions")).factions.map((f: any) => f.name)).toEqual(["Assayers' Guild", "The Quiet Hand"]);

		await ok(dm, "PATCH", `${base}/factions/${guild}`, { name: "Assayers' Guild", kind: "Guild", summary: "They weigh the ore.", dmNotes: "ZZguildsecretZZ", known: true });
		const seen = await ana.get(`${base}/factions`);
		expect(seen.text).not.toContain("ZZ");
		expect(seen.text).not.toContain("Quiet Hand");
		expect(seen.json.factions).toHaveLength(1);
		expect(seen.json.factions[0]).toMatchObject({ name: "Assayers' Guild", summary: "They weigh the ore.", known: true });
		expect(seen.json.factions[0].ranks.map((r: any) => r.name)).toEqual(["Known", "Trusted", "Sworn", "Inner circle"]);
		expect(await events(bo)).toContain("The party has heard of Assayers' Guild.");
	});

	it("keep a standing for each character, shown only to its player and the DM", async () => {
		const res = await grant(anaChar, [{ type: "rep", factionId: guild, amount: "5" }]);
		expect(res.lines).toEqual(["+5 standing with Assayers' Guild: now Trusted"]);
		const mine = (await get(ana, "/factions")).factions[0].standing;
		expect(mine).toEqual([{ characterId: anaChar, characterName: "Fahar", rep: 5, rank: "Trusted", next: { name: "Sworn", at: 12 } }]);
		expect((await get(bo, "/factions")).factions[0].standing).toEqual([{ characterId: boChar, characterName: "Brunn", rep: 0, rank: "A stranger", next: { name: "Known", at: 1 } }]);
		expect((await get(dm, "/factions")).factions[0].standing.map((s: any) => [s.characterName, s.rep])).toEqual([["Fahar", 5], ["Brunn", 0]]);
		// The DM can set it outright, and take it away.
		expect((await ana.send("POST", `${base}/factions/${guild}/standing`, { characterId: anaChar, rep: 99 })).status).toBe(403);
		await ok(dm, "POST", `${base}/factions/${guild}/standing`, { characterId: boChar, rep: 1 });
		expect((await get(bo, "/factions")).factions[0].standing[0]).toMatchObject({ rep: 1, rank: "Known" });
		expect((await grant(anaChar, [{ type: "rep", factionId: guild, amount: "-2" }])).lines).toEqual(["−2 standing with Assayers' Guild: no longer Trusted"]);
	});

	it("come to light when a character earns standing with one nobody had heard of", async () => {
		expect((await grant(boChar, [{ type: "rep", factionId: crew, amount: "2" }])).lines).toEqual(["+2 standing with The Quiet Hand: now Runner"]);
		const seen = (await get(ana, "/factions")).factions.map((f: any) => f.name);
		expect(seen).toEqual(["Assayers' Guild", "The Quiet Hand"]);
	});

	it("hold people the party comes to know one at a time", async () => {
		expect((await get(ana, "/factions")).factions[1].contacts).toEqual([]);
		expect((await grant(anaChar, [{ type: "contact", contactId: fence }])).lines).toEqual(["A new contact: Old Marrow (fence)"]);
		expect((await grant(anaChar, [{ type: "contact", contactId: fence }])).lines).toEqual([]);
		const seen = await ana.get(`${base}/factions`);
		expect(seen.text).not.toContain("ZZfence");
		expect(seen.json.factions[1].contacts).toEqual([{ id: fence, factionId: crew, name: "Old Marrow", role: "fence", note: "Buys anything.", known: true }]);
		// Someone known whose faction is not stands alone, with no word of where they belong.
		const hidden = (await ok(dm, "POST", `${base}/factions`, { name: "The Pale Court" })).id;
		await ok(dm, "POST", `${base}/contacts`, { name: "Sister Wend", factionId: hidden, known: true });
		const again = await ana.get(`${base}/factions`);
		expect(again.text).not.toContain("Pale Court");
		expect(again.json.loose).toEqual([{ id: expect.any(String), factionId: null, name: "Sister Wend", role: "", note: "", known: true }]);
		expect((await get(dm, "/factions")).loose).toEqual([]);
	});

	it("track heat, and tell the DM when someone climbs into a new band", async () => {
		expect((await grant(anaChar, [{ type: "heat", amount: "3" }])).lines).toEqual(["Heat +3"]);
		expect((await grant(anaChar, [{ type: "heat", amount: "2" }])).lines).toEqual(["Heat +2"]);
		expect((await get(ana, "/factions")).heat).toEqual([{ characterId: anaChar, characterName: "Fahar", heat: 5, band: "Watched" }]);
		expect((await get(dm, "/factions")).heat.map((h: any) => h.heat)).toEqual([5, 0]);
		expect(await events(dm)).toContain("Fahar is now watched (heat 5). A thread to pick up.");
		expect((await events(ana)).some((s) => s.includes("thread to pick up"))).toBe(false);
		expect((await grant(anaChar, [{ type: "heat", amount: "-9" }])).lines).toEqual(["Heat cools by 5"]);
		await ok(dm, "POST", `${base}/heat`, { characterId: anaChar, heat: 2 });
		expect((await get(ana, "/factions")).heat[0]).toMatchObject({ heat: 2, band: "Whispered about" });
		expect((await ana.send("POST", `${base}/heat`, { characterId: anaChar, heat: 0 })).status).toBe(403);
	});

	it("gate work behind a rank, and hide work for a faction nobody knows", async () => {
		const job = (over: Partial<Activity>): Activity => ({ ...blankActivity(), roll: { type: "none" }, outcomes: [{ id: "p", band: null, weight: 1, label: "", text: "Done.", effects: [{ type: "gold", amount: "7" }, { type: "rep", factionId: guild, amount: "1" }, { type: "heat", amount: "1" }] }], ...over });
		const guildJob = (await ok(dm, "POST", `${base}/activities`, { name: "Guild work", def: job({ gate: { factionId: guild, rank: 1 } }) })).id;
		const secret = (await ok(dm, "POST", `${base}/factions`, { name: "ZZhiddenfactionZZ" })).id;
		await ok(dm, "POST", `${base}/activities`, { name: "ZZhiddenjobZZ", def: job({ gate: { factionId: secret, rank: 0 } }) });

		const seen = await ana.get(`${base}/downtime`);
		expect(seen.text).not.toContain("ZZ");
		expect(seen.json.activities.map((a: any) => [a.name, a.needs])).toEqual([["Guild work", "Trusted with Assayers' Guild"]]);
		expect((await get(dm, "/downtime")).activities).toHaveLength(2);

		// Fahar stands at 3 with the guild: Known, not Trusted.
		const no = await ana.send("POST", `${base}/downtime/do`, { characterId: anaChar, activityId: guildJob });
		expect(no.status).toBe(400);
		expect(no.json.error).toBe("Fahar would need to be Trusted with Assayers' Guild for that.");
		await ok(dm, "POST", `${base}/factions/${guild}/standing`, { characterId: anaChar, rep: 5 });
		const done = await ok(ana, "POST", `${base}/downtime/do`, { characterId: anaChar, activityId: guildJob });
		expect(done.detail.lines).toEqual(["+7 GP", "+1 standing with Assayers' Guild", "Heat +1"]);
		// The DM can undo it, standing and heat included.
		await ok(dm, "POST", `${base}/downtime/log/${done.id}/undo`, {});
		expect((await get(ana, "/factions")).factions[0].standing[0].rep).toBe(5);
		expect((await get(ana, "/factions")).heat[0].heat).toBe(2);
	});
});

describe("clocks", () => {
	let shown = "";
	let hidden = "";

	it("are sent to players only when the DM shows them", async () => {
		expect((await ana.send("POST", `${base}/clocks`, { name: "Mine" })).status).toBe(403);
		shown = (await ok(dm, "POST", `${base}/clocks`, { name: "The caravan leaves", note: "Wagons are loading.", dmNotes: "ZZclocksecretZZ", size: 4, everyDays: 3, visible: true })).id;
		hidden = (await ok(dm, "POST", `${base}/clocks`, { name: "ZZhiddenclockZZ", size: 2, everyDays: 5 })).id;
		const seen = await ana.get(`${base}/clocks`);
		expect(seen.text).not.toContain("ZZ");
		expect(seen.json.clocks).toEqual([{ id: shown, name: "The caravan leaves", note: "Wagons are loading.", size: 4, filled: 0 }]);
		expect((await get(dm, "/clocks")).clocks).toHaveLength(2);
	});

	it("count the days as the calendar moves on, carrying what is left over", async () => {
		const moved = await ok(dm, "POST", `${base}/calendar/advance`, { days: 7 });
		expect(moved.day).toBe(7);
		// 7 days: two ticks of three with one day carried, and one tick of five with two carried.
		expect((await get(ana, "/clocks")).clocks[0].filled).toBe(2);
		expect((await get(dm, "/clocks")).clocks.map((k: any) => k.filled)).toEqual([2, 1]);
		const news = await events(ana);
		expect(news.find((s) => s.startsWith("7 days pass"))).toContain("The caravan leaves: 2 of 4.");
		expect(news.join(" ")).not.toContain("ZZ");
		await ok(dm, "POST", `${base}/calendar/advance`, { days: 2 });
		expect((await get(dm, "/clocks")).clocks.map((k: any) => k.filled)).toEqual([3, 1]);
	});

	it("tell the DM when one fills, and wait in the inbox until it is dealt with", async () => {
		expect((await get(dm, "/inbox")).clocks).toEqual([]);
		await ok(dm, "POST", `${base}/calendar/advance`, { days: 3 });
		const all = (await get(dm, "/clocks")).clocks;
		expect(all.map((k: any) => [k.filled, k.waiting])).toEqual([[4, true], [2, true]]);
		const inbox = await get(dm, "/inbox");
		expect(inbox.clocks.map((k: any) => k.name)).toEqual(["The caravan leaves", "ZZhiddenclockZZ"]);
		const others = inbox.count - inbox.clocks.length;
		expect(await events(dm)).toContain('The clock "The caravan leaves" has filled. ZZclocksecretZZ');
		const news = await events(bo);
		expect(news).toContain("The caravan leaves: the clock has run out.");
		expect(news.join(" ")).not.toContain("ZZ");
		// A full clock stays full however long passes.
		await ok(dm, "POST", `${base}/calendar/advance`, { days: 30 });
		expect((await get(dm, "/clocks")).clocks.map((k: any) => k.filled)).toEqual([4, 2]);

		await ok(dm, "POST", `${base}/clocks/${shown}/seen`, {});
		await ok(dm, "POST", `${base}/clocks/${hidden}/tick`, { reset: true });
		expect((await get(dm, "/inbox")).count).toBe(others);
		expect((await get(dm, "/inbox")).clocks).toEqual([]);
		expect((await get(dm, "/clocks")).clocks.map((k: any) => [k.filled, k.waiting])).toEqual([[4, false], [0, false]]);
	});

	it("can be ticked by hand or by an effect, and never run past either end", async () => {
		expect((await ana.send("POST", `${base}/clocks/${shown}/tick`, { by: 1 })).status).toBe(403);
		expect((await ok(dm, "POST", `${base}/clocks/${shown}/tick`, { by: -3 })).filled).toBe(1);
		expect((await grant(anaChar, [{ type: "clock", clockId: shown, amount: "2" }])).lines).toEqual(["The caravan leaves: 3 of 4"]);
		// A hidden clock moves without a word to the player.
		expect((await grant(anaChar, [{ type: "clock", clockId: hidden, amount: "9" }])).lines).toEqual([]);
		expect((await get(dm, "/clocks")).clocks.map((k: any) => k.filled)).toEqual([3, 2]);
		expect((await get(dm, "/inbox")).clocks.map((k: any) => k.name)).toEqual(["ZZhiddenclockZZ"]);
		await ok(dm, "DELETE", `${base}/clocks/${hidden}`);
		expect((await get(dm, "/inbox")).clocks).toEqual([]);
	});
});

describe("the Where next? board", () => {
	let lead = "";
	let rumour = "";
	let secretRumour = "";

	it("takes leads anyone writes, and only their writer or the DM changes them", async () => {
		expect((await watcher.send("POST", `${base}/leads`, { title: "Watching" })).status).toBe(403);
		lead = (await ok(ana, "POST", `${base}/leads`, { title: "Come back with rope", note: "The shaft under the mill." })).id;
		const board = await get(bo, "/board");
		expect(board.leads).toEqual([{ key: `lead:${lead}`, source: "lead", title: "Come back with rope", note: "The shaft under the mill.", link: null, by: "World Ana", mine: false, secret: null, interested: [], iAmIn: false, done: false }]);
		expect((await get(ana, "/board")).leads[0].mine).toBe(true);
		expect((await bo.send("PATCH", `${base}/leads/${lead}`, { title: "Mine now" })).status).toBe(403);
		await ok(ana, "PATCH", `${base}/leads/${lead}`, { note: "The shaft under the old mill." });
		expect((await get(dm, "/board")).leads[0]).toMatchObject({ note: "The shaft under the old mill.", mine: true });
	});

	it("gathers the rumours and places the party knows of, and nothing it does not", async () => {
		const add = async (title: string, isRumour: boolean): Promise<{ id: string; stage: string }> => {
			const id = (await ok(dm, "POST", `${base}/lore`, { title, isRumour, stages: [{ label: "", body: `${title} body` }] })).id;
			return { id, stage: (await get(dm, "/lore")).entries.find((e: any) => e.id === id).stages[0].id };
		};
		const heard = await add("A light in the fissure", true);
		const whispered = await add("The assayer cheats", true);
		const unheard = await add("ZZunheardrumourZZ", true);
		const fact = await add("The Mithril Road", false);
		rumour = heard.id;
		secretRumour = whispered.id;
		await ok(dm, "POST", `${base}/lore/${heard.id}/reveal`, { stageId: heard.stage, audience: "party" });
		await ok(dm, "POST", `${base}/lore/${whispered.id}/reveal`, { stageId: whispered.stage, audience: ana.userId });
		await ok(dm, "POST", `${base}/lore/${fact.id}/reveal`, { stageId: fact.stage, audience: "party" });
		expect(unheard.id).toBeTruthy();

		const place = async (name: string, kind: string, stage: number, col: number): Promise<string> => {
			const id = (await ok(dm, "POST", `${base}/maps/${mapId}/places`, { kind, name, col, row: 0, summary: `${name} summary`, rumour: "Smoke by the river, see [[ZZunheardrumourZZ]]" })).id;
			if (stage) await ok(dm, "POST", `${base}/places/${id}/stage`, { stage });
			return id;
		};
		const whisper = await place("ZZrumouredplaceZZ", "site", 1, 0);
		const ruin = await place("The Sunken Ruin", "site", 2, 1);
		await place("ZZhiddenplaceZZ", "site", 0, 2);
		await place("Cleared Camp", "site", 3, 3);
		await place("A spring", "feature", 2, 2);

		const forBo = await bo.get(`${base}/board`);
		expect(forBo.text).not.toContain("ZZ");
		expect(forBo.json.leads.map((l: any) => [l.source, l.title])).toEqual([
			["lead", "Come back with rope"],
			["rumour", "A light in the fissure"],
			["place", "A rumour on World"],
			["place", "The Sunken Ruin"],
		]);
		const byKey = Object.fromEntries(forBo.json.leads.map((l: any) => [l.key, l]));
		expect(byKey[`lore:${rumour}`].link).toEqual({ to: "library", id: rumour });
		// A rumoured place has no name yet, and a link in its text to something unfound is blanked.
		expect(byKey[`place:${whisper}`]).toMatchObject({ note: "Smoke by the river, see [[?]]", link: { to: "map", id: mapId, hex: "0,0" } });
		expect(byKey[`place:${ruin}`]).toMatchObject({ note: "The Sunken Ruin summary" });

		// What one player alone has heard is on their board, marked as theirs, and the DM sees whose it is.
		const forAna = (await get(ana, "/board")).leads;
		expect(forAna.find((l: any) => l.key === `lore:${secretRumour}`)).toMatchObject({ title: "The assayer cheats", secret: "you" });
		expect((await get(dm, "/board")).leads.find((l: any) => l.key === `lore:${secretRumour}`).secret).toBe("World Ana");
		// A rumour settled either way leaves the board.
		await ok(dm, "PATCH", `${base}/lore/${rumour}`, { title: "A light in the fissure", isRumour: true, rumourState: "confirmed", stages: [{ id: heard.stage, label: "", body: "body" }] });
		expect((await get(bo, "/board")).leads.some((l: any) => l.key === `lore:${rumour}`)).toBe(false);
	});

	it("lets each player mark what they want to follow, and puts the most wanted first", async () => {
		const ruinKey = (await get(bo, "/board")).leads.find((l: any) => l.title === "The Sunken Ruin").key;
		expect((await watcher.send("POST", `${base}/board/interest`, { key: ruinKey, on: true })).status).toBe(403);
		// Only something on your own board can be marked: not a secret of someone else's, nor anything made up.
		expect((await bo.send("POST", `${base}/board/interest`, { key: `lore:${secretRumour}`, on: true })).status).toBe(400);
		expect((await bo.send("POST", `${base}/board/interest`, { key: "place:nothing", on: true })).status).toBe(400);
		await ok(ana, "POST", `${base}/board/interest`, { key: ruinKey, on: true });
		await ok(bo, "POST", `${base}/board/interest`, { key: ruinKey, on: true });
		await ok(bo, "POST", `${base}/board/interest`, { key: ruinKey, on: true });
		await ok(bo, "POST", `${base}/board/interest`, { key: `lead:${lead}`, on: true });
		await ok(ana, "POST", `${base}/board/interest`, { key: `lore:${secretRumour}`, on: true });
		const board = (await get(dm, "/board")).leads;
		expect(board.slice(0, 2).map((l: any) => [l.title, l.interested])).toEqual([
			["The Sunken Ruin", ["World Ana", "World Bo"]],
			["Come back with rope", ["World Bo"]],
		]);
		expect((await get(bo, "/board")).leads[0]).toMatchObject({ iAmIn: true });
		await ok(bo, "POST", `${base}/board/interest`, { key: ruinKey, on: false });
		expect((await get(bo, "/board")).leads.find((l: any) => l.key === ruinKey)).toMatchObject({ interested: ["World Ana"], iAmIn: false });
	});

	it("crosses a lead off, keeps it in sight, and can bring it back", async () => {
		await ok(ana, "PATCH", `${base}/leads/${lead}`, { done: true });
		const board = await get(bo, "/board");
		expect(board.leads.some((l: any) => l.key === `lead:${lead}`)).toBe(false);
		expect(board.done.map((l: any) => l.title)).toEqual(["Come back with rope"]);
		expect((await bo.send("POST", `${base}/board/interest`, { key: `lead:${lead}`, on: true })).status).toBe(400);
		await ok(dm, "PATCH", `${base}/leads/${lead}`, { done: false });
		expect((await get(bo, "/board")).leads.some((l: any) => l.key === `lead:${lead}`)).toBe(true);
		await ok(dm, "DELETE", `${base}/leads/${lead}`);
		const after = await get(bo, "/board");
		expect([...after.leads, ...after.done].some((l: any) => l.key === `lead:${lead}`)).toBe(false);
	});
});
