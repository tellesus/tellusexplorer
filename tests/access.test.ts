// Who may do what: the DM's tools refuse players, strangers see nothing, invitations expire.

import { exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vite-plus/test";
import { type Client, ok, signIn } from "./helpers.ts";

let dm: Client;
let player: Client;
let watcher: Client;
let stranger: Client;
let base = "";
let mapId = "";
let placeId = "";
let entryId = "";
let stageId = "";

beforeAll(async () => {
	dm = await signIn("Owner");
	player = await signIn("Player");
	watcher = await signIn("Watcher");
	stranger = await signIn("Stranger");
	const camp = await ok(dm, "POST", "/api/campaigns", { name: "Access test" });
	base = `/api/campaigns/${camp.id}`;
	await ok(player, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "player" })).code}/accept`, {});
	await ok(watcher, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "spectator" })).code}/accept`, {});
	mapId = (await ok(dm, "POST", `${base}/maps`, { name: "World", kind: "hex", cols: 4, rows: 4 })).id;
	placeId = (await ok(dm, "POST", `${base}/maps/${mapId}/places`, { kind: "site", name: "Ruin", col: 1, row: 1 })).id;
	entryId = (await ok(dm, "POST", `${base}/lore`, { title: "Entry", stages: [{ body: "text" }] })).id;
	stageId = (await dm.get(`${base}/lore`)).json.entries[0].stages[0].id;
});

describe("the DM's tools", () => {
	const dmOnly = (): Array<[string, string, unknown?]> => [
		["PATCH", "", { name: "Mine now" }],
		["GET", "/invites"],
		["POST", "/invites", { role: "player" }],
		["GET", "/export"],
		["POST", "/sessions/start", {}],
		["POST", "/sessions/end", {}],
		["POST", "/maps", { name: "X", kind: "hex" }],
		["PATCH", `/maps/${mapId}`, { name: "X" }],
		["DELETE", `/maps/${mapId}`],
		["PUT", `/maps/${mapId}/hexes`, { hexes: [{ col: 0, row: 0, terrain: "forest" }] }],
		["POST", `/maps/${mapId}/reveal`, { cells: [{ col: 0, row: 0 }], stage: 4 }],
		["POST", `/maps/${mapId}/party`, { at: { col: 0, row: 0 } }],
		["POST", `/maps/${mapId}/places`, { kind: "site", name: "X", col: 0, row: 0 }],
		["PATCH", `/places/${placeId}`, { name: "X" }],
		["DELETE", `/places/${placeId}`],
		["POST", `/places/${placeId}/stage`, { stage: 2 }],
		["POST", `/maps/${mapId}/tiles/begin`],
		["POST", "/lore", { title: "X", stages: [{ body: "x" }] }],
		["PATCH", `/lore/${entryId}`, { title: "X", stages: [{ body: "x" }] }],
		["DELETE", `/lore/${entryId}`],
		["POST", `/lore/${entryId}/reveal`, { stageId, audience: "party" }],
		["POST", "/lore/import-pack", { pack: "tellus" }],
		["POST", "/journal", { kind: "recap", body: "A recap by a player." }],
	];

	it("refuse players and spectators", async () => {
		for (const who of [player, watcher]) {
			for (const [method, path, body] of dmOnly()) {
				const r = method === "GET" ? await who.get(`${base}${path}`) : await who.send(method, `${base}${path}`, body);
				expect(`${method} ${path} -> ${r.status}`).toBe(`${method} ${path} -> 403`);
			}
		}
		// Nothing above took effect.
		const camp = (await dm.get(base)).json;
		expect(camp.name).toBe("Access test");
		expect((await dm.get(`${base}/maps/${mapId}`)).json.hexes).toEqual([]);
		expect((await player.get(`${base}/lore`)).json.entries).toEqual([]);
	});

	it("do not exist for someone outside the campaign, or signed out", async () => {
		for (const [method, path, body] of dmOnly()) {
			const r = method === "GET" ? await stranger.get(`${base}${path}`) : await stranger.send(method, `${base}${path}`, body);
			expect(`${method} ${path} -> ${r.status}`).toBe(`${method} ${path} -> 404`);
		}
		for (const p of ["", "/maps", `/maps/${mapId}`, "/lore", "/journal", "/events"]) {
			expect((await stranger.get(`${base}${p}`)).status).toBe(404);
			expect((await exports.default.fetch(`http://localhost${base}${p}`)).status).toBe(401);
		}
		expect((await stranger.get("/api/campaigns")).json.campaigns).toEqual([]);
	});

	it("refuse a change that does not carry the app's header", async () => {
		const res = await player.raw(`${base}/journal`);
		expect(res.status).toBe(200);
		const cookie = (await exports.default.fetch("http://localhost/api/auth/dev", { method: "POST", headers: { "X-TX": "1", "Content-Type": "application/json" }, body: JSON.stringify({ name: "Owner" }) })).headers.get("Set-Cookie")!.split(";")[0]!;
		const forged = await exports.default.fetch(`http://localhost${base}`, { method: "PATCH", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Forged" }) });
		expect(forged.status).toBe(403);
		expect((await dm.get(base)).json.name).toBe("Access test");
	});
});

describe("spectators", () => {
	it("read but do not write", async () => {
		expect((await watcher.get(`${base}/maps/${mapId}`)).status).toBe(200);
		expect((await watcher.send("POST", `${base}/journal`, { body: "hello" })).status).toBe(403);
		expect((await watcher.send("POST", `${base}/maps/${mapId}/notes`, { col: 0, row: 0, text: "hello" })).status).toBe(403);
		expect((await player.send("POST", `${base}/journal`, { body: "hello" })).status).toBe(200);
	});
});

describe("notes and journals", () => {
	it("belong to their authors", async () => {
		const mine = (await ok(player, "POST", `${base}/journal`, { body: "Player's own." })).id;
		const other = await signIn("Second Player");
		await ok(other, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "player" })).code}/accept`, {});
		expect((await other.send("PATCH", `${base}/journal/${mine}`, { body: "Defaced." })).status).toBe(403);
		expect((await other.send("DELETE", `${base}/journal/${mine}`)).status).toBe(403);
		expect((await dm.send("DELETE", `${base}/journal/${mine}`)).status).toBe(403);
		expect((await player.send("PATCH", `${base}/journal/${mine}`, { body: "Edited." })).status).toBe(200);
		const note = (await ok(player, "POST", `${base}/maps/${mapId}/notes`, { col: 0, row: 0, text: "Mine." })).id;
		expect((await other.send("DELETE", `${base}/notes/${note}`)).status).toBe(403);
		expect((await dm.send("DELETE", `${base}/notes/${note}`)).status).toBe(200);
	});
});

describe("invitations", () => {
	it("stop working when revoked or used up, and joining twice is harmless", async () => {
		const once = (await ok(dm, "POST", `${base}/invites`, { role: "player", maxUses: 1 })).code;
		const a = await signIn("Joiner A");
		const b = await signIn("Joiner B");
		expect((await a.get(`/api/invites/${once}`)).json).toEqual({ campaignName: "Access test", role: "player" });
		await ok(a, "POST", `/api/invites/${once}/accept`, { displayName: "Ay" });
		expect((await b.send("POST", `/api/invites/${once}/accept`, {})).status).toBe(404);
		expect((await b.get(base)).status).toBe(404);
		const members = (await dm.get(base)).json.members;
		expect(members.filter((m: any) => m.name === "Ay")).toHaveLength(1);

		const open = (await ok(dm, "POST", `${base}/invites`, { role: "player" })).code;
		await ok(a, "POST", `/api/invites/${open}/accept`, {});
		expect((await dm.get(base)).json.members.filter((m: any) => m.name === "Ay")).toHaveLength(1);
		await ok(dm, "DELETE", `${base}/invites/${open}`);
		expect((await b.send("POST", `/api/invites/${open}/accept`, {})).status).toBe(404);
		expect((await b.get(`/api/invites/nonsense`)).status).toBe(404);
	});

	it("cannot hand out the owner's chair", async () => {
		expect((await dm.send("POST", `${base}/invites`, { role: "owner" })).status).toBe(400);
		const owner = (await dm.get(base)).json.members.find((m: any) => m.role === "owner");
		expect((await dm.send("PATCH", `${base}/members/${owner.userId}`, { role: "player" })).status).toBe(400);
		expect((await dm.send("DELETE", `${base}/members/${owner.userId}`)).status).toBe(400);
		expect((await player.send("PATCH", `${base}/members/${player.userId}`, { role: "dm" })).status).toBe(403);
		expect((await player.send("PATCH", `${base}/members/${player.userId}`, { displayName: "Renamed" })).status).toBe(200);
	});
});

describe("moving the party", () => {
	it("reveals the hex it arrives in and brings the hexes around into sight", async () => {
		const id = (await ok(dm, "POST", `${base}/maps`, { name: "Walkabout", kind: "hex", cols: 5, rows: 5 })).id;
		await ok(dm, "POST", `${base}/maps/${id}/party`, { at: { col: 2, row: 2 }, reveal: true });
		const m = (await player.get(`${base}/maps/${id}`)).json;
		expect(m.party).toEqual({ col: 2, row: 2, placeId: null });
		expect(m.hexes).toHaveLength(7);
		expect(m.hexes.find((h: any) => h.col === 2 && h.row === 2).stage).toBe(3);
		expect(m.hexes.filter((h: any) => h.stage === 2)).toHaveLength(6);
		// Walking on never lowers what is already known.
		await ok(dm, "POST", `${base}/maps/${id}/party`, { at: { col: 3, row: 2 }, reveal: true });
		const after = (await player.get(`${base}/maps/${id}`)).json;
		expect(after.hexes.find((h: any) => h.col === 2 && h.row === 2).stage).toBe(3);
		expect((await dm.send("POST", `${base}/maps/${id}/party`, { at: { col: 9, row: 9 } })).status).toBe(400);
		// A corner hex has fewer neighbours on the map.
		await ok(dm, "POST", `${base}/maps/${id}/party`, { at: { col: 0, row: 0 }, reveal: true });
		expect((await dm.get(`${base}/maps/${id}`)).json.hexes.every((h: any) => h.col >= 0 && h.row >= 0 && h.col < 5 && h.row < 5)).toBe(true);
	});
});
