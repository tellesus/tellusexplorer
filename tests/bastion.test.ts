// Bastions in a campaign: proposing and approval, who can see and change what, building
// and laying out by actions, and turns that the DM calls and the server rolls.

import { beforeAll, describe, expect, it } from "vite-plus/test";
import { FACILITIES, SIDE, apply, artFor, freeSpot, newBastion, pieces, placeProblem, starterBastion } from "../src/modules/bastion/rules.ts";
import { type Client, ok, signIn } from "./helpers.ts";

let dm: Client;
let ana: Client;
let ben: Client;
let base = "";
let bid = "";

beforeAll(async () => {
	dm = await signIn("Bastion DM");
	ana = await signIn("Ana");
	ben = await signIn("Ben");
	const camp = await ok(dm, "POST", "/api/campaigns", { name: "Bastion test" });
	base = `/api/campaigns/${camp.id}`;
	for (const p of [ana, ben]) await ok(p, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "player" })).code}/accept`, {});
	bid = (await ok(ana, "POST", `${base}/bastions`, { name: "Rimwatch", character: "Ana's ranger", level: 5, pitch: "An old watchtower on the rim." })).id;
});

const get = async (c: Client): Promise<any> => (await c.get(`${base}/bastions/${bid}`)).json;
const act = async (c: Client, ...actions: unknown[]): Promise<{ status: number; json: any }> => {
	const cur = await get(dm);
	return c.send("POST", `${base}/bastions/${bid}/act`, { version: cur.version, actions });
};

describe("the plan", () => {
	it("gives every facility a square to stand on, and keeps them apart", () => {
		const b = starterBastion({ level: 9, gold: 5000 });
		expect(Object.keys(b.plan.placed).length).toBe(2);
		expect(apply(b, { type: "addSpecial", key: "smithy", id: "smithy1" }, { isDm: false })).toBe("");
		const smithy = pieces(b).find((p) => p.id === "smithy1")!;
		expect(smithy.side).toBe(SIDE.Roomy);
		const kitchen = b.basics[1]!;
		const k = b.plan.placed[kitchen.id]!;
		expect(placeProblem(b, "smithy1", { x: k.x + 1, y: k.y + 1, f: 0 })).toContain("in the way");
		expect(placeProblem(b, "smithy1", { x: b.plan.w - 2, y: 0, f: 0 })).toContain("edge");
		const spot = freeSpot(b, "smithy1")!;
		expect(apply(b, { type: "place", id: "smithy1", ...spot, r: 1 }, { isDm: false })).toBe("");
		expect(b.plan.placed.smithy1).toEqual({ ...spot, r: 1 });
		// The same spot on another floor is free once that floor exists.
		expect(placeProblem(b, "smithy1", { x: k.x, y: k.y, f: 1 })).toContain("floor");
		apply(b, { type: "addFloor", name: "Cellar" }, { isDm: false });
		expect(placeProblem(b, "smithy1", { x: k.x, y: k.y, f: 1 })).toBe("");
	});

	it("holds to slots, prerequisites and the treasury unless the DM waives them", () => {
		const b = newBastion({ level: 5, gold: 0 });
		expect(apply(b, { type: "addSpecial", key: "arcane-study" }, { isDm: false })).toContain("Arcane Focus");
		expect(apply(b, { type: "addSpecial", key: "library" }, { isDm: false })).toBe("");
		expect(apply(b, { type: "addSpecial", key: "smithy" }, { isDm: false })).toBe("");
		expect(apply(b, { type: "addSpecial", key: "armory" }, { isDm: false })).toContain("room for 2");
		expect(apply(b, { type: "addSpecial", key: "armory", force: true }, { isDm: false })).toContain("room for 2");
		expect(apply(b, { type: "addSpecial", key: "armory", force: true }, { isDm: true })).toBe("");
		expect(apply(b, { type: "addBasic", kind: "Parlor", space: "Roomy" }, { isDm: false })).toContain("1000 GP");
		expect(apply(b, { type: "addBasic", kind: "Parlor", space: "Roomy", free: true }, { isDm: false })).toContain("Only the DM");
		expect(apply(b, { type: "set", haunted: true }, { isDm: false })).toContain("Only the DM");
	});

	it("puts an enlarged facility back in the tray when it no longer fits", () => {
		const b = newBastion({ level: 5, gold: 5000 });
		b.plan.placed = {};
		apply(b, { type: "addSpecial", key: "garden", id: "g" }, { isDm: false });
		apply(b, { type: "place", id: "g", x: b.plan.w - 4, y: 0, f: 0, r: 0 }, { isDm: false });
		expect(apply(b, { type: "enlargeSpecial", id: "g" }, { isDm: false })).toBe("");
		expect(b.plan.placed.g).toBeUndefined();
		expect(pieces(b).find((p) => p.id === "g")!.side).toBe(SIDE.Vast);
	});

	it("knows every facility and looks for a picture without failing when there is none", () => {
		expect(FACILITIES.length).toBe(64);
		const a = artFor("smithy", "Roomy");
		expect(a === null || a.startsWith("/bastion/smithy-")).toBe(true);
		expect(artFor("no-such-thing", "Vast")).toBeNull();
	});
});

describe("a bastion in a campaign", () => {
	it("is a proposal only its owner and the DM can see", async () => {
		expect((await get(ana)).status).toBe("proposed");
		expect((await ben.get(`${base}/bastions/${bid}`)).status).toBe(404);
		expect((await ben.get(`${base}/bastions`)).json.bastions).toEqual([]);
		expect((await dm.get(`${base}/bastions`)).json.bastions.map((b: any) => b.name)).toEqual(["Rimwatch"]);
	});

	it("can be built and laid out before approval, by the owner alone", async () => {
		const paid = await act(ana, { type: "gold", amount: 3000, why: "From the Guild job" });
		expect(paid.status).toBe(200);
		expect(paid.json.data.gold).toBe(3000);
		const built = await act(ana, { type: "addSpecial", key: "smithy", id: "sm1", at: { x: 2, y: 2, f: 0, r: 0 } }, { type: "addSpecial", key: "library", id: "li1" });
		expect(built.status).toBe(200);
		expect(built.json.data.specials.map((s: any) => s.key)).toEqual(["smithy", "library"]);
		expect(built.json.data.plan.placed.sm1).toEqual({ x: 2, y: 2, f: 0, r: 0 });
		expect(built.json.data.plan.placed.li1).toBeUndefined();
		// Two facilities cannot share ground; nothing of a refused batch is kept.
		const clash = await act(ana, { type: "set", character: "Changed" }, { type: "place", id: "li1", x: 4, y: 4, f: 0, r: 0 });
		expect(clash.status).toBe(400);
		expect(clash.json.error).toContain("Smithy is in the way");
		expect((await get(ana)).data.character).toBe("Ana's ranger");
		expect((await act(ben, { type: "gold", amount: 99999 })).status).toBe(404);
		expect((await act(ana, { type: "nonsense" })).status).toBe(400);
	});

	it("refuses a change made from an old copy", async () => {
		const cur = await get(ana);
		const first = await ana.send("POST", `${base}/bastions/${bid}/act`, { version: cur.version, actions: [{ type: "place", id: "li1", x: 10, y: 2, f: 0, r: 0 }] });
		expect(first.status).toBe(200);
		const stale = await dm.send("POST", `${base}/bastions/${bid}/act`, { version: cur.version, actions: [{ type: "unplace", id: "li1" }] });
		expect(stale.status).toBe(409);
	});

	it("cannot take a turn until the DM approves it; then one turn is waiting", async () => {
		const cur = await get(ana);
		expect((await ana.send("POST", `${base}/bastions/${bid}/turn`, { version: cur.version, mode: "maintain" })).status).toBe(400);
		expect((await ana.send("POST", `${base}/bastions/${bid}/review`, { decision: "approve" })).status).toBe(403);
		await ok(dm, "POST", `${base}/bastions/${bid}/review`, { decision: "return", note: "Where is it?" });
		expect((await get(ana)).dmNote).toBe("Where is it?");
		await ok(ana, "PATCH", `${base}/bastions/${bid}`, { pitch: "On the rim, a mile north of Blue Bend.", resubmit: true });
		expect((await get(ana)).status).toBe("proposed");
		await ok(dm, "POST", `${base}/bastions/${bid}/review`, { decision: "approve" });
		const seen = (await ben.get(`${base}/bastions/${bid}`)).json;
		expect(seen.status).toBe("approved");
		expect(seen.canEdit).toBe(false);
		expect(seen.turnsWaiting).toBe(1);
		expect(seen.dmNote).toBe("");
	});

	it("runs a turn on the server, then waits for the DM to call the next", async () => {
		let cur = await get(ana);
		const smithy = cur.data.specials.find((s: any) => s.key === "smithy");
		const turn = await ana.send("POST", `${base}/bastions/${bid}/turn`, { version: cur.version, mode: "orders", days: 300, orders: { [smithy.id]: { opt: 0, input: { what: "Horseshoes", days: 7, cost: 20 } } } });
		expect(turn.text).toContain("lines");
		expect(turn.json.lines.join(" ")).toContain("Horseshoes");
		expect(turn.json.bastion.data.turn).toBe(1);
		// A player cannot say how many days passed: the first turn starts at day 0.
		expect(turn.json.bastion.data.day).toBe(0);
		expect(turn.json.bastion.data.gold).toBe(2980);
		expect(turn.json.bastion.turnsWaiting).toBe(0);
		cur = await get(ana);
		expect((await ana.send("POST", `${base}/bastions/${bid}/turn`, { version: cur.version, mode: "maintain" })).status).toBe(400);
		expect((await ana.send("POST", `${base}/bastions/turn`, {})).status).toBe(403);
		expect((await ok(dm, "POST", `${base}/bastions/turn`, {})).turn).toBe(1);
		expect((await get(ana)).turnsWaiting).toBe(1);
		const second = await ana.send("POST", `${base}/bastions/${bid}/turn`, { version: cur.version, mode: "maintain" });
		expect(second.text).toContain("lines");
		expect(second.json.bastion.data.day).toBe(7);
		expect(second.json.lines.join(" ")).toContain("Added to stores");
		expect(second.json.lines.some((l: string) => l.startsWith("Event ("))).toBe(true);
		const timeline = (await ben.get(`${base}/events`)).text;
		expect(timeline).toContain("Rimwatch: bastion turn 2");
	});

	it("lets an owner withdraw a proposal but not raze an approved bastion", async () => {
		const draft = (await ok(ben, "POST", `${base}/bastions`, { name: "Ben's folly" })).id;
		expect((await ben.send("DELETE", `${base}/bastions/${draft}`)).status).toBe(200);
		expect((await ana.send("DELETE", `${base}/bastions/${bid}`)).status).toBe(403);
		const made = await ok(dm, "POST", `${base}/bastions`, { name: "Guild hall", ownerId: ben.userId });
		expect(made.status).toBe("approved");
		expect((await ben.get(`${base}/bastions/${made.id}`)).json.canEdit).toBe(true);
	});

	it("marks a bastion on the hex map, and shows it only on ground the party knows", async () => {
		const world = (await ok(dm, "POST", `${base}/maps`, { name: "World", kind: "hex", cols: 6, rows: 5 })).id;
		await ok(dm, "POST", `${base}/maps/${world}/reveal`, { cells: [{ col: 1, row: 1 }], stage: 3 });
		const site = (c: Client, id: string, at: unknown): Promise<{ status: number; text: string; json: any }> => c.send("POST", `${base}/bastions/${id}/site`, { at });
		const marks = async (c: Client): Promise<any[]> => (await c.get(`${base}/maps/${world}`)).json.bastions;

		// A player can build only where the party has been, and cannot tell dark ground from none at all.
		expect((await site(ana, bid, { mapId: world, col: 4, row: 4 })).text).toContain("not found that ground");
		expect((await site(ana, bid, { mapId: world, col: 40, row: 4 })).text).toContain("not found that ground");
		expect((await site(ben, bid, { mapId: world, col: 1, row: 1 })).status).toBe(403);
		expect((await site(ana, bid, { mapId: world, col: 1, row: 1 })).status).toBe(200);
		expect(await marks(ben)).toMatchObject([{ id: bid, name: "Rimwatch", col: 1, row: 1, proposed: false, mine: false }]);
		expect((await marks(ana))[0].mine).toBe(true);
		expect((await get(ben)).at).toEqual({ mapId: world, mapName: "World", col: 1, row: 1 });

		// Moved by the DM to ground the party has not seen, it drops off the players' map and out of what they are told.
		expect((await site(dm, bid, { mapId: world, col: 4, row: 4 })).status).toBe(200);
		expect(await marks(ben)).toEqual([]);
		expect((await get(ana)).at).toBeNull();
		expect((await ana.get(`${base}/bastions`)).json.bastions.find((b: any) => b.id === bid).at).toBeNull();
		expect(await marks(dm)).toMatchObject([{ id: bid, col: 4, row: 4 }]);
		expect((await site(dm, bid, { mapId: world, col: 9, row: 9 })).status).toBe(400);

		// A proposal's marker is for its owner and the DM.
		const draft = (await ok(ben, "POST", `${base}/bastions`, { name: "Ben's dig" })).id;
		expect((await site(ben, draft, { mapId: world, col: 1, row: 1 })).status).toBe(200);
		expect(await marks(ana)).toEqual([]);
		expect(await marks(ben)).toMatchObject([{ id: draft, proposed: true, mine: true }]);
		expect((await marks(dm)).length).toBe(2);

		// A map behind a place nobody has found does not exist to a player.
		const vault = (await ok(dm, "POST", `${base}/maps/${world}/places`, { kind: "site", name: "Vault", col: 2, row: 2 })).id;
		const inner = (await ok(dm, "POST", `${base}/maps`, { name: "Under the vault", kind: "hex", cols: 3, rows: 3, parentPlaceId: vault })).id;
		expect((await site(ana, bid, { mapId: inner, col: 0, row: 0 })).status).toBe(404);
		expect((await site(dm, bid, { mapId: inner, col: 0, row: 0 })).status).toBe(200);
		expect((await get(ana)).at).toBeNull();

		// Taken off the map, or left behind when its map is deleted.
		expect((await site(ana, bid, null)).status).toBe(200);
		expect((await get(dm)).at).toBeNull();
		await ok(dm, "POST", `${base}/bastions/${bid}/site`, { at: { mapId: inner, col: 1, row: 1 } });
		await ok(dm, "DELETE", `${base}/maps/${inner}`);
		expect((await get(dm)).at).toBeNull();
	});
});

describe("a bastion brought in from Bastionmaker", () => {
	// As Bastionmaker saved it: the map is painted square by square, and walls are squares too.
	const save = (over: object = {}): any => ({
		v: 1,
		name: "House Zel",
		player: "",
		character: "NPC",
		level: 9,
		traits: { martial: true },
		memberships: [],
		gold: 1200,
		settings: { turnDays: 7, haunted: false },
		turn: 2,
		day: 7,
		basics: [
			{ id: "bed", type: "Bedroom", space: "Cramped", label: "Hole" },
			{ id: "kit", type: "Kitchen", space: "Roomy", label: "" },
		],
		specials: [
			{ id: "sm", key: "smithy", label: "Makers Mark", enlarged: false, haunted: false, config: {}, hirelings: ["Roc"], order: null, offline: 0 },
			{ id: "ga", key: "garden", label: "", enlarged: false, haunted: false, config: { types: ["Herb"] }, hirelings: [], order: { opt: 0, order: "Harvest", name: "Garden Growth", daysLeft: 7, total: 7, cost: 0, what: "", size: "", value: 0, issued: 2 }, offline: 0 },
		],
		extraDefenders: 0,
		walls: { built: 0, queue: [], enclosed: false },
		inventory: [{ id: "i1", text: "Rope" }],
		effects: [],
		flags: {},
		notes: "",
		log: [{ t: 1, d: 0, k: "build", m: "Added special facility: Smithy." }],
		pending: null,
		map: { floors: [{ name: "Ground floor", cells: { "3,2": "bed", "4,2": "bed", "3,3": "bed", "10,5": "kit", "10,6": "sm", "0,0": "wall", "99,99": "ga" } }, { name: "Cellar", cells: {} }] },
		...over,
	});

	it("keeps everything and stands each room on the plan without overlap", async () => {
		const made = await ok(dm, "POST", `${base}/bastions/import`, { data: save(), ownerId: ana.userId });
		const got = (await ana.get(`${base}/bastions/${made.id}`)).json;
		expect(got.status).toBe("approved");
		expect(got.mine).toBe(true);
		expect(got.name).toBe("House Zel");
		const b = got.data;
		expect(b.gold).toBe(1200);
		expect(b.turn).toBe(2);
		expect(b.inventory.map((i: any) => i.text)).toEqual(["Rope"]);
		expect(b.specials.map((s: any) => [s.key, s.label])).toEqual([["smithy", "Makers Mark"], ["garden", ""]]);
		expect(b.specials[1].order.name).toBe("Garden Growth");
		expect(b.map).toBeUndefined();
		expect(b.plan.floors).toEqual(["Ground floor", "Cellar"]);
		// Painted rooms stand where their squares began; one painted off the grounds is pulled back in.
		expect(b.plan.placed.bed).toEqual({ x: 3, y: 2, f: 0, r: 0 });
		expect(b.plan.placed.kit).toEqual({ x: 10, y: 5, f: 0, r: 0 });
		const all = pieces(b);
		expect(Object.keys(b.plan.placed).sort()).toEqual(all.map((p) => p.id).sort());
		for (const p of all) expect(placeProblem(b, p.id, b.plan.placed[p.id])).toBe("");
		// It owes nothing for the turns it took elsewhere.
		expect(got.turnsWaiting).toBe(0);
	});

	it("gives one that never took a turn its first turn", async () => {
		const made = await ok(dm, "POST", `${base}/bastions/import`, { data: save({ name: "Fresh", turn: 0, day: 0 }) });
		expect((await dm.get(`${base}/bastions/${made.id}`)).json.turnsWaiting).toBe(1);
	});

	it("is for the DM, and refuses what this site does not know", async () => {
		expect((await ana.send("POST", `${base}/bastions/import`, { data: save() })).status).toBe(403);
		const s = save();
		s.specials[0].key = "no-such-facility";
		const bad = await dm.send("POST", `${base}/bastions/import`, { data: s });
		expect(bad.status).toBe(400);
		expect((await dm.send("POST", `${base}/bastions/import`, { data: save(), ownerId: "nobody" })).status).toBe(400);
		expect((await dm.send("POST", `${base}/bastions/import`, { data: { name: "Half a save" } })).status).toBe(400);
	});
});

describe("a bastion changing hands", () => {
	let cy: Client;
	let watcher: Client;
	let gate = "";
	const found = async (who: Client, name: string): Promise<string> => (await ok(dm, "POST", `${base}/bastions`, { name, ownerId: who.userId })).id;
	const see = async (c: Client, id: string): Promise<any> => (await c.get(`${base}/bastions/${id}`)).json;

	beforeAll(async () => {
		cy = await signIn("Cy");
		watcher = await signIn("Watcher");
		await ok(cy, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "player" })).code}/accept`, {});
		await ok(watcher, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "spectator" })).code}/accept`, {});
		gate = await found(ana, "Gatehouse");
	});

	it("is offered by its owner and passes over, whole, when the other accepts", async () => {
		const cur = await see(dm, gate);
		await ok(dm, "POST", `${base}/bastions/${gate}/act`, { version: cur.version, actions: [{ type: "gold", amount: 750, why: "A windfall" }, { type: "set", notes: "The cellar key is under the third step." }] });
		expect((await ben.send("POST", `${base}/bastions/${gate}/offer`, { to: cy.userId })).status).toBe(403);
		expect((await ana.send("POST", `${base}/bastions/${gate}/offer`, { to: ana.userId })).status).toBe(400);
		expect((await ana.send("POST", `${base}/bastions/${gate}/offer`, { to: watcher.userId })).status).toBe(400);
		expect((await ana.send("POST", `${base}/bastions/${gate}/offer`, { to: "nobody" })).status).toBe(400);
		await ok(ana, "POST", `${base}/bastions/${gate}/offer`, { to: ben.userId, note: "You will make better use of it." });

		// The owner, the person offered it and the DM know; nobody else does.
		expect((await see(ben, gate)).offer).toMatchObject({ toId: ben.userId, toName: "Ben", note: "You will make better use of it.", want: null, toMe: true });
		expect((await see(ana, gate)).offer).toMatchObject({ toName: "Ben", toMe: false });
		expect((await see(dm, gate)).offer).toMatchObject({ toName: "Ben", toMe: false });
		expect((await see(cy, gate)).offer).toBeNull();
		expect((await cy.get(`${base}/bastions`)).json.bastions.find((b: any) => b.id === gate).offer).toBeNull();
		expect((await ben.get(`${base}/bastions`)).json.bastions.find((b: any) => b.id === gate).offer.toMe).toBe(true);
		// Until it is accepted, nothing has changed.
		expect((await see(ben, gate)).canEdit).toBe(false);
		expect((await see(ben, gate)).data.notes).toBe("");

		for (const c of [ana, cy]) expect((await c.send("POST", `${base}/bastions/${gate}/offer/accept`, {})).status).toBe(403);
		expect((await watcher.send("POST", `${base}/bastions/${gate}/offer/accept`, {})).status).toBe(403);
		await ok(ben, "POST", `${base}/bastions/${gate}/offer/accept`, {});

		const bens = await see(ben, gate);
		expect(bens).toMatchObject({ ownerId: ben.userId, ownerName: "Ben", mine: true, canEdit: true, offer: null, turnsWaiting: 1 });
		expect(bens.data.gold).toBe(750);
		expect(bens.data.notes).toBe("The cellar key is under the third step.");
		expect(bens.data.log.at(-1).m).toBe("Ana handed this bastion to Ben.");
		const anas = await see(ana, gate);
		expect(anas).toMatchObject({ mine: false, canEdit: false });
		expect(anas.data.notes).toBe("");
		expect((await ana.send("POST", `${base}/bastions/${gate}/act`, { version: anas.version, actions: [{ type: "gold", amount: -750, why: "Mine" }] })).status).toBe(403);
		expect((await ben.send("POST", `${base}/bastions/${gate}/offer/accept`, {})).status).toBe(403);
		const news = (await cy.get(`${base}/events`)).json.events.map((e: any) => e.summary);
		expect(news).toContain("Ana handed the bastion Gatehouse to Ben.");
		expect(news.some((s: string) => s.includes("offered"))).toBe(false);
	});

	it("can be turned down, or taken back", async () => {
		await ok(ben, "POST", `${base}/bastions/${gate}/offer`, { to: ana.userId });
		expect((await cy.send("DELETE", `${base}/bastions/${gate}/offer`)).status).toBe(403);
		await ok(ana, "DELETE", `${base}/bastions/${gate}/offer`);
		expect(await see(ben, gate)).toMatchObject({ ownerId: ben.userId, offer: null });
		expect((await ana.send("POST", `${base}/bastions/${gate}/offer/accept`, {})).status).toBe(403);

		await ok(ben, "POST", `${base}/bastions/${gate}/offer`, { to: ana.userId });
		await ok(ben, "POST", `${base}/bastions/${gate}/offer`, { to: cy.userId });
		expect((await see(ana, gate)).offer).toBeNull();
		expect((await see(cy, gate)).offer.toMe).toBe(true);
		await ok(ben, "DELETE", `${base}/bastions/${gate}/offer`);
		expect((await cy.send("POST", `${base}/bastions/${gate}/offer/accept`, {})).status).toBe(403);
		expect((await ben.send("DELETE", `${base}/bastions/${gate}/offer`)).status).toBe(400);
		// The DM can end an offer too.
		await ok(ben, "POST", `${base}/bastions/${gate}/offer`, { to: cy.userId });
		await ok(dm, "DELETE", `${base}/bastions/${gate}/offer`);
		expect((await see(ben, gate)).offer).toBeNull();
	});

	it("can be traded for one of theirs, and both change owners together", async () => {
		const mill = await found(ana, "Mill");
		const forge = await found(cy, "Forge");
		// Only a standing bastion of the other person can be asked for.
		expect((await ana.send("POST", `${base}/bastions/${mill}/offer`, { to: ben.userId, wantId: forge })).status).toBe(400);
		expect((await ana.send("POST", `${base}/bastions/${mill}/offer`, { to: ben.userId, wantId: "nothing" })).status).toBe(400);
		await ok(ana, "POST", `${base}/bastions/${mill}/offer`, { to: ben.userId, wantId: gate });
		expect((await see(ben, mill)).offer).toMatchObject({ toMe: true, want: { id: gate, name: "Gatehouse" } });
		await ok(ben, "POST", `${base}/bastions/${mill}/offer/accept`, {});
		expect(await see(ben, mill)).toMatchObject({ ownerId: ben.userId, mine: true, canEdit: true, offer: null });
		expect(await see(ana, gate)).toMatchObject({ ownerId: ana.userId, mine: true, canEdit: true, offer: null });
		expect((await see(ana, gate)).data.log.at(-1).m).toBe("Ben handed this bastion to Ana, in exchange for Mill.");
		expect((await cy.get(`${base}/events`)).json.events.map((e: any) => e.summary)).toContain("Ana and Ben traded bastions: Mill for Gatehouse.");

		// A trade is off once the bastion asked for has gone elsewhere.
		await ok(cy, "POST", `${base}/bastions/${forge}/offer`, { to: ana.userId, wantId: gate });
		await ok(dm, "POST", `${base}/bastions/${gate}/give`, { to: ben.userId });
		expect((await see(cy, forge)).offer).toBeNull();
		expect((await ana.send("POST", `${base}/bastions/${forge}/offer/accept`, {})).status).toBe(403);
		expect((await see(cy, forge)).ownerId).toBe(cy.userId);
	});

	it("is the DM's to give outright, standing or not", async () => {
		const hall = (await ok(dm, "POST", `${base}/bastions`, { name: "Hall of Echoes", character: "An old lord", level: 9 })).id;
		expect((await see(dm, hall)).mine).toBe(true);
		expect((await ana.send("POST", `${base}/bastions/${hall}/give`, { to: ana.userId })).status).toBe(403);
		expect((await dm.send("POST", `${base}/bastions/${hall}/give`, { to: dm.userId })).status).toBe(400);
		expect((await dm.send("POST", `${base}/bastions/${hall}/give`, { to: watcher.userId })).status).toBe(400);
		expect((await dm.send("POST", `${base}/bastions/${hall}/give`, { to: "nobody" })).status).toBe(400);
		await ok(dm, "POST", `${base}/bastions/${hall}/give`, { to: ana.userId });
		const anas = await see(ana, hall);
		expect(anas).toMatchObject({ ownerId: ana.userId, ownerName: "Ana", mine: true, canEdit: true, status: "approved", turnsWaiting: 1 });
		expect(anas.data.log.at(-1).m).toBe("The DM gave this bastion to Ana.");
		expect((await ok(ana, "POST", `${base}/bastions/${hall}/act`, { version: anas.version, actions: [{ type: "set", character: "Ana's ranger" }] })).data.character).toBe("Ana's ranger");
		// The DM gives it without waiting on an offer the owner had out.
		await ok(ana, "POST", `${base}/bastions/${hall}/offer`, { to: cy.userId });
		await ok(dm, "POST", `${base}/bastions/${hall}/give`, { to: ben.userId });
		expect(await see(ben, hall)).toMatchObject({ ownerId: ben.userId, offer: null });
		expect((await cy.send("POST", `${base}/bastions/${hall}/offer/accept`, {})).status).toBe(403);

		// A proposal can be given too, but not offered: it stays a proposal, now the other player's.
		const idea = (await ok(ana, "POST", `${base}/bastions`, { name: "Half an idea" })).id;
		expect((await ana.send("POST", `${base}/bastions/${idea}/offer`, { to: ben.userId })).status).toBe(400);
		expect((await ben.get(`${base}/bastions/${idea}`)).status).toBe(404);
		await ok(dm, "POST", `${base}/bastions/${idea}/give`, { to: ben.userId });
		expect(await see(ben, idea)).toMatchObject({ status: "proposed", mine: true, canEdit: true });
		expect((await ana.get(`${base}/bastions/${idea}`)).status).toBe(404);
		// The DM cannot found one for someone who only watches.
		expect((await dm.send("POST", `${base}/bastions`, { name: "For a watcher", ownerId: watcher.userId })).status).toBe(400);
	});
});
