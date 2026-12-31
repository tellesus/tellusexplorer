// Word reaching the outside: the campaign's Discord channel, and the pages people have open.
// Discord is never really called: the outgoing request is caught here and looked at.

import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { isDiscordWebhook, newsGroupOf } from "../src/shared/discord.ts";
import { type Client, ok, signIn } from "./helpers.ts";

const HOOK = "https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-";

let dm: Client;
let ana: Client;
let base = "";
let cid = "";
const posted: Array<{ url: string; body: any }> = [];
const realFetch = globalThis.fetch;
let discordStatus = 204;

const settle = async (n: number): Promise<void> => {
	for (let i = 0; i < 40 && posted.length < n; i++) await new Promise((r) => setTimeout(r, 10));
	await new Promise((r) => setTimeout(r, 30));
};

beforeAll(async () => {
	globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
		if (!url.startsWith("https://discord")) throw new Error(`unexpected outside call to ${url}`);
		posted.push({ url, body: JSON.parse(String(init?.body ?? "{}")) });
		return new Response(null, { status: discordStatus });
	}) as typeof fetch;
	dm = await signIn("Live DM");
	ana = await signIn("Live Ana");
	cid = (await ok(dm, "POST", "/api/campaigns", { name: "Live test" })).id;
	base = `/api/campaigns/${cid}`;
	await ok(ana, "POST", `/api/invites/${(await ok(dm, "POST", `${base}/invites`, { role: "player" })).code}/accept`, {});
});
afterAll(() => {
	globalThis.fetch = realFetch;
});

describe("the Discord channel", () => {
	it("accepts only a real Discord webhook address", () => {
		expect(isDiscordWebhook(HOOK)).toBe(true);
		expect(isDiscordWebhook(`${HOOK}?thread_id=123456789012345678`)).toBe(true);
		expect(isDiscordWebhook(HOOK.replace("discord.com", "discordapp.com"))).toBe(true);
		for (const bad of ["", "http://discord.com/api/webhooks/123456/abcdefghijklmnopqrstuvwxyz", "https://discord.com.evil.example/api/webhooks/123456/abcdefghijklmnopqrstuvwxyz", "https://evil.example/?https://discord.com/api/webhooks/123456/abcdefghijklmnopqrstuvwxyz", `${HOOK}/../../users/@me`, `${HOOK}?wait=true`, "https://discord.com/api/users/@me"])
			expect(isDiscordWebhook(bad)).toBe(false);
		expect(newsGroupOf("lore.shared")).toBe("lore");
		expect(newsGroupOf("party.moved")).toBe("map");
		expect(newsGroupOf("something.else")).toBeNull();
	});

	it("is the DM's to connect, and its address is never sent back", async () => {
		expect((await ana.get(`${base}/discord`)).status).toBe(403);
		expect((await ana.send("PUT", `${base}/discord`, { webhook: HOOK })).status).toBe(403);
		expect((await ana.send("POST", `${base}/discord/test`, {})).status).toBe(403);
		expect((await dm.get(`${base}/discord`)).json).toEqual({ set: false, webhookId: "", quiet: [] });
		expect((await dm.send("POST", `${base}/discord/test`, {})).status).toBe(400);
		const bad = await dm.send("PUT", `${base}/discord`, { webhook: "https://example.com/hook" });
		expect(bad.status).toBe(400);
		await ok(dm, "PUT", `${base}/discord`, { webhook: HOOK });
		const seen = await dm.get(`${base}/discord`);
		expect(seen.json).toEqual({ set: true, webhookId: "123456789012345678", quiet: [] });
		expect(seen.text).not.toContain("abcdefghij");
		// Nor is it in anything else the DM or a player can fetch, the backup included.
		for (const path of ["", "/events", "/export"]) expect((await dm.get(`${base}${path}`)).text).not.toContain("abcdefghij");
		expect((await ana.get(base)).text).not.toContain("webhook");
	});

	it("is sent a test message on request, and says so when Discord refuses", async () => {
		posted.length = 0;
		await ok(dm, "POST", `${base}/discord/test`, {});
		expect(posted).toHaveLength(1);
		expect(posted[0]!.url).toBe(HOOK);
		expect(posted[0]!.body).toMatchObject({ username: "Live test", allowed_mentions: { parse: [] } });
		expect(posted[0]!.body.content).toContain("A test from Live test");
		discordStatus = 404;
		const gone = await dm.send("POST", `${base}/discord/test`, {});
		expect(gone.status).toBe(400);
		expect(gone.json.error).toContain("no longer exists");
		discordStatus = 204;
	});

	it("hears what the whole party is told, and nothing else", async () => {
		posted.length = 0;
		// For the DM alone: a new faction nobody has heard of.
		const faction = (await ok(dm, "POST", `${base}/factions`, { name: "ZZsecretfactionZZ" })).id;
		// For one player alone.
		const entry = (await ok(dm, "POST", `${base}/lore`, { title: "ZZprivateloreZZ", stages: [{ label: "", body: "x" }] })).id;
		const stage = (await dm.get(`${base}/lore`)).json.entries.find((e: any) => e.id === entry).stages[0].id;
		await ok(dm, "POST", `${base}/lore/${entry}/reveal`, { stageId: stage, audience: ana.userId });
		// For everyone.
		await ok(ana, "POST", `${base}/leads`, { title: "Follow the @everyone river" });
		await settle(1);
		expect(posted.map((p) => p.body.content)).toEqual(["Live Ana added a lead to the board: Follow the @everyone river."]);
		expect(posted[0]!.body.allowed_mentions).toEqual({ parse: [] });
		expect(JSON.stringify(posted)).not.toContain("ZZ");
		expect(faction).toBeTruthy();
	});

	it("leaves out the groups the DM switched off, and stops when disconnected", async () => {
		posted.length = 0;
		await ok(dm, "PUT", `${base}/discord`, { quiet: ["world", "nonsense"] });
		expect((await dm.get(`${base}/discord`)).json).toEqual({ set: true, webhookId: "123456789012345678", quiet: ["world"] });
		await ok(ana, "POST", `${base}/leads`, { title: "Quietly" });
		await ok(dm, "POST", `${base}/calendar/advance`, { days: 2 });
		await settle(1);
		expect(posted).toHaveLength(1);
		expect(posted[0]!.body.content).toContain("2 days pass");

		// A failing channel never breaks the game.
		discordStatus = 500;
		await ok(dm, "POST", `${base}/calendar/advance`, { days: 1 });
		discordStatus = 204;
		await settle(2);

		posted.length = 0;
		await ok(dm, "PUT", `${base}/discord`, { webhook: null });
		expect((await dm.get(`${base}/discord`)).json.set).toBe(false);
		await ok(dm, "POST", `${base}/calendar/advance`, { days: 1 });
		await settle(1);
		expect(posted).toEqual([]);
	});
});

describe("the line to open pages", () => {
	const open = async (who: Client, headers: Record<string, string> = {}): Promise<Response> => who.raw(`${base}/live`, { headers: { Upgrade: "websocket", Origin: "http://localhost", Host: "localhost", ...headers } });
	const listen = (res: Response): { heard: string[]; ws: WebSocket } => {
		const ws = res.webSocket!;
		const heard: string[] = [];
		ws.accept();
		ws.addEventListener("message", (e) => {
			heard.push(String(e.data));
		});
		return { heard, ws };
	};
	const wait = async (heard: string[], n: number): Promise<void> => {
		for (let i = 0; i < 50 && heard.length < n; i++) await new Promise((r) => setTimeout(r, 10));
		await new Promise((r) => setTimeout(r, 40));
	};

	it("opens only for a member, from this site's own pages", async () => {
		const stranger = await signIn("Live Stranger");
		expect((await stranger.raw(`${base}/live`, { headers: { Upgrade: "websocket", Origin: "http://localhost", Host: "localhost" } })).status).toBe(404);
		expect((await dm.raw(`${base}/live`)).status).toBe(426);
		expect((await open(dm, { Origin: "https://evil.example" })).status).toBe(403);
		const res = await open(dm);
		expect(res.status).toBe(101);
		res.webSocket!.accept();
		res.webSocket!.close();
	});

	it("passes on the kind of what happened, only to those it was for, and never what it said", async () => {
		const forDm = listen(await open(dm));
		const forAna = listen(await open(ana));
		// The DM writes something secret; then tells the party something.
		await ok(dm, "POST", `${base}/factions`, { name: "ZZanotherZZ" });
		await ok(dm, "POST", `${base}/clocks`, { name: "The tide", size: 4, visible: true });
		const lead = (await ok(ana, "POST", `${base}/leads`, { title: "ZZleadtitleZZ" })).id;
		await ok(ana, "POST", `${base}/board/interest`, { key: `lead:${lead}`, on: true });
		await wait(forAna.heard, 3);
		const kinds = (heard: string[]): string[] => heard.map((m) => JSON.parse(m).kind);
		expect(kinds(forAna.heard)).toEqual(["clock.shown", "lead.added", "board.interest"]);
		expect(kinds(forDm.heard)).toEqual(expect.arrayContaining(["faction.changed", "clock.changed", "clock.shown", "lead.added", "board.interest"]));
		expect(forAna.heard.join(" ") + forDm.heard.join(" ")).not.toContain("ZZ");
		// A keep-alive is answered.
		forAna.ws.send("ping");
		await wait(forAna.heard, 4);
		expect(forAna.heard.at(-1)).toBe("pong");
		forDm.ws.close();
		forAna.ws.close();
	});

	it("names the page that made a change, so it need not fetch its own work twice", async () => {
		const mine = listen(await open(ana));
		await ana.raw(`${base}/leads`, { method: "POST", headers: { "X-TX": "1", "X-Tab": "tab-one", "Content-Type": "application/json" }, body: JSON.stringify({ title: "From a tab" }) });
		await wait(mine.heard, 1);
		expect(JSON.parse(mine.heard[0]!)).toEqual({ kind: "lead.added", from: "tab-one" });
		mine.ws.close();
	});

	it("is cut when someone's role changes or they leave, so they are checked again", async () => {
		const line = listen(await open(ana));
		let closed = 0;
		line.ws.addEventListener("close", (e) => {
			closed = e.code;
		});
		await ok(dm, "PATCH", `${base}/members/${ana.userId}`, { role: "spectator" });
		for (let i = 0; i < 50 && !closed; i++) await new Promise((r) => setTimeout(r, 10));
		expect(closed).toBe(4001);
		await ok(dm, "DELETE", `${base}/members/${ana.userId}`);
		expect((await open(ana)).status).toBe(404);
	});
});
