// Sign-in. Discord tells us who someone is; we keep a random session token in a
// cookie and only its hash in the database. No passwords anywhere.

import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";
import { newId } from "../shared/ids.ts";
import type { MeResponse, Role } from "../shared/types.ts";
import { isDmRole } from "../shared/types.ts";
import { type App, type Ctx, HttpError, type UserRow, type Viewer, badRequest, notFound, readBody } from "./app.ts";
import { first, run } from "./db.ts";

const SESSION_COOKIE = "tx_session";
const OAUTH_COOKIE = "tx_oauth";
const SESSION_DAYS = 60;
const DAY = 86_400_000;

async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const isHttps = (c: Ctx): boolean => new URL(c.req.url).protocol === "https:";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
/** The no-password login: only off production, and only when the site is this computer. */
export const devLoginAllowed = (c: Ctx): boolean => c.env.DEV_LOGIN === "on" && LOCAL_HOSTS.has(new URL(c.req.url).hostname);

const discordConfigured = (c: Ctx): boolean => !!c.env.DISCORD_CLIENT_ID && !!c.env.DISCORD_CLIENT_SECRET;

async function startSession(c: Ctx, userId: string): Promise<void> {
	const token = newId(40);
	const now = Date.now();
	await run(c.env.DB, "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)", await sha256(token), userId, now + SESSION_DAYS * DAY, now);
	setCookie(c, SESSION_COOKIE, token, { httpOnly: true, secure: isHttps(c), sameSite: "Lax", path: "/", maxAge: SESSION_DAYS * 86_400 });
}

async function currentUser(c: Ctx): Promise<UserRow | null> {
	const token = getCookie(c, SESSION_COOKIE);
	if (!token) return null;
	return await first<UserRow>(
		c.env.DB,
		"SELECT u.id, u.discord_id, u.name, u.avatar_url FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
		await sha256(token),
		Date.now(),
	);
}

async function upsertUser(c: Ctx, discordId: string, name: string, avatarUrl: string | null): Promise<string> {
	const existing = await first<{ id: string }>(c.env.DB, "SELECT id FROM users WHERE discord_id = ?", discordId);
	if (existing) {
		await run(c.env.DB, "UPDATE users SET name = ?, avatar_url = ? WHERE id = ?", name, avatarUrl, existing.id);
		return existing.id;
	}
	const id = newId();
	await run(c.env.DB, "INSERT INTO users (id, discord_id, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?)", id, discordId, name, avatarUrl, Date.now());
	return id;
}

/** Only ever send people back to a page of this site. */
const safeNext = (next: string | undefined): string => (next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/");

export const requireUser: MiddlewareHandler<App> = async (c, next) => {
	const user = await currentUser(c);
	if (!user) throw new HttpError(401, "Please sign in.");
	c.set("user", user);
	await next();
};

/** Loads the signed-in person's place in the campaign named in the address. */
export const campaignAccess: MiddlewareHandler<App> = async (c, next) => {
	const user = c.get("user");
	const campaignId = c.req.param("cid") ?? "";
	const row = await first<{ role: Role; display_name: string }>(c.env.DB, "SELECT role, display_name FROM members WHERE campaign_id = ? AND user_id = ?", campaignId, user.id);
	// Not a member and no such campaign look the same from outside.
	if (!row) throw notFound("No such campaign.");
	let viewer: Viewer = { userId: user.id, realUserId: user.id, role: row.role, realRole: row.role, isDm: isDmRole(row.role), name: row.display_name };

	const viewAs = c.req.header("X-View-As");
	if (viewAs && viewer.isDm && c.req.method === "GET") {
		if (viewAs === "party") {
			viewer = { ...viewer, userId: null, role: "player", isDm: false, name: "The party" };
		} else {
			const target = await first<{ role: Role; display_name: string }>(c.env.DB, "SELECT role, display_name FROM members WHERE campaign_id = ? AND user_id = ?", campaignId, viewAs);
			if (!target) throw badRequest("That person is not in this campaign.");
			viewer = { ...viewer, userId: viewAs, role: isDmRole(target.role) ? "player" : target.role, isDm: false, name: target.display_name };
		}
	}
	c.set("viewer", viewer);
	await next();
};

export const authApi = new Hono<App>();

authApi.get("/me", async (c) => {
	const user = await currentUser(c);
	const body: MeResponse = {
		user: user ? { id: user.id, name: user.name, avatarUrl: user.avatar_url } : null,
		devLogin: devLoginAllowed(c),
		discord: discordConfigured(c),
	};
	return c.json(body);
});

authApi.post("/auth/logout", async (c) => {
	const token = getCookie(c, SESSION_COOKIE);
	if (token) await run(c.env.DB, "DELETE FROM sessions WHERE token_hash = ?", await sha256(token));
	deleteCookie(c, SESSION_COOKIE, { path: "/" });
	return c.json({ ok: true });
});

authApi.post("/auth/dev", async (c) => {
	if (!devLoginAllowed(c)) throw notFound();
	const { name } = await readBody(c, z.object({ name: z.string().trim().min(1).max(40) }));
	const userId = await upsertUser(c, `dev:${name.toLowerCase()}`, name, null);
	await startSession(c, userId);
	return c.json({ ok: true });
});

authApi.get("/auth/discord/start", (c) => {
	if (!discordConfigured(c)) throw badRequest("Discord sign-in has not been set up on this site yet.");
	const state = newId(24);
	const next = safeNext(c.req.query("next"));
	setCookie(c, OAUTH_COOKIE, `${state}|${next}`, { httpOnly: true, secure: isHttps(c), sameSite: "Lax", path: "/api/auth", maxAge: 600 });
	const url = new URL("https://discord.com/oauth2/authorize");
	url.searchParams.set("client_id", c.env.DISCORD_CLIENT_ID!);
	url.searchParams.set("response_type", "code");
	url.searchParams.set("redirect_uri", `${new URL(c.req.url).origin}/api/auth/discord/callback`);
	url.searchParams.set("scope", "identify");
	url.searchParams.set("state", state);
	return c.redirect(url.toString());
});

authApi.get("/auth/discord/callback", async (c) => {
	if (!discordConfigured(c)) throw badRequest("Discord sign-in has not been set up on this site yet.");
	const [state, next] = (getCookie(c, OAUTH_COOKIE) ?? "").split("|");
	deleteCookie(c, OAUTH_COOKIE, { path: "/api/auth" });
	const code = c.req.query("code");
	if (!code || !state || c.req.query("state") !== state) return c.redirect("/?signin=failed");

	const origin = new URL(c.req.url).origin;
	const tokenRes = await fetch("https://discord.com/api/oauth2/token", {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({
			client_id: c.env.DISCORD_CLIENT_ID!,
			client_secret: c.env.DISCORD_CLIENT_SECRET!,
			grant_type: "authorization_code",
			code,
			redirect_uri: `${origin}/api/auth/discord/callback`,
		}),
	});
	if (!tokenRes.ok) return c.redirect("/?signin=failed");
	const token = (await tokenRes.json()) as { access_token?: string };
	const meRes = await fetch("https://discord.com/api/users/@me", { headers: { Authorization: `Bearer ${token.access_token}` } });
	if (!meRes.ok) return c.redirect("/?signin=failed");
	const me = (await meRes.json()) as { id: string; username: string; global_name?: string | null; avatar?: string | null };
	const avatar = me.avatar ? `https://cdn.discordapp.com/avatars/${me.id}/${me.avatar}.png?size=128` : null;
	const userId = await upsertUser(c, me.id, me.global_name || me.username, avatar);
	await startSession(c, userId);
	return c.redirect(safeNext(next));
});
