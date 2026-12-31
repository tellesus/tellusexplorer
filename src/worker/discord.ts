// Posting the party's news to a Discord channel, through a webhook the DM pasted in.
// A webhook needs no bot and no permissions: it can only post to its one channel.

import { isDiscordWebhook, newsGroupOf } from "../shared/discord.ts";
import type { Ctx } from "./app.ts";
import { first } from "./db.ts";

export async function postToDiscord(webhook: string, campaign: string, text: string): Promise<{ ok: boolean; status: number }> {
	if (!isDiscordWebhook(webhook)) return { ok: false, status: 0 };
	const body: Record<string, unknown> = {
		content: text.slice(0, 1900),
		// Nothing written in a campaign can ping anyone.
		allowed_mentions: { parse: [] },
	};
	// Discord refuses a few words in a webhook's name; a campaign that uses one posts under the webhook's own name.
	if (campaign && !/discord|clyde|everyone|here/i.test(campaign)) body.username = campaign.slice(0, 80);
	try {
		const res = await fetch(webhook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
		return { ok: res.ok, status: res.status };
	} catch {
		return { ok: false, status: 0 };
	}
}

/** Called for every event the whole party is told. Never throws, and never holds up the request. */
export async function announceToDiscord(c: Ctx, campaignId: string, kind: string, summary: string): Promise<void> {
	try {
		const camp = await first<{ name: string; discord_webhook: string; discord_quiet: string }>(c.env.DB, "SELECT name, discord_webhook, discord_quiet FROM campaigns WHERE id = ?", campaignId);
		if (!camp?.discord_webhook) return;
		const group = newsGroupOf(kind);
		if (group && camp.discord_quiet.split(",").includes(group)) return;
		const sending = postToDiscord(camp.discord_webhook, camp.name, summary).then(() => undefined);
		try {
			c.executionCtx.waitUntil(sending);
		} catch {
			await sending;
		}
	} catch (e) {
		console.error("discord", e);
	}
}
