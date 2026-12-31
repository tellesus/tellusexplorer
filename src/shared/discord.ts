// What a campaign can post to its Discord channel. Only what the whole party is told is
// ever posted; the DM chooses which groups of news to leave out.

export interface NewsGroup {
	id: string;
	name: string;
	/** An event belongs to the group when its kind starts with one of these. */
	kinds: string[];
}
export const NEWS_GROUPS: NewsGroup[] = [
	{ id: "map", name: "The map: travel, and places found", kinds: ["party.", "map.", "place.", "hex."] },
	{ id: "lore", name: "The library: what the party learns", kinds: ["lore."] },
	{ id: "table", name: "Sessions, the calendar and who joins", kinds: ["session.", "calendar.", "campaign.", "member."] },
	{ id: "downtime", name: "Downtime, characters and the stash", kinds: ["downtime.", "project.", "character.", "stash."] },
	{ id: "puzzles", name: "Puzzle boxes", kinds: ["puzzle."] },
	{ id: "bastions", name: "Bastions", kinds: ["bastion."] },
	{ id: "world", name: "Factions, clocks and leads", kinds: ["faction.", "contact.", "clock.", "lead."] },
];
export const newsGroupOf = (kind: string): string | null => NEWS_GROUPS.find((g) => g.kinds.some((k) => kind.startsWith(k)))?.id ?? null;

// Only a real Discord webhook address is ever stored or called, so this setting cannot be used to make the server call anything else.
const WEBHOOK = /^https:\/\/(?:(?:canary|ptb)\.)?(?:discord|discordapp)\.com\/api\/webhooks\/(\d{5,25})\/[A-Za-z0-9_-]{20,200}(?:\?thread_id=\d{5,25})?$/;
export const isDiscordWebhook = (url: string): boolean => WEBHOOK.test(url);
/** The public half of a webhook address: enough to recognise it, not enough to post with. */
export const webhookId = (url: string): string => WEBHOOK.exec(url)?.[1] ?? "";

export interface DiscordSettings {
	/** Whether a webhook is set. The address itself is never sent back. */
	set: boolean;
	webhookId: string;
	/** Ids of the groups left out. */
	quiet: string[];
}
