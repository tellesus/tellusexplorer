// What a player may read in the lore library. As with maps, these functions are the
// only place a player's copy of an entry is built.

import type { LoreEntryView, LoreStageView } from "../../shared/types.ts";

export interface EntryRow {
	id: string;
	title: string;
	category: string;
	tags: string;
	is_rumour: number;
	rumour_state: string;
	art_file_id: string | null;
	dm_notes: string;
	updated_at: number;
}
export interface StageRow {
	id: string;
	entry_id: string;
	ord: number;
	label: string;
	body: string;
	research_dc?: number | null;
}
export interface RevealRow {
	stage_id: string;
	audience: string;
	revealed_at: number;
}

export const PARTY = "party";

/** `viewerId` is null when the DM previews "the party" rather than one person. */
export const audienceIncludes = (audience: string, viewerId: string | null): boolean =>
	audience === PARTY || (viewerId !== null && audience === viewerId);

export const splitTags = (tags: string): string[] =>
	tags
		.split(",")
		.map((t) => t.trim())
		.filter(Boolean);

const LINK = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g;

/**
 * An author writes [[Title]] or [[Title|shown words]]. Before text leaves the server the
 * link becomes [[#id|shown words]] if the reader knows that entry, and [[?]] if they do
 * not, so a link never gives away the name of something undiscovered. For the DM a link
 * to nothing becomes [[!Title]] so the typo shows.
 */
export function resolveLinks(body: string, known: Map<string, string>, forDm: boolean): string {
	return body.replace(LINK, (_all, rawTitle: string, shown?: string) => {
		const title = rawTitle.trim();
		const id = known.get(title.toLowerCase());
		if (id) return `[[#${id}|${(shown ?? title).trim()}]]`;
		return forDm ? `[[!${title}]]` : "[[?]]";
	});
}

export interface LoreData {
	entries: EntryRow[];
	stages: StageRow[];
	reveals: RevealRow[];
}

export function dmLoreView(data: LoreData): LoreEntryView[] {
	const known = new Map(data.entries.map((e) => [e.title.toLowerCase(), e.id]));
	return data.entries.map((e) => ({
		id: e.id,
		title: e.title,
		category: e.category,
		tags: splitTags(e.tags),
		isRumour: !!e.is_rumour,
		rumourState: e.rumour_state as LoreEntryView["rumourState"],
		artFileId: e.art_file_id,
		dmNotes: e.dm_notes,
		updatedAt: e.updated_at,
		stages: data.stages
			.filter((s) => s.entry_id === e.id)
			.sort((a, b) => a.ord - b.ord)
			.map((s) => ({
				id: s.id,
				ord: s.ord,
				label: s.label,
				body: resolveLinks(s.body, known, true),
				researchDc: s.research_dc ?? null,
				audiences: data.reveals.filter((r) => r.stage_id === s.id).map((r) => r.audience),
			})),
	}));
}

/** The raw text of each stage, for the DM's editor (links as typed). */
export const rawBodies = (data: LoreData): Record<string, string> => Object.fromEntries(data.stages.map((s) => [s.id, s.body]));

export function playerLoreView(data: LoreData, viewerId: string | null, seenAt: number): LoreEntryView[] {
	// First pass: which stages this reader holds, and so which entries they know exist.
	const held = new Map<string, { secret: boolean; at: number }>();
	for (const r of data.reveals) {
		if (!audienceIncludes(r.audience, viewerId)) continue;
		const prev = held.get(r.stage_id);
		const secret = r.audience !== PARTY;
		// Revealed both ways: it is party knowledge, dated from when this reader first had it.
		held.set(r.stage_id, prev ? { secret: prev.secret && secret, at: Math.min(prev.at, r.revealed_at) } : { secret, at: r.revealed_at });
	}
	const stagesByEntry = new Map<string, StageRow[]>();
	for (const s of data.stages) {
		if (!held.has(s.id)) continue;
		const list = stagesByEntry.get(s.entry_id) ?? [];
		list.push(s);
		stagesByEntry.set(s.entry_id, list);
	}
	const visible = data.entries.filter((e) => stagesByEntry.has(e.id));
	const known = new Map(visible.map((e) => [e.title.toLowerCase(), e.id]));

	return visible.map((e) => {
		const stages: LoreStageView[] = stagesByEntry
			.get(e.id)!
			.sort((a, b) => a.ord - b.ord)
			.map((s) => {
				const h = held.get(s.id)!;
				const v: LoreStageView = { id: s.id, ord: s.ord, label: s.label, body: resolveLinks(s.body, known, false), revealedAt: h.at };
				if (h.secret) v.secret = true;
				return v;
			});
		const latest = Math.max(...stages.map((s) => s.revealedAt ?? 0));
		return {
			id: e.id,
			title: e.title,
			category: e.category,
			tags: splitTags(e.tags),
			isRumour: !!e.is_rumour,
			rumourState: e.rumour_state as LoreEntryView["rumourState"],
			artFileId: e.art_file_id,
			stages,
			isNew: latest > seenAt,
			updatedAt: latest,
		};
	});
}
