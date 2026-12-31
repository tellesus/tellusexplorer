// Passing word to the pages people have open. See room.ts.

import type { Ctx } from "./app.ts";
import type { CampaignRoom } from "./room.ts";

function room(c: Ctx, campaignId: string): DurableObjectStub<CampaignRoom> | null {
	try {
		const ns = (c.executionCtx as unknown as { exports?: { CampaignRoom?: DurableObjectNamespace<CampaignRoom> } }).exports?.CampaignRoom;
		return ns ? ns.get(ns.idFromName(campaignId)) : null;
	} catch {
		return null;
	}
}

function later(c: Ctx, work: Promise<unknown>): void {
	const quiet = work.catch(() => undefined);
	try {
		c.executionCtx.waitUntil(quiet);
	} catch {
		// No execution context (a test calling a route directly): the work still runs.
	}
}

/**
 * Something happened that others may be looking at. `audience` is who may know it happened:
 * "party", "dm", or one person's id. Costs the request nothing: it is sent after the answer.
 */
export function tell(c: Ctx, campaignId: string, audience: string, kind: string): void {
	const stub = room(c, campaignId);
	// The page that made the change has already fetched the result, so it is told which change was its own.
	if (stub) later(c, stub.poke(audience, kind, c.req.header("X-Tab") ?? ""));
}

export function dropFromRoom(c: Ctx, campaignId: string, userId: string): void {
	const stub = room(c, campaignId);
	if (stub) later(c, stub.drop(userId));
}

/** Opens the line for a page. The caller has checked that this person belongs to the campaign. */
export async function connect(c: Ctx, campaignId: string, userId: string, dm: boolean): Promise<Response> {
	const stub = room(c, campaignId);
	if (!stub) return c.json({ error: "Live updates are not available here." }, 501);
	return stub.fetch(`https://room/connect?u=${encodeURIComponent(userId)}&dm=${dm ? 1 : 0}`, { headers: { Upgrade: "websocket" } });
}
