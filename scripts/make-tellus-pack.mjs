// Builds src/content/tellus.json from the DM's own player handouts, word for word.
// Usage: node scripts/make-tellus-pack.mjs <path to tellus.md>
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync(process.argv[2], "utf8").replace(/\r\n/g, "\n");
const section = (from, to) => src.slice(src.indexOf(from), to ? src.indexOf(to) : undefined);
const quoted = (text) =>
	text
		.split("\n")
		.filter((l) => l.startsWith("> "))
		.map((l) => l.slice(2).trim())
		.filter(Boolean);

const NOTE = "From the DM's player handouts, unchanged. The handouts were written for different eras, so check the dates against this campaign.";
const entries = [];

const h1 = quoted(section("## Handout 1", "## Handout 2"));
if (h1.length !== 11) throw new Error(`expected 11 paragraphs of history, found ${h1.length}`);
const part = (label, ...idx) => ({ label, body: idx.map((i) => h1[i]).join("\n\n") });
entries.push({
	title: "A Brief History of Tellus",
	category: "History",
	tags: ["Tellus", "history"],
	dmNotes: `${NOTE} Each part is its own stage, so it can be revealed a piece at a time.`,
	stages: [part("The Old Empire", 0, 1), part("The Cataclysm", 2, 3, 4, 5), part("The Second Founding", 6), part("The War for All", 7, 8), part("The Vir", 9, 10)],
});

const h3 = quoted(section("## Handout 3", "## His answers"));
entries.push({
	title: "The Cataclysm, as told in Lostvale",
	category: "History",
	tags: ["Tellus", "history", "Lostvale"],
	dmNotes: NOTE,
	stages: [{ label: "", body: h3.join("\n\n") }],
});

for (const line of quoted(section("## Handout 2", "## Handout 3"))) {
	const m = /^(.+?) – (.+)$/.exec(line);
	if (!m) continue; // the "Gods that do not have followers:" heading
	entries.push({
		title: m[1].trim(),
		category: "Gods",
		tags: ["Tellus", "gods"],
		dmNotes: `${NOTE} Written as descriptions of the temples in one small town elsewhere on Tellus; trim what does not apply here.`,
		stages: [{ label: "", body: m[2].trim() }],
	});
}

const pack = { name: "The world of Tellus", description: "The history of Tellus and its gods, from the DM's handouts.", entries };
writeFileSync("src/content/tellus.json", `${JSON.stringify(pack, null, "\t")}\n`);
console.log(entries.map((e) => `${e.category}: ${e.title} (${e.stages.length})`).join("\n"));
