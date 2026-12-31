// Characters, what they carry, the calendar and downtime: the rules on their own, then
// a small campaign played through the real Worker.

import { beforeAll, describe, expect, it } from "vite-plus/test";
import { DEFAULT_CALENDAR, bastionTurnsBetween, dateOf, formatDate, reviveCalendar } from "../src/shared/calendar.ts";
import { type Rng, pickWeighted, rollDice, validDice } from "../src/shared/effects.ts";
import { type Activity, bandOf, blankActivity, outcomeFor, resolve, whyNotHere } from "../src/modules/downtime/rules.ts";
import { type Client, ok, signIn, tinyPng } from "./helpers.ts";

/** Dice that come up as told, in order, then keep giving the last one. */
const loaded = (...rolls: number[]): Rng => {
	let i = 0;
	return { d: (n) => Math.min(n, rolls[Math.min(i++, rolls.length - 1)]!) };
};

describe("dice and tables", () => {
	it("reads numbers and dice, and nothing else", () => {
		expect(["3", "2d6", "d20+2", "-1d4", " 10 "].every(validDice)).toBe(true);
		expect(["", "lots", "2d", "1d6+", "drop table"].some(validDice)).toBe(false);
		expect(rollDice("7", loaded(1))).toBe(7);
		expect(rollDice("2d6+1", loaded(3, 4))).toBe(8);
		expect(rollDice("-1d4", loaded(4))).toBe(-4);
	});

	it("picks rows of a table by weight", () => {
		const rows = [
			{ id: "a", weight: 3 },
			{ id: "b", weight: 1 },
		];
		expect(pickWeighted(rows, loaded(1))!.id).toBe("a");
		expect(pickWeighted(rows, loaded(3))!.id).toBe("a");
		expect(pickWeighted(rows, loaded(4))!.id).toBe("b");
		expect(pickWeighted([], loaded(1))).toBeNull();
	});
});

describe("the calendar", () => {
	it("turns a count of days into a date", () => {
		expect(dateOf(DEFAULT_CALENDAR, 0)).toMatchObject({ year: 1, month: 0, day: 1, season: "Spring", weekday: "Firstday" });
		expect(dateOf(DEFAULT_CALENDAR, 30)).toMatchObject({ month: 1, day: 1 });
		expect(dateOf(DEFAULT_CALENDAR, 360)).toMatchObject({ year: 2, month: 0, day: 1 });
		expect(formatDate(DEFAULT_CALENDAR, 44)).toBe("Thirday, 15 Mid Spring, year 1");
	});

	it("falls back to the default when what is stored is empty or broken", () => {
		expect(reviveCalendar({}).months.length).toBe(12);
		expect(reviveCalendar({ months: [{ name: "Only", days: 10 }], weekdays: [], seasons: [], startYear: 400, era: "of the Empire", bastionEvery: 5 })).toMatchObject({ startYear: 400, bastionEvery: 5 });
		expect(formatDate(reviveCalendar({ months: [{ name: "Only", days: 10 }], startYear: 400, era: "of the Empire" }), 12)).toBe("3 Only, year 401 of the Empire");
	});

	it("counts the bastion turns that come round as days pass", () => {
		expect(bastionTurnsBetween(DEFAULT_CALENDAR, 0, 6)).toBe(0);
		expect(bastionTurnsBetween(DEFAULT_CALENDAR, 6, 7)).toBe(1);
		expect(bastionTurnsBetween(DEFAULT_CALENDAR, 3, 30)).toBe(4);
		expect(bastionTurnsBetween({ ...DEFAULT_CALENDAR, bastionEvery: 0 }, 0, 100)).toBe(0);
	});
});

describe("an activity's result", () => {
	const act: Activity = {
		...blankActivity(),
		roll: { type: "check", options: ["survival"], dc: 12 },
		outcomes: [
			{ id: "s", band: "success", weight: 1, label: "", text: "found", effects: [] },
			{ id: "f", band: "fail", weight: 1, label: "", text: "nothing", effects: [] },
		],
	};

	it("sorts a roll into four bands, five either side of the difficulty", () => {
		expect([17, 12, 11, 8, 7].map((total) => bandOf(total, 12))).toEqual(["great", "success", "fail", "fail", "bad"]);
	});

	it("uses the nearer outcome when an activity does not tell great from good", () => {
		expect(outcomeFor(act.outcomes, "great")!.id).toBe("s");
		expect(outcomeFor(act.outcomes, "bad")!.id).toBe("f");
		expect(resolve(act, 3, "survival", loaded(9)).outcome!.id).toBe("s");
		expect(resolve(act, 3, "survival", loaded(8)).roll).toMatchObject({ die: 8, bonus: 3, total: 11, band: "fail" });
	});

	it("says why an activity cannot be done where the party is", () => {
		const at = { terrain: "forest", facilities: ["market"], label: "" };
		expect(whyNotHere({ terrains: [], facilities: [] }, at)).toBeNull();
		expect(whyNotHere({ terrains: ["forest", "swamp"], facilities: ["market"] }, at)).toBeNull();
		expect(whyNotHere({ terrains: ["desert"], facilities: [] }, at)).toContain("desert");
		expect(whyNotHere({ terrains: [], facilities: ["library"] }, at)).toContain("library");
		expect(whyNotHere({ terrains: ["forest"], facilities: [] }, { terrain: null, facilities: [], label: "" })).not.toBeNull();
	});
});

// ---------- a campaign ----------

let dm: Client;
let ana: Client;
let bo: Client;
let watcher: Client;
let base = "";
let mapId = "";
let townId = "";
let anaChar = "";
let boChar = "";
const item: Record<string, string> = {};
const act: Record<string, string> = {};

const party = async (who: Client): Promise<any> => (await who.get(`${base}/party`)).json;
const sheetOf = async (who: Client, id: string): Promise<any> => (await party(who)).characters.find((ch: any) => ch.id === id);
const held = async (id: string, itemId: string): Promise<number> => (await sheetOf(dm, id)).full.items.find((i: any) => i.itemId === itemId)?.qty ?? 0;

const simple = (over: Partial<Activity>): Activity => ({ ...blankActivity(), ...over });

beforeAll(async () => {
	dm = await signIn("Downtime DM");
	ana = await signIn("Downtime Ana");
	bo = await signIn("Downtime Bo");
	watcher = await signIn("Downtime Watcher");
	base = `/api/campaigns/${(await ok(dm, "POST", "/api/campaigns", { name: "Downtime test" })).id}`;
	const invite = (await ok(dm, "POST", `${base}/invites`, { role: "player" })).code;
	await ok(ana, "POST", `/api/invites/${invite}/accept`, {});
	await ok(bo, "POST", `/api/invites/${invite}/accept`, {});
	await ok(watcher, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "spectator" })).code}/accept`, {});

	mapId = (await ok(dm, "POST", `${base}/maps`, { name: "World", kind: "hex", cols: 4, rows: 4 })).id;
	await ok(dm, "PUT", `${base}/maps/${mapId}/hexes`, { hexes: [{ col: 0, row: 0, terrain: "forest" }, { col: 1, row: 1, terrain: "settled" }] });
	townId = (await ok(dm, "POST", `${base}/maps/${mapId}/places`, { kind: "location", name: "Milltown", col: 1, row: 1, facilities: ["library", "market"] })).id;
	await ok(dm, "POST", `${base}/places/${townId}/stage`, { stage: 2 });
	await ok(dm, "POST", `${base}/maps/${mapId}/party`, { at: { col: 0, row: 0 }, reveal: true });

	for (const [key, name] of [["herb", "Test herb"], ["tonic", "Test tonic"], ["coin", "Odd coin"]] as const) {
		item[key] = (await ok(dm, "POST", `${base}/items`, { name, kind: "Ingredient", description: `${name} described`, dmNotes: "ZZitemsecretZZ", value: 3 })).id;
	}
	const make = async (key: string, name: string, def: Activity): Promise<void> => {
		act[key] = (await ok(dm, "POST", `${base}/activities`, { name, def })).id;
	};
	// One that cannot fail, one that cannot succeed, and one for each other way of settling.
	await make("sure", "Sure thing", simple({ kind: "forage", where: { terrains: ["forest"], facilities: [] }, repeat: true, roll: { type: "check", options: ["survival", "nature"], dc: 1 }, outcomes: [{ id: "s", band: "success", weight: 1, label: "", text: "ZZwintextZZ", effects: [{ type: "item", itemId: item.herb!, qty: "2" }, { type: "gold", amount: "5" }] }, { id: "f", band: "fail", weight: 1, label: "", text: "lost", effects: [] }] }));
	await make("never", "Lost cause", simple({ roll: { type: "check", options: ["survival"], dc: 40 }, outcomes: [{ id: "s", band: "success", weight: 1, label: "", text: "won", effects: [{ type: "gold", amount: "100" }] }, { id: "f", band: "fail", weight: 1, label: "", text: "lost", effects: [] }] }));
	await make("wages", "Wages", simple({ kind: "work", where: { terrains: [], facilities: ["market"] }, repeat: true, roll: { type: "none" }, outcomes: [{ id: "p", band: null, weight: 1, label: "", text: "paid", effects: [{ type: "gold", amount: "2" }] }] }));
	await make("ask", "Ask the DM", simple({ settle: "dm", cost: { days: 2, gold: 1, items: [] }, roll: { type: "check", options: [], dc: 10 }, outcomes: [{ id: "yes", band: "success", weight: 1, label: "Goes well", text: "ZZdmoutcomeZZ", effects: [{ type: "item", itemId: item.coin!, qty: "1" }] }, { id: "no", band: "fail", weight: 1, label: "Goes badly", text: "bad", effects: [] }] }));
	await make("research", "Research", simple({ kind: "research", where: { terrains: [], facilities: ["library"] }, roll: { type: "check", options: ["history"], dc: 40 }, outcomes: [{ id: "s", band: "success", weight: 1, label: "", text: "found", effects: [] }, { id: "f", band: "fail", weight: 1, label: "", text: "not found", effects: [] }] }));
});

describe("characters", () => {
	it("are made by players, whose class and level wait for the DM", async () => {
		anaChar = (await ok(ana, "POST", `${base}/characters`, { name: "Fahar", class: "Ranger", level: 3 })).id;
		boChar = (await ok(bo, "POST", `${base}/characters`, { name: "Brunn", class: "Fighter", level: 3 })).id;
		expect((await watcher.send("POST", `${base}/characters`, { name: "Ghost" })).status).toBe(403);
		const mine = await sheetOf(ana, anaChar);
		expect(mine).toMatchObject({ name: "Fahar", class: "", level: 1, mine: true });
		expect(mine.full.pending).toEqual({ class: "Ranger", level: 3 });

		const inbox = (await dm.get(`${base}/inbox`)).json;
		expect(inbox.sheets.map((s: any) => s.name).sort()).toEqual(["Brunn", "Fahar"]);
		expect((await ana.get(`${base}/inbox`)).status).toBe(403);
		await ok(dm, "POST", `${base}/characters/${anaChar}/review`, { approve: true });
		await ok(dm, "POST", `${base}/characters/${boChar}/review`, { approve: false });
		expect(await sheetOf(ana, anaChar)).toMatchObject({ class: "Ranger", level: 3 });
		expect(await sheetOf(bo, boChar)).toMatchObject({ class: "", level: 1 });
		expect((await dm.get(`${base}/inbox`)).json.count).toBe(0);
	});

	it("show their card to the table and their sheet only to their player and the DM", async () => {
		await ok(ana, "PATCH", `${base}/characters/${anaChar}`, { notes: "ZZananotesZZ", languages: "Common", skills: { survival: 5 } });
		const asBo = await bo.get(`${base}/party`);
		const card = asBo.json.characters.find((ch: any) => ch.id === anaChar);
		expect(card).toMatchObject({ name: "Fahar", class: "Ranger", mine: false });
		expect(card.full).toBeUndefined();
		expect(asBo.text).not.toContain("ZZananotesZZ");
		expect((await watcher.get(`${base}/party`)).text).not.toContain("ZZananotesZZ");
		expect((await dm.get(`${base}/party`)).text).toContain("ZZananotesZZ");
		// A player's own copy shows the change they asked for, not yet in force.
		const mine = await sheetOf(ana, anaChar);
		expect(mine.full.sheet).toMatchObject({ languages: "Common", skills: {} });
		expect(mine.full.pending).toEqual({ skills: { survival: 5 } });
		await ok(dm, "POST", `${base}/characters/${anaChar}/review`, { approve: true });
		expect((await sheetOf(ana, anaChar)).full.sheet.skills).toEqual({ survival: 5 });
	});

	it("can be changed by nobody else", async () => {
		expect((await bo.send("PATCH", `${base}/characters/${anaChar}`, { name: "Mine now" })).status).toBe(403);
		expect((await bo.send("DELETE", `${base}/characters/${anaChar}`)).status).toBe(403);
		expect((await bo.send("POST", `${base}/characters/${anaChar}/grant`, { effects: [{ type: "gold", amount: "5" }] })).status).toBe(403);
		expect((await bo.send("POST", `${base}/characters/${anaChar}/give`, { to: boChar, gold: 1 })).status).toBe(403);
	});

	it("let a player upload a portrait, and nothing a player should not", async () => {
		const send = (who: Client, purpose: string): Promise<{ status: number; json: any }> => {
			const form = new FormData();
			form.set("file", tinyPng());
			form.set("purpose", purpose);
			return who.form(`${base}/files`, form);
		};
		const up = await send(ana, "portrait");
		expect(up.status).toBe(200);
		expect((await send(ana, "map-image")).status).toBe(403);
		expect((await send(watcher, "portrait")).status).toBe(403);
		await ok(ana, "PATCH", `${base}/characters/${anaChar}`, { portraitFileId: up.json.id });
		// A portrait is on the card, so the whole table may fetch it.
		expect((await bo.raw(`${base}/files/${up.json.id}`)).status).toBe(200);
		const loose = await send(ana, "portrait");
		expect((await ana.raw(`${base}/files/${loose.json.id}`)).status).toBe(200);
		expect((await bo.raw(`${base}/files/${loose.json.id}`)).status).toBe(404);
	});
});

describe("days, gold and things", () => {
	it("are the DM's to hand out", async () => {
		await ok(dm, "POST", `${base}/characters/award`, { days: 10 });
		await ok(dm, "POST", `${base}/characters/${anaChar}/grant`, { effects: [{ type: "gold", amount: "20" }, { type: "item", itemId: item.herb, qty: "3" }], story: "A purse from the mayor." });
		expect((await sheetOf(ana, anaChar)).full).toMatchObject({ days: 10, gold: 20 });
		expect(await held(anaChar, item.herb!)).toBe(3);
		expect((await sheetOf(bo, boChar)).full.days).toBe(10);
		expect((await ana.send("POST", `${base}/characters/award`, { days: 99 })).status).toBe(403);
	});

	it("move between characters and the party's stash, never more than is held", async () => {
		await ok(ana, "POST", `${base}/characters/${anaChar}/give`, { to: boChar, itemId: item.herb, qty: 1, gold: 5 });
		expect(await held(boChar, item.herb!)).toBe(1);
		expect((await sheetOf(bo, boChar)).full.gold).toBe(5);
		expect((await ana.send("POST", `${base}/characters/${anaChar}/give`, { to: boChar, itemId: item.herb, qty: 9 })).status).toBe(400);
		expect((await ana.send("POST", `${base}/characters/${anaChar}/give`, { to: boChar, gold: 500 })).status).toBe(400);
		expect((await sheetOf(ana, anaChar)).full.gold).toBe(15);
		await ok(ana, "POST", `${base}/characters/${anaChar}/give`, { to: "stash", itemId: item.herb, qty: 1, gold: 5 });
		expect((await party(bo)).stash).toMatchObject({ gold: 5, items: [{ itemId: item.herb, qty: 1 }] });
		await ok(bo, "POST", `${base}/stash/take`, { characterId: boChar, gold: 5 });
		expect((await bo.send("POST", `${base}/stash/take`, { characterId: anaChar, itemId: item.herb })).status).toBe(403);
		expect((await party(dm)).stash.gold).toBe(0);
		expect((await sheetOf(bo, boChar)).full.gold).toBe(10);
	});

	it("never show a player the DM's notes on an item", async () => {
		for (const who of [ana, bo, watcher]) {
			expect((await who.get(`${base}/party`)).text).not.toContain("ZZitemsecretZZ");
			expect((await who.get(`${base}/downtime`)).text).not.toContain("ZZitemsecretZZ");
		}
		expect((await party(ana)).catalog).toBeUndefined();
		expect((await party(dm)).catalog.length).toBe(3);
	});
});

describe("the calendar in a campaign", () => {
	it("moves on when the DM says so, giving days and calling bastion turns", async () => {
		const before = (await dm.get(`${base}/bastions`)).json.turn;
		const r = await ok(dm, "POST", `${base}/calendar/advance`, { days: 8, award: true, note: "A quiet week" });
		expect(r).toMatchObject({ day: 8, turns: 1 });
		expect((await dm.get(`${base}/bastions`)).json.turn).toBe(before + 1);
		expect((await sheetOf(ana, anaChar)).full.days).toBe(18);
		expect((await party(ana)).date).toBe("Seconday, 9 Early Spring, year 1");
		expect((await ana.send("POST", `${base}/calendar/advance`, { days: 1 })).status).toBe(403);
		const news = (await ana.get(`${base}/events`)).json.events.map((e: any) => e.summary).join("\n");
		expect(news).toContain("A quiet week");
	});

	it("can be renamed by the DM", async () => {
		await ok(dm, "PUT", `${base}/calendar`, { calendar: { months: [{ name: "Dust", days: 20 }, { name: "Rain", days: 20 }], weekdays: [], seasons: [{ name: "Dry", months: [0] }], startYear: 400, era: "of the Empire", bastionEvery: 0 } });
		expect(await party(ana)).toMatchObject({ date: "9 Dust, year 400 of the Empire", season: "Dry" });
		expect((await ok(dm, "POST", `${base}/calendar/advance`, { days: 30 })).turns).toBe(0);
	});
});

describe("downtime", () => {
	const doIt = (who: Client, body: Record<string, unknown>): Promise<{ status: number; json: any; text: string }> => who.send("POST", `${base}/downtime/do`, body);

	it("offers what can be done where the party is, without the workings", async () => {
		const view = await ana.get(`${base}/downtime`);
		const byName = Object.fromEntries(view.json.activities.map((a: any) => [a.name, a]));
		expect(view.json.where).toMatchObject({ terrain: "forest", facilities: [] });
		expect(byName["Sure thing"]).toMatchObject({ blocked: null, rolls: true, options: ["survival", "nature"] });
		expect(byName.Wages.blocked).toContain("market");
		// What each outcome does, and how hard the roll is, stay with the DM.
		expect(byName["Sure thing"].def).toBeUndefined();
		expect(view.text).not.toContain("ZZwintextZZ");
		expect((await dm.get(`${base}/downtime`)).text).toContain("ZZwintextZZ");
	});

	it("rolls on the server, takes the cost and applies the result", async () => {
		const before = (await sheetOf(ana, anaChar)).full;
		const r = await doIt(ana, { characterId: anaChar, activityId: act.sure, times: 3, with: "survival" });
		expect(r.status).toBe(200);
		expect(r.json).toMatchObject({ status: "done", title: "Sure thing" });
		expect(r.json.detail.rolls.length).toBe(3);
		expect(r.json.detail.rolls[0]).toMatchObject({ bonus: 5, with: "survival" });
		expect(r.json.detail.applied).toBeUndefined();
		const after = (await sheetOf(ana, anaChar)).full;
		expect(after.days).toBe(before.days - 3);
		expect(after.gold).toBe(before.gold + 15);
		expect(await held(anaChar, item.herb!)).toBe(1 + 6);
	});

	it("refuses what cannot be paid for, what is elsewhere and what is not yours", async () => {
		const before = (await sheetOf(ana, anaChar)).full;
		expect((await doIt(ana, { characterId: anaChar, activityId: act.sure, times: 30 })).status).toBe(400);
		expect((await doIt(ana, { characterId: anaChar, activityId: act.wages })).status).toBe(400);
		expect((await doIt(ana, { characterId: anaChar, activityId: act.sure, with: "arcana" })).status).toBe(400);
		expect((await doIt(bo, { characterId: anaChar, activityId: act.sure })).status).toBe(403);
		expect((await doIt(watcher, { characterId: anaChar, activityId: act.sure })).status).toBe(403);
		expect((await sheetOf(ana, anaChar)).full).toMatchObject({ days: before.days, gold: before.gold });
		// A lost cause costs its day and gives nothing.
		const r = await doIt(ana, { characterId: anaChar, activityId: act.never });
		expect(["fail", "bad"]).toContain(r.json.detail.rolls[0].band);
		expect((await sheetOf(ana, anaChar)).full).toMatchObject({ days: before.days - 1, gold: before.gold });
	});

	it("keeps each player's results to themselves and the DM", async () => {
		expect((await ana.get(`${base}/downtime`)).json.log.length).toBeGreaterThan(0);
		expect((await bo.get(`${base}/downtime`)).json.log).toEqual([]);
		expect((await dm.get(`${base}/downtime`)).json.log.length).toBeGreaterThan(1);
		expect((await dm.get(`${base}/downtime`, { "X-View-As": bo.userId })).json.log).toEqual([]);
	});

	it("lets the DM undo a result, putting back what it cost and what it gave", async () => {
		const before = (await sheetOf(ana, anaChar)).full;
		const herbs = await held(anaChar, item.herb!);
		const r = await doIt(ana, { characterId: anaChar, activityId: act.sure });
		expect(await held(anaChar, item.herb!)).toBe(herbs + 2);
		expect((await ana.send("POST", `${base}/downtime/log/${r.json.id}/undo`)).status).toBe(403);
		await ok(dm, "POST", `${base}/downtime/log/${r.json.id}/undo`);
		expect((await sheetOf(ana, anaChar)).full).toMatchObject({ days: before.days, gold: before.gold });
		expect(await held(anaChar, item.herb!)).toBe(herbs);
		expect((await dm.send("POST", `${base}/downtime/log/${r.json.id}/undo`)).status).toBe(400);
	});

	it("sends the DM a card to rule on, with the roll already made", async () => {
		const before = (await sheetOf(ana, anaChar)).full;
		const asked = await doIt(ana, { characterId: anaChar, activityId: act.ask, with: "stealth", intent: "I want to case the mill." });
		expect(asked.json).toMatchObject({ status: "waiting", intent: "I want to case the mill." });
		expect(asked.text).not.toContain("ZZdmoutcomeZZ");
		expect((await sheetOf(ana, anaChar)).full).toMatchObject({ days: before.days - 2, gold: before.gold - 1 });
		const inbox = (await dm.get(`${base}/inbox`)).json;
		expect(inbox.rulings.length).toBe(1);
		expect(inbox.rulings[0].detail.choices.map((ch: any) => ch.label)).toEqual(["Goes well", "Goes badly"]);
		expect(inbox.rulings[0].detail.rolls[0].with).toBe("stealth");
		expect((await ana.send("POST", `${base}/downtime/log/${asked.json.id}/rule`, { outcomeId: "yes" })).status).toBe(403);
		await ok(dm, "POST", `${base}/downtime/log/${asked.json.id}/rule`, { outcomeId: "yes", story: "The miller never noticed." });
		expect(await held(anaChar, item.coin!)).toBe(1);
		const mine = (await ana.get(`${base}/downtime`)).json.log.find((l: any) => l.id === asked.json.id);
		expect(mine).toMatchObject({ status: "done" });
		expect(mine.detail.story).toBe("The miller never noticed.");
		expect((await dm.send("POST", `${base}/downtime/log/${asked.json.id}/rule`, { outcomeId: "no" })).status).toBe(400);

		// Turned down: the days and gold come back.
		const again = await doIt(ana, { characterId: anaChar, activityId: act.ask, with: "stealth" });
		await ok(dm, "POST", `${base}/downtime/log/${again.json.id}/rule`, { outcomeId: null, story: "Not while the mill is guarded." });
		expect((await sheetOf(ana, anaChar)).full).toMatchObject({ days: before.days - 2, gold: before.gold - 1 });
		expect((await dm.get(`${base}/inbox`)).json.rulings).toEqual([]);
	});

	it("opens what a town offers once the party is there", async () => {
		await ok(dm, "POST", `${base}/maps/${mapId}/party`, { at: { col: 1, row: 1 } });
		const view = (await ana.get(`${base}/downtime`)).json;
		expect(view.where).toMatchObject({ terrain: "settled", facilities: ["market", "library"], label: "Milltown" });
		const before = (await sheetOf(ana, anaChar)).full.gold;
		await ok(ana, "POST", `${base}/downtime/do`, { characterId: anaChar, activityId: act.wages, times: 2 });
		expect((await sheetOf(ana, anaChar)).full.gold).toBe(before + 4);
		expect((await doIt(ana, { characterId: anaChar, activityId: act.sure })).status).toBe(400);
		// The DM may wave someone through.
		expect((await doIt(dm, { characterId: anaChar, activityId: act.sure })).status).toBe(200);
	});

	it("turns up what research can find in the library, and says so when there is nothing more", async () => {
		const entry = (await ok(dm, "POST", `${base}/lore`, { title: "The old mill", stages: [{ label: "Common talk", body: "It grinds." }, { label: "The truth", body: "ZZmilltruthZZ", researchDc: 1 }, { label: "Deeper", body: "ZZmilldeepZZ" }] })).id;
		const stages = (await dm.get(`${base}/lore`)).json.entries.find((e: any) => e.id === entry).stages;
		expect(stages[1].researchDc).toBe(1);
		// Nobody can research what they have never heard of.
		expect((await doIt(ana, { characterId: anaChar, activityId: act.research, entryId: entry })).status).toBe(400);
		await ok(dm, "POST", `${base}/lore/${entry}/reveal`, { stageId: stages[0].id, audience: "party" });
		expect((await ana.get(`${base}/downtime`)).json.entries.map((e: any) => e.title)).toContain("The old mill");
		expect((await ana.get(`${base}/lore`)).text).not.toContain("ZZmilltruthZZ");

		const found = await doIt(ana, { characterId: anaChar, activityId: act.research, entryId: entry });
		expect(found.json.detail.rolls[0]).toMatchObject({ dc: 1 });
		expect(found.json.detail.lines.join(" ")).toContain("The old mill");
		expect((await bo.get(`${base}/lore`)).text).toContain("ZZmilltruthZZ");
		// The last stage has no research difficulty: only the DM reveals it.
		const again = await doIt(ana, { characterId: anaChar, activityId: act.research, entryId: entry });
		expect(again.json.detail.rolls).toEqual([]);
		expect(again.json.detail.stories[0]).toContain("nothing beyond");
		expect((await bo.get(`${base}/lore`)).text).not.toContain("ZZmilldeepZZ");
	});
});

describe("crafting", () => {
	let recipe = "";
	let secret = "";
	let project = "";

	it("shows players only the recipes the party knows", async () => {
		recipe = (await ok(dm, "POST", `${base}/recipes`, { name: "Brew a tonic", known: true, def: { itemId: item.tonic, qty: 2, ingredients: [{ itemId: item.herb, qty: 2 }], tool: "herbalism-kit", facility: "", days: 3, gold: 4, note: "" } })).id;
		secret = (await ok(dm, "POST", `${base}/recipes`, { name: "ZZsecretrecipeZZ", known: false, def: { itemId: item.coin, qty: 1, ingredients: [], tool: "", facility: "", days: 1, gold: 0, note: "" } })).id;
		const view = await ana.get(`${base}/downtime`);
		expect(view.json.recipes.map((r: any) => r.name)).toEqual(["Brew a tonic"]);
		expect(view.text).not.toContain("ZZsecretrecipeZZ");
		expect((await ana.send("POST", `${base}/projects`, { characterId: anaChar, recipeId: secret })).status).toBe(404);
		// Learning it is an effect like any other.
		await ok(dm, "POST", `${base}/characters/${anaChar}/grant`, { effects: [{ type: "recipe", recipeId: secret }] });
		expect((await bo.get(`${base}/downtime`)).json.recipes.length).toBe(2);
	});

	it("needs the tool, the ingredients and the gold", async () => {
		expect((await ana.send("POST", `${base}/projects`, { characterId: anaChar, recipeId: recipe })).json.error).toContain("tool");
		await ok(dm, "PATCH", `${base}/characters/${anaChar}`, { tools: { "herbalism-kit": 4 } });
		const herbs = await held(anaChar, item.herb!);
		const gold = (await sheetOf(ana, anaChar)).full.gold;
		project = (await ok(ana, "POST", `${base}/projects`, { characterId: anaChar, recipeId: recipe })).id;
		expect(await held(anaChar, item.herb!)).toBe(herbs - 2);
		expect((await sheetOf(ana, anaChar)).full.gold).toBe(gold - 4);
		expect((await bo.send("POST", `${base}/projects`, { characterId: boChar, recipeId: recipe })).status).toBe(400);
	});

	it("takes days of work, from anyone able, and hands over what was made", async () => {
		const days = (await sheetOf(ana, anaChar)).full.days;
		expect(await ok(ana, "POST", `${base}/projects/${project}/work`, { characterId: anaChar, days: 2 })).toEqual({ done: 2, finished: false });
		expect((await bo.get(`${base}/downtime`)).json.projects[0]).toMatchObject({ name: "Brew a tonic", daysDone: 2, daysNeeded: 3, status: "active" });
		// Bo has no herbalism kit; once he does, his day finishes Ana's tonic.
		expect((await bo.send("POST", `${base}/projects/${project}/work`, { characterId: boChar, days: 1 })).status).toBe(400);
		await ok(dm, "PATCH", `${base}/characters/${boChar}`, { tools: { "herbalism-kit": 2 } });
		expect(await ok(bo, "POST", `${base}/projects/${project}/work`, { characterId: boChar, days: 5 })).toEqual({ done: 3, finished: true });
		expect((await sheetOf(ana, anaChar)).full.days).toBe(days - 2);
		expect(await held(anaChar, item.tonic!)).toBe(2);
		expect(await held(boChar, item.tonic!)).toBe(0);
		expect((await ana.send("POST", `${base}/projects/${project}/work`, { characterId: anaChar, days: 1 })).status).toBe(404);
	});
});

describe("the starter set", () => {
	it("comes in once, and not twice", async () => {
		expect((await ana.send("POST", `${base}/downtime/starter`)).status).toBe(403);
		const first = await ok(dm, "POST", `${base}/downtime/starter`);
		expect(first.items).toBeGreaterThan(8);
		expect(first.activities).toBeGreaterThan(4);
		expect(first.recipes).toBeGreaterThan(2);
		expect(await ok(dm, "POST", `${base}/downtime/starter`)).toEqual({ items: 0, activities: 0, recipes: 0 });
		// Every item named in the set was swapped for a real one.
		const view = (await dm.get(`${base}/downtime`)).json;
		const ids = new Set((await party(dm)).catalog.map((i: any) => i.id));
		const named: string[] = [];
		JSON.stringify(view, (k, v) => (k === "itemId" ? (named.push(v), v) : v));
		expect(named.length).toBeGreaterThan(20);
		expect(named.every((id) => ids.has(id))).toBe(true);
	});
});

describe("leaving", () => {
	it("puts what a character carried in the stash", async () => {
		const tonics = await held(anaChar, item.tonic!);
		const gold = (await sheetOf(ana, anaChar)).full.gold;
		const stash = (await party(dm)).stash.gold;
		await ok(ana, "DELETE", `${base}/characters/${anaChar}`);
		const now = await party(bo);
		expect(now.characters.map((ch: any) => ch.name)).toEqual(["Brunn"]);
		expect(now.stash.gold).toBe(stash + gold);
		expect(now.stash.items.find((i: any) => i.itemId === item.tonic).qty).toBe(tonics);
	});
});
