// Campaigns, invitations, members, game sessions, the timeline and uploads.

import { Hono } from "hono";
import { z } from "zod";
import { newId } from "../../shared/ids.ts";
import { DEFAULT_RULESET } from "../../shared/rulesets.ts";
import type { CampaignDetail, CampaignSummary, EventView, GameSession, Invite, Member, Role } from "../../shared/types.ts";
import { type App, type Ctx, badRequest, cid, forbidden, notFound, readBody, requireDm, requireWriter } from "../../worker/app.ts";
import { requireUser } from "../../worker/auth.ts";
import { all, first, run } from "../../worker/db.ts";
import { logEvent } from "../../worker/events.ts";
import { postToDiscord } from "../../worker/discord.ts";
import { dropFromRoom } from "../../worker/live.ts";
import { type DiscordSettings, NEWS_GROUPS, isDiscordWebhook, webhookId } from "../../shared/discord.ts";
import { PLACE } from "../../shared/types.ts";

export const coreApi = new Hono<App>();

// ---------- campaigns ----------

coreApi.get("/campaigns", requireUser, async (c) => {
	const rows = await all<CampaignSummary>(
		c.env.DB,
		"SELECT c.id, c.name, c.tagline, m.role FROM campaigns c JOIN members m ON m.campaign_id = c.id WHERE m.user_id = ? ORDER BY c.created_at",
		c.get("user").id,
	);
	return c.json({ campaigns: rows });
});

coreApi.post("/campaigns", requireUser, async (c) => {
	const body = await readBody(c, z.object({ name: z.string().trim().min(1).max(80), tagline: z.string().trim().max(200).default("") }));
	const user = c.get("user");
	const id = newId();
	const now = Date.now();
	await c.env.DB.batch([
		c.env.DB.prepare("INSERT INTO campaigns (id, name, tagline, owner_id, ruleset, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(id, body.name, body.tagline, user.id, DEFAULT_RULESET, now),
		c.env.DB.prepare("INSERT INTO members (campaign_id, user_id, role, display_name, joined_at) VALUES (?, ?, 'owner', ?, ?)").bind(id, user.id, user.name, now),
		c.env.DB.prepare("INSERT INTO events (campaign_id, actor_id, kind, summary, audience, created_at) VALUES (?, ?, 'campaign.created', ?, 'party', ?)").bind(id, user.id, `${body.name} begins.`, now),
	]);
	return c.json({ id });
});

interface SessionRow {
	id: string;
	number: number;
	title: string;
	recap: string;
	started_at: number;
	ended_at: number | null;
}
// A session's recap is read in the journal, where its library links are resolved for each reader; it is not sent here.
const sessionView = (s: SessionRow): GameSession => ({ id: s.id, number: s.number, title: s.title, startedAt: s.started_at, endedAt: s.ended_at });

coreApi.get("/campaigns/:cid", async (c) => {
	const v = c.get("viewer");
	const camp = await first<{ id: string; name: string; tagline: string; ruleset: string; ruleset_overrides: string; current_session_id: string | null }>(
		c.env.DB,
		"SELECT id, name, tagline, ruleset, ruleset_overrides, current_session_id FROM campaigns WHERE id = ?",
		cid(c),
	);
	if (!camp) throw notFound();
	const members = await all<{ user_id: string; display_name: string; role: Role; avatar_url: string | null }>(
		c.env.DB,
		"SELECT m.user_id, m.display_name, m.role, u.avatar_url FROM members m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? ORDER BY m.joined_at",
		camp.id,
	);
	const sessions = (await all<SessionRow>(c.env.DB, "SELECT id, number, title, recap, started_at, ended_at FROM game_sessions WHERE campaign_id = ? ORDER BY number DESC", camp.id)).map(sessionView);
	const detail: CampaignDetail = {
		id: camp.id,
		name: camp.name,
		tagline: camp.tagline,
		role: v.role,
		realRole: v.realRole,
		ruleset: camp.ruleset,
		rulesetOverrides: JSON.parse(camp.ruleset_overrides || "{}"),
		members: members.map((m): Member => ({ userId: m.user_id, name: m.display_name, role: m.role, avatarUrl: m.avatar_url })),
		currentSession: sessions.find((s) => s.id === camp.current_session_id) ?? null,
		sessions,
	};
	return c.json(detail);
});

const namedRule = z.object({ id: z.string().min(1).max(60), name: z.string().min(1).max(80) });
const overridesSchema = z
	.object({
		addSkills: z.array(namedRule.extend({ ability: z.string().max(20) })).max(60),
		removeSkills: z.array(z.string().max(60)).max(60),
		addTools: z.array(namedRule.extend({ group: z.string().max(60) })).max(100),
		removeTools: z.array(z.string().max(60)).max(100),
		rename: z.record(z.string().max(60), z.string().max(80)),
		houseRules: z.string().max(20_000),
	})
	.partial();

coreApi.patch("/campaigns/:cid", async (c) => {
	requireDm(c);
	const body = await readBody(
		c,
		z.object({ name: z.string().trim().min(1).max(80).optional(), tagline: z.string().trim().max(200).optional(), rulesetOverrides: overridesSchema.optional() }),
	);
	await run(
		c.env.DB,
		"UPDATE campaigns SET name = COALESCE(?, name), tagline = COALESCE(?, tagline), ruleset_overrides = COALESCE(?, ruleset_overrides) WHERE id = ?",
		body.name ?? null,
		body.tagline ?? null,
		body.rulesetOverrides ? JSON.stringify(body.rulesetOverrides) : null,
		cid(c),
	);
	await logEvent(c, { campaignId: cid(c), kind: "campaign.edited", summary: "Campaign settings changed." });
	return c.json({ ok: true });
});

// ---------- invitations ----------

coreApi.get("/campaigns/:cid/invites", async (c) => {
	requireDm(c);
	const rows = await all<{ code: string; role: Role; uses: number; max_uses: number | null; expires_at: number | null; created_at: number }>(
		c.env.DB,
		"SELECT code, role, uses, max_uses, expires_at, created_at FROM invites WHERE campaign_id = ? AND revoked = 0 ORDER BY created_at DESC",
		cid(c),
	);
	const invites: Invite[] = rows.map((r) => ({ code: r.code, role: r.role, uses: r.uses, maxUses: r.max_uses, expiresAt: r.expires_at, createdAt: r.created_at }));
	return c.json({ invites });
});

coreApi.post("/campaigns/:cid/invites", async (c) => {
	const v = requireDm(c);
	const body = await readBody(
		c,
		z.object({ role: z.enum(["dm", "player", "spectator"]).default("player"), maxUses: z.number().int().min(1).max(100).nullable().default(null), days: z.number().int().min(1).max(365).nullable().default(14) }),
	);
	if (body.role === "dm" && v.realRole !== "owner") throw forbidden("Only the campaign's owner can invite another DM.");
	const code = newId(20);
	const now = Date.now();
	await run(
		c.env.DB,
		"INSERT INTO invites (code, campaign_id, role, created_by, max_uses, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
		code,
		cid(c),
		body.role,
		v.realUserId,
		body.maxUses,
		body.days ? now + body.days * 86_400_000 : null,
		now,
	);
	await logEvent(c, { campaignId: cid(c), kind: "invite.created", summary: `An invitation was made for a ${body.role}.` });
	return c.json({ code });
});

coreApi.delete("/campaigns/:cid/invites/:code", async (c) => {
	requireDm(c);
	await run(c.env.DB, "UPDATE invites SET revoked = 1 WHERE code = ? AND campaign_id = ?", c.req.param("code") ?? "", cid(c));
	return c.json({ ok: true });
});

interface InviteRow {
	code: string;
	campaign_id: string;
	role: Role;
	max_uses: number | null;
	uses: number;
	expires_at: number | null;
	revoked: number;
	name: string;
}
async function liveInvite(c: Ctx): Promise<InviteRow> {
	const inv = await first<InviteRow>(
		c.env.DB,
		"SELECT i.code, i.campaign_id, i.role, i.max_uses, i.uses, i.expires_at, i.revoked, c.name FROM invites i JOIN campaigns c ON c.id = i.campaign_id WHERE i.code = ?",
		c.req.param("code") ?? "",
	);
	const dead = !inv || inv.revoked || (inv.expires_at !== null && inv.expires_at < Date.now()) || (inv.max_uses !== null && inv.uses >= inv.max_uses);
	if (dead) throw notFound("This invitation is no longer good. Ask your DM for a new one.");
	return inv;
}

// Anyone holding the link may see what it is for, so the page can say so before sign-in.
coreApi.get("/invites/:code", async (c) => {
	const inv = await liveInvite(c);
	return c.json({ campaignName: inv.name, role: inv.role });
});

coreApi.post("/invites/:code/accept", requireUser, async (c) => {
	const inv = await liveInvite(c);
	const user = c.get("user");
	const body = await readBody(c, z.object({ displayName: z.string().trim().max(40).optional() }));
	const already = await first<{ role: Role }>(c.env.DB, "SELECT role FROM members WHERE campaign_id = ? AND user_id = ?", inv.campaign_id, user.id);
	if (!already) {
		const name = body.displayName || user.name;
		const now = Date.now();
		await c.env.DB.batch([
			c.env.DB.prepare("INSERT INTO members (campaign_id, user_id, role, display_name, joined_at) VALUES (?, ?, ?, ?, ?)").bind(inv.campaign_id, user.id, inv.role, name, now),
			c.env.DB.prepare("UPDATE invites SET uses = uses + 1 WHERE code = ?").bind(inv.code),
			c.env.DB.prepare("INSERT INTO events (campaign_id, actor_id, kind, summary, audience, created_at) VALUES (?, ?, 'member.joined', ?, 'party', ?)").bind(inv.campaign_id, user.id, `${name} joined the campaign.`, now),
		]);
	}
	return c.json({ campaignId: inv.campaign_id });
});

// ---------- members ----------

coreApi.patch("/campaigns/:cid/members/:uid", async (c) => {
	const v = c.get("viewer");
	const uid = c.req.param("uid") ?? "";
	const body = await readBody(c, z.object({ role: z.enum(["dm", "player", "spectator"]).optional(), displayName: z.string().trim().min(1).max(40).optional() }));
	const target = await first<{ role: Role }>(c.env.DB, "SELECT role FROM members WHERE campaign_id = ? AND user_id = ?", cid(c), uid);
	if (!target) throw notFound();
	const self = uid === v.realUserId;
	if (!v.isDm && !(self && body.role === undefined)) throw forbidden();
	if (body.role !== undefined) {
		if (target.role === "owner") throw badRequest("The owner's role cannot be changed.");
		if ((body.role === "dm" || target.role === "dm") && v.realRole !== "owner") throw forbidden("Only the campaign's owner can make or unmake a DM.");
	}
	await run(c.env.DB, "UPDATE members SET role = COALESCE(?, role), display_name = COALESCE(?, display_name) WHERE campaign_id = ? AND user_id = ?", body.role ?? null, body.displayName ?? null, cid(c), uid);
	if (body.role) {
		await logEvent(c, { campaignId: cid(c), kind: "member.role", summary: `A member's role was set to ${body.role}.`, data: { uid } });
		// Their open pages reconnect, and are told from then on what the new role may hear.
		dropFromRoom(c, cid(c), uid);
	}
	return c.json({ ok: true });
});

coreApi.delete("/campaigns/:cid/members/:uid", async (c) => {
	const v = c.get("viewer");
	const uid = c.req.param("uid") ?? "";
	const target = await first<{ role: Role; display_name: string }>(c.env.DB, "SELECT role, display_name FROM members WHERE campaign_id = ? AND user_id = ?", cid(c), uid);
	if (!target) throw notFound();
	if (target.role === "owner") throw badRequest("The owner cannot leave their own campaign.");
	if (!v.isDm && uid !== v.realUserId) throw forbidden();
	if (target.role === "dm" && v.realRole !== "owner" && uid !== v.realUserId) throw forbidden("Only the campaign's owner can remove a DM.");
	await run(c.env.DB, "DELETE FROM members WHERE campaign_id = ? AND user_id = ?", cid(c), uid);
	await logEvent(c, { campaignId: cid(c), kind: "member.left", summary: `${target.display_name} left the campaign.`, audience: "party" });
	dropFromRoom(c, cid(c), uid);
	return c.json({ ok: true });
});

// ---------- Discord ----------
// The DM pastes in a webhook for a channel; what the whole party is told is then posted there.
// The address lets anyone post to that channel, so it is stored but never sent back.

async function discordSettings(c: Ctx): Promise<DiscordSettings & { webhook: string; name: string }> {
	const row = await first<{ name: string; discord_webhook: string; discord_quiet: string }>(c.env.DB, "SELECT name, discord_webhook, discord_quiet FROM campaigns WHERE id = ?", cid(c));
	if (!row) throw notFound();
	return { set: !!row.discord_webhook, webhookId: webhookId(row.discord_webhook), quiet: row.discord_quiet ? row.discord_quiet.split(",") : [], webhook: row.discord_webhook, name: row.name };
}

coreApi.get("/campaigns/:cid/discord", async (c) => {
	requireDm(c);
	const s = await discordSettings(c);
	const body: DiscordSettings = { set: s.set, webhookId: s.webhookId, quiet: s.quiet };
	return c.json(body);
});

coreApi.put("/campaigns/:cid/discord", async (c) => {
	requireDm(c);
	// `webhook` left out keeps the one there is; null or "" removes it.
	const body = await readBody(c, z.object({ webhook: z.string().trim().max(400).nullable().optional(), quiet: z.array(z.string().max(20)).max(20).default([]) }));
	if (body.webhook && !isDiscordWebhook(body.webhook)) throw badRequest("That is not a Discord webhook address. It should start with https://discord.com/api/webhooks/");
	const quiet = body.quiet.filter((q) => NEWS_GROUPS.some((g) => g.id === q)).join(",");
	if (body.webhook === undefined) await run(c.env.DB, "UPDATE campaigns SET discord_quiet = ? WHERE id = ?", quiet, cid(c));
	else await run(c.env.DB, "UPDATE campaigns SET discord_webhook = ?, discord_quiet = ? WHERE id = ?", body.webhook ?? "", quiet, cid(c));
	await logEvent(c, { campaignId: cid(c), kind: "campaign.discord", summary: body.webhook === undefined ? "What is posted to Discord was changed." : body.webhook ? "A Discord channel was connected." : "The Discord channel was disconnected." });
	return c.json({ ok: true });
});

coreApi.post("/campaigns/:cid/discord/test", async (c) => {
	const v = requireDm(c);
	const s = await discordSettings(c);
	if (!s.webhook) throw badRequest("No Discord channel is connected.");
	const res = await postToDiscord(s.webhook, s.name, `A test from ${s.name}, sent by ${v.name}. News for the whole party will be posted here.`);
	if (!res.ok) throw badRequest(res.status === 404 || res.status === 401 ? "Discord says that webhook no longer exists. Make a new one and paste it in." : res.status ? `Discord refused the message (${res.status}).` : "Discord could not be reached.");
	return c.json({ ok: true });
});

// ---------- timeline ----------

coreApi.get("/campaigns/:cid/events", async (c) => {
	const v = c.get("viewer");
	const before = Number(c.req.query("before")) || Number.MAX_SAFE_INTEGER;
	const base =
		"SELECT e.id, e.kind, e.summary, e.audience, e.created_at, m.display_name AS actor, s.number AS session_number FROM events e LEFT JOIN members m ON m.campaign_id = e.campaign_id AND m.user_id = e.actor_id LEFT JOIN game_sessions s ON s.id = e.session_id WHERE e.campaign_id = ? AND e.id < ?";
	type Row = { id: number; kind: string; summary: string; audience: string; created_at: number; actor: string | null; session_number: number | null };
	const rows = v.isDm
		? await all<Row>(c.env.DB, `${base} ORDER BY e.id DESC LIMIT 60`, cid(c), before)
		: await all<Row>(c.env.DB, `${base} AND (e.audience = 'party' OR e.audience = ?) ORDER BY e.id DESC LIMIT 60`, cid(c), before, v.userId ?? "");
	const events: EventView[] = rows.map((r) => ({ id: r.id, kind: r.kind, summary: r.summary, actor: r.actor, sessionNumber: r.session_number, audience: r.audience, createdAt: r.created_at }));
	return c.json({ events });
});

// ---------- game sessions ----------

coreApi.post("/campaigns/:cid/sessions/start", async (c) => {
	requireDm(c);
	const body = await readBody(c, z.object({ title: z.string().trim().max(120).default("") }));
	const camp = await first<{ current_session_id: string | null }>(c.env.DB, "SELECT current_session_id FROM campaigns WHERE id = ?", cid(c));
	if (camp?.current_session_id) throw badRequest("A session is already open. End it first.");
	const last = await first<{ n: number | null }>(c.env.DB, "SELECT MAX(number) AS n FROM game_sessions WHERE campaign_id = ?", cid(c));
	const number = (last?.n ?? 0) + 1;
	const id = newId();
	await c.env.DB.batch([
		c.env.DB.prepare("INSERT INTO game_sessions (id, campaign_id, number, title, started_at) VALUES (?, ?, ?, ?, ?)").bind(id, cid(c), number, body.title, Date.now()),
		c.env.DB.prepare("UPDATE campaigns SET current_session_id = ? WHERE id = ?").bind(id, cid(c)),
	]);
	await logEvent(c, { campaignId: cid(c), kind: "session.started", summary: `Session ${number} began${body.title ? `: ${body.title}` : ""}.`, audience: "party" });
	return c.json({ id, number });
});

coreApi.post("/campaigns/:cid/sessions/end", async (c) => {
	const v = requireDm(c);
	const body = await readBody(c, z.object({ recap: z.string().max(20_000).default("") }));
	const cur = await first<SessionRow>(
		c.env.DB,
		"SELECT s.id, s.number, s.title, s.recap, s.started_at, s.ended_at FROM campaigns c JOIN game_sessions s ON s.id = c.current_session_id WHERE c.id = ?",
		cid(c),
	);
	if (!cur) throw badRequest("No session is open.");
	const now = Date.now();
	await logEvent(c, { campaignId: cid(c), kind: "session.ended", summary: `Session ${cur.number} ended.`, audience: "party" });
	const statements = [
		c.env.DB.prepare("UPDATE game_sessions SET ended_at = ?, recap = ? WHERE id = ?").bind(now, body.recap, cur.id),
		c.env.DB.prepare("UPDATE campaigns SET current_session_id = NULL WHERE id = ?").bind(cid(c)),
	];
	if (body.recap.trim()) {
		statements.push(
			c.env.DB.prepare("INSERT INTO journal (id, campaign_id, kind, session_id, title, body, author_id, shared, created_at, updated_at) VALUES (?, ?, 'recap', ?, ?, ?, ?, 1, ?, ?)").bind(
				newId(),
				cid(c),
				cur.id,
				`Session ${cur.number}${cur.title ? `: ${cur.title}` : ""}`,
				body.recap,
				v.realUserId,
				now,
				now,
			),
		);
	}
	await c.env.DB.batch(statements);
	return c.json({ ok: true });
});

// ---------- uploads ----------

export const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
export const AUDIO_TYPES = new Set(["audio/mpeg", "audio/mp4", "audio/ogg", "audio/webm", "audio/wav", "audio/x-wav"]);
export const PURPOSES: Record<string, number> = { "map-source": 30_000_000, "map-image": 12_000_000, "lore-art": 5_000_000, "place-art": 5_000_000, "map-ambience": 12_000_000, "bastion-art": 5_000_000, portrait: 5_000_000 };
/** What a player may upload. Everything else is the DM's. */
const PLAYER_PURPOSES = new Set(["bastion-art", "portrait"]);

export const fileKey = (campaignId: string, fileId: string): string => `c/${campaignId}/f/${fileId}`;

coreApi.post("/campaigns/:cid/files", async (c) => {
	const form = await c.req.formData();
	const file = form.get("file");
	const purpose = String(form.get("purpose") ?? "");
	const v = PLAYER_PURPOSES.has(purpose) ? requireWriter(c) : requireDm(c);
	const limit = PURPOSES[purpose];
	if (!limit) throw badRequest("Unknown kind of upload.");
	if (!(file instanceof File)) throw badRequest("No file was sent.");
	if (purpose === "map-ambience") {
		if (!AUDIO_TYPES.has(file.type)) throw badRequest("Only MP3, M4A, Ogg, WebM or WAV sound can be uploaded.");
	} else if (!IMAGE_TYPES.has(file.type)) throw badRequest("Only PNG, JPEG, WebP or GIF pictures can be uploaded.");
	if (file.size > limit) throw badRequest(`That file is too big (the limit is ${Math.round(limit / 1_000_000)} MB).`);
	const id = newId();
	await c.env.FILES.put(fileKey(cid(c), id), file.stream(), { httpMetadata: { contentType: file.type } });
	await run(c.env.DB, "INSERT INTO files (id, campaign_id, uploader_id, purpose, content_type, size, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", id, cid(c), v.realUserId, purpose, file.type, file.size, Date.now());
	return c.json({ id });
});

/** A player may fetch a picture only when it hangs on something they have discovered. */
async function playerCanSeeFile(c: Ctx, fileId: string, userId: string | null): Promise<boolean> {
	const db = c.env.DB;
	// What you uploaded yourself, and the portrait of anyone in the party.
	const own = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM files f WHERE f.id = ?1 AND f.campaign_id = ?2 AND (f.uploader_id = ?3 OR EXISTS (SELECT 1 FROM characters ch WHERE ch.campaign_id = ?2 AND ch.portrait_file_id = ?1))", fileId, cid(c), userId ?? "");
	if (own && own.n > 0) return true;
	const lore = await first<{ n: number }>(
		db,
		"SELECT COUNT(*) AS n FROM lore_entries e JOIN lore_stages s ON s.entry_id = e.id JOIN lore_reveals r ON r.stage_id = s.id WHERE e.campaign_id = ? AND e.art_file_id = ? AND (r.audience = 'party' OR r.audience = ?)",
		cid(c),
		fileId,
		userId ?? "",
	);
	if (lore && lore.n > 0) return true;
	const place = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM places p JOIN place_state s ON s.place_id = p.id WHERE p.campaign_id = ? AND p.art_file_id = ? AND s.stage >= ?", cid(c), fileId, PLACE.found);
	if (place && place.n > 0) return true;
	// A bastion's picture: its owner's until the DM approves the bastion, then everyone's.
	const bastion = await first<{ n: number }>(db, "SELECT COUNT(*) AS n FROM bastions WHERE campaign_id = ? AND art_file_id = ? AND (status = 'approved' OR owner_id = ?)", cid(c), fileId, userId ?? "");
	if (bastion && bastion.n > 0) return true;
	// The picture of a picture map, and any map's music: open once the map itself can be opened.
	const map = await first<{ n: number }>(
		db,
		"SELECT COUNT(*) AS n FROM maps m LEFT JOIN places p ON p.child_map_id = m.id LEFT JOIN place_state s ON s.place_id = p.id WHERE m.campaign_id = ?1 AND ((m.kind = 'pin' AND m.image_file_id = ?2) OR m.ambience_file_id = ?2) AND (p.id IS NULL OR s.stage >= ?3)",
		cid(c),
		fileId,
		PLACE.found,
	);
	return !!map && map.n > 0;
}

coreApi.get("/campaigns/:cid/files/:fid", async (c) => {
	const v = c.get("viewer");
	const fid = c.req.param("fid") ?? "";
	const row = await first<{ content_type: string }>(c.env.DB, "SELECT content_type FROM files WHERE id = ? AND campaign_id = ?", fid, cid(c));
	if (!row) throw notFound();
	if (!v.isDm && !(await playerCanSeeFile(c, fid, v.userId))) throw notFound();
	const obj = await c.env.FILES.get(fileKey(cid(c), fid));
	if (!obj) throw notFound();
	return new Response(obj.body, {
		headers: {
			"Content-Type": row.content_type,
			"Cache-Control": "private, max-age=31536000, immutable",
			"X-Content-Type-Options": "nosniff",
			"Content-Security-Policy": "default-src 'none'",
		},
	});
});

// (Export, import and deleting a campaign are in transfer.ts.)
