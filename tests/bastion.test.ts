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
