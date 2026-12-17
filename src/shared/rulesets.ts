// A ruleset is data: the list of abilities, skills and tools that rolls will refer to.
// The base is the 2024 rules; each campaign can add to it, take things out, or rename
// them (house rules and special cases) without any code changing. Only names are kept
// here, in the form the System Reference Document 5.2 publishes them; no rules text.

export interface NamedRule {
	id: string;
	name: string;
}
export interface Skill extends NamedRule {
	ability: string;
}
export interface Tool extends NamedRule {
	group: string;
}

export interface Ruleset {
	id: string;
	name: string;
	abilities: NamedRule[];
	skills: Skill[];
	tools: Tool[];
}

/** What a campaign may change. Everything is optional. */
export interface RulesetOverrides {
	addSkills?: Skill[];
	removeSkills?: string[];
	addTools?: Tool[];
	removeTools?: string[];
	rename?: Record<string, string>;
	/** Free text for the table: house rules in the DM's own words. */
	houseRules?: string;
}

const slug = (s: string): string =>
	s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-|-$/g, "");

const skill = (name: string, ability: string): Skill => ({ id: slug(name), name, ability });
const tool = (name: string, group: string): Tool => ({ id: slug(name), name, group });

const DND_2024: Ruleset = {
	id: "dnd-2024",
	name: "2024 rules",
	abilities: [
		{ id: "str", name: "Strength" },
		{ id: "dex", name: "Dexterity" },
		{ id: "con", name: "Constitution" },
		{ id: "int", name: "Intelligence" },
		{ id: "wis", name: "Wisdom" },
		{ id: "cha", name: "Charisma" },
	],
	skills: [
		skill("Acrobatics", "dex"),
		skill("Animal Handling", "wis"),
		skill("Arcana", "int"),
		skill("Athletics", "str"),
		skill("Deception", "cha"),
		skill("History", "int"),
		skill("Insight", "wis"),
		skill("Intimidation", "cha"),
		skill("Investigation", "int"),
		skill("Medicine", "wis"),
		skill("Nature", "int"),
		skill("Perception", "wis"),
		skill("Performance", "cha"),
		skill("Persuasion", "cha"),
		skill("Religion", "int"),
		skill("Sleight of Hand", "dex"),
		skill("Stealth", "dex"),
		skill("Survival", "wis"),
	],
	tools: [
		...[
			"Alchemist's Supplies",
			"Brewer's Supplies",
			"Calligrapher's Supplies",
			"Carpenter's Tools",
			"Cartographer's Tools",
			"Cobbler's Tools",
			"Cook's Utensils",
			"Glassblower's Tools",
			"Jeweler's Tools",
			"Leatherworker's Tools",
			"Mason's Tools",
			"Painter's Supplies",
			"Potter's Tools",
			"Smith's Tools",
			"Tinker's Tools",
			"Weaver's Tools",
			"Woodcarver's Tools",
		].map((n) => tool(n, "Artisan's tools")),
		...["Disguise Kit", "Forgery Kit", "Herbalism Kit", "Navigator's Tools", "Poisoner's Kit", "Thieves' Tools"].map((n) => tool(n, "Other tools")),
		tool("Gaming Set", "Gaming sets"),
		tool("Musical Instrument", "Musical instruments"),
	],
};

export const RULESETS: Record<string, Ruleset> = { [DND_2024.id]: DND_2024 };
export const DEFAULT_RULESET = DND_2024.id;

/** The base ruleset with a campaign's changes laid over it. */
export function resolveRuleset(baseId: string, overrides: RulesetOverrides = {}): Ruleset {
	const base = RULESETS[baseId] ?? DND_2024;
	const rename = overrides.rename ?? {};
	const apply = <T extends NamedRule>(list: T[], remove: string[] = [], add: T[] = []): T[] => {
		const out = list.filter((x) => !remove.includes(x.id));
		for (const a of add) {
			const i = out.findIndex((x) => x.id === a.id);
			if (i >= 0) out[i] = a;
			else out.push(a);
		}
		return out.map((x) => (rename[x.id] ? { ...x, name: rename[x.id]! } : x));
	};
	return {
		id: base.id,
		name: base.name,
		abilities: apply(base.abilities),
		skills: apply(base.skills, overrides.removeSkills, overrides.addSkills),
		tools: apply(base.tools, overrides.removeTools, overrides.addTools),
	};
}
