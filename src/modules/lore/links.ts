// Links to the library, in text that lives outside it (hexes, places, the journal).
// A link is only ever sent as a link to a reader who already knows that entry; everyone
// else gets "???", so the title of something undiscovered never leaves the server.

import { type Ctx, cid } from "../../worker/app.ts";
import { all } from "../../worker/db.ts";
import { PARTY, resolveLinks } from "./rules.ts";

export type Linker = (text: string) => string;

/** Builds the link resolver for whoever is asking. Costs no query when none of the texts holds a link. */
export async function linkerFor(c: Ctx, texts: (string | null | undefined)[]): Promise<Linker> {
	if (!texts.some((t) => t?.includes("[["))) return (text) => text;
	const v = c.get("viewer");
	const rows = v.isDm
		? await all<{ id: string; title: string }>(c.env.DB, "SELECT id, title FROM lore_entries WHERE campaign_id = ?", cid(c))
		: await all<{ id: string; title: string }>(
				c.env.DB,
				"SELECT DISTINCT e.id, e.title FROM lore_entries e JOIN lore_stages s ON s.entry_id = e.id JOIN lore_reveals r ON r.stage_id = s.id WHERE e.campaign_id = ? AND (r.audience = ? OR r.audience = ?)",
				cid(c),
				PARTY,
				v.userId ?? PARTY,
			);
	const known = new Map(rows.map((r) => [r.title.toLowerCase(), r.id]));
	return (text) => resolveLinks(text, known, v.isDm);
}
