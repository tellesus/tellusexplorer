import type { Ctx } from "./app.ts";

export interface NewEvent {
	campaignId: string;
	kind: string;
	/** Written for the audience: a party event must not say anything the party should not know. */
	summary: string;
	/** 'dm' (default), 'party', or one user's id. */
	audience?: string;
	data?: unknown;
}

/** Every change to a campaign is written here: the audit trail, the timeline and (later) undo and Discord messages. */
export async function logEvent(c: Ctx, e: NewEvent): Promise<void> {
	await c.env.DB.prepare(
		"INSERT INTO events (campaign_id, session_id, actor_id, kind, summary, data, audience, created_at) VALUES (?1, (SELECT current_session_id FROM campaigns WHERE id = ?1), ?2, ?3, ?4, ?5, ?6, ?7)",
	)
		.bind(e.campaignId, c.get("user").id, e.kind, e.summary, JSON.stringify(e.data ?? {}), e.audience ?? "dm", Date.now())
		.run();
}
